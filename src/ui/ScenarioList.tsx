import { scenarios } from '../engine/presets'

export function ScenarioList() {
  return (
    <details className="fold scenarios">
      <summary>可复算的机制示例 · {scenarios.length} 组</summary>
      <p className="hint">点击示例在新标签页载入。公开录像对照见实战校验页。</p>
      {scenarios.map((d) => (
        <a key={d.key} target="_blank" rel="noreferrer" href={'/?case=' + d.key}>
          <b>{d.name} ↗</b>
          <small>{d.info}</small>
        </a>
      ))}
    </details>
  )
}
