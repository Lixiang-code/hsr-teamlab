import { writeFileSync } from 'node:fs'
import { cases, collect, periods, realNodes, type Period } from './targetSamples'
import type { Reference } from './fitTargets'

export function sampleReferences(mode: Period): Reference[] {
  const stages = realNodes(mode)
  return [...cases(false), ...cases(true)].map((spec) => ({
    hero: spec.line.id,
    grade: spec.grade,
    nodes: stages.map((s) => s.id),
    real: stages.map((stage) => collect(stage, spec, 2)),
  }))
}
const mode = periods.find((x) => x === process.argv[2])
if (mode && process.argv[3])
  writeFileSync(process.argv[3], JSON.stringify(sampleReferences(mode)) + '\n')
