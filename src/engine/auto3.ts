import type { Action, EncounterState } from './encounter'
import type { Unit } from './model'
import type { Decision } from './strategy'

// 本模块只读当前可操作点的快照。计时、回能与连携由角色状态机负责。
// 公开实测与选人同分、低点数假设分列在 docs/auto3.md。
export type Auto3Context = {
  enemies?: number
  reserveHeal?: boolean
  limit?: number
  scholars?: number
  feud?: boolean
  companion?: boolean
  missingShield?: boolean
  recipient?: string
  active?: boolean
  memo?: boolean
  injured?: boolean
  enhanced?: boolean
}

const archerSupports = new Set(['1101', '1306', '1313', '8007', '1409', '1512'])
const focusedHeals = new Set(['1105', '1110', '1211', '1203', '1217', '1301'])

/** 铁墓等环境可降低战技点上限。只在启动第一发前检查储备，不影响已经开始的回路。 */
export function auto3ArcherThreshold(limit: number) {
  return Math.max(2, Math.min(6, limit))
}
export function auto3Bank(id: string, sp: number, limit: number, cost: number) {
  return cost > 0 && archerSupports.has(id) && sp < Math.min(7, limit)
}

/** 遐蝶在场改变单体治疗者选人。急救保留原低血目标，不强行覆盖强制普攻。 */
export function auto3Care(f: EncounterState | null, i: number) {
  if (!f || !focusedHeals.has(f.team[i].id)) return -1
  const j = f.slots['1407']
  if (j == null || !f.life.alive(j) || f.boss.gripped(j) || f.life.hooks.selectable?.(j) === false)
    return -1
  for (let k = 0; k < f.team.length; k++) {
    if (
      k !== j &&
      f.life.alive(k) &&
      f.life.hooks.selectable?.(k) !== false &&
      f.life.fraction(k) <= 0.5
    )
      return -1
  }
  return j
}

/** base 来自角色的形态与技能合法性，另一种策略只读原状态机，不应用本表的拟合门槛。 */
export function auto3Skill(u: Unit, sp: number, base: boolean, ctx: Auto3Context): Decision {
  const id = u.id
  const select = (skill: boolean, reason: string) => ({ skill, reason: reason + '（拟合）' })
  // 耗生命的战技无需检查战技点余额或医疗预留。
  if (id === '1404')
    return select(true, ctx.feud ? '血仇期间使用免点强化战技' : '耗血战技叠加充能，优先精英与首领')
  if (id === '1407') return select(true, ctx.memo ? '与死龙施放连携战技' : '全队消耗生命以积累新蕊')
  if (id === '1413') return select(true, ctx.memo ? '两次消耗生命，积累忆质' : '重新召唤长夜')
  if (id === '1014' && ctx.enhanced) return select(false, '先打出终结技后的强化普攻')
  if (id === '1415' && ctx.memo) return select(false, '德谬歌已在界外，施放强化普攻')
  if (id === '8007' && ctx.enhanced && ctx.memo) return select(false, '消耗一层史诗发动连携普攻')
  if (id === '1402' && ctx.memo)
    return select(false, ctx.enhanced ? '至高之姿与衣匠连携' : '衣匠在场，普攻施加间隙织线')
  if (!sp) return select(false, '战技点不足，普攻回点')
  const n = sp - Number(!!ctx.reserveHeal && u.p.role !== '生存')
  if (!n) return select(false, '为生存位预留最后一点')
  switch (id) {
    case '1401':
      return select(true, ctx.enhanced ? '消耗灵感，优先攻击解读层数高的目标' : '施放外扩战技积累解读')
    case '1402':
      return select(true, '衣匠不在场，战技重新召唤')
    case '8007':
      return select(
        !ctx.memo || n >= 2,
        !ctx.memo ? '召唤迷迷' : n >= 2 ? '为迷迷回复生命并充能' : '迷迷已在场，低点数时普攻',
      )
    case '1403':
      return select(base, base ? '补充神启' : '神启仍在，扩散普攻回点')
    case '1405': {
      const solo = (ctx.scholars ?? 1) < 2
      return select(
        solo || n >= 3,
        solo
          ? '单智识，有点即用弹射战技'
          : n >= 3
            ? '有其他智识，可用点数至少 3'
            : '有其他智识，可用点数不足 3，普攻回点',
      )
    }
    case '1406':
      return select(base, base ? '施放战技指定老主顾' : '虚弱仍在，低点数普攻')
    case '1408':
      return select(true, '尚未变身，战技积累火种')
    case '1409':
      return select(
        base,
        !ctx.memo
          ? '召唤小伊卡'
          : ctx.injured
            ? '队员受伤，战技群疗'
            : base
              ? '点数充裕，群疗并补充小伊卡生命'
              : '小伊卡仍在，普攻回点',
      )
    case '1014':
      return select(true, '施放战技积累炉心共鸣')
    case '1015': {
      const threshold = auto3ArcherThreshold(ctx.limit ?? 7)
      return select(
        n >= threshold,
        n >= threshold
          ? '可用点数达到 ' + threshold + '，开启回路连接'
          : '可用点数不足 ' + threshold + '，先普攻储备连射',
      )
    }
    case '1410':
      return select(base, base ? '施放战技，覆盖海妖' : '海妖仍在，普攻回点')
    case '1412':
      return select(
        !!ctx.recipient,
        ctx.recipient ? '为' + ctx.recipient + '补充军功' : '没有可指定的队友',
      )
    case '1414': {
      const use = !ctx.companion || ctx.missingShield || n >= 3
      return select(
        !!use,
        !ctx.companion
          ? '指定同袍' + (ctx.recipient ?? '')
          : ctx.missingShield
            ? '存活队员缺盾，补盾'
            : n >= 3
              ? '同袍在场且有盾，至少 3 点时叠盾'
              : '同袍在场且有盾，保留最后两点',
      )
    }
    case '1415':
      return select(true, '战技获取 3 点追忆，准备首次终结技')
    case '1321': {
      const many = (ctx.enemies ?? 1) > 1
      return select(
        !ctx.active || (many && n >= 3),
        !ctx.active
          ? '展开结界，允许未击破时超击破'
          : !many
            ? '结界有效且仅一名敌人，普攻回点'
            : n >= 3
              ? '结界有效，多敌时以富余点数施放扩散战技'
              : '结界有效，点数不足 3',
      )
    }
    default:
      return select(base, base ? '施放战技' : '施放普攻')
  }
}

