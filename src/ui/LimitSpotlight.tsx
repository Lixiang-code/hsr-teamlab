import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Trophy, Zap, Crosshair, Sparkles } from 'lucide-react'
import { compareRecord } from '../engine/outfitStudy'
import { chances, type LimitRoute, type LimitState } from '../engine/limitSearch'
import { fmt, stat } from './common'
import './limit-spotlight.css'

type Burst = { title: string; change: string; kind: 'record' | 'sprint' | 'ready'; key: number }
const interval = 3000
function improvement(s: LimitState, r: LimitRoute, prev?: LimitRoute) {
  const first = s.goal != null && chances(s, r).reached && (!prev || !chances(s, prev).reached)
  if (!prev) return { title: first ? '目标达成' : '首轮成绩', change: '方案 ' + r.id }
  const { key, delta } = compareRecord(r.best, prev.best, s.rule)
  if (!(delta > 0)) return
  const change =
    key === 'score'
      ? '+' + fmt(delta) + ' 分'
      : key === 'av'
        ? delta < 0.05
          ? '快不到 0.1 行动值'
          : '快 ' + stat(delta) + ' 行动值'
        : key === 'cycles'
          ? '少用 ' + fmt(delta) + ' 轮'
          : key === 'clear'
            ? '首次通关'
            : key === 'hp'
              ? '敌方生命 −' + fmt(delta)
              : '伤害 +' + fmt(delta)
  const title = first
    ? '目标达成'
    : key === 'clear'
      ? '突破关卡'
      : key === 'av'
        ? '刷新用时'
        : key === 'hp'
          ? '更进一步'
          : key === 'peak'
            ? '伤害新高'
            : '刷新纪录'
  return { title, change }
}

// 只跟踪最高成绩。方案数、复测和存档更新都不会让三秒计时重新开始。
export function LimitSpotlight({ s, score }: { s: LimitState; score: string }) {
  const best = s.routes[0]
  const previous = useRef(best)
  const [beat, setBeat] = useState<Burst>({
    kind: 'ready',
    title: best ? '继续冲刺' : '正在搜索',
    change: '',
    key: 0,
  })
  const timer = useRef<number | undefined>(undefined)
  function restart() {
    window.clearInterval(timer.current)
    timer.current = window.setInterval(() => {
      setBeat((last) => ({ title: '继续冲刺', change: '', kind: 'sprint', key: last.key + 1 }))
    }, interval)
  }
  useEffect(() => {
    restart()
    return () => window.clearInterval(timer.current)
  }, [])
  useLayoutEffect(() => {
    if (!best) return
    const gain = improvement(s, best, previous.current)
    previous.current = best
    if (!gain) return
    restart()
    setBeat((last) => ({ ...gain, kind: 'record', key: last.key + 1 }))
  }, [best, s])
  const record = beat.kind === 'record'
  return (
    <div className="limit-spotlight" data-kind={beat.kind} data-pulse={beat.key}>
      <div key={beat.key} className="ls-scene">
        <div className="ls-trails" aria-hidden="true" />
        <div className="ls-ripple" aria-hidden="true" />
        <div className="ls-sparks" aria-hidden="true">
          {Array.from({ length: 32 }, (_, i) => {
            const x = (i % 2 ? -1 : 1) * (18 + ((i * 29) % 43)),
              y = (((i * 37) % 101) - 50) * 1.65
            return (
              <i
                key={i}
                style={
                  {
                    '--x': x + 'cqw',
                    '--y': y + 'px',
                    '--d': ((i * 47) % 230) + 'ms',
                    '--turn': i * 47 + 'deg',
                  } as CSSProperties
                }
              />
            )
          })}
        </div>
        <div className="ls-center">
          <span className="ls-medal" aria-hidden="true">
            {record ? <Trophy /> : best ? <Zap /> : <Crosshair />}
          </span>
          <div className="ls-content">
            <div className="ls-title">
              <Sparkles size={15} />
              {beat.title}
            </div>
            <b className="ls-value">{score}</b>
          </div>
          <div className="ls-gain">
            {record ? beat.change : best ? '当前最佳 · 方案 ' + best.id : '首轮试算中'}
          </div>
        </div>
        <div className="ls-streak" aria-hidden="true" />
      </div>
      <span className="ls-announcement" role="status" aria-atomic="true">
        {record ? beat.title + '，' + score + '，' + beat.change : ''}
      </span>
    </div>
  )
}
