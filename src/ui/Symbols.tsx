import { useState, useCallback, type ReactNode, type SyntheticEvent } from 'react'
import {
  CircleAlert,
  Sparkles,
  Swords,
  Heart,
  Shield,
  Gauge,
  Crosshair,
  Orbit,
  Zap,
  Battery,
  HeartPulse,
  Target,
  Sword,
  Laugh,
  ShieldCheck,
  Flame,
  Snowflake,
  Wind,
  Hexagon,
  Atom,
  Gem,
  type LucideIcon,
} from 'lucide-react'
import { character } from '../engine/model'
import { Modal } from './common'
import './symbols.css'
declare const __HSR_LOCAL_ART__: boolean
const localArt = typeof __HSR_LOCAL_ART__ !== 'undefined' && __HSR_LOCAL_ART__
const statIcons: Record<string, LucideIcon> = {
  hp: Heart,
  atk: Sword,
  def: Shield,
  spd: Gauge,
  crit: Crosshair,
  cd: Sparkles,
  err: Battery,
  energy: Zap,
  heal: HeartPulse,
  res: ShieldCheck,
  ehr: Target,
  break: Hexagon,
  elation: Laugh,
}
const elementIcons: Record<string, LucideIcon> = {
  物理: Hexagon,
  火: Flame,
  风: Wind,
  冰: Snowflake,
  雷: Zap,
  量子: Orbit,
  虚数: Atom,
}
function initials(id: string, name: string, subtitle: string) {
  if (id.startsWith('80')) return '主' + subtitle.slice(0, 1)
  if (id === '1506') return '999'
  if (id === '1224') return '巡三'
  if (id === '1510') return '启行'
  if (id === '1512') return '晴歌'
  if (id === '1513') return '戏浪'
  return name.replace(/[·•★]/g, '').slice(0, 2)
}
export const elements: Record<string, string> = {
  物理: 'Physical',
  火: 'Fire',
  冰: 'Ice',
  雷: 'Thunder',
  风: 'Wind',
  量子: 'Quantum',
  虚数: 'Imaginary',
}
export const paths: Record<string, string> = {
  毁灭: 'Warrior',
  巡猎: 'Rogue',
  智识: 'Mage',
  同谐: 'Shaman',
  虚无: 'Warlock',
  存护: 'Knight',
  丰饶: 'Priest',
  记忆: 'Memory',
  欢愉: 'Elation',
}
const statLabel: Record<string, string> = {
  hp: '生命',
  atk: '攻击',
  def: '防御',
  spd: '速度',
  crit: '暴击率',
  cd: '暴击伤害',
  err: '能量恢复效率',
  energy: '能量',
  heal: '治疗量',
  res: '效果抵抗',
  ehr: '效果命中',
  break: '击破特攻',
  elation: '欢愉度',
  bonus: '伤害加成',
}
const names: Record<string, string> = {
  暴击: 'crit',
  暴伤: 'cd',
  爆伤: 'cd',
  暴击伤害: 'cd',
  暴击率: 'crit',
  能量恢复: 'err',
  充能效率: 'err',
  充能: 'err',
  增伤: 'bonus',
  属性伤害: 'bonus',
  生命值: 'hp',
  击破: 'break',
  治疗: 'heal',
  防御力: 'def',
  攻击力: 'atk',
  ...Object.fromEntries(Object.entries(statLabel).map(([k, v]) => [v, k])),
}
export const elementTone: Record<string, string> = {
  物理: '#8899b1',
  火: '#ed7757',
  风: '#43b49f',
  冰: '#519fdd',
  雷: '#b486d7',
  量子: '#7e83d9',
  虚数: '#e3ab4d',
}
type Picture = { id: string; size?: number }
// 这些小头像的来源文件本身是灰度图。沿用相同形态的彩色原画，由圆形容器裁切。
const usePortrait = new Set([
  '1004',
  '1005',
  '1006',
  '1102',
  '1205',
  '1212',
  '1217',
  '1306',
  '1307',
  '1310',
])
export function avatarSource(id: string, size: number) {
  return resource(size < 100 && !usePortrait.has(id) ? 'face' : 'character', id)
}
function resource(type: string, id: string) {
  const webp = type === 'face' || (type === 'cone' && ['23066', '23067'].includes(id))
  return '/icons/' + type + '/' + id + (webp ? '.webp' : '.png')
}
declare const __HSR_ICON_SOURCES__: Record<string, [string, ...number[]]>
const iconSources = typeof __HSR_ICON_SOURCES__ === 'undefined' ? undefined : __HSR_ICON_SOURCES__

function originalOnError({ currentTarget }: SyntheticEvent<HTMLImageElement>) {
  // 页面打开期间发版时，新服务可能不再持有旧哈希。只回退这张图。
  if (currentTarget.srcset) currentTarget.removeAttribute('srcset')
}

function imageSource(src: string, size: number) {
  const variants = iconSources?.[src]
  if (!variants) return { src }
  const [hash, ...widths] = variants
  const stem = '/assets' + src.slice(0, src.lastIndexOf('.'))
  const srcSet = widths.map((w) => stem + '-' + w + '-' + hash + '.webp ' + w + 'w').join(', ')
  return { srcSet, sizes: 'auto, ' + size + 'px', src, onError: originalOnError }
}

