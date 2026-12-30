import { damageWindowAV, EPS, inDamageWindow, windowAV } from '../engine/math'
import { kingFirstRound } from '../engine/challengeKing'
import { enemyCatalog } from '../engine/enemyCatalog'
import type { Event } from '../engine/rotation'
import type { TurnRecord } from '../engine/turns'
import type { Unit } from '../engine/model'
import { turnIndex } from './replayIndex'
import { replaySources, mechanism } from './replaySources'

export type Enemy = NonNullable<NonNullable<Event['frame']>['enemies']>[number]
export const foeName = (foe: Enemy) =>
  foe.twin ? '真蛰虫 · ' + foe.twin : foe.enemyId ? (enemyCatalog[foe.enemyId]?.name ?? '敌方') : '敌方'

export function isFoeAction(e: Event) {
  if (e.slot < 4) return false
  const f = e.frame
  return !!(
    f?.victims?.length ||
    f?.memoHits?.length ||
    e.name === '敌方' ||
    (f?.enemyId && enemyCatalog[f.enemyId]?.name === e.name) ||
    f?.enemies?.some((x) => x.number === f.targetNumber && foeName(x) === e.name)
  )
}

export function turnTitle(turn?: TurnRecord) {
  if (!turn) return '场地事件'
  if (turn.kind === 'turn') return turn.owner + '回合'
  if (turn.kind === 'enemy') return turn.owner + ' · 敌方'
  if (turn.kind === 'summon') return turn.owner
  if (turn.kind === 'start') return '开场'
  return turn.owner || '结算'
}

export function sameFoe(a: Enemy, b?: Enemy) {
  return (
    b &&
    a.number === b.number &&
    a.enemyId === b.enemyId &&
    a.instance === b.instance &&
    a.phase === b.phase &&
    a.twin === b.twin
  )
}

function milestones(e: Event, prev?: Event) {
  const f = e.frame,
    before = prev?.frame
  const keys: string[] = []
  const wave = f?.wave !== before?.wave
  if (prev && wave && f?.wave != null) keys.push('换波')
  if (
    e.action.includes('转阶段') ||
    (f?.phase &&
      before?.phase &&
      !wave &&
      f.targetNumber === before.targetNumber &&
      f.enemyId === before.enemyId &&
      f.phase > before.phase)
  )
    keys.push('转阶段')
  if (f?.hp.some((hp, i) => hp <= 0 && (before?.hp[i] ?? 0) > 0)) keys.push('减员')
  if (
    e.segments?.some((h) => h.before != null && h.before > 0 && h.after === 0) ||
    (f &&
      !wave &&
      (f.enemies
        ? f.enemies.some(
            (x, i) => x.broken && sameFoe(x, before?.enemies?.[i]) && !before?.enemies?.[i]?.broken,
          )
        : f.toughness === 0 && (before?.toughness ?? 0) > 0))
  )
    keys.push('击破')
  if (
    f &&
    !wave &&
    (f.enemies
      ? f.enemies.some(
          (x, i) =>
            x.hp <= 0 &&
            !x.retired &&
            !(x.phases && x.phase! < x.phases) &&
            sameFoe(x, before?.enemies?.[i]) &&
            (before?.enemies?.[i]?.hp ?? 0) > 0,
        )
      : f.enemyHP <= 0 && (before?.enemyHP ?? 0) > 0)
  )
    keys.push('击杀')
  if (e.decision?.kind === 'ult' || e.action === '终结技') keys.push('终结技')
  if (e.reason.includes('额外回合') && e.decision) keys.push('额外回合')
  return keys
}

type Timing = {
  limit: number
  rule: 'memory' | 'continuous' | 'king' | 'score'
  waveStarts: number[]
}
export type Boundary = { av: number; label: string; score: boolean }

