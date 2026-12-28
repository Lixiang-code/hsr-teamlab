import { useState } from 'react'
import type { Stage } from '../engine/stageTypes'
import report from '../../docs/target-calibration.json'
import { fmt, stat } from './numbers'
import './calibration-check.css'

// 展开只读取随面板一起发布的检验统计，不在玩家设备上运行校准。
export function CalibrationCheck({ stage }: { stage: Stage }) {
  const [open, toggle] = useState(false)
  const key = stage.mode === 'king' && stage.hard ? 'plight' : stage.mode
  const {
    validation: { reference, fitted },
    panel,
  } = report.profiles[key]
  const metrics = [
    ['完成比例', 'progress', '%'],
    ['清场率', 'win', '%'],
    ['每百 AV 敌方行动', 'attacks', ''],
    ['每百 AV 承伤', 'taken', ''],
    ['首次击破', 'first', ' AV'],
    ['击破覆盖', 'broken', '%'],
    ['平均在场目标', 'targets', ''],
  ] as const
  const count = report.testTeams * report.testSamples
  return (
    <details className="cal-check" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>查看校准对照</summary>
      {open && (
        <>
          <table>
            <thead>
              <tr>
                <th>检验队</th>
                <th>实关模拟</th>
                <th>通用靶</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([label, id, unit]) => (
                <tr key={id}>
                  <th>{label}</th>
                  {[reference, fitted].map((s, i) => (
                    <td key={i}>
                      {id === 'taken' ? fmt(s[id]) : stat(s[id] * (unit === '%' ? 100 : 1))}
                      {unit}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <small>
            另取 {report.styles.length} 队，各试中、高两档，共 {count * panel.sources.length} 场实关、
            {count} 场通用靶。按完整时限复测，非游戏实测。
            {!fitted.win || !reference.win ? '有一侧未观察到清场，通关用时待核。' : ''}
          </small>
          <small>
            完成比例按扣血进度计算，虚构实关按积分折算。首次击破缺失时按结束时刻计，最多补到 300
            AV。各项为多队汇总，单队可能有较大差异。
          </small>
        </>
      )}
    </details>
  )
}
