const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    const p = await b.newPage({ viewport: { width: 1380, height: 1000 }, locale: 'zh-CN' })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (ev) => {
      if (ev.type() === 'error') errors.push(ev.text().slice(0, 200))
    })
    p.setDefaultTimeout(40000)
    const button = (name) => p.getByRole('button', { name, exact: true })
    const shot = async (name) => {
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/' + name + '.png' })
    }
    const runs = require('./battle-runs.cjs').manualRuns(p)
    await runs.ready
    const idle = async (label) => {
      // 旧版调整设置后有 250 毫秒防抖，检查整个窗口没有意外启动。
      await p.waitForTimeout(350)
      await runs.quiet(label)
    }
    const launch = async (selector, label) => {
      await idle(label)
      const response = await runs.launch(selector)
      assert.equal(response.precision, 0, label + '应运行完整推演')
      assert.equal(
        response.includeRounds,
        selector === '.hall-launch' && 'samples' in response.budget,
        label + '的逐场数据开关有误',
      )
      return response
    }
    const bench = (label) => launch('.config .launch', label)
    const score = async (label, mayReuse = false) => {
      let reply
      if (mayReuse) {
        // 相同方案可能直接复用上次报告，允许少启动一次。
        await idle(label)
        await p.locator('.hall-launch').click()
      } else {
        reply = await launch('.hall-launch', label)
      }
      await p.locator('.hall-score').waitFor()
      if (mayReuse) await runs.quiet(label, true)
      assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
      return reply
    }
    const season = p.getByLabel('混沌期数')
    const rounds = p.getByLabel('推演预算', { exact: true })
    await p.goto(url + '/?moc=1009&floor=12')
    const batch = await (await score('打开混沌回忆')).json()
    assert.equal(batch.rounds, undefined)
    assert.ok(batch.report.n >= 2)
    assert.equal(batch.hall.summary.n, batch.report.n)
    assert.equal(batch.hall.lower.n, batch.report.n)
    await p.locator('.sample-run').waitFor()
    assert.equal(await p.locator('.eventMain').count(), 0)
    await runs.replay(batch.report)
    await p.locator('.eventMain').first().waitFor()
    await idle('按需生成上半回放')
    assert.equal(await season.locator('option').count(), 46)
    assert.equal(await season.inputValue(), '1009')
    assert.equal(await p.locator('.hall-floors button').count(), 12)
    assert.equal(await p.locator('.hall-lineup button').count(), 8)
    console.log('第 18 期', await p.locator('.hall-evidence').innerText())
    await shot('hall')
    await rounds.selectOption('single')
    const current = await score('调整配对场数')
    const pair = await current.json()
    assert.equal(pair.hall.summary.n, 1)
    await p.locator('.hall-replay button').last().click()
    await idle('切换下半回放')
    await button('在推演台分析此队').last().click()
    await rounds.selectOption('single')
    const onBench = await bench('复制下半到推演台')
    assert.equal(onBench.request().postDataJSON().config.encounter.moc.side, 'lower')
    const lower = await onBench.json()
    assert.equal(lower.report.first.total, pair.hall.lower.first.total)
    assert.deepEqual(lower.report.first.combat, pair.hall.lower.first.combat)
    await button('固定单靶').first().click()
    await bench('切换到固定单靶')
    await p.getByText('单次总直伤', { exact: false }).first().waitFor()
    await button('混沌回忆').first().click()
    await rounds.selectOption('single')
    await score('返回混沌回忆', true)
    assert.equal(await rounds.inputValue(), 'single')
    await p.getByLabel('上半载入阵容').selectOption('current')
    await p.getByText(/上下半角色重复/).waitFor()
    await idle('载入重复阵容')
    assert.ok(await button('导出').isDisabled())
    await button('示例队伍').click()
    await idle('载入示例队伍')
    await rounds.selectOption('single')
    await p.setViewportSize({ width: 390, height: 844 })
    await score('恢复配对场数', true)
    await shot('hall-mobile')
    await season.selectOption('117')
    await idle('切换早期期数')
    await button('第 1 层').click()
    await idle('切换层数')
    await p.getByLabel('开怪方式').selectOption('separate')
    const separated = await score('设置独立开战')
    assert.equal(separated.request().postDataJSON().hall.separate, true)
    await p.locator('.hall-effect [role=switch]').click()
    const off = await score('关闭记忆紊流')
    assert.equal(off.request().postDataJSON().hall.enabled, false)
    assert.equal(await p.locator('.hall-effect [role=switch]').getAttribute('aria-checked'), 'false')
    for (const id of ['113', '1002']) {
      await season.selectOption(id)
      await p.getByText(/固定伤害未计入/).waitFor()
      await score('选择待校准期数 ' + id)
      const field = p.getByLabel('每次固定伤害')
      assert.equal(await field.inputValue(), '0')
      await field.fill('5234')
      await p.getByText(/本层按输入值计算/).waitFor()
      const calibrated = await score('修改固定伤害')
      assert.equal(calibrated.request().postDataJSON().hall.fixed, 5234)
      await button('第 2 层').click()
      assert.equal(await field.inputValue(), '0')
      await idle('换层清空固定伤害')
      await button('第 1 层').click()
    }
    await score('返回第一层')
    const filePromise = p.waitForEvent('download')
    await button('导出').click()
    const file = await filePromise
    await season.selectOption('1010')
    await idle('导出并切换期数')
    await p.locator('.hall-controls input[type=file]').setInputFiles(await file.path())
    await p.waitForFunction(() => document.querySelector('[aria-label=混沌期数]').value === '1002')
    await score('导入双队方案', true)
    console.log('上下半回放、重复角色、开怪方式、固定伤害校准及导入导出通过')
    await season.selectOption('1019')
    await button('第 12 层').click()
    await button('2.x 示例队伍').click()
    const overwrite = p.getByLabel('手动修改确认')
    await overwrite.waitFor()
    assert.match(await overwrite.innerText(), /4,400.0/)
    await button('直接替换').click()
    await overwrite.waitFor({ state: 'hidden' })
    await idle('切换匹诺康尼双队和层数')
    assert.equal(await rounds.inputValue(), 'single')
    const fixed = p.getByLabel('每段固定伤害')
    assert.equal(await fixed.inputValue(), '0')
    await fixed.fill('25000')
    const two = await score('匹诺康尼双队试算')
    assert.equal(two.request().postDataJSON().hall.fixed, 25000)
    assert.equal(two.request().postDataJSON().config.team[0].id, '1310')
    assert.equal(two.request().postDataJSON().hall.lower.team[0].id, '1220')
    await button('恢复默认').click()
    assert.equal(await fixed.inputValue(), '0')
    const linked = p.locator('.hall-roster details').filter({ hasText: '5 个目标共享' })
    assert.equal(await linked.count(), 1)
    await linked.locator('summary').click()
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
    for (const [id, label, value] of [
      ['1011', '每段生命比例 %', '5'],
      ['1012', '四项合计伤害', '50000'],
      ['1013', '精英生命比例 %', '15'],
      ['1016', '每段生命比例 %', '6'],
      ['1017', '满层生命比例 %', '12'],
      ['1018', '每段固定伤害', '43000'],
      ['1020', '每次固定伤害', '141915'],
    ]) {
      await season.selectOption(id)
      assert.equal(await p.getByLabel(label).inputValue(), value)
    }
    await button('第 11 层').click()
    assert.equal(await p.getByLabel('每次固定伤害').inputValue(), '121562')
    await button('第 10 层').click()
    assert.equal(await p.getByLabel('每次固定伤害').inputValue(), '0')
    await idle('切换 2.x 期数和分层校准')
    console.log('2.x 双队、共享生命和各期校准默认值通过')
    await season.selectOption('1023')
    await button('第 12 层').click()
    await button('3.x 示例队伍').click()
    if (await overwrite.isVisible()) await button('直接替换').click()
    await idle('载入 3.x 示例，切换单波关卡')
    assert.equal(await p.locator('.hall-roster').first().locator(':scope > div').count(), 1)
    assert.equal(await p.locator('.hall-roster').last().locator(':scope > div').count(), 2)
    await season.selectOption('1027')
    const single = p.getByLabel('每段真实伤害')
    assert.equal(await single.inputValue(), '80000')
    await single.fill('70111')
    const three = await score('3.x 双队与紊流校准')
    assert.equal(three.request().postDataJSON().hall.fixed, 70111)
    assert.equal(three.request().postDataJSON().config.team[0].id, '1401')
    assert.equal(three.request().postDataJSON().hall.lower.team[0].id, '1407')
    await season.selectOption('1028')
    const elite = p.getByLabel('精英生命比例 %')
    assert.equal(await elite.inputValue(), '2.5')
    await elite.fill('1.5')
    await p.getByLabel('首领生命比例 %').fill('1.25')
    const dual = await score('精英与首领分开校准')
    assert.equal(dual.request().postDataJSON().hall.elitePct, 1.5)
    assert.equal(dual.request().postDataJSON().hall.pct, 1.25)
    await button('恢复默认').click()
    assert.equal(await elite.inputValue(), '2.5')
    assert.equal(await p.getByLabel('首领生命比例 %').inputValue(), '1.5')
    await season.selectOption('1029')
    assert.equal(await p.getByLabel('首领生命比例 %').inputValue(), '1.5')
    await idle('跨年关卡只切换配置')
    console.log('3.x 双队、单波、跨年赛期与分层校准通过')
    for (const [name, action] of [
      ['deer', '首领转阶段'],
      ['swords', '燕归来'],
    ]) {
      await p.goto(url + '/?case=' + name)
      await rounds.selectOption('single')
      await bench('打开首领示例 ' + name)
      await p.locator('.eventMain').getByText(action, { exact: true }).waitFor()
      assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
      await shot(name)
      if (name === 'deer') {
        await p.locator('.env').click()
        await p.getByText(/阶段生命 ·/).click()
        await p.getByLabel('第 2 阶段生命').fill('123456')
        await button('应用').click()
        await bench('应用第二阶段生命')
        await p.locator('.eventMain').getByText(action, { exact: true }).waitFor()
      }
    }
    await runs.quiet('完成首领示例')
    assert.deepEqual(errors, [])
    console.log('首领转阶段与飞剑样例通过')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
