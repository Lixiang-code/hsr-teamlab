import { mocEnemy } from './moc'
import { asCanSummon } from './challengeAS'
import { enemyCatalog, enemyPreset, enemyAccuracy } from './enemyCatalog'
import type { EnemyEffect, EnemyMove } from './enemyActions'
import type { EncounterState, Frame } from './encounter'
import type { Afflictions } from './afflictions'
import type { BatchStrike } from './survival'
import { roll, shift } from './math'

type Hooks = {
  trace?: boolean
  beforeMove?: (move: EnemyMove, target: number, ordinal: number) => void
  afterMove?: (move: EnemyMove, target: number, frame: Partial<Frame>) => void
  av: number
  lastSkillUser?: number
  attack: number
  note?: (name: string, detail: string) => void
  log: (
    slot: number,
    action: string,
    reason: string,
    target: string,
    damage: number,
    frame: Partial<Frame>,
  ) => void
  lethal: (k: number) => void
  finalize: () => void
  hit: (slot: number, damage: number) => void
  gain: (i: number, energy: number) => void
  bonus: (hit: BatchStrike) => void
  start: (
    effect: EnemyEffect | undefined,
    ordinal: number,
    source: string,
    atk: number,
    repeats: number[],
  ) => void
  end: () => void
  drain: () => void
  focus: (j: number) => void
  summon: (j: number) => void
  state: Afflictions
}
// 同一敌人一次自然行动可以有多个独立动作；控制、击破和死亡会截断后续技能。
export function executeEnemy(f: EncounterState, h: Hooks, forced?: EnemyMove) {
  const actor = f.index,
    foe = f.foe,
    life = f.life,
    brain = foe.brain
  if (!brain) return
  f.boss.prepareBrain(actor)
  const trace = h.trace !== false
  let moves: EnemyMove[]
  if (forced) moves = [forced]
  else {
    // 只遍历一次敌方序列。复起已用尽的士卒不再为炼形者提供采气。
    const alliedIds: string[] = []
    for (const x of f.foes) {
      if (x.hp <= 0) continue
      const id = x.target.enemyId
      alliedIds.push(id === '2022010' && !x.rebirth ? 'spent' : (id ?? ''))
    }
    moves =
      f.boss.siege?.turn(actor) ??
      f.fiction?.enemyMoves(foe.target.autoId, foe.turns) ??
      brain.next({
        hpRatio: f.hp / foe.target.hp,
        allies: alliedIds.length,
        alliedIds,
        lastSkillUser: h.lastSkillUser,
        ...f.passives.context(),
      })
  }
  let previous = -1,
    unshielded = false
  for (let n = 0; n < moves.length; n++) {
    const move = moves[n]
    h.focus(actor)
    if (f.foe.instance !== foe.instance) break
    if (
      !move.posthumous &&
      (f.done || foe.hp <= 0 || (!move.kingRecoverBreak && (foe.gauge.broken || f.has('冻结'))))
    )
      break
    if (move.ifUnshielded && (previous < 0 || !unshielded)) continue
    const ordinal = foe.instance * 100000 + ++foe.action
    let target = move.target ?? (move.lock === 'use' ? foe.lock : undefined) ?? f.passives.focusTarget
    if (
      move.posthumous &&
      (target === undefined || !life.alive(target) || !h.state.seeded(target, foe.instance))
    )
      continue
    if (move.name === '赤红刀锋') {
      const marked = f.team.findIndex((_, i) => life.alive(i) && h.state.burning(i))
      if (marked >= 0) target = marked
    }
    // 机械臂可继续命中它已拘束的对象。其他技能不能指定该对象，群攻和扩散的附带伤害另行处理。
    const exclude =
      f.boss.active &&
      move.name !== '失能电场' &&
      move.kind !== 'all' &&
      (move.kind !== 'prepare' || move.lock === 'set')
        ? (j: number) => f.boss.gripped(j)
        : undefined
    const fixedTarget = target != null || !!move.lock || !!move.divided
    if (target == null || !life.alive(target) || life.hooks.absent?.(target) || exclude?.(target)) {
      const avoid = move.kind === 'single' || move.kind === 'blast' ? f.boss.swarmTarget3() : -1
      const kind =
        fixedTarget || move.kind === 'all' || move.kind === 'prepare'
          ? 'fixed'
          : move.kind === 'blast' && move.adjacent !== 0
            ? 'blast'
            : 'single'
      target = avoid >= 0 ? life.chooseTarget(ordinal, (i) => i === avoid || !!exclude?.(i), kind) : -1
      if (target < 0) target = life.chooseTarget(ordinal, exclude, kind)
    }
    if (target < 0 && exclude) continue
    if (target < 0) break
    if (move.name === '拘魂令') {
      const locked = f.team.findIndex((_, i) => life.alive(i) && h.state.stunned(i))
      if (locked < 0) {
        brain.interrupt()
        h.note?.('拘魂令取消', '场上没有处于强烈震荡状态的角色')
        continue
      }
      target = locked
    }
    const enhanced = move.name === '天坠' && h.state.stunned(target)
    if (move.lock === 'set') foe.lock = target
    if (move.lock === 'use') foe.lock = undefined
    const frame: Partial<Frame> = { skill: move.name }
    h.beforeMove?.(move, target, ordinal)
    if (!move.posthumous && (foe.hp <= 0 || f.foe.instance !== foe.instance)) break
    const consumed = f.passives.before(move, target)
    // 只快照本次动作要读取的旧状态，命中附加的新状态不能反向增强同一击。
    const notes: string[] | undefined = trace ? [] : undefined
    const source = trace || h.note ? f.name + ' · ' + move.name : ''
    const burn = brain.id === '1023010' || move.name === '飞舞烬火'
    const wind = brain.id === '8003050'
    const ice = move.name === '叹息之寒'
    const cold = move.element === '冰'
    const prior =
      move.kind === 'prepare'
        ? undefined
        : f.team.map((_, i) => ({
            burn: burn && h.state.burning(i),
            wind: wind && h.state.hasWind(i),
            ice: ice && h.state.freeze(i),
            cold: cold ? h.state.cold(i) : 0,
            charge: h.state.detonation(i),
          }))
    if (moves.length > 1) notes?.push('第 ' + (n + 1) + ' 动')
    if (move.lock === 'set') notes?.push('锁定 ' + f.team[target].c.name)
    const atk =
      foe.target.rawDamage *
      (f.fiction?.enemyDamageFactor(f.activeDots > 0, actor) ?? 1) *
      h.attack *
      (f.passives.enemyAttack() +
        (foe.overdrive ? 0.2 : 0) +
        (foe.atkTimer.turns ? foe.selfAtk : 0) / 100) *
      f.passives.enemyBonus()
    let subject = '自身'
    if (move.kind === 'prepare' && move.effect) {
      const recipients = move.effectAll ? f.team.map((_, i) => i) : [target]
      const e = move.effect
      for (const j of recipients)
        if (life.alive(j))
          h.state.apply(
            j,
            {
              ...e,
              value:
                e.type === 'taunt'
                  ? foe.instance
                  : e.type === 'doom' && f.boss.siege?.wood
                    ? Math.min(99, h.state.timedDoom(j) + e.value)
                    : e.value,
              chance: e.chance * (1 + enemyAccuracy(brain.id, f.cfg.enemyLevel) / 100),
            },
            foe.instance + '-' + e.type,
            ordinal,
            atk,
          )
      subject = move.effectAll ? '全队' : f.team[target].c.name
    }
    if (consumed !== undefined) {
      h.focus(consumed)
      const name = f.name
      f.selfDestruct(h.av)
      if (trace) h.log(4, '敌方变化', '吞噬衍生物 · ' + name + ' 离场', name, 0, {})
      h.focus(actor)
      notes?.push('吞噬成功，攻击提高 50%')
    } else if (move.name === '吞噬衍生物') notes?.push('无衍生物，防御降低 50%')
    const recipient =
      move.allyTarget ??
      (move.name === '鼓舞' || move.name === '掩护支援' ? f.passives.supportTarget() : undefined)
    if (recipient !== undefined && f.foes[recipient]?.hp > 0 && move.kind === 'prepare') {
      const ally = f.foes[recipient]
      subject = ally.profile?.name ?? '敌方 ' + (recipient + 1)
      if (move.name === '鼓舞') {
        ally.selfAtk = 30
        ally.atkTimer.set(2)
        notes?.push('攻击提高 30%，持续 2 回合')
      }
      if (move.allyAdvance) {
        ally.gap = shift(ally.gap, move.allyAdvance)
        notes?.push('行动提前 ' + move.allyAdvance + '%')
      }
      if (move.allyHealPct) {
        const amount = Math.min(ally.target.hp - ally.hp, (ally.target.hp * move.allyHealPct) / 100)
        ally.hp += amount
        h.focus(recipient)
        if (trace) h.log(4, '敌方变化', move.name + ' · 回复', subject, 0, { enemyHeal: amount })
        h.focus(actor)
      }
    }
    if (move.kind !== 'prepare') {
      const windOnly = 'windOnly' in move && move.windOnly
      const windy = windOnly
        ? f.team.flatMap((_, i) =>
            life.alive(i) && !life.hooks.absent?.(i) && h.state.hasWind(i) ? [i] : [],
          )
        : undefined
      if (windy && !windy.length) {
        h.afterMove?.(move, target, frame)
        if (trace) h.log(4, move.name, '没有风化中的存活目标', '无', 0, frame)
        continue
      }
      const segments = move.divided?.length ?? windy?.length ?? Math.max(1, move.hits ?? 1)
      const bouncing = move.kind === 'bounce'
      let targets = move.divided ?? windy
      if (bouncing && !targets) {
        const chosen: number[] = []
        for (let i = 0; i < f.team.length; i++)
          if (life.alive(i) && !life.hooks.absent?.(i) && !exclude?.(i)) chosen.push(i)
        targets = [target]
        for (let k = 1; k < segments; k++) {
          // 兵锋的普通、强化矛雨都排除上一段目标。仅剩一人时连续命中该人。
          const available =
            f.boss.siege?.war && chosen.length > 1
              ? chosen.filter((j) => j !== targets![k - 1])
              : chosen
          targets.push(life.drawVictim(available, roll(f.cfg.seed, f.sample, -781, ordinal, k)))
        }
      }
      const before = [...life.shield],
        heal = life.healed
      const energy = enhanced ? 20 : (move.energy ?? foe.target.hitEnergy)
      previous = target
      unshielded = before[target] <= 0
      f.enemyTurns++
      const effect = move.effect
        ? {
            ...move.effect,
            chance: move.effect.chance * (1 + enemyAccuracy(brain.id, f.cfg.enemyLevel) / 100),
          }
        : undefined
      h.note?.(forced ? '反击出手' : '敌方攻击', source)
      const repeats = Array<number>(f.team.length).fill(
        targets ? 0 : brain.id === '1013020' ? segments : 1,
      )
      if (targets) for (const i of targets) repeats[i]++
      // 终端统计会合并同一角色的多次受击。极乐须逐次判定，保留本招的命中序列。
      if (move.name === '欢乐笑语') move.hitCounts4 = repeats
      if (move.name === '月光摩挲连绵') {
        const eligible = h.state.hasShock(target)
        for (let i = 0; i < repeats.length; i++)
          repeats[i] = eligible && Math.abs(i - target) === 1 ? 1 : 0
      }
      h.start(effect, ordinal, foe.instance + '-' + (effect?.type ?? move.name), atk, repeats)
      const result = life.strikeBatch(
        ordinal,
        {
          kind: windy || move.divided ? 'bounce' : move.kind === 'all' ? 'aoe' : move.kind,
          fixedTarget: fixedTarget || !!move.divided || !!windy,
          ignoreDefense:
            move.name === '太初有为' ||
            (brain.id === '4015011' && 'phase' in brain && brain.phase === 3),
          raw: atk * (enhanced ? 6 : move.mult) * (bouncing || windy ? segments : 1),
          primaryHit: move.primaryHit && {
            slot: move.primaryHit.slot,
            raw: atk * move.primaryHit.mult,
          },
          target,
          targets,
          sweep: move.sweep,
          side: move.adjacent,
          sideEnergy: move.adjacentEnergy,
          energy: energy * (bouncing && move.energyPerHit ? segments : 1),
          hits: move.weights ?? (segments > 1 ? Array<number>(segments).fill(1) : undefined),
        },
        f.cfg.enemyLevel,
        h.lethal,
      )
      if (brain.id === '3003020') {
        move.reflected = 0
        for (const x of result.hits)
          if (before[x.target] > 0) {
            move.reflected += targets && life.shield[x.target] > 0 ? repeats[x.target] : 1
          }
      }
      if (windy || move.divided || (bouncing && !move.energyPerHit))
        for (const hit of result.hits) hit.energy = energy
      if (enhanced) {
        h.state.release(target)
        notes?.push('强烈震荡解除，天坠强化')
      }
      if (effect && result.memoHits)
        for (const hit of result.memoHits)
          life.hooks.sprites?.control(hit.owner, effect.type, effect.chance, effect.turns ?? 1, ordinal)
      h.end()
      // 起爆、深寒和特定条件伤害附在本次事件，不重复产生受击回能和反击。
      for (const hit of result.hits) {
        const state = prior![hit.target]
        if (move.name === '飞舞烬火' && state.burn) h.state.removeBurn(hit.target)
        const bonus =
          state.charge +
          (move.name === '飞舞烬火' && state.burn ? 2 * atk : 0) +
          (move.name === '叹息之寒' && state.ice ? 2.5 * atk : 0) +
          (move.element === '冰' && state.cold
            ? atk *
              move.mult *
              state.cold *
              0.2 *
              (move.kind === 'blast' && hit.target !== target ? (move.adjacent ?? 1) : 1)
            : 0)
        if (bonus <= 0 || !life.alive(hit.target)) continue
        const extra = life.dot(hit.target, bonus, f.cfg.enemyLevel, h.lethal)
        hit.damage += extra.damage
        hit.absorbed += extra.absorbed
        result.damage += extra.damage + (extra.shared?.damage ?? 0)
        result.absorbed += extra.absorbed + (extra.shared?.absorbed ?? 0)
        if (extra.shared) {
          const v = (hit.shared ??= { target: extra.shared.target, damage: 0, absorbed: 0 })
          v.damage += extra.shared.damage
          v.absorbed += extra.shared.absorbed
        }
        if (extra.fullEnergy !== undefined && extra.fullEnergy >= 0)
          result.fullEnergy.push(extra.fullEnergy)
        notes?.push(f.team[hit.target].c.name + ' · ' + (state.charge ? '起爆' : '条件附伤'))
      }
      h.finalize()
      const struck = result.hits.map((x) => ({ target: x.target, shielded: before[x.target] > 0 }))
      for (const x of result.hits) {
        h.hit(x.target, x.damage)
        if (life.alive(x.target)) h.gain(x.target, x.energy)
        else x.energy = 0
      }
      h.bonus(result)
      frame.incoming = result.damage
      frame.absorbed = result.absorbed
      frame.healing = life.healed - heal
      // 受击者序列也用于追击和治疗，关闭回放仍须生成。分摊量先按原顺序求和再合入。
      const victims: NonNullable<Frame['victims']> = []
      let sharedTarget = -1,
        sharedDamage = 0,
        sharedAbsorbed = 0
      for (const hit of result.hits) {
        victims.push({
          target: hit.target,
          damage: hit.damage,
          absorbed: hit.absorbed,
          energy: hit.energy,
        })
        if (hit.shared) {
          if (sharedTarget < 0) sharedTarget = hit.shared.target
          sharedDamage += hit.shared.damage
          sharedAbsorbed += hit.shared.absorbed
        }
      }
      if (sharedTarget >= 0) {
        let row = victims.find((x) => x.target === sharedTarget)
        if (!row) {
          row = { target: sharedTarget, damage: 0, absorbed: 0, energy: 0 }
          victims.push(row)
        }
        row.damage += sharedDamage
        row.absorbed += sharedAbsorbed
      }
      frame.victims = victims
      if (result.memoHits) frame.memoHits = result.memoHits
      if (trace)
        subject = struck
          .map((x) => f.team[x.target].c.name)
          .concat(result.memoHits?.map((x) => x.name) ?? [])
          .join('、')
      notes?.push(
        { all: '群攻', single: '单攻', blast: '扩散', bounce: '弹射' }[move.kind] +
          ' · ' +
          move.element,
      )
      if (targets) notes?.push(targets.map((j) => f.team[j].c.name).join(' → '))
      if (move.energy == null) notes?.push('受击回能按设置')
      if (!move.selfDestruct && !move.posthumous && struck.length)
        f.struck(struck[0].target, struck[0].shielded, struck)
    } else if (move.lock === 'set') subject = f.team[target].c.name
    if (move.overdrive) foe.overdrive = true
    if (move.healPct && (brain.id !== '2023010' || f.passives.draining())) {
      const amount = Math.min(
        foe.target.hp - foe.hp,
        (foe.target.hp *
          move.healPct *
          (brain.id === '2023010' && move.kind === 'blast'
            ? frame.victims?.filter((x) => x.energy > 0).length || 1
            : 1)) /
          100,
      )
      foe.hp += amount
      frame.enemyHeal = amount
      notes?.push('回复 ' + Math.round(amount))
    }
    if (move.selfBuff) {
      const b = move.selfBuff
      for (const j of b.scope === 'team' ? f.livingEnemies() : [actor]) {
        const x = f.foes[j]
        if (b.type === 'atk') {
          x.selfAtk = b.value
          x.atkTimer.set(b.turns)
        } else {
          x.selfSpeed = b.value
          x.spdTimer.set(b.turns)
        }
      }
      notes?.push(
        (b.scope === 'team' ? '敌方全体' : '自身') +
          (b.type === 'spd' ? '速度' : '攻击') +
          ' +' +
          b.value +
          '% · ' +
          b.turns +
          ' 回合',
      )
    }
    if (move.name === '召遣' && f.aliveCount < 5) {
      const cost = Math.min(Math.max(0, foe.hp - 1), foe.target.hp * 0.1)
      foe.hp -= cost
      notes?.push('消耗生命 ' + Number(cost.toFixed(2)))
    }
    for (const id of move.summon ?? []) {
      if (f.asId && !asCanSummon(f.asId, id)) continue
      const child = f.cfg.encounter?.moc
        ? mocEnemy(id, f.cfg.enemyLevel, true, f.cfg.encounter.moc.season, f.cfg.encounter.moc.side)
        : f.spawnSpec(id)
      if (
        !f.cfg.encounter?.moc &&
        ((id === '1012021' && foe.target.variant === 'spiderRam') ||
          (id === '1012040' && foe.target.variant === 'armWait'))
      )
        child.variant = foe.target.variant
      // 幼蛰虫的次分裂生成新的满血个体，保留场景基础面板，不复制当前血量和状态。
      if (move.name === '次分裂') {
        child.hp = foe.target.hp
        child.toughness = foe.target.toughness
      }
      const j = f.summonEnemy(child)
      if (j < 0) break
      if (move.name === '啸聚') f.foes[j].hp = Math.min(f.foes[j].target.hp, foe.hp)
      h.focus(j)
      h.summon(j)
      notes?.push('召唤 ' + (f.asId ? f.name : enemyCatalog[id].name) + ' 至 ' + (j + 1) + ' 号位')
      h.focus(actor)
    }
    if (move.selfDestruct) {
      f.selfDestruct(h.av)
      notes?.push('自毁离场')
    }
    f.passives.after(
      move,
      target,
      burn && (frame.victims?.some((x) => prior![x.target].burn) ?? false),
      wind && (frame.victims?.some((x) => prior![x.target].wind) ?? false),
    )
    h.afterMove?.(move, target, frame)
    if (move.note) notes?.push(move.note)
    if (notes)
      h.log(4, move.name, source + (notes.length ? ' · ' + notes.join(' · ') : ''), subject, 0, frame)
    if (!forced) h.drain()
    h.focus(actor)
  }
  if (!forced && f.foes[actor] === foe && foe.hp > 0) f.boss.finish3(actor)
}
