import { alignStars, buildGrade } from './gradeStars'
import { exRanks } from './exRank'
import { getStage } from './stages'
import {
  character,
  cones,
  configSchema,
  defaultConfig,
  defaultEncounter,
  identity,
  resolve,
  type Config,
  type Member,
} from './model'
import { newMember, changeRole, changeEquipment } from './relics'
import { baseRoles, rolePlans } from './relicPlans'
import { conesFor } from './conePlans'
import { coneConflicts, midConeChoices } from './coneAllocation'
import { duplicateCones, shardCones } from './coneTypes'
import { pointLimit } from './capacity'
import type { Grade } from './relicTypes'

// 每组只列出有组队或技能依据的取舍。固定队按站位给出，替换位的整包成本与单换一件的成本分开。
export type Option = { choice?: string; label: string; team: Member[]; detail: string }
export type Decision = {
  key: string
  name: string
  why: string
  source: string
  axis: string
  slot: number
  options: Option[]
}
type Build = string
function make(build: Build) {
  const [id, key, grade] = build.split('/')
  return newMember(id, (grade || '高') as Grade, key || 'main', 0)
}
const coneLabel = (k: string) => cones.find((c) => c.id === k)!.name
function name(m: Member) {
  return character(m.id).name
}
function change(team: Member[], i: number, m: Member) {
  return team.map((v, j) => (j === i ? m : v))
}
function lineup(
  key: string,
  title: string,
  axis: string,
  why: string,
  source: string,
  team: Build[],
  slot: number,
  builds: Build[],
): Decision {
  const base = team.map(make)
  return {
    key,
    name: title,
    why,
    source,
    axis,
    slot,
    options: [team[slot], ...builds].map((b) => {
      const replacement = make(b)
      return {
        label: name(replacement),
        team: change(base, slot, replacement),
        detail: name(replacement) + ' · ' + coneLabel(replacement.cone) + ' 叠' + replacement.rank,
      }
    }),
  }
}
function strategies(
  key: string,
  title: string,
  why: string,
  source: string,
  team: Build[],
  slot: number,
): Decision {
  const base = team.map(make),
    m = base[slot]
  return {
    key,
    name: title,
    why,
    source,
    slot,
    axis: '同光锥换遗器',
    // 固定证据保留原候选与历史样本；个人队伍的遗器对比使用下方完整方案表。
    options: baseRoles[m.id].map((p) => {
      const alt = changeRole({ ...m, conePinned: true }, p.key)
      const label =
        key === 'argenti'
          ? p.key === 'main'
            ? '高速攻击绳'
            : '怪盗充能绳'
          : key === 'anaxa' && p.key === 'main'
            ? '双智识队 · 个人输出配装'
            : key === 'fugue' && p.key === 'regen'
              ? '充能绳加快终结技'
              : key === 'sunday' && p.key === 'tuned'
                ? '低于景元的速度轴'
                : p.title
      return { label, team: change(base, slot, { ...alt, conePinned: undefined }), detail: p.note }
    }),
  }
}
export const sources = {
  fire: 'https://www.miyoushe.com/sr/article/71524308',
  dot: 'https://news.17173.com/content/02112026/164955969.shtml',
  herta: 'https://www.gamersky.com/handbook/202504/1920754_8.shtml',
  fei: 'https://www.gamersky.com/handbook/202501/1871637.shtml',
  ash: 'https://www.taptap.cn/moment/781935394651374221',
  archer: 'https://www.hoyolab.com/article/45957730',
  remembrance: 'https://www.taptap.cn/moment/732567343867101825',
  silver: 'https://mobalytics.gg/honkai-star-rail/characters/silver-wolf-lv-999-build-guide',
  wel: 'https://www.icy-veins.com/honkai-star-rail/welt-best-teams',
  jingliu: 'https://news.17173.com/content/07242025/125403498.shtml',
  yuan: 'https://wiki.biligame.com/sr/景元/攻略',
  argenti: 'https://sr.appfeng.com/character/1302',
  luna: 'https://hsr-build.com/best-teams/dan-heng-imbibitor-lunae',
  acheron: 'https://www.taptap.cn/moment/869481077134066931',
}
export function preselected(): Decision[] {
  const swap = '更换一名队友'
  const fire = ['1310', '1321', '1225', '1222']
  const fei = ['1220', '1112', '1309', '1304']
  const dot = ['1005', '1307', '1410', '1217']
  const memo = ['1407', '1413', '1415', '1409']
  const herta = ['1401', '1405/support', '1403', '1409']
  const sw = ['1506', '1502', '1511', '1503']
  const sides = [
    lineup(
      'fei',
      '飞霄 · 追击副手',
      swap,
      '控制飞霄、知更鸟与砂金，比较易伤、回合外攻击和积攒飞黄的效率。巡猎三月七与貊泽按零魂，实际满魂表现需另测。',
      sources.fei,
      fei,
      1,
      ['1504', '1224', '1223'],
    ),
    lineup(
      'break',
      '流萤 · 第三位击破支援',
      swap,
      '大丽花与灵砂固定，比较忘归人虚韧、同谐开拓者伴舞与阮·梅击破效率。观察首次击破时间与前 300 行动值内的伤害。',
      sources.fire,
      fire,
      2,
      ['8005', '1303'],
    ),
    strategies(
      'lingsha',
      '灵砂 · 高速治疗或超击破',
      '比较浮元的频率与自身击破输出，同时核对全员存活。',
      sources.fire,
      fire,
      3,
    ),
    strategies(
      'fugue',
      '忘归人 · 击破与充能',
      '零魂比较击破绳与充能绳。观察终结技、首破时点及队伍伤害。',
      sources.fire,
      fire,
      2,
    ),
    strategies(
      'kafka',
      '卡芙卡 · 引爆或个人触电',
      '同一套持续伤害队，保留相同光锥。观察先后手、持续伤害和攻击频率。',
      sources.dot,
      dot,
      0,
    ),
    lineup(
      'herta',
      '大黑塔 · 第二智识',
      swap,
      '那刻夏提供植弱、减抗与多次战技，翡翠依靠多目标积攒追击，小黑塔依靠半血收割。比较不同目标数。',
      sources.herta,
      herta,
      1,
      ['1314', '1013'],
    ),
    strategies(
      'anaxa',
      '那刻夏 · 双智识中的职责',
      '同一位大黑塔主攻，比较那刻夏自身伤害与更高频的弱点支援。',
      sources.herta,
      herta,
      1,
    ),
    strategies(
      'tribbie',
      '缇宝 · 低速与翔鹰',
      '同一支双智识队，低速量子追击和高速全队拉条对战技点与终结技有不同影响。',
      sources.herta,
      herta,
      2,
    ),
    lineup(
      'cast',
      '遐蝶 · 记忆队支援',
      swap,
      '遐蝶、长夜月、风堇固定。比较昔涟的黄金裔增益、记忆开拓者声援与缇宝的群体增益。',
      sources.remembrance,
      memo,
      2,
      ['8007', '1403'],
    ),
    strategies(
      'hyacine',
      '长夜月 · 同队两种配速',
      '固定遐蝶、昔涟和风堇，比较忆灵支援与压速追击的整套差异。',
      sources.remembrance,
      memo,
      1,
    ),
    lineup(
      'elation',
      '银狼 LV.999 · 欢愉队友',
      swap,
      '银狼与真珠固定，保留阿哈，比较爻光的额外时刻、火花的笑点与欢愉开拓者的单体强化。',
      sources.silver,
      sw,
      1,
      ['1501/fast', '8009'],
    ),
    strategies(
      'silver-clock',
      '银狼 LV.999 · 抢行动',
      '比较同档评分 10/6/6 与 10/4/3 的实际成品。速度是否多换到整次行动取决于窗口。',
      sources.silver,
      sw,
      0,
    ),
    strategies(
      'ash-fei',
      '不死途 · 飞霄队副输出与次数',
      '同一张光锥对比两套完整遗器。频率与出伤需要同时判断。',
      sources.ash,
      ['1220', '1504', '1309', '1414'],
      1,
    ),
    strategies(
      'welt',
      '瓦尔特 · 黄泉队失重与直伤',
      '黄泉、椒丘、砂金固定，用同一张辅助光锥比较两套遗器。关闭奇缘星魂。',
      sources.wel,
      ['1308', '1218', '1004', '1304'],
      2,
    ),
    strategies(
      'luna',
      '饮月 · 外充队绳子',
      '固定花火、停云、藿藿。换主属性会重算整套同预算副词条。关闭奇缘星魂。',
      sources.luna,
      ['1213', '1306', '1202', '1217'],
      0,
    ),
    strategies(
      'argenti',
      '银枝 · 对群回能与短大',
      '保留同一支供能队和光锥。自动策略不因遗器标题强制改招，检查实际终结技次数。',
      sources.argenti,
      ['1302', '1313/tuned', '1202//中', '1217'],
      0,
    ),
    strategies(
      'sunday',
      '景元 · 星期日后手与先手',
      '同一位景元及其神君，比较星期日慢于景元与高速先手。检查战技点竞争与拉条。关闭奇缘星魂。',
      sources.yuan,
      ['1204', '1313/tuned', '1309', '1217'],
      1,
    ),
    strategies(
      'rin',
      'Archer · 远坂凛的供点取舍',
      '保留花火与符玄，比较凛的宝石输出和供点路线。',
      sources.archer,
      ['1015', '1508/battery', '1306', '1208'],
      1,
    ),
  ]
  const rain = ['1308', '1507/support', '1504', '1409']
  const master = ['1204', '1313/tuned', '1309', '1217']
  const dragon = ['1213', '1306', '1202', '1217']
  const awaken = (key: string, builds: string[]): Decision => {
    const base = builds.map(make),
      m = base[0],
      info = exRanks[m.id]
    return {
      key,
      name: name(m) + ' · 奇缘开关',
      source: info.source,
      why: '只改变奇缘星魂，保留星魂等级、同一套装备、站位和其他三人。' + info.effect,
      axis: '奇缘开关',
      slot: 0,
      options: [
        { team: base, label: '奇缘关闭', detail: '同星魂、同装备的原效果' },
        { team: change(base, 0, { ...m, exRank: true }), label: '启用奇缘', detail: info.title },
      ],
    }
  }
  const enabled = (d: Decision): Decision => ({
    ...d,
    why: '两侧均启用' + name(d.options[0].team[0]) + '的奇缘。' + d.why,
    options: d.options.map((o) => ({ ...o, team: change(o.team, 0, { ...o.team[0], exRank: true }) })),
  })
  return [
    ...sides,
    awaken('ex-acheron', rain),
    awaken('ex-luna', dragon),
    awaken('ex-yuan', master),
    enabled(
      strategies(
        'ex-eagle',
        '奇缘黄泉 · 翔鹰与死水',
        '同锥同预算换整套遗器，比较黄泉本人出手与奇缘次数。',
        sources.acheron,
        rain,
        0,
      ),
    ),
    enabled(
      strategies(
        'ex-ash',
        '奇缘黄泉 · 不死途的职责',
        '比较不死途纯辅助与副输出，追击次数不能直接代替黄泉的触发次数。',
        sources.acheron,
        rain,
        2,
      ),
    ),
    enabled(
      strategies(
        'ex-rope',
        '奇缘饮月 · 攻击绳与充能绳',
        '花火、停云、藿藿固定。比较逆鳞循环和三阶普攻次数。',
        sources.luna,
        dragon,
        0,
      ),
    ),
    enabled(
      strategies(
        'ex-sunday',
        '奇缘景元 · 星期日配速',
        '比较星期日慢于景元和先手两种配速，检查提前召出神君与积满 30 段的取舍。',
        sources.yuan,
        master,
        1,
      ),
    ),
  ]
}
// 只调整当前队伍的一位，所有其他成员与星魂、开战能量保持不变。
// 不跨命途替换，不用额外的隐形预算，不移除已固定的光锥。
// 旧版固定实验保留明确的零魂输入。玩家新建的求解与分队候选按实际装备档位载入。
export function gradedPresets(): Decision[] {
  return preselected().map((d) => ({
    ...d,
    why: d.why
      .replace('巡猎三月七与貊泽按零魂，实际满魂表现需另测。', '巡猎三月七与貊泽均按六魂。')
      .replace('零魂比较击破绳与充能绳。', '比较击破绳与充能绳。'),
    options: d.options.map((o) => ({
      ...o,
      team: o.team.map((m) => {
        const g = buildGrade(m)
        return g ? alignStars(m, g) : m
      }),
    })),
  }))
}
export function currentOptions(
  c: Config,
  slot: number,
  kind: 'relic' | 'cone' | 'spend' | 'position' | 'exRank',
): Decision {
  const m = c.team[slot],
    opts: Option[] = [{ team: c.team, label: '原方案', detail: '当前输入的全部属性' }]
  const conflicts = coneConflicts(c.team)
  if (conflicts.length) throw Error(conflicts.join('。') + '。请先调整队伍。')
  const p = conesFor(m.id, m.relicRole)
  const names = {
    exRank: '奇缘星魂',
    relic: '定位与遗器',
    cone: '仅换光锥',
    spend: '一魂与高配光锥',
    position: '相邻站位',
  }
  const add = (x: Member, label: string, detail: string) =>
    opts.push({ team: change(c.team, slot, x), label, detail })
  if (kind === 'exRank') {
    const extra = exRanks[m.id]
    if (!extra) throw Error('请选择黄泉、丹恒·饮月或景元。')
    opts[0].label = m.exRank ? '奇缘已启用' : '奇缘未启用'
    add({ ...m, exRank: m.exRank ? undefined : true }, m.exRank ? '关闭奇缘' : '启用奇缘', extra.effect)
  } else if (kind === 'position')
    for (const j of [slot - 1, slot + 1]) {
      if (!c.team[j]) continue
      const next = [...c.team]
      next[j] = m
      next[slot] = c.team[j]
      opts.push({
        team: next,
        label: '与' + name(next[slot]) + '互换',
        detail: '针对扩散受击、邻位充能和保护次序。只交换相邻站位。',
      })
    }
  else if (m.mode !== 'gear')
    throw Error('手填面板未启用装备效果。可以比较站位，或先在编辑器改为由装备计算。')
  else if (kind === 'relic') {
    if (!m.relicFit || m.relicFit.grade === '自定义')
      throw Error('请先设置一个标准遗器档位，保证各路线投入相同。')
    for (const r of rolePlans[m.id]) {
      const x = changeRole({ ...m, conePinned: true }, r.key)
      add({ ...x, conePinned: m.conePinned }, r.title, r.note)
    }
  } else {
    if (m.conePinned) throw Error('光锥已固定。要比较光锥，请先在队员编辑器解除固定。')
    if (kind === 'cone') {
      for (const cone of new Set([p.low, ...midConeChoices(m), p.high])) {
        const rank = cone === p.high || shardCones.has(cone) ? 1 : 5
        add(changeEquipment(m, { cone, rank }), coneLabel(cone) + ' 叠' + rank, p.note)
      }
    } else {
      if ((m.eidolon ?? 0) !== 0 || m.cone === p.high || buildGrade(m) === '作弊')
        throw Error('一魂与高配光锥需要零魂、未装备高配光锥的常规配置。')
      add(changeEquipment(m, { eidolon: 1 }), '一魂 · 保留光锥', '只增加一个星魂。')
      add(
        changeEquipment(m, { cone: p.high, rank: 1 }),
        '零魂 · ' + coneLabel(p.high),
        '只换高配光锥叠影 1。',
      )
    }
  }
  const seen = new Set<string>()
  const options = opts.filter((o) => {
    if (duplicateCones(o.team).length) return false
    const key = JSON.stringify(
      o.team.map(resolve).map(({ relicFit, conePinned, relicRole, ...x }) => x),
    )
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (options.length < 2) throw Error('与当前装备没有可比较的差异。可改选另一位队员或另一种取舍。')
  return {
    key: 'user',
    name: name(m) + ' · ' + names[kind],
    source: kind === 'exRank' ? exRanks[m.id].source : p.source,
    slot,
    axis: names[kind],
    why: '保留其他队员的装备，排除与其冲突的单份光锥。',
    options,
  }
}
export function asConfig(c: Config, option: Option): Config {
  const team = option.team
  const conflicts = coneConflicts(team)
  if (conflicts.length) throw Error(conflicts.join('。') + '。请先调整光锥。')
  const sp = Math.min(c.sp, pointLimit(team))
  const encounter = c.encounter
    ? {
        ...c.encounter,
        initiator: team.some((m) => m.id === c.encounter?.initiator)
          ? c.encounter.initiator
          : undefined,
        techniques: c.encounter.techniques?.filter((id) => team.some((m) => m.id === id)),
      }
    : undefined
  return configSchema.parse({ ...c, team, sp, encounter })
}
export function effectOptions(input: Config, stageId: string, choice?: string): Decision {
  const stage = getStage(stageId === 'current' ? input.encounter?.challenge : stageId)
  if (!stage?.choices || stage.choices.length < 2) throw Error('请选择已录入多种增益的赛期关卡。')
  const team = input.team
  const options = stage.choices.map((s) => ({
    choice: s.key,
    label: s.name,
    detail: s.note ?? '不额外施加增益。',
    team,
  }))
  const selected = choice ?? (stageId === 'current' ? input.encounter?.challengeChoice : undefined)
  if (selected) options.sort((a, b) => Number(b.choice === selected) - Number(a.choice === selected))
  return {
    key: 'effects',
    axis: '关卡增益',
    slot: 0,
    name: stage.name,
    source: stage.source,
    options,
    why: '固定当前队伍、敌人和战斗时限。当前选项为基准，逐一比较本节点已实现的增益。',
  }
}
export function demoBase(): Config {
  return {
    ...defaultConfig(),
    strategy: 'auto',
    samples: 12,
    seed: 2026,
    cycles: 3,
    encounter: defaultEncounter(),
  }
}