// 300 AV 截止点贯穿整场。混沌下一波重新计首轮，王棋首轮遵循关卡时限。
export function replayBoundaries({ limit, rule, waveStarts }: Timing) {
  const result: Boundary[] = []
  const starts = rule === 'memory' && waveStarts.length ? waveStarts : [0]
  let round = 0
  if (rule !== 'score')
    for (const [i, start] of starts.entries()) {
      const end = starts[i + 1] ?? limit
      for (
        let av = start + (rule === 'king' ? kingFirstRound : windowAV(1));
        av < end - EPS;
        av += 100
      ) {
        round++
        result.push({ av, label: round + 'T 开始', score: false })
      }
    }
  if (limit >= damageWindowAV - EPS) {
    const coincident = result.find((b) => Math.abs(b.av - damageWindowAV) < EPS)
    if (coincident) {
      coincident.score = true
      coincident.label += ' · 前 300 结算'
    } else result.push({ av: damageWindowAV, label: '前 300 结算', score: true })
  }
  return result.sort((a, b) => a.av - b.av)
}

export type Interval = { start: number; end: number; turn?: TurnRecord }
export type Story = ReturnType<typeof replayStory>

// 三种索引分别沿用原事件顺序、引擎时点、未经显示舍入的行动值。空时点仍可在「回合与时点」查看。
export function replayStory(events: Event[], timeline: TurnRecord[], timing?: Timing) {
  const boundaries = timing ? replayBoundaries(timing) : []
  let fence = 0
  const whichTurn = turnIndex(timeline)
  const turns: Interval[] = [],
    moments: Interval[] = []
  const keys = new Map<string, number[]>()
  const rows = events.map((e, i) => {
    const turn = timeline[whichTurn(i)]
    if (!i || turns.at(-1)?.turn !== turn) turns.push({ start: i, end: i, turn })
    if (!i || events[i - 1].av !== e.av) moments.push({ start: i, end: i })
    const group = turns.at(-1)!,
      moment = moments.at(-1)!
    group.end = moment.end = i + 1
    const marks = milestones(e, events[i - 1])
    const crossed: Boundary[] = []
    while (fence < boundaries.length) {
      const b = boundaries[fence]
      if (b.score ? inDamageWindow(e.av) : e.av < b.av - EPS) break
      crossed.push(b)
      const label = b.score ? '300 行动值' : '轮次'
      if (!keys.has(label)) keys.set(label, [])
      if (keys.get(label)!.at(-1) !== i) keys.get(label)!.push(i)
      fence++
    }
    if (e.decision) {
      if (!keys.has('抉择点')) keys.set('抉择点', [])
      keys.get('抉择点')!.push(i)
    }
    for (const mark of marks) {
      if (!keys.has(mark)) keys.set(mark, [])
      keys.get(mark)!.push(i)
    }
    return { group, moment, turnNo: turns.length - 1, momentNo: moments.length - 1, marks, crossed }
  })
  const adjacent = rows.map((row, i) => {
    if (
      !i ||
      row.group !== rows[i - 1].group ||
      row.moment !== rows[i - 1].moment ||
      row.crossed.length ||
      row.marks.some((m) => m === '换波' || m === '减员') ||
      // 新阶段的生命上限结算有时比「首领转阶段」提示先写入。仅在新阶段内合并。
      (row.marks.includes('转阶段') &&
        !(
          events[i - 1].action === '附加伤害' &&
          rows[i - 1].marks.includes('转阶段') &&
          events[i].action.includes('转阶段')
        )) ||
      rows[i - 1].marks.includes('减员')
    )
      return false
    const a = events[i - 1].frame,
      b = events[i].frame
    const before = a?.enemies,
      after = b?.enemies
    return (
      a?.wave === b?.wave &&
      ((!before && !after) ||
        !!(
          before &&
          after &&
          before.length === after.length &&
          before.every((v, k) => sameFoe(v, after[k]))
        ))
    )
  })
  return { turns, moments, rows, keys, boundaries, adjacent, sources: replaySources(events, adjacent) }
}

