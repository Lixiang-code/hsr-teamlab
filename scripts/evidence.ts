// 把来源里的配队作为假设。每组两侧共享战场、队友、拟合自动和随机样本。
// 生成脚本只在开发时执行。发布的快照可以独立重放，不依赖未来的推荐表。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { asConfig, preselected, demoBase, sources } from '../src/engine/choices'
import { getStage, matchesStage } from '../src/engine/stages'
import { stageSetup } from '../src/engine/stageSetup'
import { newMember, relicKit, budgetOf, changeEquipment } from '../src/engine/relics'
import { planFor } from '../src/engine/relicPlans'
import type { Grade, RelicPlan } from '../src/engine/relicTypes'
import type { Evidence, EvidenceSide, EvidenceRow } from '../src/engine/evidence'
import { solveBudgets } from '../src/engine/relicFarm'
import {
  character,
  cones,
  defaultConfig,
  defaultEncounter,
  querySchema,
  resolve,
  version,
  type Member,
  type Config,
} from '../src/engine/model'
import { enemyPreset, enemyCatalog } from '../src/engine/enemyCatalog'
import { run } from '../src/engine/rotation'
import { optimize } from '../src/engine/rotation'
import { stageConfig } from '../src/engine/hall'
import { stats } from '../src/engine/analysis'
import { conesFor } from '../src/engine/conePlans'
const seed = 2026,
  samples = 16
