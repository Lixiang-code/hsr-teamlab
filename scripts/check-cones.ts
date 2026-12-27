// 按实际装配跑回放与纯推演。木桩队伍用于检查接线、结算及重演，不能据此断言每个队伍的最优光锥。
import assert from 'node:assert/strict'
import {
  chars,
  cones,
  configSchema,
  defaultEncounter,
  identity,
  resolve,
  version,
} from '../src/engine/model'
import { grades } from '../src/engine/relicTypes'
import { planFor, rolePlans } from '../src/engine/relicPlans'
import { conesFor } from '../src/engine/conePlans'
import { middleSource } from '../src/engine/coneTypes'
import { newMember, newLineup } from '../src/engine/relics'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

const channel: Record<string, number> = {}
const changes: string[] = []
const names = new Map(cones.map((c) => [c.id, c.name]))
let cases = 0,
  events = 0
const rows = chars.flatMap(({ id, name, path }) =>
  rolePlans[id].map(({ key, title }) => {
    const source = middleSource(conesFor(id, key).mid)!
    if (key === 'main') channel[source] = (channel[source] ?? 0) + 1
    const company = ['1303', '1202', '1105', '1106']
      .filter((k) => identity(k) !== identity(id))
      .slice(0, 3)
      .map((k) => newMember(k))
    const loadouts = grades.map((grade) => {
      const m = newMember(id, grade, key),
        u = resolve(m)
      const adjusted = m.relicFit!.mains[0] !== planFor(id, key, grade).mains[0]
      if (adjusted) changes.push(name + ' · ' + title + ' / ' + grade)
      const c = configSchema.parse({
        ...newLineup(),
        team: [m, ...company],
        strategy: 'auto',
        cycles: 2,
        samples: 1,
        sp: 3,
        enemySpd: 100,
        enemyLevel: 95,
        encounter: {
          ...defaultEncounter(),
          enemies: Array.from({ length: 3 }, () => ({
            hp: 1e8,
            spd: 100,
            toughness: 100,
            weaknesses: [u.c.element],
            rawDamage: 850,
          })),
        },
      })
      const team = c.team.map(resolve),
        policy = candidates(team, false)[0]
      const replay = run(c, team, policy, 0, true)
      assert.ok(replay.events.every((e) => Number.isFinite(e.damage + e.energy + e.av + e.total)))
      assert.equal(u.passive, m.cone)
      assert.deepEqual({ ...replay, events: [], timeline: [] }, run(c, team, policy, 0, false))
      events += replay.events.length
      cases++
      return {
        grade,
        cone: m.cone,
        name: names.get(m.cone),
        rank: m.rank,
        body: m.relicFit!.mains[0],
        adjusted,
        spd: u.spd,
        atk: u.atk,
        hp: u.hp,
        def: u.def,
        crit: u.crit,
        cd: u.cd,
        err: u.err,
        break: u.break,
        events: replay.events.length,
      }
    })
    return { id, name, key, title, path, source, loadouts }
  }),
)
console.log(JSON.stringify({ version, cases, events, channel, changes, rows }, null, 2))