// 只有队内存在第三批形态才扩展早期排序，避免改变前两批的既有实测。
// 高低档相同的终结技沿用队伍站位。昔涟首次召唤前后属于不同档。
const ultimateTiers = new Map<string, number>()
for (const [n, ids] of [
  '1408 1313 1202 1217',
  '1402 1014 1015 1002 1209 1308 1220 1208 1210 1102 1206 1305 1109 1223 1317',
  '1409 1211 1110 1105 1103',
  '1401 1404 1406 1410 1321 1302 1008 1205 1213 1005 1204 1212 1003 1013 1201 1214 8001 8003 1224 1314',
  '1405 1412 1414 1304 1307 1315 1301 1218 1111 1203 1001 1106 1006 1004 1207 1222 1108 1312',
  '1407 1413 8007 1009 1101 1104 1107 1112 1310 1309 1303 1306 8005 1221 1215',
  '1403',
].entries())
  for (const id of ids.split(' ')) ultimateTiers.set(id, n + 1)
export function auto3UltPriority(id: string, active: boolean, fourMemory: boolean) {
  if (id === '1415') return active ? 7 : 1
  if (fourMemory && id === '1409') return 6.75
  if (fourMemory && id === '1407') return 6.5
  // 保留早期队伍实测的阮·梅、忘归人、同谐开拓者相对顺序。
  if (id === '1225') return 5.75
  if (id === '8005') return 5.5
  return ultimateTiers.get(id) ?? 4
}

/** 同分保留较早站位，不依赖排队时的随机流。 */
function highest(indices: readonly number[], score: (j: number) => number[]) {
  let top = -1
  let high: number[] = []
  for (const j of indices) {
    const row = score(j)
    if (top < 0) {
      top = j
      high = row
      continue
    }
    for (let k = 0; k < row.length; k++) {
      if (high[k] === row[k]) continue
      if (row[k] > high[k]) {
        top = j
        high = row
      }
      break
    }
  }
  return top
}