const mean = (x: number[]) => (x.length ? stats(x).mean : null)
const roster = (id: string, g: Grade = '中', role?: string) => newMember(id, g, role, 0)
const out: Evidence = { version, rows: [] }
const path = new URL('../public/evidence.json', import.meta.url)
// 多个实验可能有完全相同的基准。按整份输入和观察位置复用样本，不跨配置复用回放。
const observed = new Map<string, ReturnType<typeof collect>>()
function observe(c: Config, slot: number, label: string) {
  const signature = JSON.stringify([slot, c])
  if (!observed.has(signature)) observed.set(signature, collect(c, slot, label))
  const v = observed.get(signature)!
  return { ...v, row: { ...v.row, label } }
}
function collect(c: Config, slot: number, label: string) {
  const units = c.team.map(resolve),
    policy = optimize(c, units),
    current = units[slot]
  const early: number[] = [],
    totals: number[] = [],
    times: (number | null)[] = [],
    first: number[] = [],
    second: number[] = []
  let exCount = 0,
    lordHits = 0
  let shortUlt = 0,
    longUlt = 0
  const breaks: number[] = [],
    points: number[] = []
  let alive = 0,
    kills = 0
  let personal = 0,
    turns = 0,
    ults = 0,
    teamUlts = 0,
    attacks = 0,
    segments = 0,
    follows = 0,
    full = 0,
    covered = 0,
    all = 0
  for (let i = 0; i < samples; i++) {
    const trace = run(c, units, policy, i, true)
    const actor = trace.units[slot]
    turns += actor.turns
    ults += actor.ults
    teamUlts += trace.units.reduce((s, u) => s + u.ults, 0) - actor.ults
    personal += actor.damage
    totals.push(trace.total)
    early.push(trace.damage300)
    times.push(trace.combat!.clearAV)
    const combat = trace.combat!
    if (combat.breakAV !== null) breaks.push(combat.breakAV)
    if (combat.stageScore !== undefined) points.push(combat.stageScore)
    alive += Number(combat.alive)
    kills += combat.kills
    const casts: number[] = []
    for (const e of trace.events) {
      if (e.exRank === 'crimson' || e.exRank === 'dragon') exCount++
      if (c.team[e.slot]?.id === '1204' && e.action === '追加攻击' && e.reason.includes('神君')) {
        exCount++
        lordHits += e.targets?.reduce((s, t) => s + t.directHits, 0) ?? e.hits
      }
      if (e.slot === slot) {
        if (e.decision?.kind === 'ult') casts.push(e.av)
        if (e.dragonLevel === 3) full++
        if (e.argentiCost === 90) shortUlt++
        if (e.argentiCost === 180) longUlt++
        if (e.hits > 0) {
          attacks++
          segments += e.hits
          if (e.action.includes('追击')) follows++
        }
      } else if (e.slot >= 0 && e.slot < c.team.length && e.hits > 0) {
        all++
        if (e.weightAtStart) covered++
      }
    }
    if (casts.length) first.push(casts[0])
    if (casts.length > 1) second.push(casts[1])
  }
  const clears = times.filter((t) => t !== null)
  const row: EvidenceSide = {
    label,
    spd: current.spd,
    ...(c.team.some((m) => m.exRank || m.id === '1204') ? { exCount: exCount / samples } : {}),
    ...(c.team.some((m) => m.id === '1204') ? { lordHits: lordHits / samples } : {}),
    shortUlt: shortUlt / samples,
    longUlt: longUlt / samples,
    score: mean(points),
    alive: alive / samples,
    firstBreak: mean(breaks),
    kills: kills / samples,
    damage: mean(totals)!,
    damage300: mean(early)!,
    personal: personal / samples,
    turns: turns / samples,
    ults: ults / samples,
    teamUlts: teamUlts / samples,
    attacks: attacks / samples,
    segments: segments / samples,
    follows: follows / samples,
    full: full / samples,
    weight: all ? (100 * covered) / all : null,
    first: mean(first),
    second: mean(second),
    firstCount: first.length,
    secondCount: second.length,
    cleared: clears.length,
    clearAV: mean(clears),
  }
  return { points, early, totals, times, row }
}
function measure(row: Pick<EvidenceRow, 'config' | 'baseline' | 'subject'>, labels: string[]) {
  const { config, baseline, subject } = row
  const a = observe(config, subject, labels[0]),
    b = observe(baseline, subject, labels[1])
  const score = a.points.length ? stats(a.points.map((x, i) => x - b.points[i])) : null
  const pairs = a.totals.map((v, i) => v - b.totals[i])
  const av = a.times.flatMap((v, i) => (v !== null && b.times[i] !== null ? [b.times[i]! - v] : []))
  const s = stats(pairs)
  const short = stats(a.early.map((v, i) => v - b.early[i]))
  assert.ok(b.row.damage300 > 0)
  // 16 个配对差，t(15) 双侧 95% 半宽与均值差均以基准均伤为单位，非比值的置信区间。
  const norm = 100 / b.row.damage
  return {
    a: a.row,
    b: b.row,
    ...(score ? { scoreDiff: score.mean, scoreMargin: (score.sd * 2.13145) / Math.sqrt(samples) } : {}),
    delta: s.mean * norm,
    delta300: (100 * short.mean) / b.row.damage300,
    margin300: (100 * short.sd * 2.13145) / Math.sqrt(samples) / b.row.damage300,
    margin: ((s.sd * 2.13145) / Math.sqrt(samples)) * norm,
    median: s.median,
    wins: pairs.filter((x) => x > 0).length,
    matched: av.length,
    timeSaved: mean(av),
  }
}
function alter(m: Member, weights: RelicPlan['weights'], mains = m.relicFit!.mains) {
  const g = m.relicFit!.grade as Grade,
    b = budgetOf(g)!
  const packed = solveBudgets(mains, weights, [b])[0]
  return relicKit(m, g, mains, undefined, packed).member
}
type Scene = '单体' | '三目标' | '1034' | '5024010' | '5035012'
type Study = {
  key: string
  team: string[]
  members: [Member, Member]
  labels: [string, string]
  title: string
  note: string
  source: string
  elements: NonNullable<Config['encounter']>['weaknesses']
  scenes: Scene[]
  cycles?: number
  tech?: string[]
  roles?: Record<string, string>
  teamSource?: string
  supportGrades?: Record<string, Grade>
}
function study(s: Study) {
  const [main, other] = s.members
  const slot = s.team.indexOf(main.id)
  assert.ok(slot >= 0 && other.id === main.id)
  const team = s.team.map((id) =>
    id === main.id
      ? main
      : roster(
          id,
          s.supportGrades?.[id] ?? (['1306', '1308', '1502', '1220'].includes(id) ? '高' : '中'),
          s.roles?.[id],
        ),
  )
  for (const scene of s.scenes) {
    assert.equal(
      new Set(team.map((x) => x.cone)).size,
      4,
      s.key + ' 光锥重复 ' + team.map((x) => x.cone).join(' '),
    )
    const fixed = scene === '单体' || scene === '三目标'
    const n = scene === '三目标' ? 3 : 1
    const base: Config = {
      ...defaultConfig(),
      team,
      enemyLevel: 95,
      enemySpd: 132,
      enemyRes: 40,
      seed,
      samples,
      cycles: s.cycles ?? 3,
      strategy: 'auto',
      encounter: { ...defaultEncounter(), techniques: s.tech },
    }
    let stage: string
    if (scene === '1034') {
      Object.assign(base, stageConfig(base, 'upper', { season: '1034', floor: 12, enabled: true }))
      base.cycles = 10
      stage = '混沌回忆 1034 · 12 层上半 · 两波含萨姆'
    } else if (scene === '单体' || scene === '三目标') {
      stage = scene + ' · ' + s.elements.join('、') + '弱点'
      if (n === 1)
        Object.assign(base.encounter!, {
          hp: 100000000,
          toughness: 200,
          weaknesses: s.elements,
          rawDamage: 1450,
        })
      else
        base.encounter!.enemies = Array.from({ length: n }, () => ({
          hp: 100000000,
          toughness: 200,
          weaknesses: s.elements,
          spd: 132,
          rawDamage: 1450,
          effectRes: 40,
        }))
    } else {
      stage = enemyCatalog[scene].name + ' · 单体模板'
      base.encounter!.waves = [[enemyPreset(scene, 95)]]
    }
    const q = querySchema.parse({
      config: base,
      baseline: { ...base, team: team.map((m, i) => (i === slot ? other : m)) },
    })
    const row = {
      key: s.key + '-' + scene,
      id: main.id,
      title: s.title,
      source: s.source,
      teamSource: s.teamSource,
      stage,
      fixed,
      note: s.note,
      team: s.team.map((id) => character(id).name),
      subject: slot,
      config: q.config,
      baseline: q.baseline!,
    }
    out.rows.push({ ...row, ...measure(row, s.labels) })
  }
}
function studies() {
  const silver = '1506',
    ash = '1504',
    il = '1213',
    welt = '1004'
  for (const g of ['低', '中', '高', '极高'] as const) {
    const a = roster(silver, g)
    study({
      key: 'silver-' + g,
      team: [silver, '1502', '1511', '1503'],
      members: [a, alter(a, { ...planFor(silver).weights, crit: 9, cd: 9 })],
      labels: ['速度 10 · 双暴 6 / 6', '速度 10 · 双暴 9 / 9'],
      title: '速度转欢愉度 · ' + g + '档',
      note: '固定暴击衣和速度鞋，只改双暴评分。比较同预算的速度、出手和全队伤害。首领仅用图鉴模板，未套用异相规则。',
      source: 'https://mobalytics.gg/honkai-star-rail/characters/silver-wolf-lv-999-build-guide',
      elements: ['量子', '物理'],
      scenes: g === '中' ? ['单体', '三目标', '5035012', '5024010'] : ['单体', '三目标'],
    })
    study({
      key: 'rush-' + g,
      team: [silver, '1502', '1511', '1503'],
      members: [a, roster(silver, g, 'rush')],
      labels: ['速度 10 · 双暴 6 / 6', '速度 10 · 双暴 4 / 3'],
      title: '兼顾双暴与极限配速 · ' + g + '档',
      note: '固定暴击衣和速度鞋，只改双暴评分。比较同预算的速度、出手和全队伤害。首领仅用图鉴模板，未套用异相规则。',
      source: 'https://mobalytics.gg/honkai-star-rail/characters/silver-wolf-lv-999-build-guide',
      elements: ['量子', '物理'],
      scenes: ['单体', '三目标'],
    })
  }
  const ashTeam = ['1308', '1507', ash, '1409']
  const ashUrl =
    'https://www.hsrendgamedb.info/clears/my0h7x2xxr0sbklah5/4-8-anomaly-arbitration-1-e1-acheron-e0-mortenax-blade-e0-ashveil-e0-hyacine'
  const high = roster(ash, '高'),
    slow = alter(high, { ...planFor(ash).weights, crit: 10, cd: 9, spd: 4 })
  const shoe = alter(high, planFor(ash).weights, ['crit', 'atkPct', 'bonus', 'atkPct'])
  const support = changeEquipment(roster(ash, '高', 'support'), { cone: high.cone, rank: high.rank })
  const base = {
    team: ashTeam,
    roles: { 1507: 'support' },
    source: ashUrl,
    elements: ['雷', '虚数'] as Study['elements'],
    scenes: ['单体', '1034'] as Scene[],
  }
  study({
    ...base,
    key: 'ash-score',
    title: '副输出 · 速度与双暴',
    labels: ['速度 10 · 双暴 5 / 3', '速度 4 · 双暴 10 / 9'],
    note: '同穿速度鞋，只改三项评分。黄泉战报用于选队，星魂统一为零，复测用本系统的萨姆关卡。',
    members: [high, slow],
  })
  study({
    ...base,
    key: 'ash-shoes',
    title: '副输出 · 鞋子',
    labels: ['速度鞋', '攻击鞋'],
    note: '固定大公套、光锥和高速评分，只改变鞋子的主属性并重算掉落期望。',
    members: [high, shoe],
  })
  for (const mode of ['黄泉', '飞霄']) {
    const fei = mode === '飞霄'
    study({
      ...base,
      key: 'ash-support-' + mode,
      title: mode + '队 · 整套定位',
      team: fei ? ['1220', ash, '1309', '1414'] : ashTeam,
      source: fei ? 'https://allthings.how/honkai-star-rail-ashveil-build-teams/' : ashUrl,
      elements: fei ? ['风', '虚数'] : base.elements,
      labels: ['追击次数辅助', '高速副输出'],
      note: '整套切换遗器，保留同一光锥。用追击、攻击段数及队友大招判断收益，不能将整套差值归因于速度。',
      members: [support, high],
    })
  }
  for (const g of ['中', '高'] as const) {
    const a = roster(il, g),
      mains = [...a.relicFit!.mains] as RelicPlan['mains']
    mains[3] = 'atkPct'
    const b = roster(il, g, 'supply')
    assert.deepEqual(b.relicFit!.mains, mains)
    for (const charge of [false, true]) {
      const team = charge ? [il, '1306', '1202', '1217'] : [il, '1306', '1106', '1203']
      study({
        key: 'il-' + g + Number(charge),
        team,
        members: [a, b],
        title: (charge ? '停云与藿藿供能' : '无直接外充') + ' · ' + g + '档',
        labels: ['充能绳', '攻击绳'],
        note: '同评分、同预算重新选绳，观察终结技和三阶普攻。无外充队用佩拉和罗刹作对照。未计入奇缘星魂。',
        source: 'https://hsr-build.com/best-teams/dan-heng-imbibitor-lunae',
        elements: ['虚数'],
        scenes: ['单体', '三目标'],
        cycles: 4,
      })
    }
  }
  for (const carry of [false, true]) {
    const a = roster(welt, '高'),
      b = changeEquipment(roster(welt, '高', 'damage'), { cone: a.cone, rank: a.rank })
    study({
      key: 'welt-' + Number(carry),
      team: carry ? [welt, '1313', '1309', '1414'] : ['1308', '1218', welt, '1304'],
      members: [a, b],
      title: carry ? '主输出队 · 整套定位' : '黄泉队 · 整套定位',
      labels: ['高速失重辅助', '命中转攻击直伤'],
      note: '同用辅助路线高配光锥以控制变量。看队友攻击前主目标已有失重的比例，兼看瓦尔特个人和全队伤害。',
      source: 'https://www.icy-veins.com/honkai-star-rail/welt-best-teams',
      elements: ['虚数', '雷'],
      scenes: ['单体', '三目标'],
    })
  }
  for (const [key, title, labels] of [
    ['swan', '抢在卡芙卡前行动', ['151 速', '125 速']],
    ['saber', '星期日拉条 · 同攻击', ['101 / 160 速', '135 / 134 速']],
    ['saber-shoes', '配速与攻击鞋一起换', ['101 / 160 速 · 3200 攻', '135 / 134 速 · 2700 攻']],
  ] as const) {
    const { config, baseline } = querySchema.parse(
      JSON.parse(readFileSync(new URL('../examples/role-' + key + '.json', import.meta.url), 'utf8')),
    )
    const swan = key === 'swan',
      subject = swan ? 1 : 0,
      id = config.team[subject].id
    const row = {
      config,
      baseline: baseline!,
      team: config.team.map((m) => character(m.id).name),
      subject,
      key,
      id,
      title,
      fixed: true,
      note: swan
        ? '手填面板只改变黑天鹅速度，固定卡芙卡 145 速。无受击回能。'
        : '手填面板，比较 Saber 和星期日的两种配速。先对比同攻击，再单独看攻击提升。无受击回能。',
      stage: swan ? '三个精英 · 132 / 145 / 158 速' : '风弱单体 · 145 速',
      source: planFor(id).source,
    }
    out.rows.push({ ...row, ...measure(row, [...labels]) })
    if (key === 'saber-shoes') {
      const same = {
        ...row,
        key: 'saber-atk',
        title: '同配速增加攻击',
        baseline: out.rows.at(-2)!.config,
      }
      out.rows.push({ ...same, ...measure(same, ['3200 攻', '2700 攻']) })
    }
  }
  // 原 250 行动值实验保留，另用相同面板走满第三轮，单独统计其中前 300 行动值。
  const shortCases = out.rows.filter((r) => r.config.cycles === 2)
  for (const r of shortCases) {
    const full = {
      ...r,
      key: r.key + '-300',
      config: { ...r.config, cycles: 3 },
      baseline: { ...r.baseline, cycles: 3 },
      title: r.title + ' · 300 行动值',
    }
    r.title += ' · 250 行动值'
    out.rows.splice(out.rows.indexOf(r), 0, { ...full, ...measure(full, [r.a.label, r.b.label]) })
  }
  const coneName = (id: string) => cones.find((x) => x.id === id)!.name
  for (const [id, original] of [
    ['1204', '23010'],
    ['1213', '23015'],
    ['1212', '23014'],
    ['1112', '23016'],
    ['1302', '23018'],
    ['1015', '23046'],
  ]) {
    for (const g of ['高', '极高'] as const) {
      const a = roster(id, g),
        b = changeEquipment(a, { cone: original, rank: a.rank })
      const context: Record<string, [string[], string, Record<string, string>, Record<string, Grade>]> =
        {
          '1204': [[id, '1313', '1309', '1217'], sources.yuan, { '1313': 'tuned' }, { '1313': '高' }],
          '1213': [[id, '1306', '1202', '1217'], sources.luna, {}, {}],
          '1212': [
            [id, '1313', '1403', '1409'],
            sources.jingliu,
            { '1313': 'tuned' },
            { '1313': '高', '1403': '高' },
          ],
          '1112': [['1220', id, '1309', '1304'], sources.fei, {}, {}],
          '1302': [
            [id, '1313', '1202', '1217'],
            sources.argenti,
            { '1313': 'tuned' },
            { '1313': '高' },
          ],
          '1015': [[id, '1508', '1306', '1208'], sources.archer, { '1508': 'battery' }, {}],
        }
      const [team, teamSource, roles, supportGrades] = context[id]
      study({
        key: 'cone-' + id + g,
        team,
        teamSource,
        roles,
        supportGrades,
        members: [a, b],
        labels: [coneName(a.cone), coneName(original)],
        title: '光锥 · 同为叠影 ' + a.rank,
        note: '只更换光锥，保留同一份遗器。不同光锥各自重新优化遗器后，结论可能改变。',
        source: conesFor(id).source,
        elements: (id === '1112' ? ['风', '火'] : [character(id).element]) as Study['elements'],
        scenes: ['单体', '三目标'],
        cycles: 4,
      })
    }
  }
}

