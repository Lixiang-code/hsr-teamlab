import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { character, chars, identity } from '../engine/model'
import { Avatar } from './Symbols'
import { exactMemberName, matchesMember, normalizeSearch } from './RankingFilters'
import './rank-member-search.css'

export type FocusMember = { id: string; star?: number }
type Props = {
  keyword: string
  selected: FocusMember[]
  onChange: (keyword: string, selected: FocusMember[]) => void
  label: string
  placeholder: string
  single?: boolean
}
const levels = [undefined, 0, 1, 2, 3, 4, 5, 6]
const level = (star?: number) => (star === undefined ? '不限' : 'E' + star)

export function RankMemberSearch({ keyword, selected, onChange, label, placeholder, single }: Props) {
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(-1)
  const [editor, setEditor] = useState<string>()
  const box = useRef<HTMLInputElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const id = useId()
  const term = normalizeSearch(keyword)
  const editing = selected.find((m) => m.id === editor)
  const matches = useMemo(
    () =>
      term
        ? chars
            .filter(
              (c) =>
                matchesMember(c.id, term) &&
                (single ||
                  selected.length < 4 ||
                  selected.some((m) => identity(m.id) === identity(c.id))),
            )
            .sort((a, b) => Number(exactMemberName(b.id, term)) - Number(exactMemberName(a.id, term)))
        : [],
    [term, single, selected],
  )
  const options = open ? matches : []
  // 候选占用正常布局，等外部点击已经交给目标后再合起，避免按下和抬起之间控件位移。
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (
        e.target instanceof Node &&
        !box.current?.parentElement?.contains(e.target) &&
        !document.getElementById(id)?.contains(e.target)
      )
        setOpen(false)
    }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [open, id])
  const active = cursor >= 0 && cursor < options.length ? cursor : -1
  function focusStar() {
    requestAnimationFrame(() =>
      bar.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus(),
    )
  }
  function choose(hero: string, keyboard = false) {
    const slot = selected.findIndex((m) => identity(m.id) === identity(hero))
    const member = selected[slot]?.id === hero ? selected[slot] : { id: hero }
    const next = single
      ? [member]
      : slot < 0
        ? [...selected, member]
        : selected.map((m, i) => (i === slot ? member : m))
    setOpen(false)
    setCursor(-1)
    setEditor(hero)
    onChange('', next)
    box.current?.blur()
    if (keyboard) focusStar()
  }
  function remove(hero: string) {
    if (editor === hero) setEditor(undefined)
    onChange(
      keyword,
      selected.filter((m) => m.id !== hero),
    )
  }
  function setLevel(star: number | undefined) {
    onChange(
      keyword,
      selected.map((m) =>
        m.id !== editor ? m : star === undefined ? { id: m.id } : { id: m.id, star },
      ),
    )
  }
  function keys(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Tab') setOpen(false)
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'Backspace' && !keyword && selected.length) {
      e.preventDefault()
      remove(selected[selected.length - 1].id)
    } else if (e.key === 'Enter' && options.length) {
      e.preventDefault()
      choose(options[Math.max(0, active)].id, true)
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && matches.length) {
      e.preventDefault()
      setOpen(true)
      const next =
        active < 0
          ? e.key === 'ArrowDown'
            ? 0
            : matches.length - 1
          : (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      setCursor(next)
      requestAnimationFrame(() =>
        document.getElementById(id + '-' + next)?.scrollIntoView({ block: 'nearest' }),
      )
    }
  }
  function starKeys(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key === 'Escape') {
      setEditor(undefined)
      box.current?.focus()
      return
    }
    const dir =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0
    if (!dir && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? levels.length - 1
          : (index + dir + levels.length) % levels.length
    setLevel(levels[next])
    focusStar()
  }
  return (
    <>
      <div className="rk-search rms">
        <Search size={16} aria-hidden />
        <input
          type="search"
          ref={box}
          role="combobox"
          aria-label={label}
          placeholder={placeholder}
          value={keyword}
          maxLength={60}
          autoComplete="off"
          aria-controls={options.length ? id : undefined}
          aria-expanded={!!options.length}
          aria-autocomplete="list"
          aria-activedescendant={active < 0 ? undefined : id + '-' + active}
          onFocus={() => {
            setOpen(true)
            setCursor(-1)
          }}
          onClick={() => setOpen(true)}
          onKeyDown={keys}
          onChange={(e) => {
            setOpen(true)
            setCursor(-1)
            onChange(e.currentTarget.value, selected)
          }}
        />
        {keyword && (
          <button
            type="button"
            aria-label="清空搜索文字"
            className="rms-clear"
            onClick={() => {
              onChange('', selected)
              box.current?.focus()
            }}
          >
            <X size={15} aria-hidden />
          </button>
        )}
      </div>
      {!!options.length && (
        <div id={id} className="rms-options" role="listbox" aria-label="匹配的角色">
          {options.map((c, i) => (
            <button
              key={c.id}
              id={id + '-' + i}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={active === i}
              aria-label={c.name}
              data-member={c.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(c.id)}
            >
              <Avatar id={c.id} size={30} />
              <span>{c.name}</span>
              <small>{c.path}</small>
            </button>
          ))}
        </div>
      )}
      {!!selected.length && (
        <div className="rms-filters">
          <div className="rms-chips" role="group" aria-label="已选角色">
            {selected.map(({ id: hero, star }) => {
              const name = character(hero).name
              return (
                <span
                  key={hero}
                  className="rms-chip"
                  data-member={hero}
                  data-star={star}
                  data-active={editor === hero}
                >
                  <button
                    type="button"
                    className="rms-edit"
                    aria-expanded={editor === hero}
                    aria-label={name + '，星魂' + level(star)}
                    onClick={(e) => {
                      setEditor(editor === hero ? undefined : hero)
                      if (!e.detail && editor !== hero) focusStar()
                    }}
                  >
                    <Avatar id={hero} size={24} />
                    <span>{name}</span>
                    <b>{level(star)}</b>
                    <ChevronDown size={13} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="rms-remove"
                    aria-label={'移除' + name}
                    onClick={() => remove(hero)}
                  >
                    <X size={14} aria-hidden />
                  </button>
                </span>
              )
            })}
            {selected.length > 1 && (
              <button
                type="button"
                className="rms-reset"
                onClick={() => {
                  setEditor(undefined)
                  onChange(keyword, [])
                }}
              >
                清空角色
              </button>
            )}
          </div>
          {editing && (
            <div
              className="rms-stars"
              role="group"
              aria-label={character(editing.id).name + '星魂'}
              ref={bar}
            >
              <span>星魂</span>
              {levels.map((star, i) => (
                <button
                  key={level(star)}
                  type="button"
                  aria-pressed={editing.star === star}
                  onClick={() => setLevel(star === editing.star ? undefined : star)}
                  onKeyDown={(e) => starKeys(e, i)}
                >
                  {level(star)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}
