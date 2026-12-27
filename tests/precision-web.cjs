const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { manualRuns } = require('./web.cjs')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  const p = await b.newPage({ viewport: { width: 1360, height: 940 }, locale: 'zh-CN' })
  p.setDefaultTimeout(35000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 140))
  })
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/' + name + '.png' })
  }
  const button = (name) => p.getByRole('button', { name, exact: true })
  const fit = async () =>
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '页面超宽')
  const { open, launch, quiet, single } = manualRuns(p)
  const apply = async () => {
    await p.locator('dialog .primary').last().click()
    const r = await single()
    const t = await r.json()
    await p.locator('.eventMain').waitFor()
    return t.report.first
  }
  try {
    for (const [key, title] of Object.entries({
      swarm: '真蛰虫分裂',
      cocolia: '灭世纪的预兆',
      core: '引擎狭缝',
      rebloom: '回生',
      arm: '等待指令',
      ram: '冲撞',
      reserve: '普攻',
      'jingliu-auto': '终结技',
    })) {
      await open(url + '/?case=' + key)
      await single()
      await p.locator('.eventMain').getByText(title, { exact: true }).waitFor()
      await fit()
      if (key === 'jingliu-auto') {
        await p
          .locator('.eventRow')
          .getByText(/扩散覆盖 3 名/)
          .waitFor()
        await p.locator('.eventMain').getByText('敌方 2、1、3', { exact: true }).waitFor()
      }
      if (key === 'swarm') {
        const box = p.locator('.foe-monitor')
        await box.getByText(/真蛰虫 · 本体/).waitFor()
        await box.getByText(/真蛰虫 · 分裂体/).waitFor()
        await box.scrollIntoViewIfNeeded()
        await shot('swarm')
        await p.setViewportSize({ width: 390, height: 865 })
        await fit()
        await box.scrollIntoViewIfNeeded()
        await shot('swarm-mobile')
      }
      if (['core', 'arm', 'ram', 'rebloom', 'cocolia'].includes(key)) {
        await p.locator('.env').click()
        const options = p.locator('.foe-option')
        await options.waitFor()
        if (key === 'core') {
          await button('添加一次恢复').click()
          const choice = p.getByRole('group', { name: '第 1 次恢复的弱点' })
          await choice.getByRole('button', { name: '冰', exact: true }).click()
          await choice.getByRole('button', { name: '风', exact: true }).click()
          await shot('core')
          const r = await apply()
          const first = r.events.find((e) => e.action === '引擎狭缝')
          assert.deepEqual(first.frame.enemies[0].naturalWeaknesses, ['冰'])
        } else if (key === 'cocolia') {
          await p.getByLabel('二阶段速度来源').selectOption('record')
          await p.getByLabel('二阶段面板速度').fill('201.5')
          await shot('cocolia')
          const r = await apply()
          const change = r.events.find((e) => e.action === '创世者的决意')
          assert.ok(change?.reason.includes('201.5'))
        } else {
          await options.locator('select').selectOption('default')
          const r = await apply()
          assert.ok(!r.events.some((e) => e.action === title))
        }
      }
      console.log(key, '回放与分支通过')
    }
    await open(url + '/?case=support&audit=auto', '.verify-run')
    const generated = await launch('.verify-run')
    assert.equal(generated.request().postDataJSON().config.samples, 1, '校验只需生成单次轨迹')
    await p.locator('.decision-list').waitFor()
    await fit()
    const sample =
      '角色,动作,目标,出手前战技点\n停云,终结技,丹恒·饮月,3\n丹恒·饮月,终结技,敌方,0\n停云,战技,丹恒·饮月,3'
    await p.getByLabel('实战记录', { exact: true }).fill(sample)
    await quiet('开始比对前')
    assert.equal(await p.locator('.verify .fold').count(), 0, '粘贴实战记录不应自动比对')
    await button('开始比对').click()
    await p
      .locator('.decision-issue')
      .getByText(/第 2 次实测/)
      .waitFor()
    await p.getByText(/2 \/ 3 行吻合/).waitFor()
    const dl = p.waitForEvent('download')
    await button('导出推演决策').click()
    const file = await dl
    await p.locator('.decision-issue').scrollIntoViewIfNeeded()
    await shot('audit-mobile')
    await fit()
    await p.setViewportSize({ width: 1360, height: 980 })
    await p.evaluate(() => scrollTo(0, 0))
    await shot('audit')
    await p.locator('.verify input[type=file]').setInputFiles(await file.path())
    await p.waitForFunction(() =>
      document
        .querySelector('.verify textarea')
        ?.value.startsWith('角色,动作,目标,出手前战技点,战技点,'),
    )
    await quiet('开始比对前')
    assert.equal(await p.locator('.verify .fold').count(), 0, '导入 CSV 不应自动比对')
    await button('开始比对').click()
    await p.getByText('提供的字段均吻合').waitFor()
    await button('完整事件').click()
    assert.equal(await p.locator('.decision-audit').count(), 0)
    await quiet('切换校验模式后')
    assert.deepEqual(errors, [])
    console.log('决策校验、CSV导出导入与布局通过')
  } catch (e) {
    console.error(p.url(), errors)
    await shot('precision-error')
    throw e
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
