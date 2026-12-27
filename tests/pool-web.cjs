const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8955').replace(/\/$/, '')

;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await browser.newPage({
        viewport: { width, height: 960 },
        colorScheme: width === 390 ? 'dark' : 'light',
      })
      p.setDefaultTimeout(30000)
      const workers = [],
        posts = [],
        errors = []
      p.on('worker', (w) => workers.push(w.url()))
      p.on('request', (r) => {
        if (r.method() === 'POST') posts.push(r.url())
      })
      p.on('pageerror', (e) => errors.push(e.message))
      const button = (name) => p.getByRole('button', { name, exact: true })
      const download = async (name) => {
        const file = p.waitForEvent('download')
        await button(name).click()
        return JSON.parse(readFileSync(await (await file).path(), 'utf8'))
      }
      await p.goto(root + '/?view=team&lineup=wolf-aha&tier=1')
      await button('队伍对比').click()
      await p.getByLabel('队伍对比设置').waitFor()
      const run = p.getByRole('button', { name: /开始对比/ })
      assert.match(await run.innerText(), /1 队/)
      for (const [name, n] of [
        ['阮·梅', 5],
        ['花火', 15],
      ]) {
        await p.locator('.pool-add').click()
        await p.getByLabel('搜索候选角色').fill(name)
        await button(name).click()
        await p.getByLabel('候选档位').selectOption('高')
        await button('加入候选').click()
        assert.match(await run.innerText(), new RegExp(n + ' 队'))
      }
      assert.equal(await p.locator('.pool-add').count(), 0)
      await button('花火必选').click()
      assert.match(await run.innerText(), /10 队/)
      await button('花火必选').click()
      await button('调整花火站位').click()
      await button('调整阮·梅站位').click()
      assert.match(await p.locator('.pool-unit').nth(4).innerText(), /花火/)
      await button('混沌全层').click()
      await p.getByLabel('混沌期数').selectOption('1019')
      await p.getByLabel('混沌层数').selectOption('12')
      await button('下半').click()
      await button('选用本关').click()
      await button('多队分配').click()
      await button('队伍对比').click()
      assert.equal(await p.locator('.pool-unit').count(), 6)
      assert.match(await p.locator('.pool-scene').innerText(), /下半/)
      await p.getByLabel('推演预算', { exact: true }).selectOption('5')
      await p.waitForTimeout(200)
      assert.equal(workers.length, 0)
      await run.click()
      await p.getByLabel('队伍对比结果').waitFor()
      const count = workers.length
      assert.ok(count > 0)
      const result = await download('导出报告')
      assert.equal(result.teams.length, 15)
      assert.equal(new Set(result.teams.map((row) => row.positions.join(','))).size, 15)
      assert.equal(result.simulations, 15 * result.samples)
      assert.ok(result.samples >= 2)
      assert.ok(
        result.teams.every(
          (row) =>
            row.config.encounter.moc.season === '1019' &&
            row.config.encounter.moc.side === 'lower' &&
            row.config.team.every((m) => m.start === 50),
        ),
      )
      await p.getByLabel('队伍排序目标').selectOption('damage300')
      const best = result.rankings.find((w) => w.goal === 'damage300').order[0]
      assert.ok(
        Math.abs(
          result.teams[best].stats.damage300 - Math.max(...result.teams.map((t) => t.stats.damage300)),
        ) <= 1e-7,
      )
      assert.equal(await p.locator('.pool-swaps button').count(), 2)
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      await button('查看明细').click()
      await button('队员与行动').click()
      assert.equal(await p.locator('.pool-person').count(), 4)
      await button('队伍指标').click()
      const pair = await download('导出所选配置')
      assert.deepEqual(pair.config, result.teams[best].config)
      assert.equal(pair.baseline.samples, pair.config.samples)
      assert.equal(workers.length, count)
      await button('带到挑战对照').click()
      await p.locator('.battle-start').waitFor()
      assert.equal(workers.length, count)
      assert.deepEqual(posts, [])
      assert.deepEqual(errors, [])
      await p.close()
      console.log(width, '六选四、候选回读、混沌下半、一换一、排序和导出对照通过')
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
