// 固定输出顺序、其他两名辅助和关卡增益，分开比较同位替换、姬子星魂和鞋绳分支。
import { writeFileSync, renameSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve as resolvePath } from 'node:path'
import { resolve, version } from '../src/engine/model'
import { run, optimize } from '../src/engine/rotation'
import { seasonOrder } from '../src/engine/seasonRanking'
import { seasonChoices } from '../src/engine/seasonTargets'
import { stageSetup } from '../src/engine/stageSetup'
import { benchSamples, benchSeed, buildParty } from '../src/engine/teamBench'
import { propose } from './scoutGroups'
import { getTarget } from './scoutSearch'
import { meets } from '../src/engine/seasonLife'
import type { Shot } from './boardRound'

const nodes = ['as-3023-4-2', 'hall-1037-upper']
const partners = ['1224', '1004']
const roles = ['main', 'active', 'energy', 'opening-dps']

function series(node: string, partner: string, eidolon: number, role: string) {
  const target = getTarget(node)
  const line = propose(['1510', partner, '1313', '1512'])
  const choice = seasonChoices(target, propose(['1510', '1224', '1313', '1512']))[0]
  const base = buildParty({ ...line, roles: { '1510': role } }, node, '高')
  base.team[0].eidolon = eidolon
  const cfg = stageSetup(base, node, choice)
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  const trials = Array.from({ length: benchSamples }, (_, sample) => {
    const result = run(cfg, team, policy, sample, true)
    const combat = result.combat!
    const shot: Shot = {
      sample,
      bestAV: combat.clearAV,
      bestTurn: combat.clearAV !== null && target.mode === 'moc' ? combat.spentCycles : null,
      score: combat.stageScore ?? null,
      damage300: result.damage300,
      intact: combat.alive,
      wipe: combat.defeat,
      kills: combat.kills,
    }
    const assists = result.events.filter((e) => e.slot === 0 && e.action.startsWith('拓星者 · 助战'))
    const details = assists.map((e) => ({
      av: e.av,
      wave: e.frame?.wave,
      trigger: e.action.split(' · ')[2] ?? '普通',
      hits: e.hits,
      targets: e.targets?.filter((x) => x.count > 0).map((x) => x.index),
      damage: e.damage,
    }))
    const instructions = result.events
      .filter((e) => e.action === '使用助战技')
      .map((e) => ({ av: e.av, actor: team[e.slot].id }))
    return {
      ...shot,
      qualified: meets(target, shot),
      assists: assists.length,
      assistHits: assists.reduce((sum, e) => sum + e.hits, 0),
      assists300: assists.filter((e) => e.av < 300).length,
      extra: details.filter((x) => x.trigger !== '普通').length,
      ultimates: result.events
        .filter((e) => e.slot === 0 && e.decision?.kind === 'ult')
        .map((e) => e.av),
      // 同 AV 可含多个行动点，保留每次决策后队伍共享助战额度和协议进度。
      sequence: result.events
        .filter((e) => e.slot >= 0 && e.slot < 4 && (e.decision || e.action.startsWith('拓星者')))
        .map((e) => ({
          av: e.av,
          actor: team[e.slot].id,
          action: e.action,
          hits: e.hits,
          targets: e.targets?.filter((x) => x.count > 0).length,
          decimation: e.frame?.navigator?.decimation,
          charges: e.frame?.navigator?.charges,
          remaining: e.frame?.navigator?.remaining,
        })),
      details,
      instructions,
    }
  })
  const best = [...trials].sort((a, b) => seasonOrder(target, a, b))[0]
  const mean = (numbers: number[]) =>
    numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null
  return {
    node,
    choice,
    partner,
    eidolon,
    role,
    team: team.map((m) => ({
      id: m.id,
      eidolon: m.eidolon,
      cone: m.cone,
      rank: m.rank,
      role: m.relicRole,
      sets: [m.set1, m.set2, m.planar],
      mains: m.relicFit?.mains,
      attack: m.atk,
      speed: m.spd,
      crit: m.crit,
      critDamage: m.cd,
      energyRate: m.err,
    })),
    techniques: cfg.encounter?.techniques,
    summary: {
      clear: trials.filter((t) => t.bestAV !== null).length,
      qualified: trials.filter((t) => t.qualified).length,
      assists: mean(trials.map((t) => t.assists)),
      assistHits: mean(trials.map((t) => t.assistHits)),
      assists300: mean(trials.map((t) => t.assists300)),
      extra: mean(trials.map((t) => t.extra)),
      firstAssistAV: mean(trials.flatMap((t) => (t.details.length ? [t.details[0].av] : []))),
      partnerCommands: mean(
        trials.map((t) => t.instructions.filter((x) => x.actor === partner).length),
      ),
      best: {
        sample: best.sample,
        score: best.score,
        av: best.bestAV,
        turns: best.bestTurn,
        assists: best.assists,
      },
      damage300: mean(trials.map((t) => t.damage300)),
    },
    trials,
  }
}

export function assistStudy() {
  const rows = nodes.flatMap((node) =>
    roles.flatMap((role) =>
      partners.flatMap((partner) => [1, 2].map((e) => series(node, partner, e, role))),
    ),
  )
  return {
    version,
    seed: benchSeed,
    samples: benchSamples,
    grade: '高',
    strategy: 'auto',
    runs: rows.length * benchSamples,
    rows,
  }
}

if (process.argv[1] && pathToFileURL(resolvePath(process.argv[1])).href === import.meta.url) {
  const output = process.argv[2]
  const payload = JSON.stringify(assistStudy(), null, 2) + '\n'
  if (output) {
    const temporary = output + '.' + process.pid + '.tmp'
    writeFileSync(temporary, payload)
    renameSync(temporary, output)
  } else process.stdout.write(payload)
}
