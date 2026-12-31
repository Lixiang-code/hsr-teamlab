import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, FileDown, FileUp, Sparkles, UserRoundPen } from 'lucide-react'
import { Modal, download } from './common'
import { collectGuideBackup, inspectGuideBackup, restoreGuideBackup } from './boxGuideBackup'
import {
  boxGroups,
  countBox,
  exportBox,
  readBoxBackup,
  type BoxKind,
  type BoxSession,
} from './boxSession'

export function BoxConeRules({ close }: { close: () => void }) {
  return (
    <Modal title="光锥库存规则" className="bx-modal bx-cone-rules" close={close}>
      <h3>默认可用</h3>
      <p>
        普通四星光锥默认叠 5，不限量。任务光锥各 1 份叠
        5。这两类无需登记，不计入「已登记」的种类和份数。
      </p>
      <h3>按登记使用</h3>
      <p>「舞！舞！舞！」、大月卡、活动、黑塔商店和其他五星光锥，均按登记的叠影和份数计算。</p>
      <p className="bx-muted">
        黑塔商店和活动光锥跨队各限 1 份。选择「4 星全满」会预填叠 5，可以单独修改或移除。
      </p>
    </Modal>
  )
}

export function BoxSetup({ pick, close }: { pick: (full: boolean) => void; close: () => void }) {
  return (
    <Modal className="bx-modal bx-start" title="你的四星角色都满魂了吗？" close={close}>
      <p>选择一种起点。预填的角色和光锥也可以逐个修改。</p>
      <button className="bx-start-card" onClick={() => pick(true)} aria-label="4 星全满">
        <Sparkles size={22} />
        <span>
          <strong>4 星全满</strong>
          <small>所有四星角色和开拓者各形态按 6 魂登记。黑塔商店和活动光锥各填 1 份叠 5。</small>
        </span>
        <ArrowRight size={19} />
      </button>
      <button className="bx-start-card" onClick={() => pick(false)} aria-label="4 星不满">
        <UserRoundPen size={22} />
        <span>
          <strong>4 星不满</strong>
          <small>从空白开始，按实际持有情况录入角色、星魂和光锥。</small>
        </span>
        <ArrowRight size={19} />
      </button>
      <p className="bx-muted">
        两种方式都默认普通四星光锥叠 5 不限量，任务光锥各 1 份叠
        5。大月卡光锥和「舞！舞！舞！」需单独登记。
      </p>
    </Modal>
  )
}

type Lesson = {
  title: string
  hint: string
  picture: string
  focus: [number, number, number, number]
  detail?: string
}
function lessons(kind: BoxKind, group: string): Lesson[] {
  return kind === 'hero'
    ? [
        {
          title: '打开「星海同行」',
          hint: '在游戏的「漫游签证」切到「角色展示」，点右下方的五人展示区。',
          picture: 'passport',
          focus: [19, 38, 78, 59],
        },
        {
          title: '在游戏左侧「角色列表」取消选择',
          hint: '逐个点击带编号的头像，直到编号全部消失。右侧只能查看，无法取消选择。筛选会保留已选角色，每次换属性前都要先做这一步。',
          picture: 'character-list',
          focus: [3.9, 22.6, 22.4, 36.8],
        },
        {
          title: '按属性筛选',
          hint:
            '点击游戏左下角的漏斗，只勾选「' + group + '」，然后确认。按从左到右、从上到下的顺序核对。',
          picture: 'elements',
          detail: 'character-filter',
          focus: [4, 20, 14.5, 68],
        },
        {
          title: '对照左上角的星魂数字',
          hint: '游戏左侧每次最多选 5 人。按右侧头像左上角的数字录入星魂。遇到奇缘星魂确认时，数字下方有特殊图标就选「有」，否则选「没有」。',
          picture: 'companions',
          focus: [37, 17, 6.5, 22],
        },
      ]
    : [
        {
          title: '在背包里打开「光锥」',
          hint: '点背包顶部的光锥图标。只需核对五星、大月卡、活动光锥和「舞！舞！舞！」。',
          picture: 'inventory',
          focus: [47, 1, 9, 18],
        },
        {
          title: '按命途筛选',
          hint:
            '点击左下角的漏斗，只勾选「' + group + '」并确认。按游戏里从左到右、从上到下的顺序录入。',
          picture: 'paths',
          detail: 'cone-filter',
          focus: [4, 18, 14.5, 71],
        },
        {
          title: '核对每份光锥的叠影',
          hint: '看光锥左侧的罗马数字，Ⅰ 至 Ⅴ 对应叠影 1 至 5。重复选择会增加一份，也可在已登记区直接修改数量。',
          picture: 'ranks',
          focus: [1, 13, 7, 11],
        },
      ]
}

