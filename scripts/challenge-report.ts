// 只导出用于面板与选项核对的资料，不执行推演。
import { allStages, neutralSources, healthBars, modes, modeNames } from '../src/engine/stages'
import { enemyCatalog } from '../src/engine/enemyCatalog'
import { version, resolve, cones } from '../src/engine/model'
import { preselected } from '../src/engine/choices'
import { asEnemyName } from '../src/engine/challengeAS'
import { assignmentGroups } from '../src/engine/assignmentGroups'
const stages = allStages.map((s) => ({
  id: s.id,
  mode: s.peak ? '异相仲裁' : modeNames[s.mode],
  ...(s.peak ? { peak: s.peak } : {}),
  name: s.name,
  neutral: !!s.neutral,
  limit: s.limit,
  level: s.level,
  note: s.note,
  caveat: s.caveat,
  source: s.source,
  choices: s.choices,
  waves: s.waves.map((w, i) => {
    const actors = w.concat(s.reserves?.[i] ?? [])
    const names = w.map((x) =>
      x.enemyId
        ? (asEnemyName(s.id, x.enemyId) ?? enemyCatalog[x.enemyId].name)
        : x.rank === 'elite'
          ? '通用精英'
          : '通用敌人',
    )
    const average = (key: 'spd' | 'toughness' | 'rawDamage') =>
      actors.reduce((n, v) => n + v[key], 0) / actors.length
    return {
      names,
      initial: w.length,
      pool: actors.length,
      hp: actors.flatMap(healthBars).reduce((s, x) => s + x, 0),
      spd: average('spd'),
      toughness: average('toughness'),
      raw: average('rawDamage'),
    }
  }),
}))
const decisions = preselected().map((d) => ({
  ...d,
  options: d.options.map((o) => ({
    label: o.label,
    detail: o.detail,
    team: o.team.map((m) => {
      const x = resolve(m)
      return {
        name: x.c.name,
        cone: cones.find((c) => c.id === m.cone)?.name,
        rank: m.rank,
        eidolon: m.eidolon ?? 0,
        exRank: !!m.exRank,
        grade: m.relicFit?.grade,
        spd: x.spd,
      }
    }),
  })),
}))
console.log(
  JSON.stringify(
    {
      version,
      stages,
      decisions,
      groups: assignmentGroups,
      reference: Object.fromEntries([
        ...modes.map((mode) => [
          modeNames[mode],
          neutralSources(mode).map((s) => ({ id: s.id, name: s.name, source: s.source })),
        ]),
        [
          '异相仲裁 · 绝境',
          neutralSources('king', true).map((s) => ({ id: s.id, name: s.name, source: s.source })),
        ],
      ]),
    },
    null,
    2,
  ),
)
