const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { manualRuns, referenceSummary } = require('./battle-runs.cjs')
const path = require('node:path')
const url = process.env.TEST_URL || 'http://127.0.0.1:8935'
;(async () => {
  const b = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox'],
  })
  try {
    for (const [width, groupId] of [
      [1360, 'as-3022-4-starward'],
      [390, 'pf-2001-4'],
      [390, 'peak-12-knights'],
    ]) {
      const knights = groupId === 'peak-12-knights'
      const p = await b.newPage({ viewport: { width, height: 965 } })
      p.setDefaultTimeout(45000)
      const { open, quiet, launch } = manualRuns(p)
      const errors = []
      p.on('pageerror', (err) => errors.push(err.message))
      const btn = (name) => p.getByRole('button', { name, exact: true })
      const pick = (name, key) => p.getByLabel(name, { exact: true }).selectOption(key)
      await open(url + '/?view=lab&tab=assign', '.team-choices')
      await pick('挑战赛期', groupId)
      if (groupId.startsWith('as-')) await pick('节点 3 增益', '3111092')
      await quiet('更换分队和节点')
      await btn('开始分队').click()
      await p.getByLabel('分队结果').waitFor({ timeout: 105000 })
      await quiet('分队在浏览器内完成')
      await p.locator('.lab-report summary').click()
      if (process.env.SCREENSHOTS)
        await p.screenshot({
          path: path.join(process.env.SCREENSHOTS, (knights ? 'knights' : 'assign') + width + '.png'),
          fullPage: true,
        })
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      const file = p.waitForEvent('download')
      await btn('导出分队').click()
      const raw = JSON.parse(require('node:fs').readFileSync(await (await file).path(), 'utf8'))
      assert.equal(raw.group.id, groupId)
      assert.equal(raw.assignment.length, groupId.startsWith('pf-') ? 2 : 3)
      if (knights) {
        assert.equal(raw.stars.length, 9)
        assert.equal(raw.prismatic, null)
        assert.ok(raw.totals.samples.every((x) => Number.isInteger(x) && x >= 0 && x <= 9))
        const report = await p.locator('.lab-report').innerText()
        assert.match(report, /总星数/)
        assert.match(report, /至少 9 星/)
        assert.doesNotMatch(report, /总分|虹星|棱彩星|上半|下半|星启/)
      }
      assert.deepEqual(raw.budget, { seconds: 2 })
      assert.ok(raw.pilotSamples >= 2)
      assert.equal(raw.pilotStart, raw.verificationSamples ? 320000 : 0)
      if (raw.verificationSamples) assert.equal(raw.pilotSamples, 2)
      const n = raw.verificationSamples || raw.pilotSamples
      assert.ok(n >= 2)
      assert.equal(raw.totals.samples.length, n)
      for (const row of raw.assignment) {
        assert.equal(row.config.samples, n)
        const fixed = referenceSummary({ config: row.config }, n).report
        assert.equal(row.meanScore, fixed.stageScore.mean)
        assert.equal(row.damage300, fixed.damage300.mean)
      }
      await btn('载入该队复核').first().click()
      await quiet('分队带回单队')
      const res = await launch(),
        report = await res.json()
      assert.deepEqual(res.query.config.team, raw.assignment[0].config.team)
      const actual = referenceSummary(res.query, report.report.n).report
      assert.equal(report.report.stageScore.mean, actual.stageScore.mean)
      if (knights) {
        assert.equal(report.report.combat.zeroClears, actual.combat.zeroClears)
        assert.match(await p.locator('.summary .stage-score').innerText(), /骑士星数/)
        assert.ok(
          (await p.locator('.summary .zero-clears').innerText()).includes(
            actual.combat.zeroClears + ' / ' + actual.n,
          ),
        )
      }
      assert.equal(report.report.damage300.mean, actual.damage300.mean)
      assert.deepEqual(errors, [])
      await p.close()
      console.log(width, raw.group.id, '分队复核通过')
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
