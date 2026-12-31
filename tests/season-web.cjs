const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { isRetired } = require('../src/engine/seasonLife.ts')
const { lineups, lineupById: teams, installDiscoveries } = require('../src/engine/lineups.ts')
const { seasonTargets: current, outgoingTargets } = require('../src/engine/seasonTargets.ts')
const { appendFindings } = require('../src/engine/discoveries.ts')
const fallback = require('../src/engine/seasonPicks.json')
const { seasonOrder } = require('../src/engine/seasonRanking.ts')
const { seasonEntries, originalId } = require('../src/engine/boardVariants.ts')
const { character, identity } = require('../src/engine/model.ts')
const { modeNames, modes } = require('../src/engine/stages.ts')
const { benchGrades } = require('../src/engine/teamBench.ts')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const folder = process.env.SCREENSHOTS
// 中期发布只校验已就绪的行。完整产物额外检查分队、挑战载入与主动选装。
const partial = process.env.SEASON_PARTIAL === '1'
const labels = ['低配', '高配', '顶配', '中配']
const changed = (row) => {
  const line = teams.get(originalId(row.id))
  return line.team.some((id) => (line.roles?.[id] ?? 'main') !== (row.roles[id] ?? 'main'))
}

async function check(browser, width, runOnce) {
  const p = await browser.newPage({
    viewport: { width, height: 920 },
    locale: 'zh-CN',
    colorScheme: 'light',
  })
  p.setDefaultTimeout(20000)
  const errors = [],
    workers = [],
    snapshots = new Map()
  let monthly = Promise.resolve(fallback)
  let seasonTargets = current
  const btn = (name, scope = p) => scope.getByRole('button', { name, exact: true })
  const head = p.locator('.sb-group > .sb-row').first()
  const filter = p.getByLabel('本期成绩筛选')
  const query = p.getByLabel('筛选本期队员')
  const absolute = p.locator('.season-board .rk-summary').getByRole('checkbox', { name: '绝对排名' })
  const read = () => p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
  const requests = () => p.evaluate(() => window.__outfitRequests)
  const url = () => new URL(p.url()).searchParams

  // 复用同一线程提交的请求也要逐个计数。页面浏览、换档、编辑目标均不得触发计算。
  await p.addInitScript(() => {
    window.__outfitRequests = 0
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (...args) {
      if (args[0]?.outfit) window.__outfitRequests++
      return post.apply(this, args)
    }
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.url().includes('/api/analyze')) errors.push('意外请求服务器推演')
  })
  p.on('worker', (w) => workers.push(w.url()))
  p.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (r.status() >= 400) errors.push(r.status() + ' ' + path)
    if (path.endsWith('/seasonPicks.json') && path.startsWith('/api/') && r.ok()) monthly = r.json()
    const match = path.match(/\/season\/([^/]+)\.json$/)
    if (match && r.status() === 200)
      snapshots.set(
        match[1],
        r.json().catch(() => undefined),
      )
  })

  async function waitStage(stage, tier = 2) {
    await p.waitForFunction(
      ([stage, tier, partial]) => {
        const q = new URLSearchParams(location.search)
        return (
          q.get('view') === 'season' &&
          q.get('stage') === stage &&
          q.get('tier') === String(tier) &&
          (document.querySelector('.season-board .rk-summary') ||
            (partial && document.querySelector('.sb-waiting')))
        )
      },
      [stage, tier, partial],
    )
    if (partial && (await p.locator('.sb-waiting').count())) {
      assert.equal(await p.locator('.sb-group').count(), 0)
      return []
    }
    const raw = await snapshots.get(stage)
    assert.equal(raw?.id, stage)
    const index = await monthly
    installDiscoveries(index.discoveries ?? [], index.defense, index.findings)
    const data = index.findings ? appendFindings(raw, index.findings) : raw
    const target = seasonTargets.find((t) => t.id === stage)
    const denominator = (i) => {
      const paused = (index.lifecycle ?? []).filter(
        (e) => e.mode === target.mode && e.tier === i && isRetired(e),
      )
      const ids = new Set(index.ids.filter((id) => !paused.some((p) => p.id === id)))
      for (const item of index.findings?.items ?? [])
        if (item.tier === i && item.node === stage) ids.add(item.line.id)
      return ids.size
    }
    assert.equal(data.rows.length, 4)
    // 冷启动允许先显示静态缓存，再切换到同一节点的动态快照。
    await p.locator('.sb-coverage[data-stamp="' + data.stamp + '"]').waitFor()
    for (const [i, rows] of data.rows.entries()) {
      assert.ok(partial ? rows.length <= denominator(i) : rows.length === denominator(i))
      assert.equal(new Set(rows.map((r) => r.id)).size, rows.length)
      assert.ok(rows.every((r) => teams.has(r.id)))
    }
    assert.ok(
      (await p.locator('.sb-coverage').innerText()).includes(
        data.rows[tier].length + '/' + denominator(tier),
      ),
    )
    return seasonEntries(data.rows[tier], tier, target.mode)
  }
  async function layout(name, shot = true) {
    const bad = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.season-board,.sb-bar,.sb-tabs,.sb-search,.sb-nodes,.sb-row,.sb-team,.sb-pins,.sb-modal,.rk-summary,.rk-list,.rk-pages,.client-inner,dialog[open],.outfit-study,.outfit-controls,.outfit-results,.outfit-slots',
        ),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    )
    assert.deepEqual(bad, [], name + ' ' + width + ' ' + JSON.stringify(bad))
    if (folder && shot) {
      await p.waitForTimeout(140)
      await p.screenshot({ path: join(folder, 'season-' + name + '-' + width + '.png') })
    }
  }
  async function count(expected) {
    const text = await p.locator('.season-board .rk-summary [aria-live]').innerText()
    const [representatives, variants = 0, peers = 0] = text.match(/\d+/g).map(Number)
    assert.equal(representatives + variants + peers, expected, text)
  }
  async function checkRanks(target, rows) {
    const shown = await p
      .locator('.sb-group .sb-row')
      .evaluateAll((list) =>
        list.map((row) => [row.dataset.lineup, Number(row.querySelector('.rk-position').textContent)]),
      )
    const byId = new Map(rows.map((row) => [row.id, row]))
    for (const [id, rank] of shown) {
      const score = byId.get(id)
      assert.ok(score, id)
      // 直接数比该队更好的成绩，避免把用于稳定显示的队伍编号算作并列判据。
      assert.equal(rank, 1 + rows.filter((r) => seasonOrder(target, r, score) < 0).length, id)
    }
    return shown.map(([id]) => id)
  }
  async function teamOf(row) {
    const names = await row
      .locator('.team-faces > span')
      .evaluateAll((list) => list.map((x) => x.title))
    const id = await row.getAttribute('data-lineup')
    const line = { ...teams.get(originalId(id)), id }
    assert.deepEqual(
      names,
      line.team.map((id) => character(id).name),
    )
    return line
  }
  async function node(target) {
    await btn(target.label, p.locator('.sb-nodes')).click()
    const rows = await waitStage(target.id)
    assert.equal(await btn(target.label, p.locator('.sb-nodes')).getAttribute('aria-pressed'), 'true')
    return rows
  }
  try {
    await p.goto(root + '/?view=season&stage=invalid&tier=9&filter=invalid&pick=invalid')
    await p.waitForLoadState('networkidle')
    seasonTargets = (await monthly).stamps['as-3022-4-1'] ? outgoingTargets : current
    const [first, second, third] = seasonTargets
    const modesBar = p.getByRole('group', { name: '本期玩法' })
    const opening = seasonTargets === outgoingTargets ? 'king' : 'as'
    assert.equal(await modesBar.locator('button').first().getAttribute('aria-pressed'), 'true')
    assert.equal(await modesBar.locator('.season-new').count(), 1)
    await waitStage(seasonTargets.find((t) => t.mode === opening).id, 1)
    await modesBar.locator('[data-mode=moc]').click()
    await waitStage(first.id, 1)
    assert.equal(url().has('pick'), false)
    assert.equal(await filter.inputValue(), 'all')
    if (width <= 760) await btn('夜间模式').click()
    if (partial) {
      for (const mode of modes) {
        const title = mode === 'king' ? '异相仲裁' : modeNames[mode]
        await btn(title, p.locator('.sb-tabs')).click()
        for (const t of seasonTargets.filter((t) => t.mode === mode)) {
          await btn(t.label, p.locator('.sb-nodes')).click()
          for (const tier of [0, 3, 1, 2]) {
            await btn(labels[tier], p.locator('.sb-bar')).click()
            const rows = await waitStage(t.id, tier)
            if (!rows.length) continue
            await count(rows.length)
            const line = await teamOf(head)
            const row = rows.find((r) => r.id === line.id)
            const n = row.samples ?? (await snapshots.get(t.id)).samples
            const fit = await head.locator('.sb-tested').innerText()
            if (!row.pending) {
              assert.ok(
                fit.includes(
                  (row.tested ?? row.candidates - (row.screened ?? 0)) + '/' + row.candidates + ' 套',
                ),
                fit,
              )
              assert.ok(fit.includes(n + ' 场'), fit)
            }
            if (row.clear)
              assert.ok(
                (await head.locator('.sb-score').innerText()).includes(
                  ((row.clear * 100) / n).toFixed(1) + '%',
                ),
              )
          }
          await layout(t.id, t === seasonTargets.find((target) => target.mode === mode))
        }
      }
      assert.deepEqual(workers, [])
      assert.deepEqual(errors, [])
      console.log(width, '分批榜单覆盖度、实际样本数和空节点检查通过')
      return
    }
    for (const tier of [0, 3, 1, 2]) {
      await btn(labels[tier], p.locator('.sb-bar')).click()
      const rows = await waitStage(first.id, tier)
      assert.equal(await btn(labels[tier], p.locator('.sb-bar')).getAttribute('aria-pressed'), 'true')
      await count(rows.length)
    }
    await layout('overview')
    assert.equal(await absolute.isChecked(), false)
    assert.equal(url().has('absolute'), false)
    const firstRows = await waitStage(first.id)
    const expanded = p.locator('.sb-expand').first()
    const expectedCount = Number((await expanded.innerText()).match(/\d+/)[0])
    await expanded.click()
    assert.equal(await p.locator('.sb-derived .sb-row').count(), expectedCount)
    assert.equal(await p.locator('.sb-derived .rk-position[data-pos]').count(), 0)
    await absolute.check()
    assert.equal(await p.locator('.sb-derived .rk-position[data-pos]').count(), expectedCount)
    await checkRanks(first, firstRows)
    await layout('variants')
    await expanded.click()

    // 原来共用两名以上队员的白厄队会折叠。搜索要逐支显示，且全榜名次与过滤无关。
    const phainon = firstRows
      .filter((r) => teams.get(originalId(r.id)).team.includes('1408'))
      .sort((a, b) => seasonOrder(first, a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    assert.ok(phainon.length >= 2)
    const ids = phainon.slice(0, 10).map((r) => r.id)
    await query.fill('白厄')
    await count(phainon.length)
    assert.equal(await p.locator('.sb-expand,.sb-derived').count(), 0)
    assert.deepEqual(await checkRanks(first, firstRows), ids)
    await layout('phainon')
    await filter.selectOption('clear')
    await count(phainon.filter((r) => r.clear).length)
    await checkRanks(first, firstRows)
    await filter.selectOption('all')
    await absolute.uncheck()
    assert.deepEqual(await checkRanks(first, phainon), ids)
    await query.fill('白厄 盾丹')
    const shield = phainon.filter((r) => teams.get(originalId(r.id)).team.includes('1414'))
    assert.deepEqual(
      await checkRanks(first, shield),
      shield.slice(0, 10).map((r) => r.id),
    )
    await query.fill('晴歌军功')
    assert.equal(await head.getAttribute('data-lineup'), 'phainon-double')
    await query.fill('')
    const nextPage = btn('下一页', p.locator('.season-board .rk-pages'))
    if (await nextPage.count()) {
      await nextPage.click()
      const secondPage = await head.getAttribute('data-lineup')
      await absolute.check()
      assert.equal(url().get('page'), '2')
      assert.equal(await head.getAttribute('data-lineup'), secondPage)
      await checkRanks(first, firstRows)
    }
    await absolute.check()

    // 锁定开拓者队。排除时把其他命途也视为同一身份。
    const pick = lineups.find(
      (l) => l.team.some((id) => id.startsWith('80')) && firstRows.some((r) => r.id === l.id),
    )
    await query.fill(pick.team.join(' '))
    await count(1)
    await head.locator('.sb-pin').click()
    await p.locator('.sb-pins').waitFor()
    await query.fill('')
    const occupied = new Set(pick.team.map(identity))
    const free = (line) => line.team.every((id) => !occupied.has(identity(id)))
    const secondRows = await node(second)
    await count(secondRows.filter((r) => free(teams.get(originalId(r.id)))).length)
    assert.ok(free(await teamOf(head)))
    await checkRanks(second, secondRows)
    await p.locator('.sb-toggle').click()
    await count(secondRows.length)
    await query.fill(pick.team.join(' '))
    assert.ok(await head.locator('.sb-pin').isDisabled())
    await checkRanks(second, secondRows)
    await query.fill('')
    await p.locator('.sb-toggle').click()
    const pick2 = await teamOf(head)
    await head.locator('.sb-pin').click()
    const thirdBefore = await node(third)
    for (const id of pick2.team) occupied.add(identity(id))
    assert.equal(occupied.size, 8)
    await count(thirdBefore.filter((r) => free(teams.get(originalId(r.id)))).length)
    assert.equal(url().get('absolute'), '1')
    await p.reload()
    const thirdRows = await waitStage(third.id)
    assert.ok(await absolute.isChecked())
    await checkRanks(third, thirdRows)
    await absolute.uncheck()
    await count(thirdRows.filter((r) => free(teams.get(originalId(r.id)))).length)
    await layout('third')
    await btn('取消' + first.label + '选队').click()
    await btn('取消' + second.label + '选队').click()
    await count(thirdRows.length)

    // 校对全部节点的成绩筛选。使用真正返回的快照，允许某些节点无队达标。
    for (const mode of modes) {
      const title = mode === 'king' ? '异相仲裁' : modeNames[mode]
      await btn(title, p.locator('.sb-tabs')).click()
      const targets = seasonTargets.filter((t) => t.mode === mode)
      for (const t of targets) {
        const rows = await node(t)
        await count(rows.length)
        assert.doesNotMatch(await p.locator('.season-board .rk-list').innerText(), /0T 0\/|通关 0\.0%/)
        const criteria = {
          clear: (r) => r.clear > 0,
          zero: (r) => r.zero > 0,
          full: (r) => r.score !== null && r.score >= t.maxScore,
          goal: (r) => r.score !== null && r.score >= t.goal,
        }
        for (const key of ['clear', ...(['pf', 'as'].includes(mode) ? ['goal', 'full'] : ['zero'])]) {
          await filter.selectOption(key)
          await count(rows.filter(criteria[key]).length)
        }
        await filter.selectOption('all')
        await layout(t.id, t === targets[0])
      }
    }
    assert.equal(snapshots.size, 14)
    const target = seasonTargets.find((t) => t.id === 'king-48-plight')
    const rows = await node(target)
    const options = rows.filter((r) => r.choice && changed(r))
    assert.ok(options.length, '绝境中至少应有一套含增益和非原配的预设')
    const row = options.find((r) => teams.get(originalId(r.id)).team.includes('1513')) ?? options[0]
    const line = teams.get(originalId(row.id))
    await query.fill(line.team.join(' '))
    await count(1)
    await head.locator('.sb-fit').click()
    await p.locator('.sb-modal').waitFor()
    const detail = await p.locator('.sb-modal').innerText()
    const n = row.samples ?? (await snapshots.get(target.id)).samples
    assert.ok(detail.includes('第 ' + (row.sample + 1) + ' 场最佳'), detail)
    assert.ok(detail.includes('打开详情时的成绩'), detail)
    assert.ok(detail.includes((row.tested ?? row.candidates) + '/' + row.candidates + ' 套'), detail)
    assert.ok(detail.includes('当前配装 ' + n + ' 场'), detail)
    await layout('detail')
    await btn('带入本关挑战').click()
    await p.locator('.battle-start').waitFor()
    const cfg = await read()
    assert.equal(cfg.encounter.challenge, target.id)
    assert.equal(cfg.encounter.challengeChoice, row.choice)
    assert.deepEqual(
      cfg.team.map((m) => m.id),
      line.team,
    )
    assert.deepEqual(
      cfg.team.map((m) => m.relicRole ?? 'main'),
      line.team.map((id) => row.roles[id] ?? 'main'),
    )
    assert.ok(cfg.team.every((m) => m.relicFit.grade === benchGrades[2]))
    await p.goBack()
    await waitStage(target.id)
    assert.equal(await query.inputValue(), line.team.join(' '))
    await head.locator('.sb-go').click()
    await p.locator('.battle-start').waitFor()
    await p.locator('.ch-advanced:not([open]) > summary').click()
    await btn('按本关选装').click()
    const study = p.locator('.outfit-study')
    await study.waitFor()
    assert.equal(await study.getByLabel('选装排序目标').inputValue(), 'best')
    await study.getByLabel('选装排序目标').selectOption('damage300')
    await study.getByLabel('选装排序目标').selectOption('best')
    const slots = study.locator('.outfit-slots button:not([disabled])')
    assert.ok(await slots.count())
    for (let i = 1; i < (await slots.count()); i++) await slots.nth(i).click()
    await layout('outfit')
    assert.deepEqual(workers, [])
    assert.equal(await requests(), 0)
    if (runOnce) {
      await study.getByRole('button', { name: /开始比较/ }).click()
      await study.locator('.outfit-results, [role=alert]').first().waitFor()
      assert.equal(await study.locator('[role=alert]').count(), 0, await study.innerText())
      assert.ok((await study.locator('.outfit-results article').count()) >= 2)
      await study.getByLabel('选装排序目标').selectOption('damage300')
      await study.locator('.outfit-results details summary').first().click()
      await layout('result')
      assert.ok(workers.length > 0)
      assert.equal(await requests(), 1)
      assert.deepEqual(await read(), cfg)
    }
    await p.keyboard.press('Escape')
    await study.waitFor({ state: 'detached' })
    assert.equal(await requests(), runOnce ? 1 : 0)
    assert.deepEqual(errors, [])
    console.log(
      width,
      '14 节点、四档、筛选、同身份排除、胜出配装和增益通过，显式选装次数',
      await requests(),
    )
  } finally {
    await p.close()
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    if (folder) mkdirSync(folder, { recursive: true })
    const widths = (process.env.W || '1360,390').split(',').map(Number)
    for (const [i, width] of widths.entries()) await check(browser, width, i === 0)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