export type Effect = 'attack' | 'heal' | 'shield' | 'advance' | 'boost' | 'debuff' | 'field'
export const effectName: Record<Effect, string> = {
  attack: '攻击',
  heal: '治疗',
  shield: '护盾',
  advance: '拉条',
  boost: '增益',
  debuff: '减益',
  field: '战场事件',
}
export type Link = {
  from: number
  to: number
  kind: Effect
  value?: number
  bonus?: number
  absorbed?: number
  memo?: boolean
}
export type Direction = ReturnType<typeof direction>

// 0～3 为我方站位，4 起为敌位。伤害和受击按各自的结算记录绘制。
// 单位状态差用于提示变化，不把队友附带的治疗、回能算成出手者的攻击目标。
export function direction(e: Event, previous: Event | undefined, team: Unit[]) {
  const f = e.frame,
    before = previous?.frame
  const ally = e.slot < 4
  const foe = (n: number) => 3 + n
  const enemy = f?.targetNumber ?? 1
  const from = ally ? e.slot : foe(enemy)
  const links: Link[] = []
  const add = (to: number, kind: Effect, value?: number) => {
    if (!links.some((l) => l.to === to)) links.push({ from, to, kind, value })
  }
  const allyTargets = team.flatMap((u, i) =>
    e.target === '全队' || e.target === '我方全体'
      ? (f?.hp[i] ?? 1) > 0
        ? [i]
        : []
      : e.target.split('、').includes(u.c.name) || (e.target === '自身' && e.slot === i)
        ? [i]
        : [],
  )
  const deltas = team.map((_, i) => ({
    hp: f && before ? f.hp[i] - before.hp[i] : 0,
    shield: f && before ? f.shield[i] - before.shield[i] : 0,
  }))
  const numbers = e.target
    .match(/^敌方\s*([\d、]+)/)?.[1]
    .split('、')
    .map(Number)
  const hits = e.targets ?? []
  const ordered =
    e.split === 'unknown' ? [] : (e.segments ?? []).flatMap((s) => (s.target ? [foe(s.target)] : []))
  if (!ally) {
    // 弹射可以多次命中同一位置，护盾吸收与实际损血分开记录。
    for (const v of f?.victims ?? []) {
      const prior = links.find((l) => l.to === v.target)
      if (prior) {
        prior.value = (prior.value ?? 0) + v.damage
        prior.absorbed = (prior.absorbed ?? 0) + v.absorbed
      } else links.push({ from, to: v.target, kind: 'attack', value: v.damage, absorbed: v.absorbed })
    }
    for (const v of f?.memoHits ?? []) {
      if (!links.some((l) => l.to === v.owner))
        links.push({ from, to: v.owner, kind: 'attack', memo: true })
    }
    if (!links.length && f && (f.incoming || f.absorbed))
      for (const target of allyTargets) add(target, 'attack')
    if (!links.length && /减速|禁锢|冻结|控制|缠绕|虚弱/.test(e.action))
      for (const target of allyTargets) add(target, 'debuff')
  } else if (hits.length) {
    for (const hit of hits)
      add(
        4 + hit.index,
        'attack',
        hit.damage + hit.instant + hit.bonus + (hit.index + 1 === enemy ? e.extra : 0),
      )
  } else if (e.damage || numbers?.length || e.target === '敌方' || e.target === '单体靶') {
    const targets = numbers ?? [enemy]
    for (const target of targets)
      add(
        foe(target),
        e.damage || e.hits ? 'attack' : 'debuff',
        targets.length === 1 ? e.damage : undefined,
      )
  } else {
    const shielding = deltas.some((d) => d.shield > 0.01)
    const healing = (f?.healing ?? 0) > 0
    const advance = /拉条|立即行动|行动提前/.test(e.action + ' ' + e.reason)
    // 主目标得到拉条或新状态时，保留明确的指向，即使同一条记录中还附带了全队治疗。
    for (const target of allyTargets) {
      const gain =
        before?.states?.[target] &&
        f?.states?.[target]?.some((state) => !before.states![target].includes(state))
      if (advance) add(target, 'advance')
      else if (gain && deltas[target].hp <= 0.01 && deltas[target].shield <= 0.01) add(target, 'boost')
    }
    for (const [i, delta] of deltas.entries()) {
      if (shielding && delta.shield > 0.01) add(i, 'shield', delta.shield)
      else if (healing && delta.hp > 0.01) add(i, 'heal', delta.hp)
    }
    for (const target of allyTargets) {
      if (!shielding && !healing) add(target, e.action.includes('治疗') ? 'heal' : 'boost')
    }
  }
  const kind = links[0]?.kind ?? 'field'
  const main =
    numbers?.[0] ??
    (links.some((l) => l.to === foe(enemy))
      ? enemy
      : hits[0]?.index != null
        ? hits[0].index + 1
        : undefined)
  const focus = main != null ? f?.enemies?.find((x) => x.number === main) : undefined
  return { from, links, kind, focus, deltas, ordered }
}

