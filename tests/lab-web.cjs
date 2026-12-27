const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { manualRuns, referenceSummary } = require('./battle-runs.cjs')
const path = require('node:path')
const url = process.env.TEST_URL || 'http://127.0.0.1:8935'
;(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 1000 } })
      p.setDefaultTimeout(30000)
      const errors = [],
        workers = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('worker', (w) => {
        if (w.url().includes('studyWorker')) workers.push(w)
      })
      const { quiet, open, launch } = manualRuns(p)
      const get = (n) => p.getByRole('button', { name: n, exact: true })
      const pick = async (n, v) => p.getByLabel(n, { exact: true }).selectOption(v)
      const capture = async (key) => {
        if (process.env.SCREENSHOTS)
          await p.screenshot({
            path: path.join(process.env.SCREENSHOTS, key + width + '.png'),
            fullPage: true,
          })
        const wide = await p.evaluate(() =>
          [
            ...document.querySelectorAll(
              'body,.laboratory,.result-stage,.stage-picker,.lab-card,dialog,.ev-read,.ev-metrics',
            ),
          ]
            .filter((el) => el.offsetWidth > 0 && el.scrollWidth > el.clientWidth + 2)
            .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
        )
        assert.deepEqual(wide, [], key + width + ' ' + JSON.stringify(wide))
      }
      await open(url + '/?view=lab&decision=fei&stage=avg-moc', '.laboratory')
      await get('增加环境').click()
      await pick('玩法 2', 'pf')
      await pick('关卡 2', 'pf-2001-4-upper')
      await pick('关卡增益 2', 'encouragement')
      await p.locator('.stage-profile summary').first().click()
      await capture('lab')
      await p.locator('.stage-profile summary').first().click()
      await quiet('浏览或更换候选不能推演')
      assert.equal(workers.length, 0)
      await get('开始求解').click()
      await get('停止').click()
      await get('开始求解').click()
      await p.locator('.result-stage').first().waitFor({ timeout: 85000 })
      assert.equal(await p.locator('.result-stage').count(), 2)
      await quiet('本机初筛复核不会提交服务器任务')
      assert.ok(workers.length >= 1)
      await capture('solved')
      const done = p.waitForEvent('download')
      await get('导出全部结果').click()
      const data = JSON.parse(require('node:fs').readFileSync(await (await done).path(), 'utf8'))
      const row = data.results[1].rows.find((x) => x.index !== 0)
      const base = data.results[1].rows.find((x) => x.index === 0)
      assert.deepEqual(data.budget, { seconds: 2 })
      assert.ok(row.n >= 2)
      for (const group of data.results) {
        assert.ok(
          group.rows.every((r) => r.n === row.n && r.config.samples === row.n),
          '多环境的复核场数应一致',
        )
        for (const excluded of group.screened) assert.equal(excluded.pilot.n, 2)
      }
      assert.equal(row.n, base.n)
      assert.equal(row.config.samples, row.n)
      const fixed = referenceSummary({ config: row.config, baseline: base.config }, row.n)
      assert.ok(Math.abs(fixed.report.damage300.mean - row.damage300) < 1e-5)
      assert.ok(Math.abs(fixed.reference.mean - base.total) < 1e-5)
      assert.equal(fixed.report.stageScore.mean, row.score)
      await p
        .locator('.result-stage')
        .nth(1)
        .getByRole('button', { name: '载入这对配置' })
        .first()
        .click()
      await quiet('带入结果不提交')
      const res = await launch(),
        q = await res.json()
      assert.deepEqual(res.query.config.team, row.config.team)
      assert.deepEqual(res.query.baseline.team, base.config.team)
      const expected = referenceSummary(res.query, q.report.n)
      assert.equal(q.report.damage300.mean, expected.report.damage300.mean)
      assert.equal(q.reference.mean, expected.reference.mean)
      assert.equal(q.report.stageScore.mean, expected.report.stageScore.mean)
      assert.equal(q.report.n, q.reference.n)
      await p.locator('.stage-score').first().waitFor()
      await capture('stage')
      await get('选择挑战关卡').click()
      await pick('玩法 1', 'king')
      await pick('关卡 1', 'king-48-plight')
      await pick('关卡增益 1', 'chortle')
      await get('载入关卡').click()
      await quiet('载入绝境')
      await p.getByLabel('推演预算', { exact: true }).selectOption('single')
      const response = await launch()
      const payload = response.request().postDataJSON()
      assert.equal(payload.config.enemyLevel, 120)
      assert.equal(payload.baseline.encounter.challenge, 'king-48-plight')
      assert.equal(payload.config.encounter.challengeChoice, 'chortle')
      await get('选择挑战关卡').click()
      await pick('玩法 1', 'as')
      await pick('关卡 1', 'as-3022-4-2')
      await get('载入关卡').click()
      await quiet('载入末日')
      const ending = await (await launch()).json()
      assert.ok(ending.report.stageScore.mean >= 0)
      await p.getByRole('button', { name: '回到自定义' }).click()
      await quiet('回到自定义')
      assert.deepEqual(errors, [])
      console.log(width, '求解、取消、换环境、快照复跑和三模式切换通过')
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
