import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Backpack,
  BookOpen,
  Check,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Compass,
  HardDrive,
  Gem,
  Layers,
  ListChecks,
  MousePointer2,
  Pencil,
  Search,
  Sparkles,
  Star,
  Undo2,
  Users,
  X,
} from 'lucide-react'
import type { Config } from '../engine/model'
import {
  addCone,
  boxConeCount,
  boxCones,
  boxHeroes,
  canHaveExRank,
  coneCategory,
  createBox,
  moveCone,
  setHero,
  type PersonalBox as Inventory,
} from '../engine/personalBox'
import { Avatar, ConeIcon, ElementIcon, PathIcon } from './Symbols'
import { matchesMember, normalizeSearch } from './RankingFilters'
import { BoxDial } from './BoxDial'
import {
  BoxBrowser,
  BoxInventory,
  GroupIcon,
  type BoxEdit,
  type BoxItem,
  type PickItem,
} from './BoxInventory'
import { BoxSetup, BoxGuide, BoxBackup, BoxConeRules } from './BoxGuide'
import { deferred } from './Deferred'
import { BoxGuideWorkspace } from './BoxGuideWorkspace'
import {
  boxGroups,
  boxKey,
  countBox,
  readBox,
  startBox,
  type BoxKind,
  type BoxMode,
  type BoxSession,
} from './boxSession'
import './personal-box.css'

function load() {
  try {
    const text = localStorage.getItem(boxKey)
    const session = text ? readBox(text) : undefined
    return { session, warning: text && !session ? '无法读取原有 BOX，重新录入会覆盖原记录。' : '' }
  } catch {
    return { session: undefined, warning: '本机保存不可用，请在离开前导出备份。' }
  }
}
const labels = { hero: '角色', cone: '光锥' }
type Dial = BoxEdit & { item: BoxItem; origin: { x: number; y: number } }

function Welcome({ kind, begin }: { kind: BoxKind; begin: (mode: BoxMode) => void }) {
  const hero = kind === 'hero'
  const guide = hero ? '引导我录入' : '引导我录入光锥'
  const self = hero ? '我自己录入' : '我自己录入光锥'
  return (
    <div className="bx-welcome">
      <div className="bx-deck" aria-hidden="true">
        <i />
        <i />
        <Star size={14} />
        <Sparkles size={21} />
        {(hero ? ['1213', '1001', '1308'] : ['23032', '23001', '23021']).map((id) => (
          <div key={id}>{hero ? <Avatar id={id} size={146} /> : <ConeIcon id={id} size={134} />}</div>
        ))}
      </div>
      <h2>{hero ? '登记我的角色' : '登记我的光锥'}</h2>
      <p>
        {hero
          ? '对照「星海同行」，按属性核对角色和星魂。'
          : '按命途核对光锥。普通四星默认叠 5 不限量。'}
      </p>
      <div className="bx-choices">
        <button className="primary" aria-label={guide} onClick={() => begin('guided')}>
          <Compass size={19} />
          {guide}
        </button>
        <button className="secondary" aria-label={self} onClick={() => begin('manual')}>
          <MousePointer2 size={18} />
          {self}
        </button>
      </div>
      <small>
        <HardDrive size={14} />
        进度自动保存在当前浏览器，可随时回来继续。
      </small>
    </div>
  )
}

function GroupPicker({ session, change }: { session: BoxSession; change: (i: number) => void }) {
  const { tab } = session,
    { index, checked } = session[tab]
  const active = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const el = active.current,
      parent = el?.parentElement
    if (!el || !parent) return
    const align = () => {
      parent.scrollLeft = el.offsetLeft - (parent.clientWidth - el.offsetWidth) / 2
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [index, tab])
  return (
    <div className="bx-groups" role="group" aria-label={tab === 'hero' ? '属性筛选' : '命途筛选'}>
      {boxGroups[tab].map((label, i) => (
        <button
          key={label}
          ref={i === index ? active : undefined}
          aria-pressed={i === index}
          onClick={() => change(i)}
          aria-label={label + (checked.includes(i) ? '，已核对' : '')}
        >
          <GroupIcon kind={tab} group={label} size={22} />
          {label}
          {checked.includes(i) && <Check size={14} className="bx-tick" />}
        </button>
      ))}
    </div>
  )
}

