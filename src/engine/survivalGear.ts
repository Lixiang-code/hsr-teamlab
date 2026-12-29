import { mainEdits, numericEdits } from './editKeys'
import { configSchema, memberSchema, resolve, type Config, type Member, type Unit } from './model'
import { createRelicSession } from './relicFarm'
import { planFor } from './relicPlans'
import { budgetOf, relicKit, type Mains } from './relics'
import {
  mainKeyList,
  mainStats,
  maxRoll,
  resinCosts,
  subKeys,
  tableScale,
  type Packed,
} from './relicTypes'

export type SurvivalFit = {
  config: Config
  token: string
  pieces: number
  gain: number
  attackLoss: number
}

const slots = [1, 2, 3] as const
const names = ['鞋', '球', '绳']
const custom = new Set<string>([...mainEdits, ...numericEdits, 'budget', 'panel'])
function editable(m?: Member) {
  if (m?.manualFields?.some((k) => custom.has(k))) return
  const f = m?.relicFit
  return m?.mode === 'gear' && f && f.grade !== '自定义' && !f.manualMains && !f.packed ? f : undefined
}
function available(mains: Mains) {
  return slots.filter((i) => mains[i] === 'atkPct' || (i === 2 && mains[i] === 'bonus'))
}

// 只取可让出的主词条。乐观试跑的缓冲量不写入真实配置，也不假设防御能减免所有伤害。
export function maxSurvivalHP(c: Config, index: number, n = 2) {
  const m = c.team[index]
  const f = editable(m)
  if (!f || !Number.isSafeInteger(n) || n < 1) return 0
  const count = Math.min(2, n, available(f.mains).length)
  return count ? (resolve(m).baseHp * mainStats.hpPct * count) / 100 : 0
}

type Snapshot = {
  v: 1
  id: string
  grade: string
  role: string
  from: string
  code: string
  packed?: Packed
}
function decode(token: string): Snapshot {
  if (typeof token !== 'string' || token.length > 2048) throw Error('生存配装记录过长')
  const data = JSON.parse(token) as Snapshot
  if (
    data?.v !== 1 ||
    typeof data.code !== 'string' ||
    !/^[hd-]{3}$/.test(data.code) ||
    !data.code.includes('-') ||
    data.code === '---'
  )
    throw Error('生存配装部位无效')
  return data
}
export function survivalLabel(token: string) {
  const { code } = decode(token)
  return slots
    .flatMap((i) =>
      code[i - 1] === '-' ? [] : [(code[i - 1] === 'h' ? '生命' : '防御') + names[i - 1]],
    )
    .join(' / ')
}
function replacement(from: Mains, code: string): Mains {
  const mains: Mains = [...from]
  for (const i of slots) {
    const ch = code[i - 1]
    if (ch === '-') continue
    if (!available(from).includes(i)) throw Error('不能替换该主属性')
    mains[i] = ch === 'h' ? 'hpPct' : 'defPct'
  }
  return mains
}

// 快照只保存概率求解器的副属性期望和预算花费。客户端检查合法部位、主副互斥、
// 词条物理上限与整套资源总数后，按本地人物、遗器和光锥重新组装面板。
function unpack(m: Member, data: Snapshot) {
  const fit = editable(m)
  if (
    !fit ||
    data.id !== m.id ||
    data.role !== (m.relicRole ?? 'main') ||
    fit.grade !== data.grade ||
    fit.mains.join('/') !== data.from
  )
    throw Error('生存配装与当前角色、档位或主属性不匹配')
  const mains = replacement(fit.mains, data.code)
  const budget = budgetOf(fit.grade)
  if (!!budget !== !!data.packed) throw Error('缺少生存配装期望或预算不匹配')
  const packed = memberSchema.parse({
    ...m,
    relicFit: { grade: fit.grade, mains, packed: data.packed },
  }).relicFit!.packed
  if (budget && packed) {
    let resin = 0,
      dice = 0,
      keys = 0
    for (const [j, k] of mainKeyList(mains).entries()) {
      let count = 0
      for (const [i, sub] of subKeys.entries()) {
        const value = packed.values[j * subKeys.length + i] / tableScale
        const rolls = value / maxRoll(sub)
        if ((sub === k && value !== 0) || rolls > 6.000001) throw Error('生存配装副属性不合法')
        count += rolls
      }
      if (count < 6 || count > 9.000001) throw Error('生存配装副属性次数异常')
      const spend = packed.spend[j]
      if (spend.keys > spend.dice || (j < 2 && spend.crafts.some(Boolean)))
        throw Error('生存配装定向花费异常')
      resin += spend.crafts.reduce((n, x, i) => n + x * resinCosts[i], 0)
      dice += spend.dice
      keys += spend.keys
    }
    if (resin !== budget.resin || dice !== budget.dice || keys !== budget.keys)
      throw Error('生存配装预算异常')
  }
  return relicKit(m, fit.grade, mains, undefined, packed).member
}
export function restoreSurvivalGear(c: Config, token: string): Config {
  const data = decode(token)
  const index = c.team.findIndex((m) => m.id === data.id)
  if (index < 0) throw Error('生存配装角色不在队伍中')
  const team = c.team.slice()
  team[index] = unpack(team[index], data)
  // 若调用方直接传进试算配置，真实换装也不能继承仅供乐观初筛的标记。
  return Object.getOwnPropertySymbols(c).length ? configSchema.parse({ ...c, team }) : { ...c, team }
}

