import { assistancePF } from './challengePF'
import { assistanceAs } from './challengeAS'
import { peakSpeed } from './peakRules'
import { getStage } from './stages'
import { nativeElation } from './elationBaseStats'
import { planarcadiaParams } from './planarcadiaItems'
import { val, has } from './starNotes'
import type { Unit } from './model'
import { windowAV, EPS } from './math'

// 开场增益先生效，再检查一次入场类阈值。终结技插队不重新触发该检查。
export function entryAdvance(u: Unit, spd: number) {
  if (u.mode === 'gear' && u.planar === '308') return spd >= 120 - 1e-10 ? 40 : 0
  return u.advance
}

function freshSpeed(team: Unit[]) {
  return (
    team.reduce(
      (x, u) => (u.passive === '23063' ? x + planarcadiaParams(u.passive, u.rank)[2] : x),
      0,
    ) / 100
  )
}
function openSpeed(team: Unit[], slot: number, combat = true, techniques: readonly string[] = []) {
  const u = team[slot]
  const flat = Math.max(0, ...team.map((x) => (x.passive === '20019' ? 10 + 2 * x.rank : 0)))
  const mei = team.find((x) => x.id === '1303')
  const steady =
    u.spd +
    (u.c.path === '智识' && team.some((v) => v.id === '1401' && has(v, 4)) ? u.c.spd * 0.12 : 0) +
    (u.id !== '1303' && mei ? u.c.spd * val(mei, 'talent') : 0)
  const initial =
    steady +
    u.c.spd *
      (freshSpeed(team) +
        (u.id === '1508' ? 0.2 : 0) +
        (u.id === '1509'
          ? (combat && techniques.includes('1509') ? 0.3 : 0) + (has(u, 2) ? 0.5 : 0)
          : 0) +
        (combat &&
        techniques.includes('1502') &&
        has(
          team.find((m) => m.id === '1502'),
          2,
        )
          ? 0.12
          : 0)) +
    (u.id === '1407' ? 0.4 * u.c.spd : 0) +
    (u.id === '1306' && has(u, 1) ? u.c.spd * 0.15 : 0) +
    (combat && u.id === '1206' && has(u, 6) ? u.c.spd * val(u, 'talent') : 0) +
    flat +
    (has(
      team.find((x) => x.id === '1207'),
      1,
    )
      ? u.c.spd * 0.1
      : 0) +
    (combat && team.some((x) => x.id === '1217' && (x.eidolon ?? 0) >= 1) ? u.c.spd * 0.12 : 0)
  return { steady, initial }
}
// 入场基线只计算确定的常驻转换。随机秘技、队友施放技能的临时增益仍由完整推演决定。
function openElation(
  team: Unit[],
  slot: number,
  speed: number,
  combat: boolean,
  techniques: readonly string[],
) {
  const count = team.filter((u) => u.c.path === '欢愉').length
  const yao = team.findIndex((u) => u.id === '1502')
  const field = yao >= 0 && combat && techniques.includes('1502')
  const base = (j: number, spd: number) => {
    const u = team[j]
    let cd = u.cd
    if (u.id === '1505') {
      for (const other of team) {
        const p = planarcadiaParams(other.passive, other.rank)
        if (other.passive === '23054') cd += p[2]
        if (other.passive === '23062') cd += p[4]
      }
      if (u.passive === '22009') {
        const p = planarcadiaParams(u.passive, u.rank)
        cd += count * p[0] + (team.some((x) => x.id === '1511') ? p[1] : 0)
      }
    }
    return (
      (u.elation ?? 0) +
      nativeElation(u.id, spd, u.atk, u.def, cd) +
      (count > 1 && team.some((v) => v.id === '1513') ? (u.id === '1513' ? 100 : 20) : 0) +
      (team.some((v) => v.id === '1503' && has(v, 1)) ? [0, 0, 10, 20, 60][count] : 0) +
      (field && has(team[yao], 2) ? 16 : 0)
    )
  }
  return (
    base(slot, speed) +
    (field
      ? base(yao, openSpeed(team, yao, combat, techniques).initial) * val(team[yao], 'skill', 1)
      : 0)
  )
}
export function entryPanel(
  team: Unit[],
  slot: number,
  combat = true,
  techniques: readonly string[] = [],
  challenge?: string,
  choice?: string,
) {
  const u = team[slot],
    plain = openSpeed(team, slot, combat, techniques)
  const king = getStage(challenge)?.peak
  const delta =
    assistanceAs(challenge) || assistancePF(challenge)
      ? 12
      : king && choice === 'q45'
        ? u.c.spd * 0.4
        : king
          ? (u.c.spd *
              peakSpeed(
                king,
                team.map((_, j) => openSpeed(team, j, combat, techniques).initial),
              )[slot]) /
            100
          : 0
  const initial = Math.max(1, plain.initial + delta),
    steady = Math.max(1, plain.steady + delta)
  const advance =
    entryAdvance(u, initial) +
    (u.passive === '23063' ? planarcadiaParams(u.passive, u.rank)[1] : 0) +
    (u.mode === 'gear' &&
    u.planar === '329' &&
    openElation(team, slot, initial, combat, techniques) >= 40 - 1e-8
      ? 40
      : 0)
  const innate =
    combat && u.id === '1210'
      ? 25
      : ((
          {
            '1511': 30,
            '1512': combat && techniques.includes('1512') ? 20 : 0,
            '8007': 30,
            '1414': 40,
            '1223': 30,
            '1224': 25,
            '1309': 25,
            '1314': 50,
          } as Record<string, number>
        )[u.id] ?? 0)
  return {
    steady,
    initial,
    advance,
    innate,
    first: Math.max(0, 10000 - 100 * (advance + innate)) / initial,
  }
}
// 速度扫描的自然排条基线。按预定持续时间估算，另行触发的延长与拉条计算在完整推演中。
export function openingSchedule(
  team: Unit[],
  slot: number,
  cycles: number,
  combat = true,
  techniques: readonly string[] = [],
  challenge?: string,
  choice?: string,
) {
  const info = entryPanel(team, slot, combat, techniques, challenge, choice),
    out: number[] = []
  const rin = team[slot].id === '1508' ? team[slot].c.spd * 0.2 : 0
  const secondSpeed =
    rin +
    info.steady +
    team[slot].c.spd * freshSpeed(team) +
    (team[slot].id === '1306' && has(team[slot], 1) ? team[slot].c.spd * 0.15 : 0) +
    (combat && team[slot].id === '1206' && has(team[slot], 6)
      ? team[slot].c.spd * val(team[slot], 'talent')
      : 0) +
    (has(
      team.find((x) => x.id === '1207'),
      1,
    )
      ? team[slot].c.spd * 0.1
      : 0)
  for (let time = info.first; time < (getStage(challenge)?.limit ?? windowAV(cycles)) - EPS;) {
    out.push(time)
    time += 10000 / (out.length === 1 ? secondSpeed : info.steady + (out.length === 2 ? rin : 0))
  }
  return out
}