export function BoxGuide({ kind, group, close }: { kind: BoxKind; group: string; close: () => void }) {
  const [i, step] = useState(0)
  const pages = lessons(kind, group)
  const page = pages[i]
  const [x, y, w, h] = page.focus
  const last = i === pages.length - 1
  const index = boxGroups[kind].findIndex((name) => name === group)
  return (
    <Modal
      className="bx-modal bx-guide"
      title={(kind === 'hero' ? '角色' : '光锥') + '录入教学'}
      close={close}
      wide
    >
      <div className="bx-steps">
        {pages.map((p, j) => (
          <button
            key={p.title}
            aria-current={j === i ? 'step' : undefined}
            aria-label={p.title}
            onClick={() => step(j)}
            data-reached={j <= i}
          />
        ))}
      </div>
      <div className="bx-lesson" aria-live="polite">
        <h3>
          <span>
            {i + 1} / {pages.length}
          </span>
          {page.title}
        </h3>
        <p>{page.hint}</p>
        <div className="bx-picture" key={page.title}>
          <div
            className={
              page.detail ? 'bx-detail' : page.picture === 'character-list' ? 'bx-character-list' : ''
            }
          >
            <img
              src={'/box-guide/' + (page.detail ?? page.picture) + '.webp'}
              alt={page.detail ? '游戏左下角的筛选入口' : page.title}
            />
            {/* 左侧列表每行四张，仅框出原图中带编号的五张头像。 */}
            {Array.from({ length: page.picture === 'character-list' ? 5 : 1 }, (_, n) => (
              <i
                key={n}
                style={{
                  left: x + (n % 4) * 23 + '%',
                  top: y + Math.floor(n / 4) * 38.4 + '%',
                  width: w + '%',
                  height: h + '%',
                }}
              />
            ))}
          </div>
          {page.detail && (
            <div className="bx-filter-map">
              <img src={'/box-guide/' + page.picture + '.webp'} alt={'在筛选规则中选择' + group} />
              {/* 两张筛选截图都按两列排列，列宽相同，裁剪高度不同。 */}
              <i
                style={{
                  left: index % 2 ? '51%' : '10.4%',
                  top: 14.2 + Math.floor(index / 2) * (kind === 'hero' ? 17.7 : 16.6) + '%',
                  width: '39.5%',
                  height: kind === 'hero' ? '13.2%' : '12.4%',
                }}
              />
            </div>
          )}
        </div>
      </div>
      <div className="bx-guide-actions">
        <button className="link" onClick={() => (i ? step(i - 1) : close())}>
          {i > 0 && <ArrowLeft size={16} />}
          {i ? '上一步' : '跳过教学'}
        </button>
        <button className="primary" onClick={() => (last ? close() : step(i + 1))}>
          {last ? '开始录入' : '下一步'}
          <ArrowRight size={17} />
        </button>
      </div>
    </Modal>
  )
}

// 带试算的多赛期文件可能超过原来仅库存的 1 MiB 限制。
const maxBackupBytes = 192 * 1024 * 1024
type Preview = {
  session: BoxSession
  guide?: ReturnType<typeof inspectGuideBackup>
  incompatible: boolean
}