// 每行严格按结算顺序填充，不把后续事件提前塞进空格。宽块用于呈现操作和关键结果，
// 与耗时和伤害量无关。能完整放进一行的回合尽量不拆，长回合用相同的编号续行。
export function eventRows(events: Event[], story: Story, capacity: number) {
  type Tile = {
    index: number
    size: number
    indices: number[]
    damage: number
    mark?: string
    previous?: number
  }
  type Block = { group: Interval; tiles: Tile[]; size: number }
  type Row = { blocks: Block[]; size: number }
  const rows: Row[] = []
  const byEvent: number[] = []
  const tileOf: Tile[] = []
  let previous: Tile | undefined
  const limit = Math.max(3, Math.floor(capacity))
  let row: Row = { blocks: [], size: 0 }
  function newline() {
    row = { blocks: [], size: 0 }
    rows.push(row)
  }
  for (const group of story.turns) {
    const tiles: Tile[] = []
    for (let index = group.start; index < group.end; index++) {
      const e = events[index]
      const source = story.sources[index]
      if (source.index !== index) continue
      const indices = source.bonus
        ? [index, ...source.bonus.records.filter((n) => n !== index)].sort((a, b) => a - b)
        : [index]
      const prior = tiles.at(-1)
      if (
        prior &&
        mechanism(e) &&
        !e.decision &&
        story.adjacent[index] &&
        mechanism(events[index - 1]) &&
        mechanism(events[prior.index]) &&
        !source.bonus &&
        !story.sources[prior.index].bonus
      ) {
        prior.indices.push(index)
        prior.damage += e.damage
        prior.mark ??= story.rows[index].marks[0]
        prior.size = 2
        continue
      }
      const mark = indices.flatMap((i) => story.rows[i].marks).find((m) => m !== '终结技')
      const major = !!e.decision || !!source.bonus || !!mark || story.rows[index].marks.length > 0
      const tile: Tile = {
        index,
        size: major ? 2 : 1,
        indices,
        damage: e.action === '附加伤害' ? 0 : e.damage - (source.bonus?.included ?? 0),
        mark,
        previous: previous?.index,
      }
      previous = tile
      tiles.push(tile)
    }
    const total = tiles.reduce((n, t) => n + t.size, 0)
    if (
      !rows.length ||
      story.rows[group.start].moment.start === group.start ||
      story.rows[group.start].marks.includes('换波') ||
      (total <= limit && row.size + total > limit && row.size >= limit * 0.7)
    )
      newline()
    for (const tile of tiles) {
      const begin = story.sources[tile.index].start
      const info = story.rows[begin]
      if (
        row.size + tile.size > limit ||
        (row.size && (info.moment.start === begin || info.marks.includes('换波')))
      )
        newline()
      let block = row.blocks.at(-1)
      if (!block || block.group !== group) {
        block = { group, tiles: [], size: 0 }
        row.blocks.push(block)
      }
      block.tiles.push(tile)
      block.size += tile.size
      row.size += tile.size
      for (const i of tile.indices) {
        byEvent[i] = rows.length - 1
        tileOf[i] = tile
      }
    }
  }
  return { rows, byEvent, tileOf }
}
