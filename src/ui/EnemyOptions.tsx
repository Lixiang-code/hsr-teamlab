import { useState } from 'react'
import type { EnemySpec } from '../engine/model'
import { Num } from './common'
import { Plus, Trash2 } from 'lucide-react'

const elements: EnemySpec['weaknesses'] = ['物理', '火', '冰', '雷', '风', '量子', '虚数']
type Props = { enemy: EnemySpec; edit: (change: Partial<EnemySpec>) => void; historical: boolean }
export function EnemyOptions({ enemy, edit, historical }: Props) {
  const id = enemy.enemyId
  const [original] = useState(() =>
    enemy.variant === 'deerRebirth' ? {} : { phases: enemy.phases, phaseHP: enemy.phaseHP },
  )
  if (id && ['8015030', '5035012', '5014020', '5034010'].includes(id)) {
    const moon = id === '5035012',
      king = id === '5014020',
      phantom = id === '5034010'
    const name = moon ? '超银河欢愉魔术秀' : king ? '合金保姆' : phantom ? '幻身' : '三面合一'
    const data = historical ? undefined : enemy.support4
    const timed = !moon || data?.first != null || data?.interval != null
    const fields: [keyof NonNullable<EnemySpec['support4']>, string, number, number, number][] = []
    if (moon) fields.push(['shots', '轮盘射击上限', 4, 0, 10])
    if (!timed) fields.push(['initial', '初始充能 %', 0, 0, 100])
    else
      fields.push(
        ['first', '首次等待行动值', phantom ? 0 : 100, 0, 10000],
        ['interval', '后续间隔行动值', king || phantom ? 100 : 0, king || phantom ? 1 : 0, 10000],
      )
    if (phantom) fields.push(['ttl', '幻身归还行动值', 100, 1, 10000])
    if (king) fields.push(['basic', '普攻每目标伤害', 0, 0, 1e8])
    fields.push([
      'damage',
      king ? '强化每目标伤害' : phantom ? '幻身对本体伤害' : '支援每目标伤害',
      0,
      0,
      1e8,
    ])
    return (
      <section className="foe-option">
        <label>
          {name}
          <select
            aria-label={name + '校准'}
            value={data ? 'record' : 'default'}
            disabled={historical}
            onChange={(e) => edit({ support4: e.target.value === 'record' ? {} : undefined })}
          >
            <option value="default">默认拟合</option>
            <option value="record">填写实测值</option>
          </select>
        </label>
        {data && moon && (
          <label>
            施放方式
            <select
              aria-label="魔术秀施放方式"
              value={timed ? 'time' : 'charge'}
              onChange={(e) =>
                edit({
                  support4: {
                    ...data,
                    first: e.target.value === 'time' ? 100 : undefined,
                    interval: undefined,
                    initial: undefined,
                  },
                })
              }
            >
              <option value="charge">技能充能</option>
              <option value="time">按行动值指定</option>
            </select>
          </label>
        )}
        {data && (
          <div className="grid2">
            {fields.map(([key, label, value, min, max]) => (
              <label key={key}>
                {label}
                <Num
                  label={label}
                  min={min}
                  max={max}
                  step={key === 'shots' ? 1 : 'any'}
                  value={data[key] ?? value}
                  onChange={(v) => {
                    if (key !== 'interval' || !v || v >= 1) edit({ support4: { ...data, [key]: v } })
                  }}
                />
              </label>
            ))}
          </div>
        )}
        <p>
          {king
            ? '从保姆登场开始计时。'
            : phantom
              ? '优先攻击敌方胚芽，暂估每次扣胚芽上限的 50%。没有胚芽时按填写值攻击本体。'
              : moon && !timed
                ? '第三阶段默认每次施放增加 8% 充能。'
                : '间隔为 0 时仅触发一次，重复间隔至少 1 行动值。'}
          支援伤害默认未计入，填写每个目标实受数值。
        </p>
      </section>
    )
  }
  if (id === '4015011' || id === '4035010') {
    const iron = id === '4035010'
    const name = iron ? '铁墓支援' : '虹彩援护'
    const field = iron ? 'ironAid' : 'rainbow'
    const values: Record<string, number | undefined> | undefined = historical ? undefined : enemy[field]
    const params: [string, string, number, number, number][] = iron
      ? [
          ['first', '首次等待行动值', 100, 0, 10000],
          ['interval', '声援间隔行动值', 100, 1, 10000],
          ['single', '前两阶段单体冰伤', 0, 0, 1e8],
          ['all', '末阶段单体真实伤害', 0, 0, 1e8],
        ]
      : [
          ['initial', '初始虹彩 %', 0, 0, 200],
          ['action', '每次行动获得 %', 0, 0, 200],
          ['loss', '损失 100% 生命获得 %', 0, 0, 200],
          ['heal', '全队每人回复量', 0, 0, 1e7],
          ['maxHP', '每次增加生命上限', 0, 0, 1e6],
          ['regen', '每回合回复量', 0, 0, 1e7],
        ]
    return (
      <section className="foe-option">
        <label>
          {name}
          <select
            aria-label={name + '校准'}
            disabled={historical}
            value={values ? 'record' : 'default'}
            onChange={(e) => edit({ [field]: e.target.value === 'record' ? {} : undefined })}
          >
            <option value="default">默认拟合</option>
            <option value="record">填写实测值</option>
          </select>
        </label>
        {values && (
          <div className="grid2">
            {params.map(([key, label, fallback, min, max]) => (
              <label key={key}>
                {label}
                <Num
                  value={values[key] ?? fallback}
                  min={min}
                  max={max}
                  label={label}
                  onChange={(v) => edit({ [field]: { ...values, [key]: v } })}
                />
              </label>
            ))}
          </div>
        )}
        <p>
          {iron
            ? '声援初始等待与后续间隔暂取 100 行动值。冰伤填减伤前数值，真实伤害按每个目标填写。两项伤害默认不计。'
            : '充能与回复量缺少同等级记录，默认按零处理。百分数按 10 表示 10%。'}
        </p>
      </section>
    )
  }
  if (id === '2034010' || id === '2035010') {
    const wolf = id === '2034010'
    const name = wolf ? '呼雷召狼' : '飞霄额外行动'
    const current = historical ? undefined : wolf ? enemy.wolfTiming : enemy.shadowTiming
    const first = wolf ? 100 : Math.round((10000 / enemy.spd / 3) * 1000) / 1000
    function write(next?: { first: number; interval: number }) {
      edit(
        wolf
          ? { wolfTiming: next && { ...next, delay: enemy.wolfTiming?.delay ?? 15 } }
          : { shadowTiming: next },
      )
    }
    return (
      <section className="foe-option">
        <label>
          {name}计时
          <select
            aria-label={name + '计时'}
            value={current ? 'record' : 'default'}
            disabled={historical}
            onChange={(e) =>
              write(e.target.value === 'record' ? { first, interval: first } : undefined)
            }
          >
            <option value="default">默认拟合</option>
            <option value="record">填写行动值</option>
          </select>
        </label>
        {current && (
          <div className="grid2">
            <label>
              {wolf ? '首召等待行动值' : '首次插队等待行动值'}
              <Num value={current.first} min={0} onChange={(v) => write({ ...current, first: v })} />
            </label>
            <label>
              {wolf ? '召唤间隔行动值' : '两次插队间隔行动值'}
              <Num
                value={current.interval}
                min={1}
                onChange={(v) => write({ ...current, interval: v })}
              />
            </label>
            {wolf && enemy.wolfTiming && (
              <label>
                月狂推迟召唤行动值
                <Num
                  value={enemy.wolfTiming.delay}
                  min={0}
                  onChange={(v) => edit({ wolfTiming: { ...current, delay: v } })}
                />
              </label>
            )}
          </div>
        )}
        <p>
          {historical
            ? '历史关卡使用拟合计时。可在自建战斗中填写个人记录。'
            : current
              ? (wolf
                  ? '首召从每阶段入场算起，月狂会推迟下一次召唤。'
                  : '首次从束身天除算起，第二次从首次插队算起。') +
                '只影响当前敌人。预填值供对照，尚未实测。'
              : wolf
                ? '每阶段首次等待和后续间隔均按 100 行动值，月狂额外推迟 15 行动值。'
                : '按出手时的速度将下一回合前的时间分成三等份，期间插入两次额外行动。'}
        </p>
      </section>
    )
  }
  if (id === '8024010' && (enemy.phases ?? enemy.phaseHP?.length ?? 3) === 3)
    return (
      <div className="foe-option">
        <b>第三阶段 · 独立分裂</b>
        <p>第三阶段生命按每只计算。分裂体以满血、满韧性入场，两只各自行动。两只都被消灭后才清场。</p>
      </div>
    )
  if (id === '1005010')
    return (
      <section className="foe-option">
        <label>
          可可利亚技能版本
          <select
            value={enemy.cocoliaVariant ?? '1005010'}
            onChange={(e) => edit({ cocoliaVariant: e.target.value as EnemySpec['cocoliaVariant'] })}
          >
            <option value="1005010">图鉴 · 1005010</option>
            <option value="1005012">历战余响 · 1005012</option>
          </select>
        </label>
        <p>
          {enemy.cocoliaVariant === '1005012'
            ? '裂魂寒流按 650% 攻击，并判定冻结。使用周本冰槊。'
            : '裂魂寒流只计已知的 237.5% 单段伤害，整招段数待核。'}
        </p>
        {(enemy.phases ?? enemy.phaseHP?.length ?? 2) > 1 && (
          <>
            <label>
              二阶段速度来源
              <select
                aria-label="二阶段速度来源"
                value={enemy.phase2Speed == null ? 'base' : 'record'}
                onChange={(e) =>
                  edit({ phase2Speed: e.target.value === 'base' ? undefined : enemy.spd })
                }
              >
                <option value="base">未校准 · 沿用第一阶段</option>
                <option value="record">填写实测速度</option>
              </select>
            </label>
            {enemy.phase2Speed != null ? (
              <label>
                二阶段面板速度
                <Num
                  min={1}
                  max={500}
                  value={enemy.phase2Speed}
                  onChange={(v) => edit({ phase2Speed: v })}
                />
              </label>
            ) : (
              <p>转阶段时攻击改为虚数，提速幅度待核。此处填入的速度不含其他增减速效果。</p>
            )}
          </>
        )}
      </section>
    )
  if (id === '8015010' || id === '8013141') {
    const list = enemy.engineRecoveryWeaknesses ?? []
    function replace(index: number, values: EnemySpec['weaknesses']) {
      const next = list.slice()
      if (!values.length) next.splice(index, 1)
      else next[index] = values
      edit({ engineRecoveryWeaknesses: next.length ? next : undefined })
    }
    return (
      <section className="foe-option">
        <b>引擎狭缝 · 恢复后的天然弱点</b>
        <p>每次从击破中恢复消耗一行。没有记录时保持当前弱点。重新召唤的引擎从第一行开始。</p>
        {list.map((row, i) => (
          <div key={i} className="foe-weak-row">
            <div className="row between">
              <b>第 {i + 1} 次恢复</b>
              <button
                type="button"
                aria-label={'删除第 ' + (i + 1) + ' 次恢复'}
                className="link"
                onClick={() => replace(i, [])}
              >
                <Trash2 size={13} />
                移除
              </button>
            </div>
            <div role="group" aria-label={'第 ' + (i + 1) + ' 次恢复的弱点'} className="enc-weaknesses">
              {elements.map((el) => (
                <button
                  type="button"
                  key={el}
                  aria-pressed={row.includes(el)}
                  disabled={row.length === 1 && row[0] === el}
                  onClick={() =>
                    replace(i, row.includes(el) ? row.filter((x) => x !== el) : [...row, el])
                  }
                >
                  {el}
                </button>
              ))}
            </div>
          </div>
        ))}
        <button
          className="link"
          type="button"
          disabled={list.length >= 20}
          onClick={() =>
            replace(
              list.length,
              list.at(-1) ??
                (id === '8013141' && enemy.weaknesses.length ? enemy.weaknesses : ['物理', '火']),
            )
          }
        >
          <Plus size={14} />
          添加一次恢复
        </button>
      </section>
    )
  }
  const choice =
    id === '1013010' || id === '1012021'
      ? [
          'spiderRam',
          '召唤蜘蛛',
          '首动冲撞，再定时',
          '默认直接进入定时模块。只有冲撞的倍率有记录，召唤后何时使用仍待核。',
        ]
      : id === '1014010' || id === '1012040'
        ? [
            'armWait',
            '辅助机械臂',
            '首动等待指令',
            '默认首动拘束。等待指令的时长和触发条件待核，实验时多等待一次行动。',
          ]
        : id === '2024010'
          ? [
              'deerRebirth',
              '丰饶玄鹿',
              '单阶段剧情回生',
              '实验将前两次致命伤改为回满生命，第三次才结算击杀。阈值、回复比例和剧情结局待核。',
            ]
          : null
  if (!choice) return null
  const [key, name, label, info] = choice
  return (
    <section className="foe-option">
      <label>
        {name}出招分支
        <select
          aria-label={name + '出招分支'}
          value={enemy.variant ?? 'default'}
          disabled={historical}
          onChange={(e) => {
            const variant = e.target.value === 'default' ? undefined : (key as EnemySpec['variant'])
            if (key === 'deerRebirth')
              edit({
                variant,
                ...(variant
                  ? { phases: 1, phaseHP: enemy.phaseHP?.slice(0, 1) }
                  : { phases: undefined, phaseHP: undefined, ...original }),
              })
            else edit({ variant })
          }}
        >
          <option value="default">常规</option>
          <option value={key}>实验 · {label}</option>
        </select>
      </label>
      <p>{historical ? '历史关卡使用常规分支。请在自建战斗中测试变体。' : info}</p>
    </section>
  )
}
