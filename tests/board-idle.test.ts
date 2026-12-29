import assert from 'node:assert/strict'
import test from 'node:test'
import { IdleRotation, idleCommand, type IdleInputs, type IdleKind } from '../scripts/boardIdle'

const active: IdleInputs = {
  jobId: 'run',
  maintenance: true,
  plan: 1,
  tactic: 1,
  roster: 1,
  discovery: 1,
}
function drive(rotation: IdleRotation, input = active, now = 0, code = 0) {
  const job = rotation.take(input, now)
  if (job) rotation.finish(job, code, now)
  return job?.kind
}
test('持续有任务时，每十个连续窗口都包含所有队列，不受跨日或服务重启影响', () => {
  let rotation = new IdleRotation()
  const seen: IdleKind[] = []
  for (let n = 0; n < 100; n++) {
    const job = drive(
      rotation,
      { ...active, discovery: n, plan: n, tactic: n },
      Date.UTC(2026, 11, 29, 15, 59) + n * 31000,
    )!
    seen.push(job)
    if (n % 3 === 0) rotation = new IdleRotation(rotation.cursor)
    if (seen.length >= 10)
      assert.deepEqual(seen.slice(-10).sort(), [
        'discover',
        'discover',
        'order',
        'order',
        'promote',
        'promote',
        'review',
        'survival',
        'tactic',
        'tactic',
      ])
  }
})
test('空队列仅在各自的输入变化时重新加入，配速和操作计划完结后不会抢空窗口', () => {
  const rotation = new IdleRotation()
  const stop = () => drive(rotation, active, 0, 3)
  assert.deepEqual(Array.from({ length: 6 }, stop), [
    'order',
    'discover',
    'tactic',
    'promote',
    'review',
    'survival',
  ])
  assert.equal(stop(), undefined)
  const update = { ...active, discovery: 2 }
  assert.equal(drive(rotation, update, 0, 3), 'promote')
  assert.equal(drive(rotation, update), undefined)
  update.plan = 2
  assert.equal(drive(rotation, update, 0, 3), 'order')
  assert.equal(drive(rotation, update), undefined)
  update.tactic = 2
  assert.equal(drive(rotation, update, 0, 3), 'tactic')
  assert.equal(drive(rotation, update), undefined)
  update.roster = 2
  const next = Array.from({ length: 4 }, () => drive(rotation, update, 0, 3)).sort()
  assert.deepEqual(next, ['discover', 'promote', 'review', 'survival'])
  assert.equal(drive(rotation, update), undefined)
  assert.ok(drive(rotation, { ...update, jobId: 'next' }))
})
test('满载晋升时复查不会被卡住，无到期目标后让出窗口，名册变化可再次复查', () => {
  const rotation = new IdleRotation()
  let reviews = 0
  for (let i = 0; i < 24; i++) {
    const job = rotation.take({ ...active, discovery: 1 + i, roster: i < 16 ? 1 : 2 })!
    if (job.kind === 'review') reviews++
    rotation.finish(job, job.kind === 'review' ? 3 : 0)
  }
  assert.equal(reviews, 2)
})
test('一个队列失败只影响自身，恢复后仍能取得窗口', () => {
  const rotation = new IdleRotation()
  assert.equal(drive(rotation, active, 5000, 1), 'order')
  const others = Array.from({ length: 10 }, () => drive(rotation, active, 184999))
  assert.deepEqual([...new Set(others)].sort(), ['discover', 'promote', 'review', 'survival', 'tactic'])
  assert.ok(Array.from({ length: 5 }, () => drive(rotation, active, 185000)).includes('order'))
})
test('无计划的优化独立停用，旧目录只运行兼容的优化任务', () => {
  const rotation = new IdleRotation()
  const legacy = { ...active, maintenance: false }
  const off = { ...active, plan: undefined, tactic: undefined }
  assert.equal(drive(rotation, { ...off, maintenance: false }), undefined)
  assert.equal(drive(rotation, { ...legacy, plan: undefined }, 0, 3), 'tactic')
  assert.equal(drive(rotation, { ...legacy, tactic: undefined }, 0, 3), 'order')
  assert.equal(drive(rotation, legacy), undefined)
  const previous = new IdleRotation()
  const jobs = Array.from({ length: 6 }, () => drive(previous, off))
  assert.deepEqual(jobs, ['discover', 'promote', 'review', 'discover', 'promote', 'survival'])
})
test('六类任务都使用独立有界的工作窗口，复查与晋升分开启动', () => {
  const kinds = ['review', 'promote', 'survival', 'order', 'discover', 'tactic'] as const
  for (const k of kinds) {
    const { args, script } = idleCommand(k)
    assert.deepEqual(args.slice(-2), ['--seconds', '30'])
    assert.ok(!args.includes('--daily'))
    if (k === 'order' || k === 'discover' || k === 'tactic') assert.equal(script, 'board-' + k)
    else {
      assert.equal(script, 'board-maintain')
      assert.deepEqual(args.slice(-4, -2), ['--slice', '320'])
    }
  }
  assert.deepEqual(idleCommand('review').args.slice(0, 2), ['review', '--auto'])
  assert.deepEqual(idleCommand('promote').args.slice(0, 2), ['idle', '--promote'])
  assert.equal(idleCommand('survival').args[0], 'survival')
})
