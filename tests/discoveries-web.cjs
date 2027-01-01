// 使用实际发布的季榜或随包索引，浏览发现、选队与载入均不运行战斗。
// REQUIRE_DISCOVERIES=1 时至少有一条正式复核后的发现才视为通过。
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { mkdirSync } = require('node:fs')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { isRetired } = require('../src/engine/seasonLife.ts')
const fallback = require('../src/engine/seasonPicks.json')
const { character, identity } = require('../src/engine/model.ts')
const { benchGrades, buildParty } = require('../src/engine/teamBench.ts')
const { stageSetup } = require('../src/engine/stageSetup.ts')
const { seasonTargets, outgoingTargets } = require('../src/engine/seasonTargets.ts')
const { modes, modeNames } = require('../src/engine/stages.ts')
const { seasonOrder } = require('../src/engine/seasonRanking.ts')
const { seasonEntries } = require('../src/engine/boardVariants.ts')
const { builtInLineups, installDiscoveries } = require('../src/engine/lineups.ts')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const folder = process.env.SCREENSHOTS
const tiers = ['低配', '高配', '顶配', '中配']
const modeName = (m) => (m === 'king' ? '异相仲裁' : modeNames[m])
const targets = new Map([...outgoingTargets, ...seasonTargets].map((t) => [t.id, t]))
const shared = (node) => targets.get(node).mode !== 'king' || node.startsWith('peak-')

