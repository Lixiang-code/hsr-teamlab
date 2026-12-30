const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = process.env.TEST_URL || 'http://127.0.0.1:8897'
const { manualRuns, assertSummary } = require('./battle-runs.cjs')
module.exports = { manualRuns }

async function checkWeb() {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 1040 }, locale: 'zh-CN' })
    const errors = []
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (!r.ok()) console.log(r.status(), r.url())
    })
    p.setDefaultTimeout(54000)
    const { open, launch, quiet, replay, single } = manualRuns(p)
    await open(url + '/?view=bench')
    const firstRun = await launch()
    const firstReport = (await firstRun.json()).report
    await p.locator('.sample-run').waitFor()
    assert.equal(await p.locator('.eventMain').count(), 0)
    const { events: opening, timeline: steps } = await replay(firstReport)
    const pull = steps.findIndex(
      (t, i) => t.stages.some((x) => x.label === '拉条至零') && steps[i + 1]?.av === t.av,
    )
    const ult = steps.findIndex((t) =>
      t.stages.some((e) => e.label === '插入终结技' && opening[e.event]?.name === '丹恒'),
    )
    assert.ok(pull >= 0 && ult >= 0, '推荐装备下需能观察拉条同点与丹恒插大')
    await p.waitForSelector('.big')
    const shot = async (name) => {
      if (!process.env.SCREENSHOTS) return
      await p.waitForTimeout(200)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/' + name + '.png', fullPage: true })
    }
    await shot('desk')
    await p.locator('.phase-root summary').click()
    await p.locator('select[aria-label="查看回合与边界"]').selectOption(String(pull))
    await p.getByText('拉条至零', { exact: true }).waitFor()
    await p.getByRole('button', { name: '下一条时点记录' }).click()
    await p
      .locator('.phase-caption')
      .getByText(/相同行动值/)
      .waitFor()
    await p.locator('select[aria-label="查看回合与边界"]').selectOption(String(ult))
    await p
      .getByRole('button', { name: /跳转至事件.*插入终结技.*丹恒/ })
      .first()
      .click()
    await p.locator('.hits-root summary').click()
    if ((await p.locator('.hits-list tbody tr').count()) !== 1) throw Error('终结技分段数量不符')
    await shot('phase')
    await p.getByRole('button', { name: '收尾前', exact: true }).click()
    await p.getByText('战斗即将结束', { exact: true }).waitFor()
    await p.locator('.phase-root summary').click()
    await p.getByRole('button', { name: '行动轴分析', exact: true }).click()
    await p.getByRole('button', { name: '行动值视图', exact: true }).click()
    await p.locator('.rp-snapshot summary').click()
    await p.locator('.lane').last().locator('button').first().click()
    await p.getByText('敌方攻击', { exact: true }).first().waitFor()
    if (!(await p.locator('.enc-frame').count())) throw Error('未显示结算后生命')
    await p.locator('.env').click()
    await p.locator('dialog .tech-root summary').click()
    await p.getByRole('button', { name: '丹恒的战前秘技' }).click()
    await p.getByRole('button', { name: '停云的战前秘技' }).click()
    await shot('techniques')
    await p.getByRole('button', { name: '全部取消' }).click()
    await p.getByRole('button', { name: '固定单靶', exact: true }).last().click()
    await p.getByRole('button', { name: '应用', exact: true }).click()
    await launch()
    await p.getByText('平均总直伤', { exact: false }).first().waitFor()
    await p.getByRole('button', { name: '单波实战', exact: true }).click()
    const confirmMode = p.locator('.switch-review')
    await confirmMode.getByText('敌方设置', { exact: true }).waitFor()
    await quiet('确认由固定单靶切换为单波实战')
    await confirmMode.getByRole('button', { name: '直接替换', exact: true }).click()
    const { report: sampled } = await (await launch()).json()
    await p.waitForSelector('.enc-report')
    const byLabel = async (label) => {
      const index = label === '首条' ? 0 : sampled.typical.find((t) => t.label === label).index
      await p.locator('.sample-replay').getByRole('button', { name: label, exact: true }).click()
      await quiet('选择' + label)
      if (await p.locator('.sample-run').isEnabled()) await replay(sampled, index)
      const picked = p.locator('.rp-summary > span')
      await picked.waitFor()
      const text = await picked.innerText()
      assert.ok(text.includes('样本 ' + (index + 1)), label + ' 展示样本与分位不符')
      return text
    }
    const high = await byLabel('高位 P95')
    const low = await byLabel('低位 P05')
    console.log('分位轨迹', low, high)
    if (low === high) throw Error('分位选择未生效')
    await byLabel('首条')
    console.log('直伤', await p.locator('.big').innerText())
    await p.setViewportSize({ width: 390, height: 840 })
    await shot('phone')
    if ((await p.evaluate(() => document.body.scrollWidth)) > 390) throw Error('手机宽度溢出')
    await p.setViewportSize({ width: 1320, height: 900 })
    await p.locator('.member').first().click()
    await p.getByRole('button', { name: '由装备计算', exact: true }).click()
    await p.getByText('快速填入五星', { exact: false }).click()
    await p.getByText('填入主词条', { exact: true }).click()
    await shot('gear')
    await p.getByText('应用配置').click()
    await launch()
    await p.waitForSelector('.big')
    await p.getByText('设为基准').click()
    await launch()
    await p.getByText('基准均值').waitFor()
    await p.getByRole('button', { name: '配速助手' }).click()
    await launch('.pace-run')
    await p.waitForSelector('.pace-curve')
    await shot('scan')
    await p.getByRole('button', { name: '修改条件' }).click()
    await p.getByRole('button', { name: '双人配速', exact: true }).click()
    await launch('.pace-run')
    await p.waitForSelector('.pair-chart')
    const count = await p.locator('.pair-chart button').count()
    if (count !== 49) throw Error('双人配速扫描缺失，实际 ' + count)
    await p.getByLabel('热力图指标').selectOption('orderRate')
    await shot('pair-order')
    await p.getByLabel('热力图指标').selectOption('score')
    await shot('pair')
    await p.setViewportSize({ width: 390, height: 880 })
    await shot('pair-phone')
    if ((await p.evaluate(() => document.body.scrollWidth)) > 390) throw Error('双人扫描手机溢出')
    await p.setViewportSize({ width: 1320, height: 900 })
    await p.locator('.pair-chart button[data-cell="0"]').click()
    await p.getByRole('button', { name: '带回批量对照' }).click()
    const paired = await launch('.ch-original')
    const compared = await paired.json()
    assert.ok(paired.query.baseline, '带回配速后未按扫描前方案做批量复核')
    assert.deepEqual(paired.budget, { seconds: 2 })
    assertSummary(compared.report)
    assert.equal(compared.report.n, compared.reference.n)
    await p.locator('.pair-report').waitFor()
    console.log('双人配对', await p.locator('.pair-report').innerText())
    await p.getByRole('button', { name: '返回队伍' }).click()
    await p.getByRole('button', { name: '配速助手', exact: true }).click()
    await p.getByRole('button', { name: '单人调速', exact: true }).click()
    await launch('.pace-run')
    await p.waitForSelector('.pace-curve')
    await p.locator('.pace-data summary').click()
    await p.locator('.pace-data button:enabled').nth(4).click()
    const lastPair = await (await launch('.ch-original')).json()
    assertSummary(lastPair.report)
    assertSummary(lastPair.reference)
    await p.getByText('基准均值').waitFor()
    await p.getByRole('button', { name: '工具', exact: true }).click()
    await p.locator('dialog').getByText('完整推演台', { exact: true }).click()
    await p.getByText('保存方案', { exact: true }).click()
    await p.locator('dialog input').fill('实测方案')
    await p.locator('dialog .primary').click()
    await p.getByText('我的方案', { exact: false }).first().click()
    await p.getByText('实测方案').waitFor()
    await p.keyboard.press('Escape')
    await p.getByText('资料库', { exact: true }).click()
    await p.waitForSelector('.lib-root')
    await shot('lib')
    await p.getByRole('button', { name: '实战校验', exact: true }).click()
    await p.locator('textarea').waitFor()
    await quiet('切换实战校验后')
    const traces = p.getByLabel('比对轨迹', { exact: true })
    assert.ok((await traces.locator('option').count()) > 1, '实战校验未复用当前批量报告')
    await p.locator('textarea').fill('角色,动作\n停云,战技')
    assert.equal(await p.locator('.verify .fold').count(), 0, '粘贴记录不应自动比对')
    await quiet('粘贴记录')
    await replay(lastPair.report)
    await p.getByText('开始比对').click()
    console.log('对照', await p.locator('.fold').innerText())
    const next = lastPair.report.typical.findIndex((x) => x.index !== 0)
    assert.ok(next >= 0)
    await traces.selectOption({ index: next + 1 })
    await quiet('切换比对轨迹后')
    assert.equal(await p.locator('.verify .fold').count(), 0, '换轨迹后应等用户再次比对')
    await replay(lastPair.report, lastPair.report.typical[next].index)
    await p.getByText('开始比对').click()
    await p.locator('.verify .fold').waitFor()
    await quiet('本地比对后')
    await p.getByText('推演台', { exact: true }).click()
    await p.getByText('官方自动拟合', { exact: true }).click()
    await launch()
    await p.waitForSelector('.big')
    await single()
    await p.getByText('单次有效伤害', { exact: false }).first().waitFor()
    await p.getByRole('button', { name: '播放', exact: true }).click()
    await p.waitForTimeout(1400)
    await p.getByRole('button', { name: '暂停', exact: true }).click()
    console.log('回放', await p.locator('.footline').innerText())
    await p.getByText('事件日志').click()
    console.log('日志', await p.locator('tbody tr').count())
    await p.getByLabel('推演预算', { exact: true }).selectOption('1000')
    const batch = await launch()
    assert.deepEqual(batch.budget, { samples: 1000 })
    const report = (await batch.json()).report
    assertSummary(report)
    assert.equal(report.n, 1000)
    assert.equal(await p.locator('.eventMain').count(), 0)
    await p.waitForSelector('.big')
    console.log('固定千场', await p.locator('.big').innerText())
    for (const name of [
      'dance-before',
      'dance-after',
      'dragon',
      'tiles',
      'lord',
      'welt',
      'seele',
      'topaz',
      'fuxuan',
      'jingliu',
      'mei',
      'dispel',
      'open',
      'vonwacq',
      'bounce',
      'volley',
      'storms',
      'chains',
      'harmony',
      'mei-e2',
      'wave',
      'guard',
      'frost',
      'resurgence',
      'sampo-e4',
      'welt-e6',
      'luocha-e6',
      'rebirth',
    ]) {
      await open(url + '/?case=' + name)
      await single()
      await p.waitForSelector('.phase-root[open]')
      if (name === 'dragon' || name === 'lord') {
        const n = await p.locator('.hits-root[open] tbody tr').count()
        if (n !== (name === 'dragon' ? 7 : 5)) throw Error('预设分段数量错误 ' + name + ' ' + n)
        if (name === 'lord')
          await p
            .getByText(/第 2 段击破/)
            .first()
            .waitFor()
      }
      if (name === 'welt') {
        if (
          (await p
            .locator('.eventRow')
            .getByText(/时空扭曲/)
            .count()) !== 1
        )
          throw Error('同一目标的瓦尔特天赋附伤次数有误')
        await p
          .locator('.eventRow')
          .getByText(/单段口径/)
          .waitFor()
        await p.locator('.roster-note summary').click()
        await p.locator('.roster-note').getByText(/86.4%/).waitFor()
      }
      if (name === 'vonwacq') {
        const first = await p.locator('.footline').innerText()
        if (!first.includes('47.619')) throw Error('翁瓦克首次行动时间错误 ' + first)
        await p.getByRole('button', { name: '开场', exact: true }).first().click()
        await p.getByText('翁瓦克入场', { exact: true }).waitFor()
      }
      if (name === 'open') {
        await p.locator('.eventMain').getByText('秘技先攻').waitFor()
        await p.getByRole('button', { name: '开场', exact: true }).first().click()
      }
      if (name === 'seele')
        await p.locator('.phase-root').getByText('再现行动', { exact: true }).first().waitFor()
      if (name === 'mei-e2' && (await p.locator('.hits-list').getByText('阮·梅 E2').count()) !== 4)
        throw Error('段中击破没有逐段应用阮·梅二魂')
      if (['bounce', 'volley', 'storms', 'chains', 'harmony'].includes(name)) {
        await p.getByRole('button', { name: '行动轴分析', exact: true }).click()
        await p.getByRole('button', { name: '行动值视图', exact: true }).click()
        const n = name === 'volley' ? 5 : name === 'harmony' ? 2 : 3
        if (
          (await p.locator('.foe-monitor section').count()) !== n ||
          (await p.locator('.foe-stats tbody tr').count()) !== n ||
          (await p.locator('.lane').count()) !== n + 4
        )
          throw Error('同场单位显示错误 ' + name)
        if (name === 'volley' && (await p.locator('.hits-list tbody tr').count()) !== 11)
          throw Error('群攻弹射记录缺失')
      }
      if (name === 'wave' || name === 'resurgence') {
        if ((await p.locator('.wave-jumps button').count()) !== 2) throw Error('波次计数错误')
        if ((await p.locator('[aria-label=波次明细] tbody tr').count()) !== 2)
          throw Error('波次报表缺失')
        if (name === 'resurgence')
          await p.locator('.phase-root').getByText('跨波再现', { exact: true }).waitFor()
        await p.locator('.wave-jumps button').first().click()
        await p.locator('.wave-jumps button').last().click()
      }
      if (name === 'guard') await p.locator('.eventMain').getByText('穿刺', { exact: true }).waitFor()
      if (name === 'frost' && (await p.locator('.enc-ally .wave-states').count()) < 4)
        throw Error('群攻分摊或回能展示缺失')
      if (name === 'welt-e6')
        await p.locator('.hits-root').getByText('瓦尔特 E6', { exact: true }).first().waitFor()
      if (name === 'sampo-e4')
        await p
          .locator('.hits-root')
          .getByText(/风化 \+/)
          .first()
          .waitFor()
      console.log(name, await p.locator('.eventMain').innerText())
      await shot(name)
    }
    await p.setViewportSize({ width: 390, height: 844 })
    await p.locator('.member').first().click()
    await p.locator('dialog .eid-levels button').last().click()
    await p.locator('dialog .eid-details li[aria-current=true] .eid-effect').waitFor()
    if ((await p.locator('dialog .eid-enabled').count()) !== 6) throw Error('六阶累计错误')
    await shot('star-edit')
    await p.getByText('应用配置', { exact: true }).click()
    await p.locator('.members').getByText('E6', { exact: true }).waitFor()
    await launch()
    await p.locator('.env').click()
    await p.getByRole('button', { name: '5 名同场' }).click()
    await p.locator('.foe-slots button').last().click()
    await shot('enemy-edit')
    await p.getByRole('button', { name: '应用', exact: true }).click()
    await launch()
    await p.locator('.foe-monitor section').nth(4).waitFor()
    if (await p.evaluate(() => document.body.scrollWidth > 390)) throw Error('五目标手机布局溢出')
    await shot('five-phone')
    await p.setViewportSize({ width: 1320, height: 900 })
    await open(url + '/?case=wave')
    await single()
    await p.locator('.wave-jumps').waitFor()
    await p.locator('.env').click()
    await p.locator('.wave-tabs button').nth(1).click()
    await p.locator('.enemy-picker summary').click()
    await p.getByLabel('搜索敌人或技能').fill('外宇宙')
    await shot('wave-picker')
    await p.locator('.enemy-choices button').first().click()
    await p.getByText('复制本波', { exact: true }).click()
    await p.getByRole('button', { name: '3 名同场' }).click()
    await p.getByRole('button', { name: '应用', exact: true }).click()
    await launch()
    await p.locator('[aria-label="波次明细"] tbody tr').nth(2).waitFor()
    await p.setViewportSize({ width: 390, height: 844 })
    await p.locator('.env').click()
    await p.locator('.enemy-picker summary').click()
    if (await p.evaluate(() => document.querySelector('dialog').scrollWidth > 390))
      throw Error('手机波次弹窗溢出')
    await shot('wave-mobile')
    await p.getByRole('button', { name: '取消', exact: true }).click()
    await open(url + '/?case=resurgence')
    await p.getByLabel('推演预算', { exact: true }).selectOption('single')
    await p.locator('.env').click()
    await p.getByRole('button', { name: '取消', exact: true }).click()
    await p.locator('.member').first().click()
    await p.locator('dialog .eid-levels button').nth(2).click()
    await p.getByText('应用配置', { exact: true }).click()
    await p.locator('.env').click()
    await quiet('星魂改变后')
    await p.locator('.assumption-editor summary').click()
    await p.locator('.assumption-editor select').first().selectOption('1')
    await p.getByRole('button', { name: '应用', exact: true }).click()
    await launch()
    await p
      .getByText(/已启用星魂边界对照/)
      .first()
      .waitFor()
    await p.setViewportSize({ width: 1320, height: 900 })
    await open(url + '/?view=pair', '.pace-run')
    await p.getByLabel('推演预算', { exact: true }).selectOption('1')
    await launch('.pace-run')
    await p.waitForSelector('.pair-chart')
    await shot('pair-direct')
    await quiet('扫描结束后')
    if (errors.length) throw Error(errors.join('；'))
  } finally {
    await b.close()
  }
}

if (require.main === module) {
  checkWeb().catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
}