export function BoxBackup({
  session,
  running,
  close,
  restore,
}: {
  session?: BoxSession
  running: boolean
  close: () => void
  restore: (next: BoxSession) => void
}) {
  const file = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Preview>()
  const [include, setInclude] = useState(false)
  const [merge, setMerge] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, tell] = useState('')
  const counts = pending && countBox(pending.session.box)
  async function save() {
    if (!session || busy) return
    tell('')
    setError('')
    if (!include) {
      download('星轨推演室-BOX.json', exportBox(session))
      return
    }
    setBusy('正在整理各档试算数据…')
    try {
      const guide = await collectGuideBackup(session.box)
      const { count, runs } = inspectGuideBackup(guide, session.box)
      const text = exportBox(session, guide)
      if (new Blob([text]).size > maxBackupBytes) {
        setError('试算备份超过 192 MB，请先取消勾选，单独备份 BOX。')
        return
      }
      download('星轨推演室-BOX与试算.json', text)
      tell(
        count
          ? `已导出 ${count} 套方案，共 ${runs} 场试算。`
          : '已导出 BOX，当前库存没有已保存的试算。',
      )
    } catch {
      setError('无法导出本机试算。请检查浏览器存储权限，或取消勾选后单独导出 BOX。')
    } finally {
      setBusy('')
    }
  }
  async function load(input: HTMLInputElement) {
    const f = input.files?.[0]
    input.value = ''
    if (!f || busy) return
    setPending(undefined)
    tell('')
    setError('')
    setBusy('正在读取备份…')
    try {
      if (f.size > maxBackupBytes) {
        setError('备份文件超过 192 MB，无法读取。')
        return
      }
      const parsed = readBoxBackup(await f.text())
      if (!parsed) throw new Error()
      const preview: Preview = { session: parsed.session, incompatible: false }
      if (parsed.guide !== undefined) {
        try {
          preview.guide = inspectGuideBackup(parsed.guide, parsed.session.box)
        } catch {
          preview.incompatible = true
        }
      }
      setMerge(!!preview.guide?.count)
      setPending(preview)
    } catch {
      setError('无法读取此备份。请选择从「我的 BOX」导出的 JSON 文件。')
    } finally {
      setBusy('')
    }
  }
  async function confirm() {
    if (!pending || running || busy) return
    if (merge && pending.guide) {
      const { count } = pending.guide
      setBusy('正在合并试算数据…')
      setError('')
      try {
        await restoreGuideBackup(pending.guide.data, pending.session.box, (n) =>
          setBusy(`正在合并试算数据 · ${n} / ${count} 套`),
        )
      } catch {
        setError('试算未恢复，当前 BOX 未替换。请检查文件和浏览器可用空间，或取消勾选只恢复 BOX。')
        return
      } finally {
        setBusy('')
      }
    }
    restore(pending.session)
  }
  return (
    <Modal
      title="BOX 备份与恢复"
      close={() => {
        if (!busy) close()
      }}
      className="bx-modal"
    >
      {!pending && (
        <>
          <p>记录只保存在当前浏览器。清理网站数据或更换设备前，可以导出一份备份。</p>
          {session && (
            <label className="bx-archive-option">
              <input
                type="checkbox"
                aria-label="包含我的攻略试算数据"
                disabled={!!busy}
                checked={include}
                onChange={(e) => {
                  setInclude(e.currentTarget.checked)
                  tell('')
                  setError('')
                }}
              />
              <span>
                <strong>包含我的攻略试算数据</strong>
                <small>带上当前 BOX 各档、各关已保存的场次和复测建议，换设备后可继续试算。</small>
              </span>
            </label>
          )}
          {running && include && <p>试算进行中，想带走全部进度请先停止或等试算结束。</p>}
        </>
      )}
      {pending && counts && (
        <div className="bx-restore">
          <p>
            备份内有 {counts.hero} 个角色形态、{counts.kinds} 种光锥，共 {counts.cone} 份。
            {session && '恢复将替换当前 BOX。'}
          </p>
          {pending.incompatible && (
            <p role="alert">试算数据损坏或与当前版本、库存不兼容。仅可恢复 BOX。</p>
          )}
          {pending.guide && pending.guide.count > 0 && (
            <label className="bx-archive-option">
              <input
                type="checkbox"
                aria-label="同时恢复试算数据"
                checked={merge}
                disabled={!!busy}
                onChange={(e) => {
                  setMerge(e.currentTarget.checked)
                  setError('')
                }}
              />
              <span>
                <strong>同时恢复试算数据</strong>
                <small>
                  {pending.guide.count} 套方案 · {pending.guide.runs} 场 ·{' '}
                  {pending.guide.data.groups
                    .map(({ grade }) => (grade === '极高' ? '顶配' : grade + '配'))
                    .join('、')}
                </small>
                <small>同一方案保留场次更多的一份，不会清空其他试算。</small>
              </span>
            </label>
          )}
          {!!pending.guide?.skipped && (
            <p>隐藏分规则已修正，已跳过 {pending.guide.skipped} 套旧版银狼 LV.999 队伍成绩。</p>
          )}
          {!pending.incompatible && !pending.guide?.count && !pending.guide?.skipped && (
            <p>此备份仅含 BOX 和录入进度。</p>
          )}
          {running && <p role="alert">请先停止「我的攻略」试算，再恢复备份。</p>}
        </div>
      )}
      <div className="bx-backup">
        {session && !pending && (
          <button className="secondary" disabled={!!busy} onClick={save}>
            <FileDown size={17} />
            导出备份
          </button>
        )}
        <input
          hidden
          ref={file}
          type="file"
          accept=".json,application/json"
          onChange={(e) => load(e.target as HTMLInputElement)}
        />
        <button className="secondary" disabled={!!busy} onClick={() => file.current?.click()}>
          <FileUp size={17} />
          {pending ? '重新选择' : '选择备份文件'}
        </button>
        {pending && (
          <button className="primary" disabled={!!busy || running} onClick={confirm}>
            确认恢复
          </button>
        )}
      </div>
      {(busy || message) && <p role="status">{busy || message}</p>}
      {error && <p role="alert">{error}</p>}
      <p className="bx-muted">
        普通四星光锥按叠 5 不限量，任务光锥各 1 份叠 5。恢复后这些默认规则仍然生效。
      </p>
    </Modal>
  )
}
