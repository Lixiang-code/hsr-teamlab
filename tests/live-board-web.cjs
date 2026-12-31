const assert = require('node:assert/strict')
const { existsSync, readFileSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { budgetRule } = require('../src/engine/liveBoard.ts')
const { lineups } = require('../src/engine/lineups.ts')
const { version } = require('../src/engine/model.ts')
const { seasonTargets } = require('../src/engine/seasonTargets.ts')
const { benchGrades, benchSamples } = require('../src/engine/teamBench.ts')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const screenshots = process.env.SCREENSHOTS
const source = (file) => {
  const path = join(__dirname, '..', file)
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
}
const board = source('public/team-scores.json')
const kits = source('src/engine/benchPicks.json')
const outfits = source('public/outfit-scores.json')
const index = source('src/engine/seasonPicks.json')
const stage = seasonTargets.find((t) => t.mode === 'moc')
const monthly = source('public/season/' + stage.id + '.json')
const lines = new Map(lineups.map((l) => [l.id, l]))
const tier = 1
// 允许种子只算完了部分队伍。常规榜只抽一支已登记的四档队，赛期另测稀疏、乱序的数据。
const seed = board.rows.find((r) => lines.has(r.id) && r.tiers.length === benchGrades.length)
const line = lines.get(seed.id)
const query = line.team.join(' ')
const duo = ['wolf-aha', 'wolf-duo'].map((id) => lines.get(id))
const revision = (n) => 'browser-' + n
const stamp = (n) => String(n).padStart(12, '0')
const seasonStamp = (n) => stamp(100 + n)
const time = (n) => 146.5 - n
const seasonTime = (n) => 116.5 - n
const damage = (n) => 121000000 + n
const label = (n) => n.toLocaleString('en-US')
const stageFile = 'season/' + stage.id + '.json'

function generation(n) {
  const row = structuredClone(seed)
  for (const t of row.tiers) delete t.variants
  const test = row.tiers[tier].modes[0]
  const samples = Math.min(benchSamples, n)
  const selected = structuredClone(kits?.picks?.[row.id] ?? benchGrades.map(() => Array(10).fill(0)))
  const scores = structuredClone(
    outfits?.scores?.[row.id] ?? benchGrades.map(() => [Array(12).fill(null)]),
  )
  if (n === 8 && scores[tier].length > 1) selected[tier][4] = selected[tier][4] === 0 ? 1 : 0
  const sprint = selected[tier][4]
  const output = selected[tier][0]
  for (const k of [sprint, output]) scores[tier][k] ??= Array(12).fill(null)
  scores[tier][sprint][4] = time(n)
  scores[tier][output][0] = damage(n)
  Object.assign(test, { front: damage(n), high: damage(n), low: damage(n), samples, alive: samples })
  Object.assign(test.sprint, {
    bestAV: time(n),
    meanAV: time(n),
    clear: 1,
    flawless: 1,
    wipe: 0,
    zero: 0,
    samples,
  })
  const ids = lineups.map((l) => l.id)
  const rows = benchGrades.map(() => [])
  rows[tier] = duo
    .map((l, i) => {
      const original = monthly?.rows?.[tier]?.find((r) => r.id === l.id)
      const count = i ? 1 : samples
      const bestAV = seasonTime(n) + (n === 7 ? 0 : i)
      return {
        ...original,
        tactic: undefined,
        warehouse: undefined,
        paired: undefined,
        variant: undefined,
        alternatives: undefined,
        id: l.id,
        roles: l.roles ?? {},
        candidates: original?.candidates ?? 1,
        tested: 1,
        pending: false,
        sample: count - 1,
        samples: count,
        clear: 1,
        flawless: 1,
        zero: 1,
        score: null,
        // 最后一版两支队伍用时相同，通关率与前 300 行动值伤害不同也应并列。
        bestAV,
        // 每个测试批次重新生成明细，不继承静态快照里同名队伍的旧样本。
        trials: Array.from({ length: count }, (_, j) =>
          j === count - 1 ? [null, 0, bestAV, 1] : [null, null, null, 0],
        ),
        bestTurn: 0,
        damage300: damage(n) + i,
      }
    })
    .reverse()
  const tag = stamp(n)
  // 只在这次浏览器测试中模拟状态。跟随退役的队没有本档连续未达标记录。
  const extra = ids.filter((id) => !duo.some((l) => l.id === id))
  const lifecycle = [
    { misses: 1 },
    { misses: 2 },
    { misses: 0, inheritedFrom: 2, comprehensive: true },
  ].map((state, i) => ({
    ...state,
    id: extra[i],
    mode: stage.mode,
    tier,
    last: { period: stage.id, result: 'miss' },
  }))
  const pick = {
    ...index,
    // 合成批次只包含下方的单关双队，不能沿用别的关卡和四档的发现记录。
    findings: undefined,
    orders: index.orders?.filter((o) => o.id === row.id),
    tactics: undefined,
    warehouse: undefined,
    lifecycle,
    ids,
    targets: { [stage.id]: rows.map(() => ids.map(() => [0, null])) },
    stamps: { [stage.id]: seasonStamp(n) },
  }
  const manifest = {
    active: true,
    budgetRule,
    version,
    revision: revision(n),
    stamp: tag,
    publishedAt: Date.now(),
    state: 'running',
    kind: 'full',
    covered: n * 4,
    expected: 1212,
    completed: n * 10000,
    total: 844548,
    round: 0,
    kit: 0,
    errors: 0,
  }
  const files = {
    'team-scores.json': { ...board, version, stamp: tag, rows: [row] },
    'benchPicks.json': { ...kits, version, stamp: tag, picks: { [row.id]: selected } },
    'seasonPicks.json': pick,
    'outfit-scores.json': { ...outfits, version, stamp: tag, scores: { [row.id]: scores } },
    [stageFile]: {
      ...monthly,
      id: stage.id,
      version,
      stamp: seasonStamp(n),
      samples: benchSamples,
      runs: 1 + n,
      rows,
    },
  }
  return { manifest, files }
}

async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 930 },
    locale: 'zh-CN',
    colorScheme: 'light',
  })
  p.setDefaultTimeout(20000)
  const errors = [],
    requests = []
  let current = 1
  const data = new Map()
  const get = (n) => {
    if (!data.has(n)) data.set(n, generation(n))
    return data.get(n)
  }
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('worker', (w) => errors.push('浏览榜单启动线程 ' + w.url()))
  p.on('request', (r) => {
    if (r.url().includes('/api/analyze')) errors.push('意外服务器推演')
  })
  // 只接管三分钟的轮询。手动刷新后旧 interval 必须销毁，不等待真实的三分钟。
  await p.addInitScript(() => {
    const timers = new Map()
    const start = window.setInterval.bind(window),
      stop = window.clearInterval.bind(window)
    window.setInterval = (fn, ms, ...args) => {
      const id = start(fn, ms, ...args)
      if (ms === 180000) timers.set(id, () => fn(...args))
      return id
    }
    window.clearInterval = (id) => {
      timers.delete(id)
      stop(id)
    }
    window.__tickBoard = () => {
      if (timers.size !== 1) throw Error('三分钟轮询数量 ' + timers.size)
      timers.values().next().value()
    }
  })
  await p.route(
    (u) => u.pathname === '/api/boards' || u.pathname.startsWith('/api/boards/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname
      requests.push(path)
      if (path === '/api/boards') {
        if (current === 9)
          return route.fulfill({ json: { ...get(1).manifest, revision: revision(9), covered: null } })
        return route.fulfill({ json: get(current).manifest })
      }
      const match = path.match(/^\/api\/boards\/browser-(\d+)\/(.+)$/)
      const n = Number(match?.[1]),
        key = match?.[2]
      const file = key && get(n).files[key]
      if (!file) {
        errors.push('意外的榜单文件 ' + path)
        return route.fulfill({ status: 404, json: {} })
      }
      // 清单与配装不一致时拒绝整个版本。单个节点损坏时保留该节点的上次成绩。
      const stale = (n === 3 && key === 'benchPicks.json') || (n === 6 && key === stageFile)
      return route.fulfill({ json: stale ? { ...file, stamp: '000000000000' } : file })
    },
  )

  const btn = (name) => p.getByRole('button', { name, exact: true })
  const url = () => new URL(p.url()).searchParams
  const timer = async (n) => {
    current = n
    await p.evaluate(() => window.__tickBoard())
  }
  const manual = async (n) => {
    current = n
    await btn('刷新榜单').click()
  }
  async function progress(n) {
    await p.waitForFunction((completed) => {
      const bar = document.querySelector('.live-board progress')
      return (
        bar?.value === completed &&
        bar.max === 844548 &&
        !document.querySelector('.live-board button[disabled]')
      )
    }, get(n).manifest.completed)
    assert.match(await p.locator('.live-board').innerText(), /全量更新/)
    for (const file of ['team-scores.json', 'benchPicks.json', 'seasonPicks.json'])
      assert.ok(requests.includes('/api/boards/' + revision(n) + '/' + file), file)
  }
  async function result(n) {
    await progress(n)
    const node = p.locator('.rk-list .rk-time').first()
    await node.waitFor()
    const text = await node.innerText()
    assert.ok(text.includes(time(n).toFixed(1)), text)
    assert.ok(text.includes('1/' + Math.min(n, benchSamples)), text)
    assert.equal(url().get('q'), query)
    assert.equal(url().get('kind'), 'sprint')
    assert.equal(url().get('mode'), '0')
    assert.ok(await p.locator('.rk-summary').isVisible())
  }
  async function season(n) {
    await progress(n)
    await p.locator('.sb-coverage[data-stamp="' + seasonStamp(n) + '"]').waitFor()
    const item = p.locator('.sb-group > .sb-row').first()
    const text = await item.locator('.sb-score').innerText()
    assert.ok(text.includes(seasonTime(n).toFixed(1)), text)
    assert.ok(text.includes('1/' + Math.min(n, benchSamples)), text)
    assert.ok(text.includes(label(damage(n))), text)
    assert.ok(
      (await item.locator('.sb-tested').innerText()).includes(Math.min(n, benchSamples) + ' 场'),
    )
  }
  async function layout(name) {
    const overflow = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.live-board,.rk-list,.rk-summary,.sb-row,.sb-modal,.sb-bar,dialog[open]',
        ),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    )
    assert.deepEqual(overflow, [], JSON.stringify(overflow))
    if (screenshots)
      await p.screenshot({ path: join(screenshots, 'boards-' + name + '-' + width + '.png') })
  }
  try {
    const params = new URLSearchParams({
      view: 'rank',
      kind: 'sprint',
      mode: '0',
      tier: String(tier),
      q: query,
    })
    await p.goto(root + '/?' + params)
    await result(1)
    if (width <= 760) await btn('夜间模式').click()
    await layout('start')
    assert.equal(await p.locator('.rk-list .rk-group').count(), 1)
    assert.equal(await p.locator('.rk-list .rk-expand').count(), 0)
    assert.equal(
      requests.some((path) => path.endsWith('/outfit-scores.json')),
      false,
    )

    // 旧榜保持可查。重建开始、受阻、撤销只更新进度，不再拉取成绩。
    const checkAt = requests.length
    const snapshot = get(1).manifest
    snapshot.rebuild = { phase: 'replay', updatedAt: Date.now(), done: 503, total: 1000 }
    await timer(1)
    await p.getByText('新榜回放验收 · 50.3%').waitFor()
    await btn('说明 · 榜单更新进度').click()
    const modal = p.getByRole('dialog', { name: '榜单更新进度' })
    assert.match(await modal.innerText(), /503 \/ 1,000 条/)
    assert.match(await modal.innerText(), /当前榜/)
    await layout('rebuild')
    await p.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
    snapshot.rebuild = { phase: 'blocked', updatedAt: Date.now() }
    await manual(1)
    await p.getByText('新榜待复核').waitFor()
    assert.equal(await p.locator('.live-board progress').count(), 0)
    delete snapshot.rebuild
    await timer(1)
    await result(1)
    assert.doesNotMatch(await p.locator('.live-board').innerText(), /新榜|重建/)
    assert.ok(requests.slice(checkAt).every((path) => path === '/api/boards'))

    // 发布清单缺少进度字段时，保留可读版本并避免下载整个无效批次。
    await manual(9)
    await p.locator('.live-board [role=status]').waitFor()
    await result(1)
    assert.ok(!requests.some((path) => path.startsWith('/api/boards/' + revision(9) + '/')))
    await timer(2)
    await result(2)
    await p.locator('.rk-list .rk-identity').first().click()
    await p.locator('dialog .bf > button').click()
    const fit = p.locator('dialog .bf-rows > div > strong').first()
    await fit.waitFor()
    assert.ok((await fit.innerText()).includes(time(2).toFixed(1)))
    assert.ok(requests.includes('/api/boards/' + revision(2) + '/outfit-scores.json'))
    await btn('查看配装').click()
    const preview = p.locator('dialog.rank-gear-view')
    await preview.waitFor()
    const frozen = await preview.innerText()
    assert.ok(frozen.includes(time(2).toFixed(1)))
    await timer(8)
    await result(8)
    assert.equal(await preview.innerText(), frozen)
    await p.keyboard.press('Escape')
    await preview.waitFor({ state: 'hidden' })
    assert.ok((await fit.innerText()).includes(time(2).toFixed(1)))
    await p.keyboard.press('Escape')
    await timer(2)
    await result(2)
    await manual(3)
    await p.locator('.live-board [role=status]').waitFor()
    await result(2)
    await manual(4)
    await result(4)
    await btn('输出分').click()
    assert.ok((await p.locator('.rk-value').last().innerText()).includes(label(damage(4))))
    await p.getByRole('button', { name: '攻略', exact: true }).click()
    await p.getByRole('group', { name: '本期玩法' }).locator('[data-mode=moc]').click()
    await season(4)
    await p.locator('.life-open').click()
    const life = p.locator('.life-list')
    await life.waitFor()
    assert.equal(await life.locator('.life-item').count(), 3)
    await life.getByRole('button', { name: /^玩法退役\s+1$/ }).click()
    assert.match(await life.locator('.life-history').innerText(), /连续 2 期未达标/)
    await life.getByRole('button', { name: /^综合退役\s+1$/ }).click()
    const inherited = await life.locator('.life-history').innerText()
    assert.match(inherited, /随顶配综合退役/)
    assert.match(inherited, /顶配记录/)
    assert.doesNotMatch(inherited, /连续/)
    await layout('retirement')
    await p.keyboard.press('Escape')
    await btn('中配').click()
    await p.locator('.sb-waiting').waitFor()
    assert.equal(await p.locator('.sb-group').count(), 0)
    await btn('高配').click()
    await season(4)
    await p.getByLabel('本期成绩筛选').selectOption('zero')
    const search = p.getByLabel('筛选本期队员')
    const position = p.locator('.sb-group .rk-position')
    await p.locator('.season-board .rk-summary').getByRole('checkbox', { name: '绝对排名' }).check()
    await search.fill('银狼999')
    assert.equal(await p.locator('.sb-expand').count(), 0)
    assert.deepEqual(await position.allTextContents(), ['1', '2'])
    await p.locator('.sb-pin').first().click()
    await search.fill('')
    assert.equal(await p.locator('.sb-group').count(), 1)
    await p.locator('.sb-expand').first().click()
    assert.deepEqual(await position.allTextContents(), ['1', '2'])
    await p.locator('.sb-derived .sb-fit').first().click()
    const dialog = p.locator('.sb-modal')
    await dialog.waitFor()
    const clicked = await dialog.innerText()
    assert.ok(clicked.includes('1/1'))
    // 弹窗展示打开瞬间的成绩，底下的代表队异步切到新版本。
    await btn('查看配装').click()
    await preview.waitFor()
    const monthlyKit = await preview.innerText()
    await timer(5)
    await season(5)
    assert.equal(await preview.innerText(), monthlyKit)
    await btn('返回成绩').click()
    assert.equal(await dialog.innerText(), clicked)
    await p.keyboard.press('Escape')
    assert.equal(await p.locator('.sb-derived .sb-row').count(), 1)
    await search.fill('银狼999')
    await manual(6)
    await p.locator('.sb-error[role=alert]').waitFor()
    assert.equal(await p.locator('.sb-coverage').getAttribute('data-stamp'), seasonStamp(5))
    await manual(7)
    await season(7)
    assert.equal(await p.locator('.sb-error[role=alert]').count(), 0)
    assert.equal(await p.getByLabel('本期成绩筛选').inputValue(), 'zero')
    assert.equal(await search.inputValue(), '银狼999')
    assert.equal(url().get('absolute'), '1')
    assert.deepEqual(await position.allTextContents(), ['1', '1'])
    assert.equal(await p.locator('.sb-derived').count(), 0)
    assert.equal(await p.locator('.sb-pins > span').count(), 1)
    await search.fill('')
    assert.equal(await p.locator('.sb-derived .sb-row').count(), 1)
    assert.deepEqual(await position.allTextContents(), ['1', '1'])
    assert.ok(url().get('pick')?.endsWith('~wolf-aha'))
    await layout('updated')
    assert.deepEqual(errors, [])
    console.log(width, '常规榜和本期攻略自动与手动换版、失败保留、配装明细及跨批次选队通过，无推演')
  } finally {
    await p.close()
  }
}
;(async () => {
  if (screenshots) mkdirSync(screenshots, { recursive: true })
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,390').split(',').map(Number)) await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
