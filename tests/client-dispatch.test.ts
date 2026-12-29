import test from 'node:test'
import assert from 'node:assert/strict'
import type { Config } from '../src/engine/model'
import type { Event } from '../src/engine/rotation'
import type { TurnRecord } from '../src/engine/turns'
import { answerPart, LocalPool, type PartMessage } from '../src/ui/parallel'
import { progressGate } from '../src/ui/workerProgress'
import { replayIndex, turnIndex } from '../src/ui/replayIndex'

test('线程复用时只省去同一配置，换队和跨提交都重新发送配置', async (t) => {
  type Task = { config: Config; start: number; until: number }
  const commands: PartMessage<Task>[] = []
  const result: unknown[] = []
  const compute = (part: Task) => part.start + part.config.seed
  // 单个模拟子线程。复制时跨过真实消息边界，测试接收端不能依赖发送端的对象引用。
  class Lane {
    onmessage?: (e: { data: unknown }) => void
    postMessage(message: PartMessage<Task>) {
      commands.push(message)
      answerPart(structuredClone(message), compute)
      if (message.part !== null) this.onmessage?.({ data: result.shift() })
    }
  }
  for (const [key, value] of Object.entries({
    self: { location: { href: 'test' }, postMessage: (data: unknown) => result.push(data) },
    Worker: Lane,
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  const pool = new LocalPool<Task, number>(2)
  const send = (config: Config, start: number) =>
    pool.exec({ config, start, until: Infinity }, () => assert.fail('子线程未收到分块'))
  const a = { seed: 100 } as Config
  const b = { seed: 200 } as Config
  assert.equal(await send(a, 0), 100)
  assert.equal(await send(a, 2), 102)
  assert.equal(await send(b, 3), 203)
  pool.finish()
  answerPart<Task, number>({ part: { start: 5, until: Infinity } }, compute)
  assert.deepEqual(result.shift(), { error: 'failed' })
  assert.equal(await send(b, 5), 205)
  pool.finish()
  assert.deepEqual(
    commands.map(({ part }) => part && 'config' in part),
    [true, false, true, null, true, null],
  )
})

test('普通、求解和标签恢复时的中间消息在任意一秒内最多更新三次', () => {
  for (const source of ['worker', 'display'] as const) {
    const due = progressGate(source)
    const shown = Array.from({ length: 2501 }, (_, i) => i).filter((time) => due(time))
    assert.ok(shown.length >= 7)
    for (let i = 3; i < shown.length; i++) assert.ok(shown[i] - shown[i - 3] >= 1000)
    assert.ok(due(5000))
    assert.ok(!due(5000))
    assert.ok(progressGate(source)(5000))
  }
})

test('行动轴索引保留敌位、同刻技能、相邻标记避让及首次换波跳转', () => {
  const ev = (slot: number, action: string, av: number, wave: number, targetNumber?: number) =>
    ({ slot, action, av, frame: { wave, targetNumber, enemies: [{}, {}] } }) as Event
  const events = [
    ev(0, '战技', 10, 1),
    ev(0, '终结技', 10, 1),
    ev(0, '强化普攻', 11, 1),
    ev(4, '敌方攻击', 11, 1, 2),
    ev(4, '换波', 100, 2),
    ev(4, '敌方攻击', 100, 2, 1),
  ]
  const { lanes, enemies, waves } = replayIndex(events, 200, true)
  assert.equal(enemies, 2)
  assert.equal(waves.get(2), 4)
  assert.deepEqual(
    lanes[0].map((m) => [m.kind, m.top]),
    [
      ['skill', '51%'],
      ['ult', '18%'],
      ['basic', '82%'],
    ],
  )
  assert.deepEqual(
    lanes[4].map((m) => m.index),
    [5],
  )
  assert.deepEqual(
    lanes[5].map((m) => m.index),
    [3],
  )
  assert.deepEqual(
    replayIndex(events, 200, false).lanes[4].map((m) => m.index),
    [3, 4, 5],
  )
  const turn = (start: number, end: number, at: number): TurnRecord => ({
    id: start,
    kind: 'turn',
    av: 10,
    owner: '',
    start,
    end,
    stages: [{ label: '', note: '', event: at }],
  })
  const locate = turnIndex([turn(0, 2, 0), turn(2, 4, 1), turn(4, 6, 1)])
  assert.deepEqual([-1, 0, 1, 2, 4, 6].map(locate), [-1, 0, 1, 1, 2, -1])
})
