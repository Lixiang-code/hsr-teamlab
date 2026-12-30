import { coneCategory } from '../src/engine/personalBox'
import { getStage } from '../src/engine/stages'
import { baseOnlyCone, type Batch, type ResultRow, type Tested } from './box-cone-trials'

type Metric = 'damage' | 'as' | 'pf' | 'clear'
type Group = ReturnType<typeof describe>
function mean(a: number[]) {
  return a.reduce((s, x) => s + x, 0) / a.length
}
function median(a: number[]) {
  const sorted = a.slice().sort((a, b) => a - b)
  return (sorted[Math.floor((a.length - 1) / 2)] + sorted[Math.floor(a.length / 2)]) / 2
}
// 一次比较只在同队、同关卡、同样本内进行。分数和行动值不混成一个单位。
function describe(rows: ResultRow[], metric: Metric) {
  const wins = rows.filter((x) => x.clear !== null)
  const points = metric === 'as' || metric === 'pf'
  const values = rows.map((x) => (points ? x.score! : x.damage))
  const avg = mean(values),
    mid = median(values)
  const summary = {
    wins: wins.length,
    avg,
    median: mid,
    peak: Math.max(...values),
    av: wins.length ? mean(wins.map((x) => x.clear!)) : null,
    cycles: wins.length && wins[0].cycles != null ? mean(wins.map((x) => x.cycles!)) : null,
  }
  const order =
    metric === 'damage'
      ? [avg]
      : metric === 'as'
        ? [wins.length, mid, avg]
        : metric === 'pf'
          ? [mid, avg]
          : [
              wins.length,
              -(summary.cycles ?? 0),
              -(summary.av ?? 0),
              -mean(rows.map((x) => x.hp ?? 0)),
              avg,
            ]
  return { ...summary, order }
}
// 返回正数表示 a 优于 b。
function compare(a: Group, b: Group) {
  for (let j = 0; j < a.order.length; j++) {
    const d = a.order[j] - b.order[j]
    if (d !== 0) return Math.sign(d)
  }
  return 0
}
function paired(a: ResultRow[], b: ResultRow[], metric: Metric) {
  let win = 0,
    loss = 0
  for (const [i, x] of a.entries()) {
    const sign = compare(describe([x], metric), describe([b[i]], metric))
    if (sign > 0) win++
    if (sign < 0) loss++
  }
  return { win, loss, tie: a.length - win - loss, score: 50 + (50 * (win - loss)) / a.length }
}
const key = (t: Tested) => t.cone + '/' + t.rank
export function rankCones(batch: Batch) {
  const { tests, n, stage } = batch
  const metric: Metric =
    batch.rule === 'points' ? (getStage(stage)?.mode === 'as' ? 'as' : 'pf') : batch.rule
  if (
    !Number.isInteger(n) ||
    n < 2 ||
    new Set(tests.map(key)).size !== tests.length ||
    tests.some(
      (t) =>
        t.rows.length !== 2 * n ||
        t.rows.some(
          (x) => !Number.isFinite(x.damage) || (batch.rule === 'points' && !Number.isFinite(x.score)),
        ),
    )
  )
    throw Error('候选重复或缺少完整同号样本')
  const rows = tests.map((t) => {
    const a = t.rows.slice(0, n),
      b = t.rows.slice(n)
    return {
      t,
      a,
      b,
      screen: describe(a, metric),
      check: describe(b, metric),
      all: describe(t.rows, metric),
    }
  })
  // 只按初筛样本定基准。即使复测时另一件普通四星更强，也不事后移动比较线。
  const tie = (a: Tested, b: Tested) =>
    Number(b.cone === '21064') - Number(a.cone === '21064') || key(a).localeCompare(key(b))
  const base = rows
    .filter((r) => coneCategory(r.t.cone) === '普通四星' && r.t.rank === 5)
    .sort((x, y) => compare(y.screen, x.screen) || tie(x.t, y.t))[0]
  if (!base) throw Error('缺少不限量的普通四星叠 5 对照')
  const member = batch.team[batch.focus]
  const thickestOffPath = Math.max(
    0,
    ...tests.map((t) => (baseOnlyCone(member.id, t.cone) ? (t.shield ?? 0) : 0)),
  )
  const options = rows
    .map((r) => {
      const { cone, rank, category } = r.t
      const pilot = paired(r.a, base.a, metric),
        validation = paired(r.b, base.b, metric)
      const x = compare(r.screen, base.screen),
        y = compare(r.check, base.check)
      const current = member.cone === cone && member.rank === rank
      const label =
        r === base
          ? '四星基准'
          : x > 0 &&
              y > 0 &&
              compare(r.all, base.all) > 0 &&
              pilot.win > pilot.loss &&
              validation.win > validation.loss
            ? '两批占优'
            : x < 0 &&
                y < 0 &&
                compare(r.all, base.all) < 0 &&
                pilot.loss > pilot.win &&
                validation.loss > validation.win
              ? '两批落后'
              : '持平或分歧'
      // 保留实际装备作对照。菇菇的收益依赖其他队员，单换落后时也要留一个联测入口。
      const primary = r === base || x > 0
      // 评分靶的均伤无法衡量嘲讽、减伤与自保。腾荒保留本命途被动和最高异命途盾。
      const shieldPick =
        r.t.shield !== undefined && (!baseOnlyCone(member.id, cone) || r.t.shield === thickestOffPath)
      // 同号伤害差均值的标准误，仅给复测排序，不推断显著性。实关保留同号不落下风的方案。
      const diff = r.screen.avg - base.screen.avg
      const pairedSE =
        metric === 'damage'
          ? Math.sqrt(
              r.a.reduce((sum, row, i) => sum + (row.damage - base.a[i].damage - diff) ** 2, 0) /
                (n * (n - 1)),
            )
          : null
      const revisit =
        primary ||
        shieldPick ||
        current ||
        cone === '21064' ||
        (pairedSE !== null ? diff + pairedSE >= 0 : x === 0 || pilot.win >= pilot.loss)
      const keep = current || shieldPick || cone === '21064' || label !== '两批落后'
      const relative = metric === 'damage' && base.all.avg > 0 ? (100 * r.all.avg) / base.all.avg : null
      return {
        cone,
        rank,
        category,
        ...(r.t.shield !== undefined ? { shield: r.t.shield, atk: r.t.atk } : {}),
        current,
        label,
        primary,
        revisit,
        keep,
        relative,
        pairedSE,
        pilot,
        validation,
        paired: paired(r.t.rows, base.t.rows, metric),
        screen: r.screen,
        check: r.check,
        all: r.all,
      }
    })
    .sort(
      (x, y) =>
        compare(y.all, x.all) ||
        Number(y.category === '普通四星') - Number(x.category === '普通四星') ||
        Number(y.cone === '21064') - Number(x.cone === '21064') ||
        Number(y.current) - Number(x.current) ||
        x.cone.localeCompare(y.cone) ||
        x.rank - y.rank,
    )
  const { tests: _, ...meta } = batch
  return { ...meta, metric, anchor: base.t.cone, options }
}