// 原生懒加载在快速网络上会提前读取数屏。长列表只预取视野前后约两行的图片。
let nearby: IntersectionObserver | undefined
const waiting = new WeakMap<Element, () => void>()
function ListImage({ src, size, className }: { src: string; size: number; className?: string }) {
  const [ready, show] = useState(typeof IntersectionObserver === 'undefined')
  const watch = useCallback((el: HTMLImageElement | null) => {
    if (!el) return
    nearby ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          waiting.get(entry.target)?.()
          nearby?.unobserve(entry.target)
        }
      },
      { rootMargin: '260px 0px' },
    )
    waiting.set(el, () => show(true))
    nearby.observe(el)
    return () => {
      nearby?.unobserve(el)
      waiting.delete(el)
    }
  }, [])
  return (
    <img
      className={className}
      width={size}
      height={size}
      ref={ready ? undefined : watch}
      loading="lazy"
      decoding="async"
      alt=""
      {...(ready ? imageSource(src, size) : {})}
    />
  )
}
export function Avatar({
  id,
  size = 40,
  defer = false,
}: {
  id: string
  size?: number
  defer?: boolean
}) {
  const c = character(id)
  return (
    <span
      className="hsr-face"
      aria-hidden="true"
      style={{ width: size, height: size, '--tint': elementTone[c?.element] } as React.CSSProperties}
    >
      {localArt ? (
        size >= 100 || defer ? (
          <ListImage src={avatarSource(id, size)} size={size} />
        ) : (
          <img loading="lazy" decoding="async" alt="" {...imageSource(avatarSource(id, size), size)} />
        )
      ) : (
        <span className="hsr-monogram" style={{ fontSize: Math.max(8, Math.round(size * 0.32)) }}>
          {initials(id, c.name, c.path)}
        </span>
      )}
    </span>
  )
}
export function ConeIcon({ id, size = 40 }: Picture) {
  return localArt && id ? (
    <ListImage className="hsr-cone" src={resource('cone', id)} size={size} />
  ) : (
    <Swords size={size} aria-hidden />
  )
}
export function SetIcon({ id, size = 36 }: Picture) {
  return localArt && id ? (
    <img
      className="hsr-set"
      {...imageSource(resource('set', id), size)}
      width={size}
      height={size}
      decoding="async"
      loading="lazy"
      alt=""
    />
  ) : (
    <Sparkles size={size} aria-hidden />
  )
}
export function ElementIcon({ name, size = 21 }: { name: string; size?: number }) {
  if (!localArt) {
    const Icon = elementIcons[name] ?? Gem
    return <Icon size={size} aria-label={name} color={elementTone[name]} className="hsr-el" />
  }
  return elements[name] ? (
    <img
      title={name}
      aria-label={name}
      className="hsr-el"
      loading="lazy"
      decoding="async"
      {...imageSource(resource('element', elements[name]), size)}
      alt=""
      width={size}
      height={size}
    />
  ) : null
}
export function PathIcon({ name, size = 20 }: { name: string; size?: number }) {
  if (!localArt) return <Gem aria-label={name} size={size} className="hsr-generic" />
  return paths[name] ? (
    <img
      title={name}
      aria-label={name}
      className="hsr-ink"
      loading="lazy"
      decoding="async"
      {...imageSource(resource('path', paths[name]), size)}
      alt=""
      width={size}
      height={size}
    />
  ) : null
}
export function StatIcon({ name, size = 17 }: { name: string; size?: number }) {
  const label = name
    .replace(/固定|百分比|提高|加成$|[%％（）()]/g, '')
    .replace(/Pct$/, '')
    .trim()
  const key = names[label] ?? names[name] ?? label
  if (elements[label]) return <ElementIcon name={label} size={size} />
  if (!localArt) {
    const Icon = statIcons[key] ?? Swords
    return <Icon className="hsr-generic hsr-stat" aria-label={statLabel[key] ?? label} size={size} />
  }
  return statLabel[key] && key !== 'bonus' ? (
    <img
      className="hsr-ink hsr-stat"
      loading="lazy"
      decoding="async"
      {...imageSource(resource('stat', key), size)}
      title={statLabel[key]}
      alt=""
      width={size}
      height={size}
    />
  ) : (
    <Swords className="hsr-generic" size={size} aria-hidden />
  )
}
export function Traits({ id }: { id: string }) {
  const c = character(id)
  return (
    <span className="hsr-traits">
      <ElementIcon name={c.element} size={19} />
      {c.element}
      <PathIcon name={c.path} size={17} />
      {c.path}
    </span>
  )
}
export function Hint({ title, children }: { title: string; children: ReactNode }) {
  const [on, show] = useState(false)
  return (
    <>
      <button
        type="button"
        title={title}
        className="hsr-hint"
        aria-label={'说明 · ' + title}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          show(true)
        }}
      >
        <CircleAlert size={16} />
      </button>
      {on && (
        <Modal title={title} close={() => show(false)}>
          <div className="hsr-help">{children}</div>
        </Modal>
      )}
    </>
  )
}