function attacker(u: Unit) {
  if (u.p.role === '输出') return 3
  if (u.id === '1410' || u.id === '1005' || u.id === '1308') return 2
  if (u.id === '1409' || u.id === '1222') return 1
  return 0
}
export function auto3Recipient(
  team: readonly Unit[],
  source: number,
  available: readonly number[],
  preferred: number,
) {
  const id = team[source].id
  if (!['8007', '1412', '1414', '1415'].includes(id)) return
  const pair = (a: string, b: string) =>
    available.some((j) => team[j].id === a) && available.some((j) => team[j].id === b)
  const dot = id === '1414' && pair('1005', '1410')
  const mono = id === '8007' && pair('1407', '1413')
  return highest(available, (j) => {
    const v = team[j]
    return [
      Number((dot && v.id === '1005') || (mono && v.id === '1407')),
      attacker(v),
      v.atk,
      Number(j === preferred),
    ]
  })
}

/** 返回 -1 表示主动选择花与箭。永久赠诗只给一次，可刷新的分支由调用者检查实际状态。 */
export function auto3Poem(
  team: readonly Unit[],
  available: readonly number[],
  heirs: ReadonlySet<string>,
  given: ReadonlySet<number>,
  preferred: number,
  canRefresh: (j: number) => boolean,
) {
  // 白厄等待诗篇才能变身，不能因别的高攻击力队友抢占优先级而无限等待。
  const phainon = available.find((j) => team[j].id === '1408' && !given.has(j))
  if (phainon !== undefined) return phainon
  // 非黄金裔主输出会反复收到赐福，即使上一次的效果还在。风堇已获被动，不主动赠诗。
  if (
    available.includes(preferred) &&
    !heirs.has(team[preferred].id) &&
    team[preferred].p.role === '输出'
  )
    return preferred
  const fresh = available.filter((j) => team[j].id !== '1409' && heirs.has(team[j].id) && !given.has(j))
  if (fresh.length)
    return highest(fresh, (j) => {
      const id = team[j].id
      return [Number(id === '1407'), Number(id === '1413'), attacker(team[j]), Number(j === preferred)]
    })
  const repeat = available.filter((j) => given.has(j) && canRefresh(j))
  return highest(repeat, (j) => [attacker(team[j]), Number(j === preferred)])
}

type Aim3 = {
  read: (j: number) => number
  weak: (j: number) => number
  inspiration: number
  patron: number
  linked: boolean
}
export function auto3Target(f: EncounterState, id: string, a: Action, ctx: Aim3) {
  if ((f.target.priority ?? 'auto') !== 'auto' || a === 'follow') return
  const skill = a === 'skill',
    basic = a === 'basic',
    ult = a === 'ult'
  const blast =
    (skill && ['1401', '1404', '1406', '1407', '1408', '1014', '1321'].includes(id)) ||
    (basic && (id === '1403' || (id === '1402' && ctx.linked))) ||
    (ult && (id === '1404' || id === '1406'))
  const anaxa = id === '1405' && !ult
  const patron = id === '1406' && basic
  const archer = id === '1015'
  if (!blast && !anaxa && !patron && !archer) return
  const ids = f.selectable()
  if (!ids.length) return
  if (patron) return ids.includes(ctx.patron) ? ctx.patron : undefined
  const live = f.livingEnemies()
  return highest(ids, (j) => {
    const x = f.foes[j],
      pos = live.indexOf(j)
    const row = [Number(!f.boss.locked(j))]
    if (archer) {
      const fraction = x.hp / x.target.hp
      if (ult) row.push(Number(fraction >= 0.2 && fraction <= 0.8))
      row.push(Number(x.gauge.weak('量子') || x.gauge.broken), -fraction)
    }
    if (id === '1404') row.push(Number(x.target.rank === 'elite'))
    if (id === '1401' && ctx.inspiration) row.push(ctx.read(j))
    if (anaxa) row.push(ctx.weak(j))
    if (blast) row.push(Number(ids.includes(live[pos - 1])) + Number(ids.includes(live[pos + 1])))
    row.push(-Math.abs(pos - (live.length - 1) / 2), Number(x.target.rank === 'elite'), -x.hp)
    return row
  })
}