// 给旧实验划分边界，重复场景按统一判据标记。保留稳定 key，旧版原始输入另存审计资料。
function annotate() {
  for (const row of out.rows) {
    const k = row.key
    const diagnostic = /^(saber|swan|silver-|ash-score)/.test(k)
    row.group = diagnostic
      ? '机制隔离'
      : k.startsWith('cone')
        ? '光锥复核'
        : k.endsWith('1034')
          ? '实关对照'
          : '配装取舍'
    row.axis = k.startsWith('cone')
      ? '单换光锥'
      : /^(silver|rush|ash-score)/.test(k)
        ? '同预算评分'
        : /^(il|ash-shoes)/.test(k)
          ? '单换主属性'
          : k.startsWith('saber-shoes')
            ? '配速与攻击力'
            : k.startsWith('saber-atk')
              ? '单改攻击力'
              : diagnostic
                ? '手填配速'
                : '整套定位'
    if (k.startsWith('ash-') && !k.includes('飞霄'))
      row.note += ' 黄泉未开启奇缘星魂，不能用这组结果推断其追加攻击联动。'
    if (k.startsWith('cone-')) row.note += ' 已按各角色常用队伍重建辅助位，队友资料另列。'
    if (k.startsWith('swan')) row.teamSource = sources.dot
    if (k.startsWith('ash-support-飞霄')) row.teamSource = sources.ash
    if (/^(saber|swan)/.test(k)) row.note += ' 手填属性用于隔离机制，未计算同预算的词条机会成本。'
    if (/^(silver|rush|ash-score)/.test(k)) row.note += ' 评分是系统选件偏好，非玩家可直接指定的实物。'
  }
}
function extend() {
  const decisions = preselected()
  // 只比较有决策意义的组合。A、B 是备选与基准的序号。同一选择在另一环境复用同一配置。
  const jobs: [string, number, number, string[], string?][] = [
    ['fei', 1, 0, ['avg-moc', 'hall-1034-upper', 'avg-as']],
    ['fei', 2, 0, ['avg-moc', 'as-3001-4-1']],
    ['fei', 3, 2, ['avg-as', 'avg-pf']],
    ['break', 1, 0, ['avg-as', 'as-3001-4-2', 'hall-1034-upper']],
    ['break', 2, 0, ['avg-moc', 'as-3022-4-2']],
    ['lingsha', 1, 0, ['avg-as', 'avg-pf']],
    ['fugue', 1, 0, ['avg-as', 'as-3001-4-2']],
    ['kafka', 1, 0, ['avg-pf', 'avg-moc', 'pf-2028-4-upper']],
    ['herta', 1, 0, ['avg-pf', 'pf-2028-4-lower', 'avg-as']],
    ['herta', 2, 0, ['pf-2001-4-upper', 'avg-pf']],
    ['anaxa', 1, 0, ['avg-as', 'avg-pf']],
    ['tribbie', 1, 0, ['avg-moc', 'pf-2028-4-lower']],
    ['cast', 1, 0, ['avg-moc', 'avg-king']],
    ['cast', 2, 0, ['avg-pf', 'as-3022-4-2']],
    ['hyacine', 1, 0, ['avg-pf', 'avg-as']],
    ['elation', 1, 0, ['avg-king', 'king-48-normal', 'king-48-plight'], 'chortle'],
    ['elation', 2, 0, ['avg-king', 'king-48-normal'], 'chortle'],
    ['silver-clock', 1, 0, ['avg-king', 'king-48-normal', 'king-48-plight'], 'chortle'],
    ['ash-fei', 1, 0, ['avg-as', 'avg-pf']],
    ['welt', 1, 0, ['avg-moc', 'avg-pf']],
    ['luna', 1, 0, ['avg-moc', 'king-48-normal'], 'cleanup'],
    ['argenti', 1, 0, ['avg-pf', 'pf-2001-4-upper', 'pf-2028-4-upper']],
    ['sunday', 1, 0, ['avg-moc', 'as-3001-4-1']],
    ['rin', 1, 0, ['avg-as', 'king-48-normal'], 'navigator'],
    ['ex-acheron', 1, 0, ['avg-moc', 'pf-2028-4-upper', 'king-48-normal'], 'navigator'],
    ['ex-luna', 1, 0, ['avg-moc', 'pf-2028-4-lower', 'king-48-normal'], 'cleanup'],
    ['ex-yuan', 1, 0, ['avg-moc', 'as-3001-4-2', 'king-48-normal']],
    ['ex-eagle', 1, 0, ['avg-moc', 'pf-2028-4-upper', 'as-3022-4-3']],
    ['ex-ash', 1, 0, ['avg-moc', 'hall-1034-upper', 'pf-2028-4-upper']],
    ['ex-rope', 1, 0, ['avg-moc', 'pf-2028-4-lower', 'as-3001-4-2']],
    ['ex-sunday', 1, 0, ['avg-moc', 'pf-2028-4-upper', 'as-3001-4-2']],
  ]
  for (const [key, ix, ib, scenes, choice] of jobs) {
    const d = decisions.find((v) => v.key === key)!,
      subject = d.slot
    const a = d.options[ix],
      b = d.options[ib]
    for (const stageId of scenes) {
      const stage = getStage(stageId)!
      const make = (option: typeof a) =>
        stageSetup(
          asConfig({ ...demoBase(), samples }, option),
          stageId,
          stage.mode === 'king' && !stage.neutral ? choice : undefined,
        )
      const config = make(a),
        baseline = make(b)
      const roster = (c: Config) => c.team.map((m) => character(m.id).name)
      const group = key.startsWith('ex-') ? '奇缘星魂' : stage.neutral ? '通用假想敌' : '实关对照'
      const row = {
        key: d.key + '-' + ix + ib + '-' + stageId,
        axis: d.axis,
        group,
        stageId,
        decision: d.key,
        team: roster(config),
        referenceTeam: roster(baseline),
        subject,
        id: d.axis === '更换一名队友' ? config.team[0].id : config.team[subject].id,
        config,
        baseline,
        fixed: false,
        stage: stage.name,
        title: d.axis === '更换一名队友' ? a.label + ' 与 ' + b.label : d.name,
        source: d.source,
        note: d.why + ' 各自按高档成品计算。',
      }
      if (!stage.neutral) row.note += ' ' + stage.caveat
      const result = measure(row, [a.label, b.label])
      console.error(row.key, result.a.score, result.b.score)
      out.rows.push({ ...row, ...result })
    }
  }
  const buffCases: [string, string, string, string][] = [
    ['silver-clock', 'king-48-normal', 'chortle', 'cleanup'],
    ['silver-clock', 'king-48-plight', 'chortle', 'cleanup'],
    ['luna', 'king-48-normal', 'cleanup', 'navigator'],
    ['herta', 'king-48-normal', 'navigator', 'cleanup'],
    ['elation', 'pf-2028-4-upper', 'delirium', 'euphoria'],
    ['herta', 'pf-2028-4-lower', 'delirium', 'euphoria'],
    ['cast', 'pf-2028-4-third', 'riddle', 'euphoria'],
    ['kafka', 'pf-2002-4-lower', 'defamation', 'rumor'],
    ['argenti', 'pf-2001-4-upper', 'eruption', 'rupture'],
    ['elation', 'as-3022-4-1', '3111096', 'none'],
    ['cast', 'as-3022-4-2', '3111065', 'none'],
    ['elation', 'as-3022-4-3', '3111089', '3111092'],
    ['fei', 'as-3022-4-3', '3111093', '3111092'],
    ['silver-clock', 'as-3022-4-1', '3111095', '3111094'],
    ['break', 'as-3022-4-2', '3111067', '3111066'],
    ['kafka', 'as-3001-4-1', '3111011', '3111010'],
    ['fei', 'as-3001-4-2', '3111012', '3111009'],
    ['break', 'as-3001-4-1', '3111008', '3111010'],
    ['sunday', 'as-3001-4-2', '3111012', '3111009'],
    ['cast', 'pf-2028-4-lower', 'riddle', 'delirium'],
    ['kafka', 'pf-2002-4-upper', 'vilification', 'defamation'],
  ]
  for (const [key, stageId, left, right] of buffCases) {
    const d = decisions.find((v) => v.key === key)!,
      stage = getStage(stageId)!
    const initial = asConfig({ ...demoBase(), samples }, d.options[0])
    const config = stageSetup(initial, stageId, left),
      baseline = stageSetup(initial, stageId, right)
    const a = stage.choices!.find((x) => x.key === left)!,
      b = stage.choices!.find((x) => x.key === right)!
    const row = {
      key: 'field-' + key + '-' + stageId,
      id: config.team[0].id,
      axis: '关卡增益',
      group: '增益选择',
      stageId,
      team: config.team.map((m) => character(m.id).name),
      subject: 0,
      config,
      baseline,
      fixed: false,
      stage: stage.name,
      title: a.name + ' 与 ' + b.name,
      source: stage.source,
      teamSource: d.source,
      note:
        '两侧固定装备和站位。' +
        a.name +
        ' · ' +
        a.note +
        ' 对照 ' +
        b.name +
        ' · ' +
        (b.note ?? '无额外增益') +
        '。' +
        stage.caveat,
    }
    out.rows.push({ ...row, ...measure(row, [a.name, b.name]) })
    console.error(row.key)
  }
}
const check = process.argv.includes('--check')
const neutralOnly = process.argv.includes('--neutral-only')
if (check || neutralOnly) {
  const input: Evidence = JSON.parse(readFileSync(path, 'utf8'))
  if (check) assert.equal(input.version, version)
  let measured = 0
  for (const r of input.rows) {
    const stage = getStage(r.stageId)
    if (r.stageId) assert.ok(stage, r.key)
    if (neutralOnly && !stage?.neutral) continue
    if (stage?.neutral) {
      // 只针对假想敌改版。按原有队员、站位和种子更新双方关卡，保留原始比较项。
      for (const side of ['config', 'baseline'] as const) {
        const c = r[side]
        assert.equal(c.encounter?.challenge, stage.id, r.key)
        assert.equal(c.samples, samples, r.key)
        if (check) assert.ok(matchesStage(stage, c.enemyLevel, c.cycles, c.encounter?.waves), r.key)
        else r[side] = stageSetup(c, stage.id)
      }
      if (!check) r.stage = stage.name
    }
    const m = measure(r, [r.a.label, r.b.label])
    if (check) assert.deepEqual({ ...r, ...m }, r, r.key)
    else Object.assign(r, m)
    measured++
  }
  assert.ok(measured > 0, '没有匹配的配装对照')
  if (check) console.log('固定快照按逐场种子复算通过', measured)
  else {
    input.version = version
    writeFileSync(path, JSON.stringify(input) + '\n')
    console.log('更新通用假想敌对照', measured, '条，保留', input.rows.length - measured, '条')
  }
} else {
  studies()
  annotate()
  extend()
  assert.equal(new Set(out.rows.map((r) => r.key)).size, out.rows.length)
  writeFileSync(path, JSON.stringify(out) + '\n')
  console.log('生成配装对照', out.rows.length)
}
