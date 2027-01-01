import { benchGrades } from '../engine/teamBench'
import { activeList, activeSeasons } from './seasonOrder'

const storage = 'hsr.box.guide.settings.1'
export function guideSettings() {
  let prev: Record<string, string> = {}
  try {
    prev = JSON.parse(localStorage.getItem(storage) ?? '{}') ?? {}
  } catch {}
  return normalizeGuideSettings(prev)
}

export function normalizeGuideSettings(prev: Record<string, unknown>) {
  const modes = activeSeasons()
  const mode = modes.find((s) => s.mode === prev.mode)?.mode ?? modes[0].mode
  const scope =
    typeof prev.scope === 'string' &&
    [
      'pair',
      'trio',
      ...activeList()
        .filter((t) => t.mode === mode)
        .map((t) => t.id),
    ].includes(prev.scope)
      ? prev.scope
      : 'trio'
  const grade = benchGrades.find((x) => x === prev.grade) ?? '中'
  return { mode, scope: mode === 'king' && scope === 'pair' ? 'trio' : scope, grade }
}

// 每种玩法记住自己的分路与遗器档。换期后失效的单节点回到默认范围，其他玩法保留。
export function hasModeSettings(mode: ReturnType<typeof guideSettings>['mode']) {
  try {
    return !!localStorage.getItem(storage + '.' + mode)
  } catch {
    return false
  }
}
export function modeSettings(
  mode: ReturnType<typeof guideSettings>['mode'],
  grade: ReturnType<typeof guideSettings>['grade'],
) {
  try {
    const saved = JSON.parse(localStorage.getItem(storage + '.' + mode) ?? 'null')
    if (saved?.mode === mode) return normalizeGuideSettings(saved)
  } catch {}
  return normalizeGuideSettings({ mode, grade })
}

export function saveGuideSettings(next: ReturnType<typeof guideSettings>) {
  try {
    localStorage.setItem(storage, JSON.stringify(next))
    localStorage.setItem(storage + '.' + next.mode, JSON.stringify(next))
  } catch {}
}
