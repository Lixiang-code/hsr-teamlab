const attribute = (v) =>
  v.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
// 显式启动、资料检索和逐帧回放验收。本地运行需设置 TEST_URL。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')
const extraExamples = {
  spark4: /直播连线/,
  silver999: /百段弹射/,
  gem: /宝石.*连携/,
  kings: /王者.*连携/,
  forge: /万淬心/,
  orbit: /拓星者.*助战/,
  broadcast: /连麦对决/,
  pollution: /污染等级 3/,
}
const root = process.env.TEST_URL || 'http://127.0.0.1:8931'
const fmt = (v, n = 1) => v.toLocaleString('zh-CN', { maximumFractionDigits: n })
const normalize = (s) => s.replace(/\s+/g, ' ').trim()

;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of [1360, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 910 }, locale: 'zh-CN' })
      page.setDefaultTimeout(20000)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      const { open, single, quiet } = manualRuns(page)
      const button = (name) => page.getByRole('button', { name, exact: true })
      const fit = async (label) => {
        const problems = await page.evaluate(() => {
          const bad = []
          if (document.documentElement.scrollWidth > innerWidth + 1)
            bad.push('整页 ' + document.documentElement.scrollWidth)
          for (const elem of document.querySelectorAll(
            '.aha-report,.aha-heading,.aha-current,.aha-billing,.aha-billing >span,.aha-billing strong,.aha-billing small,.aha-billing b,.eventMain,.memo-card,.lib-detail,.enc-frame,.foe-monitor,.foe-monitor>section,.enc-ally,.enc-ally-head,.enc-gauge>div:first-child',
          )) {
            if (!elem.getClientRects().length) continue
            const box = elem.getBoundingClientRect()
            if (elem.scrollWidth > elem.clientWidth + 1 || box.left < -1 || box.right > innerWidth + 1)
              bad.push(
                (elem.className || elem.tagName) +
                  ' ' +
                  Math.round(box.width) +
                  '/' +
                  elem.scrollWidth +
                  ' ' +
                  elem.innerText.slice(0, 32),
              )
          }
          return bad
        })
        assert.deepEqual(problems, [], width + 'px ' + label + ' 内容溢出')
        await quiet(label)
      }
      const shot = async (name, selector = '.enc-frame') => {
        if (process.env.SCREENSHOTS)
          await page
            .locator(selector)
            .first()
            .screenshot({ path: path.join(process.env.SCREENSHOTS, name + '-' + width + '.png') })
      }
      await open(root + '/?case=aha')
      await button('资料库').click()
      const versions = page.getByLabel('上线版本'),
        rows = page.locator('.lib-row'),
        detail = page.locator('.lib-detail')
      await versions.selectOption('4.x')
      for (const [j, count] of [16, 24, 12].entries()) {
        await page.locator('.lib-tabs button').nth(j).click()
        assert.equal(await rows.count(), count)
        await rows.last().click()
        await fit('4.x 资料筛选第 ' + (j + 1) + ' 类')
      }
      await page.locator('.lib-tabs button').first().click()
      await versions.selectOption('4.8')
      assert.equal(await rows.count(), 2)
      await versions.selectOption('4.5')
      await rows.filter({ hasText: '知更鸟·晴歌' }).click()
      await detail.getByText('忆灵 · 晴空乐手', { exact: true }).waitFor()
      await versions.selectOption('4.x')
      await page.getByLabel('搜索资料').fill('星神★阿哈')
      assert.equal(await rows.count(), 1)
      await rows.first().click()
      assert.match(await detail.innerText(), /愿力/)
      await fit('版本检索与忆灵')
      await open(root + '/?case=aha')
      await page.locator('.members .member').first().click()
      await page.getByLabel('选择角色').selectOption('1511')
      const dialog = page.locator('dialog')
      await dialog.locator('.eid-levels button').last().click()
      await dialog.getByLabel('欢愉度 %', { exact: true }).fill('43.5')
      assert.match(await dialog.innerText(), /愿力/)
      await button('应用配置').click()
      await quiet('切换角色、星魂和欢愉度')
      await page.locator('.members .member').first().click()
      assert.equal(await dialog.getByLabel('欢愉度 %', { exact: true }).inputValue(), '43.5')
      await button('应用配置').click()
      await quiet('二次编辑')
      for (const key of ['aha', 'stage4', 'fever', 'zero', ...Object.keys(extraExamples)]) {
        await open(root + '/?case=' + key)
        const response = await single()
        const { events } = (await response.json()).report.first
        const heading = page.locator('.eventMain').first(),
          slider = page.getByLabel('回放进度')
        await heading.waitFor()
        const jump = async (n) => {
          assert.ok(n >= 0 && n < events.length, key + ' 缺少对应事件')
          await slider.fill(String(n))
          await page.waitForFunction(
            ({ i, name, action }) => {
              const e = document.querySelector('.eventMain')
              return (
                document.querySelector('[aria-label="回放进度"]').value === String(i) &&
                e.querySelector('b')?.innerText === name &&
                e.querySelector(':scope > b + span')?.innerText === action
              )
            },
            { i: n, name: events[n].name, action: events[n].action },
          )
          await fit(key + ' 第 ' + (n + 1) + ' 条')
        }
        await fit(key + ' 初始回放')
        await shot(key)
        if (key === 'aha' || key === 'stage4') {
          const show = page.locator('.aha-report')
          const compare = async (n) => {
            await jump(n)
            const m = events[n].frame.elation
            const header = normalize(await show.locator('.aha-heading').innerText())
            assert.ok(header.includes((m.up ? '爽点 ' : '笑点 ') + attribute(m.punch)))
            assert.ok(header.includes('阿哈 ' + attribute(m.speed) + ' 速'))
            assert.ok(
              header.includes(m.wait == null ? '等待笑点' : '剩余 ' + fmt(m.wait, 2) + ' 行动值'),
            )
            const actors = show.locator('.aha-billing>span')
            assert.equal(await actors.count(), m.actors.length)
            assert.equal(m.actors.length, 4)
            const names = await page.locator('.enc-ally-head strong').allTextContents()
            for (const [j, x] of m.actors.entries()) {
              const card = actors.nth(j),
                line = normalize(await card.innerText())
              assert.equal(await card.locator('b').innerText(), names[x.slot])
              if (x.order)
                assert.ok(
                  line.includes('参演 ' + x.order) ||
                    line.includes('顺位值 ' + x.order) ||
                    line.includes('第 ' + (j + 1) + ' 位') ||
                    line.includes('第' + (j + 1) + '位'),
                  line,
                )
              else assert.match(line, /压轴/)
              assert.ok(line.includes('欢愉度 ' + attribute(x.rating) + '%'))
              assert.ok(line.includes((m.up ? '绝活共赏 ' : '好活当赏 ') + attribute(x.award)))
            }
            if (m.source) {
              const current = normalize(await show.locator('.aha-current').innerText())
              assert.ok(current.includes(m.source) && current.includes(attribute(m.spent) + ' 点'))
            } else assert.equal(await show.locator('.aha-current').count(), 0)
          }
          if (key === 'aha') {
            const fixed = events.findIndex((e) => e.frame?.elation?.source === '爻光终结技')
            assert.ok(fixed >= 0)
            assert.equal(events[fixed].frame.elation.spent, 20)
            await compare(fixed)
            await shot('aha-extra')
            await compare(events.findIndex((e) => e.action === '阿哈结算'))
            await compare(events.findIndex((e) => e.frame?.elation?.source === '自然行动'))
          } else {
            await compare(events.findIndex((e) => e.frame?.elation?.source && !e.frame.elation.up))
            await compare(events.findIndex((e) => e.frame?.elation?.up))
            assert.match(await show.innerText(), /压轴/)
          }
        } else if (key === 'fever') {
          const k = events.findIndex(
            (e) =>
              e.frame?.memos?.some((m) => m.name === '晴空乐手') &&
              e.frame?.states?.flat().some((s) => s.includes('Fever')),
          )
          await jump(k)
          await page.getByLabel('晴空乐手的忆灵状态', { exact: true }).waitFor()
          assert.match(await page.locator('.enc-frame').innerText(), /Fever/)
          await shot('fever-players')
        } else if (key === 'zero') {
          const chain = events.flatMap((e, i) => (e.action.includes('零号连线') ? [i] : []))
          assert.ok(chain.length >= 2)
          for (const n of chain.slice(0, 3)) await jump(n)
          const frame = await page.locator('.enc-frame').innerText()
          assert.match(frame, /咬合力/)
          assert.match(frame, /切分音/)
        } else {
          const match = extraExamples[key]
          const n = events.findIndex((e) =>
            key === 'broadcast'
              ? e.frame?.enemies?.length === 6 && e.frame.enemies.some((x) => x.shared === '5014010')
              : key === 'pollution'
                ? e.frame?.enemies?.some((x) => x.status?.some((s) => match.test(s)))
                : match.test(e.action),
          )
          await jump(n)
          if (key === 'broadcast' || key === 'pollution') {
            assert.match(await page.locator('.enc-frame').innerText(), match)
            if (key === 'broadcast')
              assert.match(await page.locator('.enc-frame').innerText(), /共享生命/)
            await shot(key + '-active')
          } else assert.match(await heading.innerText(), match)
          if (key === 'silver999') {
            const count = events[n].segments?.length ?? 0
            assert.ok(count >= 100)
            const details = page.locator('.hits-root')
            if (!(await details.evaluate((e) => e.open))) await details.locator('summary').click()
            await details.locator('tbody tr').first().waitFor({ state: 'attached' })
            assert.equal(await details.locator('tbody tr').count(), count)
            await fit('银狼LV.999 多段明细')
          }
        }
        await page.getByTitle('回到开头', { exact: true }).click()
        await page.getByTitle('下一步', { exact: true }).click()
        await quiet(key + ' 切帧')
      }
      assert.deepEqual(errors, [])
      console.log(
        width,
        '4.x 版本筛选、欢愉度编辑、十二组示例、固定与自然时刻、升格、队伍联动、分场与污染逐帧通过',
      )
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
