import type { Config } from './model'
import { techniques } from './techniques'

export type Entry = { initiator: string; techniques: string[] }

// 银狼的战前增益以本人开怪为条件。旧战报未指定开怪者时仍按原入口还原。
export const locksEntry = (id: string) => id === '1506' || techniques[id]?.kind === 'attack'
export function validEntry(team: string[], entry: Entry) {
  const { initiator, techniques: active } = entry
  if (!team.includes(initiator) || active.length > 6) return false
  if (initiator === '1503' && active.includes('1503')) return false
  let fields = 0
  for (const id of active) {
    if (!team.includes(id) || !Object.hasOwn(techniques, id)) return false
    if (active.filter((k) => k === id).length > (id === '1202' ? 3 : 1)) return false
    if (locksEntry(id) && id !== initiator) return false
    if (techniques[id].kind === 'field' && ++fields > 1) return false
  }
  return true
}

export function setEntry(c: Config, entry: Entry): Config {
  if (!c.encounter) throw Error('开怪方案需要战斗环境')
  return { ...c, encounter: { ...c.encounter, ...entry } }
}

export function chooseEntry(active: string[], initiator: string): Entry {
  return {
    initiator,
    techniques: active.filter(
      (id) => (!locksEntry(id) || id === initiator) && !(id === '1503' && id === initiator),
    ),
  }
}

// 常规搜索只增加一条有明确联动的路线。极限搜索再逐步遍历全队合法的开怪方式。
export function entryLink(ids: readonly string[]) {
  if (ids.includes('1502') && ids.includes('1503') && ids.includes('1506')) return '1502'
  if (ids.includes('1407') && ids.includes('1415')) return '1415'
}
export function linkedEntry(c: Config): Entry | undefined {
  const ids = c.team.map((m) => m.id)
  const active = c.encounter?.techniques
  if (!active) return
  const link = entryLink(ids)
  if (link && active.includes(link === '1502' ? '1503' : '1407')) return chooseEntry(active, link)
}

export function entryOptions(c: Config): Entry[] {
  if (!c.encounter) return []
  const ids = c.team.map((m) => m.id)
  const active = c.encounter.techniques ?? []
  const options: Entry[] = []
  const linked = linkedEntry(c)
  const visit = (i: number, list: string[]) => {
    if (i === ids.length) {
      for (const initiator of ids) {
        const entry = { initiator, techniques: list }
        if (validEntry(ids, entry)) options.push(entry)
      }
      return
    }
    const id = ids[i]
    visit(i + 1, list)
    if (techniques[id])
      for (let n = 1; n <= (id === '1202' ? 3 : 1); n++)
        visit(i + 1, [...list, ...Array<string>(n).fill(id)])
  }
  visit(0, [])
  const distance = (e: Entry) => {
    const diff = ids.reduce(
      (n, id) =>
        n +
        Math.abs(active.filter((x) => x === id).length - e.techniques.filter((x) => x === id).length),
      0,
    )
    if (
      linked &&
      linked.initiator === e.initiator &&
      linked.techniques.length === e.techniques.length &&
      linked.techniques.every((x) => e.techniques.includes(x))
    )
      return -1
    return diff
  }
  return options.sort((a, b) => distance(a) - distance(b))
}

// 只有新发起的求解和明确指定开怪者时才补全。读取榜单、导入旧存档不做隐式迁移。
export function plannedEntry(c: Config) {
  const active = c.encounter?.techniques ?? []
  const id =
    c.encounter?.initiator ?? active.find(locksEntry) ?? c.team.find((m) => m.id !== '1503')?.id
  return id && c.encounter ? setEntry(c, chooseEntry(active, id)) : c
}
