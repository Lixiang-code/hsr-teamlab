// 已启动生产构建时显式执行。六人全部 E1、两金对照，不读取用户存档，不改本地评分表。
const { chromium } = require('playwright-core')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const base = process.env.TEST_URL || 'http://127.0.0.1:8955'
const out = process.env.SCREENSHOTS
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    const p = await browser.newPage({ viewport: { width: 1380, height: 960 }, locale: 'zh-CN' })
    const issues = [],
      started = []
    p.on('pageerror', (e) => issues.push(e.message))
    p.on('request', (r) => {
      if (r.method() === 'POST') issues.push(r.url())
    })
    p.on('worker', (w) => started.push(w.url()))
    const btn = (name) => p.getByRole('button', { name, exact: true })
    await p.goto(base + '/?view=lab&tab=pool&lineup=wolf-aha&tier=1&target=rating-king')
    for (const id of ['8009', '1306']) {
      await p.locator('.pool-add').click()
      await p.getByLabel('搜索候选角色').fill(id)
      await p.locator('.pool-pick-list button').first().click()
      await btn('加入候选').click()
    }
    // 使用实际编辑器改星魂。仅改起始星魂，保留高配的遗器与 S1 光锥。
    for (let i = 0; i < 6; i++) {
      const card = p.locator('.pool-unit').nth(i)
      await card.getByRole('button', { name: /^编辑候选/ }).click()
      const dialog = p.getByRole('dialog')
      await dialog.getByRole('button', { name: 'E1', exact: true }).click()
      await dialog.getByRole('button', { name: '应用配置', exact: true }).click()
      await dialog.waitFor({ state: 'hidden' })
      assert.match(await card.innerText(), /E1/)
    }
    await btn('+2 金').click()
    // 直接使用玩家手选 E1 后的默认投入范围。不能靠脚本手动勾回被遗漏的星魂。
    assert.match(await p.locator('.joint-scope').innerText(), /星魂 5 项/)
    await btn('可投入项目').click()
    const stars = p.locator('.pool-invest-pick input[aria-label$=" · 星魂"]')
    assert.equal(await stars.count(), 5)
    for (const item of await stars.all()) assert.ok(await item.isChecked())
    await btn('取消').click()
    assert.equal(started.length, 0)
    await p.mouse.move(1, 1)
    if (out) await p.locator('.pool-layout').screenshot({ path: out + '/setup-e1.png' })
    await p.evaluate(() => {
      window.framesLog = []
      const monitor = new MutationObserver(() => {
        const root = document.querySelector('.joint-live')
        if (!root || !root.querySelector('.joint-leader')) return
        const label = root.innerText
        if (label !== window.framesLog.at(-1)?.label)
          window.framesLog.push({ t: performance.now(), label })
      })
      monitor.observe(document.body, { childList: true, characterData: true, subtree: true })
    })
    await p.getByRole('button', { name: /开始联合求解/ }).click()
    await p.getByLabel('联合求解结果').waitFor({ timeout: 360000 })
    const progress = await p.evaluate(() => window.framesLog.map((x) => x.t))
    let peak = 0
    for (const t of progress)
      peak = Math.max(peak, progress.filter((x) => x >= t && x < t + 1000).length)
    const file = p.waitForEvent('download')
    await btn('导出报告').click()
    const report = JSON.parse(fs.readFileSync(await (await file).path(), 'utf8'))
    assert.equal(report.teams.length, 15)
    assert.equal(report.allocations, 654)
    assert.equal(report.request.investment.enabled.filter((k) => k.endsWith('/e')).length, 5)
    assert.equal(report.request.members.length, 6)
    assert.ok(
      report.request.members.every((m) => m.eidolon === 1 && m.rank === 1 && m.relicFit.grade === '高'),
    )
    assert.ok(report.teams.every((g) => g.states[0].team.every((m) => m.eidolon === 1)))
    assert.ok(
      report.teams.some((g) => g.paths.some((x) => x.spend.some((s) => s.item.kind === 'eidolon'))),
    )
    if (out) fs.writeFileSync(out + '/report-e1.json', JSON.stringify(report))
    const roster = (p) => {
      const r = report.teams[p.roster],
        s = r.states[p.state]
      return {
        ids: s.team.map((m) => m.id),
        damage300: s.stats.damage300,
        spent:
          r.paths[p.path]?.spend.map(({ item, count }) => [
            s.team[item.slot].id,
            item.kind,
            item.cone ?? '',
            item.original + count,
          ]) ?? [],
      }
    }
    console.log(
      JSON.stringify({
        initial: report.request.members.map((m) => [m.id, m.eidolon, m.cone, m.rank]),
        ms: report.elapsedMs,
        teams: report.teams.length,
        allocations: report.allocations,
        configurations: report.configurations,
        samples: report.samples,
        simulations: report.simulations,
        frames: progress.length,
        maxPerSec: peak,
        workers: started.length,
        original: roster(report.ranking.start),
        zero: roster(report.ranking.zero),
        one: roster(report.ranking.boards[1][0]),
        two: roster(report.ranking.boards[2][0]),
        pinned: roster(report.ranking.pinned),
        warnings: report.warnings,
        issues,
      }),
    )
    if (out) {
      await p.mouse.move(1, 1)
      const winner = await p.locator('.joint-report .pool-best').boundingBox()
      const board = await p.locator('.joint-report .joint-boards').boundingBox()
      await p.screenshot({
        path: out + '/solver-e1.png',
        fullPage: true,
        clip: {
          x: winner.x - 12,
          y: winner.y - 12,
          width: winner.width + 24,
          height: board.y + board.height - winner.y + 24,
        },
      })
    }
    await btn('查看投入明细').click()
    const compare = p.locator('.joint-ways')
    await compare.locator('summary').click()
    const pureStars = compare.getByRole('button', { name: /只补星魂/ })
    const pureRanks = compare.getByRole('button', { name: /只升叠影/ })
    assert.equal(await pureStars.count(), 1)
    assert.equal(await pureRanks.count(), 1)
    const currentWorkers = started.length
    await pureRanks.click()
    assert.equal(await pureRanks.getAttribute('aria-pressed'), 'true')
    if (out) await p.getByRole('dialog').screenshot({ path: out + '/gold-way-check.png' })
    await pureStars.click()
    assert.equal(await pureStars.getAttribute('aria-pressed'), 'true')
    assert.equal(started.length, currentWorkers)
    assert.ok(report.samples >= 2)
    assert.ok(peak <= 3)
    assert.ok(progress.length || report.elapsedMs < 900)
    assert.deepEqual(issues, [])
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
