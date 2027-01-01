import { limitRunner, type LimitState } from '../engine/limitSearch'

import { challengeSeconds, searchChallenge } from '../engine/challengeSearch'
import { draftQuerySchema, querySchema, resolve } from '../engine/model'
import { run, optimize } from '../engine/rotation'
import { analyze } from '../engine/analysis'
import { BudgetTooShort, defaultBudget, validBudget } from '../engine/budget'
import { clientTrials, computeTrial, type LocalTrial, type TrialValue } from '../engine/clientTrials'
import { answerPart, LocalPool, parallelismFor, type PartMessage } from './parallel'
import { progressGate } from './workerProgress'
import type { BattleJob, BattleReply } from './clientBattle'

const emit = (message: BattleReply) => self.postMessage(message)
let pool: LocalPool<LocalTrial, TrialValue> | undefined
let settle = false
async function start(job: BattleJob) {
  settle = false
  const startTime = Math.min(performance.now(), job.started - performance.timeOrigin)
  const { precision, includeRounds = false, budget = defaultBudget } = job
  // 旧战报重放使用当时的装备，发起新推演始终检查当前的队内与跨队限制。
  const parsed = (job.replay ? draftQuerySchema : querySchema).safeParse(job.query)
  const challenge = job.challengeSeconds
  const valid =
    challenge !== undefined
      ? challengeSeconds.includes(challenge) &&
        'seconds' in budget &&
        challenge === budget.seconds &&
        !precision &&
        !job.replay &&
        !job.query.baseline &&
        !job.query.pair &&
        !job.query.scan &&
        !job.query.hall
      : validBudget(budget)
  if (!parsed.success || !valid) return emit({ type: 'error', error: '请检查队伍、关卡与推演预算。' })
  const q = parsed.data
  if (job.replay) {
    const { index, policy } = job.replay
    if (!Number.isSafeInteger(index) || index < 0 || index >= q.config.samples)
      return emit({ type: 'error', error: '样本编号超出本批次范围。' })
    // 榜单只传入场次，按冻结的自动配置还原策略。战报沿用该批已选定的策略。
    const team = q.config.team.map(resolve)
    emit({
      type: 'result',
      value: run(q.config, team, policy ?? optimize(q.config, team), index, true),
    })
    return
  }
  if (precision && (![1, 2, 5].includes(precision) || q.scan || q.pair))
    return emit({ type: 'error', error: '快速预估仅支持队伍与关卡。' })
  if ('samples' in budget && budget.samples === 1) {
    if (precision || q.scan || q.pair) throw Error('该模式需要批量推演')
    emit({
      type: 'result',
      value: analyze({ ...q, config: { ...q.config, samples: 1 } }, undefined, includeRounds),
    })
    return
  }
  // 短任务直接在已加载的协调线程计算，避免线程初始化就耗掉前两场的时间。
  const capacity = Math.max(1, Math.min(6, job.threads))
  const threads = parallelismFor(budget, capacity, pool?.readyCount)
  const workers = threads > 1 ? (pool ??= new LocalPool<LocalTrial, TrialValue>(capacity)) : undefined
  const due = progressGate('worker')
  let used = 1
  const progress = (stage: string, done: number, total: number) => {
    if (!due()) return
    const publish = () =>
      emit({ type: 'progress', stage, done, total, threads: workers?.readyCount === 0 ? 1 : used })
    if (!done && total > 1 && threads > 1) queueMicrotask(publish)
    else publish()
  }
  if (challenge !== undefined) {
    try {
      const value = await searchChallenge(q.config, challenge, {
        started: startTime,
        parallel: threads,
        stop: () => settle,
        progress: (info) => {
          if (due())
            emit({
              type: 'progress',
              stage: info.phase,
              done: info.trials,
              total: 0,
              threads: workers?.threads ?? 1,
              challenge: info,
            })
        },
        dispatch: async (task) => (workers ? workers.exec(task, computeTrial) : computeTrial(task)),
      })
      emit({ type: 'result', value })
    } finally {
      workers?.finish()
    }
    return
  }
  const result = await clientTrials(
    q,
    budget,
    precision,
    includeRounds,
    threads,
    (task) => {
      if (!workers) return Promise.resolve(computeTrial(task))
      const value = workers.exec(task, computeTrial)
      used = Math.max(used, workers.threads)
      return value
    },
    progress,
    startTime,
  )
  workers?.finish()
  emit({ type: 'result', value: result })
}
function continuous(data: LimitState) {
  const step = limitRunner(data)
  let last = -Infinity
  function advance() {
    try {
      step()
      const now = performance.now()
      if (now - last >= 350) {
        self.postMessage({ state: data })
        last = now
      }
      setTimeout(advance, 8)
    } catch (e) {
      self.postMessage({ error: e instanceof Error ? e.message : '本轮计算失败' })
    }
  }
  advance()
}

self.onmessage = ({
  data,
}: MessageEvent<BattleJob | PartMessage<LocalTrial> | { settle: true } | { limit: LimitState }>) => {
  if ('limit' in data) continuous(data.limit)
  else if ('settle' in data) settle = true
  else if ('part' in data) answerPart(data, computeTrial)
  else
    void start(data).catch((e) =>
      emit({
        type: 'error',
        error: e instanceof BudgetTooShort ? e.message : '本机推演未完成，请检查队伍与预算后重试。',
      }),
    )
}