async function check(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: 1024 },
    locale: 'zh-CN',
    colorScheme: width === 390 ? 'light' : 'dark',
  })
  page.setDefaultTimeout(15000)
  const errors = [],
    workers = [],
    snapshots = new Map()
  let monthly = Promise.resolve(fallback)
  page.on('worker', (w) => workers.push(w.url()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.method() !== 'GET' || /\/api\/analyze/.test(r.url())) errors.push(r.method() + ' ' + r.url())
  })
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (path.endsWith('/seasonPicks.json') && path.startsWith('/api/') && r.ok()) monthly = r.json()
    if (path.endsWith('/views/catalog.json') && r.ok())
      monthly = r
        .json()
        .then(({ patch }) =>
          require('../src/engine/boardCatalogPatch.ts').restoreCatalog(fallback, patch),
        )
    const shard = path.match(/\/views\/node-(\d+)-(.+)\.json$/)
    if (shard && r.ok()) {
      const [, tier, node] = shard
      const prior = snapshots.get(node)
      snapshots.set(
        node,
        Promise.all([prior, r.json()]).then(([old, part]) => {
          const rows = old?.rows.slice() ?? []
          rows[Number(tier)] = part.rows
          return { ...part, rows }
        }),
      )
    }
    const match = path.match(/\/season\/([^/]+)\.json$/)
    if (match && r.ok())
      snapshots.set(
        match[1],
        r.json().catch(() => undefined),
      )
  })
  const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const group = (name) => page.getByRole('group', { name, exact: true })
  const view = (name) => btn(name, group('攻略视图'))
  const cards = page.locator('.sd-card')
  const search = page.getByLabel('筛选发现队员')
  const url = () => new URL(page.url()).searchParams
  const key = (p) => [p.node, p.tier, p.line.id].join('/')
  const list = () =>
    cards.evaluateAll((items) =>
      items.map((i) => [i.dataset.node, i.dataset.tier, i.dataset.lineup].join('/')),
    )
  const checkCount = async (n) =>
    assert.equal(await page.locator('.sd-board [aria-live] b').innerText(), String(n))
  async function layout(step) {
    const bad = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.season-board,.sb-bar,.sb-tabs,.sb-pick,.sb-nodes,.sp-navigation,.rk-summary,.sd-progress,.sd-card,.sd-members,.sd-stat,.sd-result,.sd-compare,.sd-actions,.sb-modal,.sb-row,dialog[open]',
        ),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    )
    assert.deepEqual(bad, [], step + ' @ ' + width + ' ' + JSON.stringify(bad))
    if (folder)
      await page.screenshot({ path: join(folder, 'discoveries-' + step + '-' + width + '.png') })
  }
  try {
    await page.goto(root + '/?view=season')
    await page.waitForLoadState('networkidle')
    await view('本期发现').click()
    await page.locator('.sd-progress').waitFor()
    const index = await monthly
    const feed = index.findings
    installDiscoveries(index.discoveries ?? [], index.defense ?? [], feed, index.orders)
    const allRecords = (feed?.items ?? [])
      .filter((x) => targets.has(x.node) && index.stamps[x.node])
      .sort((a, b) => b.at - a.at)
    const items = allRecords.filter((x) => !x.alternative)
    const reserves = allRecords.filter((x) => x.alternative)
    const { byAchievement } = require('../src/ui/discoveryOrder.ts')
    const ranked = (arr) => arr.map((d) => ({ ...d, target: targets.get(d.node) })).sort(byAchievement)
    await page
      .locator('.sd-board [aria-live] b')
      .filter({ hasText: new RegExp('^' + items.length + '$') })
      .waitFor()
    await checkCount(items.length)
    assert.equal(url().get('discover'), 'all')
    await layout('all')
    assert.deepEqual(await list(), ranked(items).slice(0, 20).map(key))
    if (reserves.length) {
      await btn('备选 ' + reserves.length).click()
      await checkCount(reserves.length)
      assert.equal(url().get('dreserve'), '1')
      assert.deepEqual(await list(), ranked(reserves).slice(0, 20).map(key))
      assert.match(await cards.first().locator('.sd-reason b').innerText(), /备选/)
      await layout('reserve')
      await btn('精选 ' + items.length).click()
      assert.equal(url().get('dreserve'), null)
    }
    await btn('按发现顺序').click()
    assert.equal(url().get('dsort'), 'recent')
    assert.deepEqual(await list(), items.slice(0, 20).map(key))
    for (const mode of modes) {
      await btn(modeName(mode), group('发现玩法')).click()
      await checkCount(items.filter((p) => targets.get(p.node).mode === mode).length)
      await btn('全部节点', group('发现节点')).waitFor()
    }
    await btn('全部', group('发现玩法')).click()
    if (!items.length) {
      assert.notEqual(process.env.REQUIRE_DISCOVERIES, '1', '本期尚无可验收的新队')
      assert.match(await page.locator('.sd-empty').innerText(), /待探索|已开始探索|备选阵容/)
      console.log(width, '已验收等待或进行中的空态')
      return
    }
    assert.deepEqual(await list(), items.slice(0, 20).map(key))
    if (items.length > 20) {
      await btn('下一页', page.locator('.sd-board')).click()
      assert.deepEqual(await list(), items.slice(20, 40).map(key))
      await btn('按绝对成绩').click()
      assert.equal(url().get('dsort'), null)
      assert.equal(url().get('dpage'), null)
      assert.deepEqual(await list(), ranked(items).slice(0, 20).map(key))
    }
    // 优先选择可锁定的队，以便追踪发现、单关、整套三个视图中的同一条成绩。
    const d =
      items.find((p) => shared(p.node) && p.reference && p.row.choice) ??
      items.find((p) => shared(p.node)) ??
      items[0]
    const { line, row, tier, node } = d
    const target = targets.get(node)
    const local = items.filter((p) => p.node === node && p.tier === tier)
    await btn(modeName(target.mode), group('发现玩法')).click()
    await btn(target.label, group('发现节点')).click()
    await btn(tiers[tier], group('发现档位')).click()
    await checkCount(local.length)
    await search.fill('无匹配的队员')
    await page.locator('.sd-empty').waitFor()
    await search.fill(line.team.map((id) => character(id).name).join(' '))
    await checkCount(1)
    assert.deepEqual(await list(), [key(d)])
    assert.equal(url().get('node'), node)
    assert.equal(url().get('grade'), String(tier))
    assert.equal(await cards.locator('.sd-reason b').innerText(), d.reason || line.name)
    await layout('filtered')
    if (d.reference) {
      const ref = [...builtInLineups, ...(index.discoveries ?? [])].find((l) => l.id === d.reference.id)
      assert.ok(ref)
      const message = await cards.locator('.sd-compare').innerText()
      assert.ok(message.includes(ref.name))
      for (const id of ref.team.filter((id) => !line.team.map(identity).includes(identity(id))))
        assert.ok(message.includes(character(id).name))
      await cards.locator('.sd-compare button').click()
      await page.locator('.sb-modal').waitFor()
      assert.ok(
        (await page.locator('.sb-modal').innerText()).includes(
          '第 ' + (d.reference.sample + 1) + ' 场最佳',
        ),
      )
      await page.keyboard.press('Escape')
    }
    await cards.locator('.sd-members button').last().click()
    const gear = page.getByRole('dialog', { name: '上榜配装' })
    await gear.waitFor()
    assert.ok(
      (await gear.locator('.party-tabs [aria-pressed=true]').innerText()).includes(
        character(line.team[3]).name,
      ),
    )
    assert.equal(await gear.locator('.rg-grade').innerText(), tiers[tier])
    assert.ok((await gear.locator('.rg-context').innerText()).includes(target.label))
    await btn('返回成绩', gear).click()
    await gear.waitFor({ state: 'detached' })
    await btn('成绩与配装', cards).click()
    await page.locator('.sb-modal').waitFor()
    const detail = await page.locator('.sb-modal').innerText()
    assert.ok(detail.includes('第 ' + (row.sample + 1) + ' 场最佳'))
    assert.ok(detail.includes(target.label))
    await page.keyboard.press('Escape')
    await btn('去单关选队', cards).click()
    const found = page.locator('.sb-row[data-lineup="' + line.id + '"]')
    await found.locator('.sd-badge').waitFor()
    await page.waitForLoadState('networkidle')
    const raw = await snapshots.get(node)
    const measured = new Map(raw.rows[tier].map((r) => [r.id, r]))
    for (const p of allRecords)
      if (p.node === node && p.tier === tier && !measured.has(p.line.id)) measured.set(p.line.id, p.row)
    const retired = (index.lifecycle ?? []).filter(
      (e) => e.mode === target.mode && e.tier === tier && isRetired(e),
    )
    const total = new Set([
      ...index.ids.filter((id) => !retired.some((r) => r.id === id)),
      ...measured.keys(),
    ])
    assert.ok(
      (await page.locator('.sb-coverage').innerText()).includes(measured.size + '/' + total.size),
    )
    // 绝对排名含胜过原配的分金变体，覆盖统计仍按登记队伍计数。
    const all = seasonEntries([...measured.values()], tier, target.mode)
    const picked = all.find((r) => r.id === line.id)
    assert.equal(
      await found.locator('.rk-position').innerText(),
      String(1 + all.filter((r) => seasonOrder(target, r, picked) < 0).length),
    )
    await layout('single')
    // 收起派生队时，翻过每一页仍能找到所有发现的标记。
    const query = page.getByLabel('筛选本期队员')
    await query.fill('')
    const groups = page.locator('.sb-group')
    let count = 0
    for (let i = 0; i < measured.size; i++) {
      count += await groups.locator('.sd-badge').count()
      const hidden = groups.locator('.sb-expand[data-discoveries]')
      count += await hidden.evaluateAll((buttons) =>
        buttons.reduce((n, b) => n + Number(b.dataset.discoveries), 0),
      )
      if (await hidden.count()) {
        const first = hidden.first()
        await first.click()
        assert.equal(
          await groups.locator('.sb-derived .sd-badge').count(),
          Number(await first.getAttribute('data-discoveries')),
        )
        await first.click()
      }
      const next = btn('下一页', page.locator('.season-board .rk-pages'))
      if (!(await next.count()) || (await next.isDisabled())) break
      await next.click()
    }
    assert.equal(count, local.length)
    await query.fill(line.team.join(' '))
    if (shared(node)) {
      await found.locator('.sb-pin').click()
      await page.locator('.sb-pins').waitFor()
      assert.ok(
        url()
          .getAll('pick')
          .some((x) => x.startsWith(node + '~' + line.id)),
      )
      await btn('查看已选配装').click()
      await page.locator('.sb-modal').waitFor()
      await page.keyboard.press('Escape')
      await view('整套推荐').click()
      const set = page.locator('.sp-row[data-tier="' + tier + '"]')
      await set.locator('.sp-team,.sp-no').first().waitFor()
      if (await set.locator('.sp-team').count())
        assert.equal(await set.locator('[data-lineup="' + line.id + '"]').count(), 1)
      const other = tiers.findIndex(
        (_, i) =>
          !index.ids.includes(line.id) &&
          !allRecords.some((p) => p.node === node && p.tier === i && p.line.id === line.id),
      )
      if (other >= 0) {
        const unlocked = page.locator('.sp-row[data-tier="' + other + '"]')
        assert.ok(await unlocked.locator('.sp-team').count(), '无该队成绩的档位仍应正常推荐')
        assert.equal(await unlocked.locator('[data-lineup="' + line.id + '"]').count(), 0)
      }
      await view('单关选队').click()
      if (other >= 0) {
        await btn(tiers[other], page.locator('.sb-bar')).click()
        assert.equal(await page.locator('.sb-pins,.sp-locked').count(), 0)
        assert.equal(await found.count(), 0)
        await btn(tiers[tier], page.locator('.sb-bar')).click()
        await page.locator('.sb-pins').waitFor()
      }
    }
    await page.locator('.sd-jump').click()
    await checkCount(local.length)
    await search.fill(line.team.join(' '))
    await btn('载入挑战', cards).click()
    await page.locator('.battle-start').waitFor()
    const cfg = await page.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
    const built = buildParty({ ...line, roles: row.roles }, node, benchGrades[tier])
    const expected = row.choice ? stageSetup(built, node, row.choice) : built
    assert.equal(cfg.encounter.challenge, node)
    assert.equal(cfg.encounter.challengeChoice, expected.encounter.challengeChoice)
    const kit = (m) => [m.id, m.eidolon, m.relicRole ?? 'main', m.relicFit.grade, m.cone, m.rank]
    assert.deepEqual(cfg.team.map(kit), expected.team.map(kit))
    console.log(width, items.length, '条正式发现，单关和真实配装一致', key(d))
  } finally {
    await page.close()
    assert.deepEqual(errors, [])
    assert.deepEqual(workers, [])
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    if (folder) mkdirSync(folder, { recursive: true })
    for (const width of (process.env.W || '1360,390,320').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