function Candidates({
  session,
  group,
  pick,
  openList,
  next,
}: {
  session: BoxSession
  group: string
  pick: PickItem
  openList: () => void
  next: () => void
}) {
  const { box, tab } = session,
    hero = tab === 'hero'
  const [search, filter] = useState('')
  const query = normalizeSearch(search.trim())
  const groups = boxGroups[tab],
    { index, checked } = session[tab]
  const last = groups.length === index + 1
  const all = hero
    ? boxHeroes.filter((c) => c.element === group)
    : boxCones.filter((c) => c.path === group)
  const registered = all.filter((c) => (hero ? box.heroes[c.id] : box.cones[c.id])).length
  const matches = all.filter((c) =>
    hero
      ? !box.heroes[c.id] && matchesMember(c.id, query)
      : normalizeSearch(c.name).replaceAll('!', '').includes(query.replaceAll('!', '')) ||
        c.id === query,
  )
  const label = hero ? '角色' : '光锥'
  return (
    <section className="bx-candidates" aria-label={label + '候选'}>
      <div className="bx-pane-top">
        <h2>
          {hero ? <Users size={18} /> : <Layers size={18} />}
          {group}
          {label}
          <span>
            已选 {registered}/{all.length}
          </span>
        </h2>
        <label className="bx-search">
          <Search size={16} />
          <input
            aria-label={'搜索本组' + label}
            value={search}
            placeholder={'搜索' + label}
            onChange={(e) => filter(e.currentTarget.value)}
          />
          {search && (
            <button aria-label="清空搜索" onClick={() => filter('')}>
              <X size={15} />
            </button>
          )}
        </label>
      </div>
      <div className="bx-grid-scroll">
        {matches.length ? (
          <div className="bx-grid" data-kind={tab}>
            {matches.map((item) => {
              const n = hero ? 0 : boxConeCount(box, item.id)
              const tag = hero ? '' : coneCategory(item.id)
              return (
                <button
                  key={item.id}
                  className="bx-candidate"
                  data-id={item.id}
                  aria-label={'登记' + item.name}
                  onClick={(e) => pick(e, item)}
                  title={item.name}
                >
                  <span className="bx-art" data-rarity={item.rarity}>
                    {hero ? <Avatar id={item.id} size={128} /> : <ConeIcon id={item.id} size={108} />}
                    <span className="bx-tiny">
                      {hero ? (
                        <ElementIcon name={group} size={18} />
                      ) : (
                        <PathIcon name={group} size={17} />
                      )}
                    </span>
                    {n > 0 && (
                      <span className="bx-owned-count">
                        <Check size={12} />
                        {n}
                      </span>
                    )}
                    {hero && canHaveExRank(item.id) && (
                      <span className="bx-ex-tag">
                        <Sparkles size={12} />
                        奇缘
                      </span>
                    )}
                    {!hero && tag !== '五星' && <span className="bx-category">{tag}</span>}
                  </span>
                  <span className="bx-name">{item.name}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="bx-waiting">
            <CheckCheck size={32} />
            {hero && registered === all.length ? '本属性的角色已全部登记' : '本组没有匹配的候选'}
            {search && (
              <button className="link" onClick={() => filter('')}>
                清空搜索
              </button>
            )}
          </div>
        )}
      </div>
      <div className="bx-next">
        <div className="bx-steps-count">
          <span>
            已核对 <b>{checked.length}</b> / {groups.length} {hero ? '属性' : '命途'}
          </span>
          <div>
            {groups.map((s, i) => (
              <i key={s} data-done={checked.includes(i)} />
            ))}
          </div>
        </div>
        <button className="secondary bx-mobile" onClick={openList}>
          <ListChecks size={16} />
          已登记 {countBox(box)[tab]}
        </button>
        <button className="primary" onClick={next}>
          <GroupIcon kind={tab} group={group} size={19} />
          {group}选完，{last ? (hero ? '去录光锥' : '查看 BOX') : '下一个'}
          <ArrowRight size={17} />
        </button>
      </div>
    </section>
  )
}

const BoxWarp = deferred(() => import('./BoxWarp').then((m) => m.BoxWarp))
const BoxFarm = deferred(() => import('./BoxFarm').then((m) => m.BoxFarm))
const lastGuide = 'hsr.box.guide.open.1'
export function PersonalBox({
  apply,
  visible,
  onRunning,
}: {
  apply: (config: Config) => void
  visible: boolean
  onRunning: (v: boolean) => void
}) {
  const [{ session, warning }, store] = useState(load)
  // 浏览页与录入进度分离，刷新或重新进入时不会自动进入编辑。
  const [page, setPage] = useState<BoxKind | 'edit' | 'guide' | 'farm' | 'warp'>(() => {
    try {
      const last = localStorage.getItem(lastGuide)
      if (
        session &&
        (last === '1' || last === 'farm' || last === 'warp') &&
        (Object.keys(session.box.heroes).length || Object.keys(session.box.cones).length)
      )
        return last === '1' ? 'guide' : last
    } catch {}
    return session?.tab ?? 'hero'
  })
  useLayoutEffect(() => {
    try {
      localStorage.setItem(
        lastGuide,
        page === 'guide' ? '1' : page === 'warp' || page === 'farm' ? page : '0',
      )
    } catch {}
  }, [page])
  const [heroId, setHeroId] = useState<string>()
  const [setup, setSetup] = useState<BoxMode>()
  const [guide, showGuide] = useState(false)
  const [coneRules, showConeRules] = useState(false)
  const [backup, showBackup] = useState(false)
  const [guideRunning, setRunning] = useState(false)
  const [farmRunning, setFarmRunning] = useState(false)
  const [warpRunning, setWarpRunning] = useState(false)
  const [warpVisited, visitWarp] = useState(page === 'warp')
  useLayoutEffect(() => {
    if (page === 'warp') visitWarp(true)
  }, [page])
  const running = guideRunning || farmRunning || warpRunning
  useLayoutEffect(() => {
    onRunning(running)
  }, [running, onRunning])
  const [restored, remount] = useState(0)
  const [dial, openDial] = useState<Dial>()
  const [undo, history] = useState<Inventory[]>([])
  const [mobileList, showList] = useState(false)
  const [recent, reveal] = useState<{ id: string; rank?: number }>()
  const editMode = page === 'edit',
    guideActive = page === 'guide',
    warpActive = page === 'warp',
    farmActive = page === 'farm'
  const tab = editMode || guideActive || farmActive || warpActive ? (session?.tab ?? 'hero') : page,
    hero = tab === 'hero'
  const state = session?.[tab],
    groups = boxGroups[tab],
    group = groups[state?.index ?? 0]
  const box = session?.box
  const counts = box && countBox(box)
  const browsing = !editMode && !!(counts?.hero || counts?.kinds)
  const summary = browsing && !guideActive && !farmActive && !warpActive
  const editing = editMode && !!state?.mode

  function save(next: BoxSession) {
    try {
      localStorage.setItem(boxKey, JSON.stringify(next))
      store({ session: next, warning: '' })
    } catch {
      store({ session: next, warning: '本机保存失败，离开前请先导出备份。' })
    }
  }
  function start(mode: BoxMode, full?: boolean) {
    if (!session && full === undefined) {
      setSetup(mode)
      return
    }
    const next = session ?? startBox(createBox(full!), tab, mode)
    setPage('edit')
    save({ ...next, tab, [tab]: { ...next[tab], mode }, finished: false })
    setSetup(undefined)
    showGuide(mode === 'guided')
  }
  function finish(next: BoxSession) {
    showList(false)
    reveal(undefined)
    setPage(next.tab)
    save({ ...next, finished: true })
  }
  function update(next: Inventory) {
    if (!editing || !session || !box || box === next) return
    history((list) => [...list.slice(-19), box])
    save({ ...session, box: next })
  }
  function undoEdit() {
    if (!editing || !session || !undo.length) return
    save({ ...session, box: undo[undo.length - 1] })
    history(undo.slice(0, -1))
  }
  function selectTab(kind: BoxKind) {
    setHeroId(undefined)
    showList(false)
    reveal(undefined)
    if (editMode && session) save({ ...session, tab: kind })
    else setPage(kind)
  }
  function change(i: number, advance = false) {
    if (!session || !state) return
    showList(false)
    reveal(undefined)
    const checked = advance ? [...new Set([...state.checked, state.index])] : state.checked
    const last = i >= groups.length
    const next = { ...session, [tab]: { ...state, checked, index: last ? state.index : i } }
    if (last && hero) save({ ...next, tab: 'cone' })
    else if (last) finish(next)
    else save(next)
  }
  const pick: PickItem = (e, item, edit) => {
    if (!editing) {
      if (summary && hero) setHeroId(item.id)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const origin = e.detail
      ? { x: e.clientX, y: e.clientY }
      : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    openDial({ item, ...edit, origin })
  }
  function select(level: number, extra: boolean) {
    if (!dial || !box) return
    const { item, rank } = dial
    const current = box.heroes[item.id]
    if (hero && current?.eidolon === level && current.exRank === extra) {
      openDial(undefined)
      return
    }
    const added = hero ? !box.heroes[item.id] : !rank
    update(
      hero
        ? setHero(box, item.id, level, extra)
        : rank
          ? moveCone(box, item.id, rank, level)
          : addCone(box, item.id, level),
    )
    if (added) reveal({ id: item.id, rank: hero ? undefined : level })
    openDial(undefined)
  }
  const coneNote = !hero && (
    <button
      type="button"
      className="bx-cone-note"
      aria-haspopup="dialog"
      title="查看光锥库存规则"
      onClick={() => showConeRules(true)}
    >
      普通四星 · 叠 5 不限量
      <CircleHelp size={14} />
    </button>
  )
  return (
    <div className="bx-page">
      <div className="bx-heading">
        <h1>
          <Backpack size={24} />
          我的 BOX
        </h1>
        <div className="bx-switch" role="group" aria-label="BOX 分类">
          {(['hero', 'cone'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={!guideActive && !farmActive && !warpActive && tab === k}
              aria-label={labels[k]}
              onClick={() => selectTab(k)}
            >
              {k === 'hero' ? <Users size={16} /> : <Layers size={16} />}
              {labels[k]}
              {counts && <small>{counts[k]}</small>}
            </button>
          ))}
          {browsing && (
            <button aria-pressed={guideActive} onClick={() => setPage('guide')}>
              <Compass size={16} />
              我的攻略
            </button>
          )}
          {browsing && (
            <button aria-pressed={warpActive} onClick={() => setPage('warp')}>
              <Sparkles size={16} />
              虚空抽卡
            </button>
          )}
          {browsing && (
            <button aria-pressed={farmActive} onClick={() => setPage('farm')}>
              <Gem size={16} />
              遗器推荐
            </button>
          )}
        </div>
        <div className="bx-actions">
          {box && !warning && (
            <small className="bx-saved">
              <Check size={14} />
              已保存至本机
            </small>
          )}
          {editing && (
            <button
              className="bx-tool"
              title="撤销上次修改"
              aria-label="撤销上次修改"
              disabled={!undo.length}
              onClick={undoEdit}
            >
              <Undo2 size={18} />
            </button>
          )}
          <button
            className="bx-tool"
            title="备份与恢复"
            aria-label="备份与恢复"
            onClick={() => showBackup(true)}
          >
            <HardDrive size={18} />
          </button>
          {editing && (
            <button className="bx-tool bx-guide-trigger" onClick={() => showGuide(true)}>
              <BookOpen size={17} />
              录入教学
            </button>
          )}
          {editMode && session && (
            <button className="bx-finish" onClick={() => finish(session)}>
              <CircleCheck size={16} />
              完成编辑
            </button>
          )}
          {browsing && session && (
            <button
              className="bx-finish"
              disabled={running}
              title={running ? '请先停止计算，再编辑库存' : undefined}
              onClick={() => {
                setHeroId(undefined)
                setPage('edit')
                save({ ...session, tab, finished: false })
              }}
            >
              <Pencil size={16} />
              编辑 BOX
            </button>
          )}
        </div>
      </div>
      {warning && (
        <p className="bx-warning" role="alert">
          {warning}
        </p>
      )}
      {browsing && box && (warpActive || warpVisited) && !(guideRunning || farmRunning) && (
        <BoxWarp
          key={'warp-' + restored + JSON.stringify(box)}
          box={box}
          visible={visible && warpActive}
          onRunning={setWarpRunning}
          apply={apply}
        />
      )}
      {warpActive && (guideRunning || farmRunning) && (
        <p className="bpg-note">
          正在计算本机攻略，完成后可比较抽卡收益。{' '}
          <button className="link" onClick={() => setPage(farmRunning ? 'farm' : 'guide')}>
            查看进度
          </button>
        </p>
      )}
      {warpRunning && (farmActive || guideActive || heroId) && (
        <p className="bpg-note">
          正在比较抽卡收益。{' '}
          <button
            className="link"
            onClick={() => {
              setHeroId(undefined)
              setPage('warp')
            }}
          >
            查看进度
          </button>
        </p>
      )}
      {browsing && box && !guideRunning && !warpRunning && (farmActive || farmRunning) && (
        <BoxFarm
          key={'farm-' + restored}
          box={box}
          onRunning={setFarmRunning}
          visible={visible && farmActive}
          apply={apply}
        />
      )}
      {farmActive && guideRunning && (
        <p className="bpg-note">
          我的攻略正在试算。完成后会自动整理成绩。{' '}
          <button className="link" onClick={() => setPage('guide')}>
            查看进度
          </button>
        </p>
      )}
      {farmRunning && (guideActive || heroId) && (
        <p className="bpg-note">
          正在补算遗器推荐用到的挑战。{' '}
          <button
            className="link"
            onClick={() => {
              setHeroId(undefined)
              setPage('farm')
            }}
          >
            查看进度
          </button>
        </p>
      )}
      {browsing && box && !farmRunning && !warpRunning && (
        <BoxGuideWorkspace
          key={restored}
          onRunning={setRunning}
          box={box}
          active={visible && guideActive}
          hero={visible ? heroId : undefined}
          closeHero={() => setHeroId(undefined)}
          apply={apply}
        />
      )}
      {summary && counts && (
        <div className="bx-summary">
          <div>
            <CheckCheck size={20} />共 {counts.hero} 个角色形态，{counts.kinds} 种光锥 · {counts.cone}{' '}
            份
          </div>
          {coneNote}
          {hero && counts.hero > 0 && <span>点击角色头像或姓名查看推荐队伍</span>}
        </div>
      )}
      {!browsing && !editing && <Welcome kind={tab} begin={start} />}
      {editing && session && state && (
        <>
          <GroupPicker session={session} change={change} />
          <div className="bx-reminder" key={group} role="status">
            {hero && <CircleHelp size={16} />}
            {hero ? (
              <span>
                换属性前，先在游戏左侧「角色列表」逐个点击带编号的头像取消选择，再只勾选<b>{group}</b>。
                <em>本页记录会保留。</em>
              </span>
            ) : (
              <span>
                背包筛选<b>{group}</b>。重复选择会增加数量。<em>相同叠影自动合并。</em>
              </span>
            )}
            {coneNote}
            {state.mode === 'guided' && (
              <button className="link" onClick={() => showGuide(true)}>
                查看图解
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        </>
      )}
      {(summary || editing) && session && box && (
        <div
          className={
            'bx-workspace' + (summary ? ' bx-overview' : '') + (mobileList ? ' bx-show-list' : '')
          }
        >
          {editing && state && (
            <Candidates
              key={tab + group}
              session={session}
              group={group}
              pick={pick}
              openList={() => showList(true)}
              next={() => change(state.index + 1, true)}
            />
          )}
          {summary ? (
            <BoxBrowser key={tab} kind={tab} box={box} pick={pick} update={update} />
          ) : (
            <BoxInventory
              key={tab}
              kind={tab}
              box={box}
              group={group}
              pick={pick}
              update={update}
              back={() => showList(false)}
              mobileOpen={mobileList}
              recent={recent}
            />
          )}
        </div>
      )}
      {setup && <BoxSetup close={() => setSetup(undefined)} pick={(full) => start(setup, full)} />}
      {guide && <BoxGuide kind={tab} group={group} close={() => showGuide(false)} />}
      {coneRules && <BoxConeRules close={() => showConeRules(false)} />}
      {backup && (
        <BoxBackup
          running={running}
          session={session}
          close={() => showBackup(false)}
          restore={(next) => {
            remount((n) => n + 1)
            history([])
            reveal(undefined)
            showList(false)
            showBackup(false)
            setHeroId(undefined)
            setPage(next.tab)
            save(next)
          }}
        />
      )}
      {dial && box && (
        <BoxDial
          kind={tab}
          id={dial.item.id}
          name={dial.item.name}
          origin={dial.origin}
          extraOnly={dial.extraOnly}
          initial={hero ? box.heroes[dial.item.id]?.eidolon : dial.rank}
          onSelect={select}
          onClose={() => openDial(undefined)}
        />
      )}
    </div>
  )
}