// 仅候选生成端调用概率求解。相同定位、属性与预算在不同节点或队伍中复用期望。
let solve: ReturnType<typeof createRelicSession> | undefined
const cache = new Map<string, Packed>()
function pack(m: Member, code: string) {
  const f = editable(m)!
  const data: Snapshot = {
    v: 1,
    id: m.id,
    grade: f.grade,
    role: m.relicRole ?? 'main',
    from: f.mains.join('/'),
    code,
  }
  const budget = budgetOf(f.grade)
  if (budget) {
    const mains = replacement(f.mains, code)
    const weights = planFor(m.id, m.relicRole, f.grade).weights
    const key = JSON.stringify([f.grade, mains, weights])
    if (!cache.has(key)) {
      if (cache.size >= 256) cache.delete(cache.keys().next().value!)
      solve ??= createRelicSession()
      cache.set(key, solve(mains, weights, budget))
    }
    data.packed = cache.get(key)!
  }
  return JSON.stringify(data)
}

type Candidate = Pick<SurvivalFit, 'gain' | 'attackLoss' | 'pieces'>
function compare(a: Candidate, b: Candidate, gap: number) {
  const enoughA = a.gain > gap,
    enoughB = b.gain > gap
  if (enoughA !== enoughB) return enoughA ? -1 : 1
  if (!enoughA) return b.gain - a.gain || a.attackLoss - b.attackLoss
  return a.pieces - b.pieces || a.attackLoss - b.attackLoss || b.gain - a.gain
}

// 直伤减免用与 Survival.mitigate 相同的等级项，增益换算为换装前防御下的等价生命。
// 静态输出损失只用于排序，实际伤害、变速、治疗和无视防御仍需在真实试跑中验证。
function measure(before: Unit, after: Unit, level: number) {
  const lv = 200 + 10 * level
  const power = (u: Unit) => u.atk * (1 + u.bonus / 100) * (1 + (Math.min(100, u.crit) * u.cd) / 10000)
  return {
    gain: (after.hp * (lv + after.def)) / (lv + before.def) - before.hp,
    attackLoss: Math.max(0, 1 - power(after) / Math.max(1, power(before))),
  }
}

export function survivalGear(c: Config, index: number, gap: number): SurvivalFit[] {
  const m = c.team[index],
    f = editable(m)
  if (!f || !Number.isFinite(gap) || gap <= 0) return []
  const positions = available(f.mains)
  if (!positions.length) return []
  const before = resolve(m)
  const choices: (Candidate & { code: string })[] = []
  // 只用主属性做第一轮估算，不把原副属性当作新主属性下的有效词条。
  function add(picks: number[], code = ['-', '-', '-']) {
    const i = picks[0]
    if (i !== undefined) {
      for (const ch of ['h', 'd']) {
        const next = code.slice()
        next[i - 1] = ch
        add(picks.slice(1), next)
      }
      return
    }
    const preview = { ...m }
    for (const j of positions) {
      const ch = code[j - 1]
      if (ch === '-') continue
      if (f!.mains[j] === 'bonus') preview.bonus -= mainStats.bonus
      else preview.atkPct -= mainStats.atkPct
      if (ch === 'h') preview.hpPct += mainStats.hpPct
      else preview.defPct += mainStats.defPct
    }
    choices.push({
      code: code.join(''),
      pieces: code.filter((ch) => ch !== '-').length,
      ...measure(before, resolve(preview), c.enemyLevel),
    })
  }
  for (const [j, i] of positions.entries()) {
    add([i])
    for (const k of positions.slice(j + 1)) add([i, k])
  }
  choices.sort((a, b) => compare(a, b, gap))
  const fits: SurvivalFit[] = []
  const test = (choice: (typeof choices)[number]) => {
    const token = pack(m, choice.code)
    const config = restoreSurvivalGear(c, token)
    const actual = measure(before, resolve(config.team[index]), c.enemyLevel)
    if (actual.gain > 0) fits.push({ config, token, pieces: choice.pieces, ...actual })
  }
  const first = choices[0]
  test(first)
  const enough = fits[0]?.gain > gap
  const alternatives = choices
    .slice(1)
    .filter((x) => x.pieces === (enough ? first.pieces : 2) && x.gain > gap)
  // 同级攻击鞋和攻击绳常给出完全一样的试算值，优先留出一次机会比较另一种防御方式。
  const profile = (code: string) => code.replaceAll('-', '').split('').sort().join('')
  const backup = alternatives.find((x) => profile(x.code) !== profile(first.code)) ?? alternatives[0]
  const strongest = choices.reduce((a, b) => (b.gain > a.gain ? b : a))
  const second = backup ?? (!enough && strongest !== first ? strongest : undefined)
  if (second) test(second)
  return fits.sort((a, b) => compare(a, b, gap))
}
