const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  const page = await browser.newPage({ viewport: { width: 1360, height: 965 }, locale: 'zh-CN' })
  const errors = []
  const { ready, snapshot } = require('./battle-runs.cjs').watchBattles(page)
  await ready
  page.setDefaultTimeout(18000)
  const snap = async (name) => {
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: path.join(process.env.SCREENSHOTS, name + '.png') })
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  const visit = async (query) => {
    await page.goto(root + '/' + query)
    await page.locator('main h1').waitFor()
  }
  page.on('pageerror', (e) => errors.push(e.message))
  const idle = async (n, label) => {
    await page.waitForTimeout(440)
    const state = await snapshot()
    assert.equal(state.count, n, label + ' 时意外启动推演')
    return state
  }
  try {
    for (const link of [
      '',
      '?case=swarm',
      '?case=expectation&calc=fast',
      '?view=pair',
      '?case=support&audit=auto',
      '?moc=1009&floor=12',
      '?moc=1009&floor=12&calc=fast',
    ]) {
      await visit(link)
      await idle(0, link || '首次打开')
      if (!link) await snap('initial')
    }
    console.log('七种入口加载后均未创建战斗线程或提交战斗数据')
    await page.getByLabel('混沌期数').selectOption('113')
    await button('第 2 层').click()
    await page.getByLabel('每次固定伤害').fill('11000')
    await page.locator('.hall-lineup button').last().click()
    await page.locator('dialog .eid-levels button').nth(1).click()
    await button('应用配置').click()
    await button('完整推演').click()
    await page.getByLabel('推演预算', { exact: true }).selectOption('1000')
    await page
      .locator('.hall-controls input[type=file]')
      .setInputFiles(path.join(__dirname, '../examples/hall.json'))
    await button('直接替换').click()
    await page.waitForFunction(() => document.querySelector('[aria-label=混沌期数]').value === '1009')
    await idle(0, '关卡、校准、阵容和导入')
    await page.locator('.hall-method').scrollIntoViewIfNeeded()
    await snap('hall-idle')
    await button('在推演台分析此队').last().click()
    await page.locator('.members .member').first().click()
    await page.getByLabel('选择角色').selectOption('1003')
    await button('直接替换').click()
    await page.locator('dialog .eid-levels button').last().click()
    await button('由装备计算').click()
    await page.locator('dialog .grid2 select').first().selectOption('')
    await button('应用配置').click()
    await idle(0, '跨页复制与队员、装备、星魂')
    await button('设为基准').click()
    await button('取消对照').click()
    await button('快速预估').click()
    await page.getByLabel('均值误差目标').selectOption('5')
    await button('完整推演').click()
    await page.getByLabel('推演预算', { exact: true }).selectOption('10')
    await button('配速助手').click()
    await button('双人配速').click()
    await page.locator('.pace-heroes button').nth(2).click()
    await button('单人调速').click()
    await button('自定义').click()
    await page.getByLabel('起始速度').fill('129')
    await button('工具').click()
    await page.locator('dialog').getByText('资料库', { exact: true }).click()
    await button('实战校验').click()
    await page.getByLabel('实战记录', { exact: true }).fill('角色,动作\n姬子,战技')
    await button('只看决策').click()
    await button('推演台').click()
    await idle(0, '基准、扫描范围、模式、校验和导航')
    await visit('?view=bench')
    await button('我的方案').click()
    await page
      .locator('dialog input[type=file]')
      .setInputFiles(path.join(__dirname, '../examples/expectation.json'))
    await page.locator('dialog').waitFor({ state: 'hidden' })
    await page.getByLabel('推演预算', { exact: true }).selectOption('single')
    await idle(0, '单队导入和预算')
    await page.locator('.ready-start').click()
    await page.locator('.big').waitFor()
    const first = await idle(1, '一次启动')
    assert.equal(JSON.parse(first.last.query).config.samples, 1)
    await button('实战校验').click()
    await page.getByLabel('实战记录', { exact: true }).fill('角色,动作\n停云,战技')
    await button('开始比对').click()
    await page.locator('.verify [role=status]').first().waitFor()
    await button('推演台').click()
    await page.locator('.big').waitFor()
    await idle(1, '校验复用与返回')
    await page.locator('.config select').first().selectOption('4')
    await page
      .getByText(/上次结果已失效/)
      .first()
      .waitFor()
    assert.equal(await page.locator('.big').count(), 0)
    await idle(1, '编辑失效')
    await page.evaluate(() => {
      window.__battleProbe.delayNext = true
    })
    await page.locator('.config .launch').click()
    await page.waitForFunction(() => !!window.__battleProbe.deliverLate)
    const pending = await snapshot()
    await page.locator('.config select').first().selectOption('5')
    assert.equal((await snapshot()).stopped, pending.stopped + 1, '编辑时应终止未完成的线程')
    await page.evaluate(() => window.__battleProbe.deliverLate())
    await idle(2, '过期响应')
    assert.equal(await page.locator('.big').count(), 0)
    await page.setViewportSize({ width: 390, height: 860 })
    await page.locator('.ready-panel').scrollIntoViewIfNeeded()
    await snap('idle-mobile')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.locator('.config .launch').click()
    await page.locator('.big').waitFor()
    const again = await idle(3, '重新启动')
    assert.equal(JSON.parse(again.last.query).config.cycles, 5)
    // 在全新页面模拟最外层 Worker 构造失败。应明确报错，不能回退到上传配置或主线程计算。
    await visit('?case=expectation')
    await page.getByLabel('推演预算', { exact: true }).selectOption('single')
    await page.evaluate(() => {
      const Real = window.Worker
      window.Worker = class extends Real {
        constructor(url, options) {
          if (options?.name === 'hsr-battle') {
            window.Worker = Real
            throw new DOMException('线程不可用', 'NotSupportedError')
          }
          super(url, options)
        }
      }
    })
    await page.locator('.config .launch').click()
    await page.getByRole('alert').filter({ hasText: '无法启动浏览器计算线程' }).waitFor()
    await idle(0, '最外层线程不可用')
    assert.equal(await page.locator('.big').count(), 0)
    await button('重新推演').click()
    await page.locator('.big').waitFor()
    await idle(1, '恢复线程后手动重试')
    assert.equal(await page.getByRole('alert').count(), 0)
    assert.deepEqual(errors, [])
    console.log('最外层线程不可用时提示错误，未上传配置，恢复后可手动重试')
    console.log(
      '换人、星魂、装备、模式、扫描、关卡、双队与单队导入、导航均无自动提交，3 次启动共 3 次本地任务，迟到的结果已丢弃',
    )
  } catch (e) {
    await snap('manual-failure')
    console.error(page.url(), errors)
    throw e
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
