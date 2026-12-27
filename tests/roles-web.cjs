// 逐个从资料库、队伍与配置编辑器验证定位，覆盖桌面与 390 像素布局。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const assert = require('node:assert/strict')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8934').replace(/\/$/, '')
const mainLabels = ['躯干', '脚部', '位面球', '连结绳'].map((slot) => '遗器主属性 · ' + slot)
const setLabels = ['隧洞遗器 · 2 件', '另 2 件（同套触发 4 件）', '位面饰品 · 2 件']

function role(scope, key) {
  return scope.locator('.role-tabs [data-role="' + key + '"]')
}

async function selected(scope, key) {
  await scope.locator('.role-tabs [data-role="' + key + '"][aria-pressed=true]').waitFor()
  assert.equal(await scope.locator('.role-tabs [aria-pressed=true]').count(), 1)
}

async function scores(scope, expected) {
  for (const [stat, value] of Object.entries(expected)) {
    assert.equal(
      await scope.locator('.role-stats [data-stat="' + stat + '"] b').innerText(),
      String(value),
    )
  }
}

async function gear(dialog, sets, mains) {
  const setsEquipped = await Promise.all(
    setLabels.map((label) =>
      dialog.locator('label').filter({ hasText: label }).getByRole('combobox').inputValue(),
    ),
  )
  const mainsEquipped = await Promise.all(
    mainLabels.map((label) => dialog.getByLabel(label, { exact: true }).inputValue()),
  )
  assert.deepEqual(setsEquipped, sets, '实际装备的遗器套装')
  assert.deepEqual(mainsEquipped, mains, '躯干、脚部、位面球、连结绳的主属性')
}

async function layout(page, stage) {
  const problems = await page.evaluate(() => {
    const overflow = []
    if (document.documentElement.scrollWidth > innerWidth + 1) overflow.push('整页')
    const selectors = [
      'dialog[open]',
      '.lib-content',
      '.lib-detail',
      '.lib-relic',
      '.role-select',
      '.role-tabs',
      '.role-stats',
      '.relic-fit',
      '.relic-main',
      '.speed-conversion',
      '.gp-root',
      '.gp-plan-choices',
      '.gp-cone-option',
      '.rb-values',
    ]
    for (const el of document.querySelectorAll(selectors.join(','))) {
      if (!el.getClientRects().length) continue
      const { left, right } = el.getBoundingClientRect()
      if (left < -1 || right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1)
        overflow.push(el.className + ' ' + el.scrollWidth + '/' + el.clientWidth)
    }
    return overflow
  })
  assert.deepEqual(problems, [], stage + ' 横向溢出')
}

async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 940 }, locale: 'zh-CN' })
  page.setDefaultTimeout(22000)
  await page.route(
    (u) => u.pathname === '/api/boards',
    (route) => route.fulfill({ json: { active: false } }),
  )
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { open, launch, quiet } = manualRuns(page)
  const dialog = page.locator('dialog[open]')
  const detail = page.locator('.lib-detail')
  const libraryGear = detail.locator('.lib-relic').filter({
    has: page.getByRole('heading', { name: '默认遗器', exact: true }),
  })
  const selector = dialog.getByLabel('选择角色', { exact: true })
  const cone = dialog.getByLabel('光锥 · 80 级', { exact: true })
  const rank = dialog.getByLabel('叠影等级', { exact: true })
  const pin = dialog.getByLabel('固定光锥', { exact: true })
  const grade = (g) => dialog.getByRole('button', { name: '遗器档位 · ' + g, exact: true })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const openMember = async (index) => {
    await page.locator('.members .member').nth(index).click()
    await dialog.locator('.relic-fit').waitFor()
  }
  const apply = async (stage) => {
    await dialog.getByRole('button', { name: '应用配置', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    await quiet(stage)
  }

  try {
    await open(root + '/?view=bench')
    await button('资料库').click()
    await page.getByLabel('搜索资料', { exact: true }).fill('不死途')
    await detail.getByRole('heading', { name: '不死途', exact: true }).waitFor()
    await selected(detail, 'main')
    await scores(detail, { spd: 10, crit: 5, cd: 3 })
    await role(detail, 'support').click()
    await selected(detail, 'support')
    await scores(detail, { spd: 10, crit: 2, cd: 1 })
    assert.match(await libraryGear.innerText(), /晨昏交界的翔鹰.*生命的翁瓦克/)
    assert.match(await libraryGear.innerText(), /生命% \/ 速度 \/ 防御% \/ 能量恢复效率/)
    await layout(page, width + ' 像素不死途资料详情')
    await quiet('资料库选择辅助定位')

    await detail.getByRole('button', { name: '加入队伍', exact: true }).click()
    await dialog.getByRole('heading', { name: '将不死途加入队伍', exact: true }).waitFor()
    assert.match(await dialog.innerText(), /中档配装 · 追击次数辅助/)
    await dialog.locator('button.member').first().click()
    await dialog.waitFor({ state: 'hidden' })
    await quiet('从资料库把辅助不死途带入阵容')

    await openMember(0)
    assert.equal(await selector.inputValue(), '1504')
    await selected(dialog, 'support')
    await gear(dialog, ['110', '110', '308'], ['hpPct', 'spd', 'defPct', 'err'])
    assert.equal(await grade('中').getAttribute('aria-pressed'), 'true')
    // 高级编辑的档位现在只改遗器。中配的星魂和光锥在独立降档时必须保留。
    assert.equal(await cone.inputValue(), '23016')
    const initialRank = await rank.inputValue()
    await grade('低').click()
    assert.equal(await grade('低').getAttribute('aria-pressed'), 'true')
    assert.deepEqual([await cone.inputValue(), await rank.inputValue()], ['23016', initialRank])
    await apply('只下调不死途的遗器预算')
    await open(root + '/?view=gear', '.gp-root')
    const current = () => page.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')).team[0])
    const mixed = await current()
    assert.equal(mixed.id, '1504')
    assert.equal(mixed.relicRole, 'support')
    assert.equal(mixed.eidolon, 1)
    assert.equal(mixed.buildGrade, '中')
    assert.equal(mixed.relicFit.grade, '低')
    assert.equal(await button('配装档位 · 中').getAttribute('aria-pressed'), 'true')
    assert.equal(await button('遗器档位 · 低').getAttribute('aria-pressed'), 'true')
    await button('配装档位 · 低').click()
    const low = await current()
    assert.equal(low.eidolon ?? 0, 0)
    assert.equal(low.cone, '21047')
    assert.equal(low.rank, 5)
    assert.equal(low.buildGrade, undefined)
    assert.equal(low.relicFit.grade, '低')
    await layout(page, width + ' 像素不死途独立遗器及整体档位')
    await quiet('切换整体档位')
    await open(root + '/?view=bench')
    await openMember(0)
    await selected(dialog, 'support')
    assert.equal(await cone.inputValue(), '21047')
    await role(dialog, 'main').click()
    await selected(dialog, 'main')
    await scores(dialog, { spd: 10, crit: 5, cd: 3 })
    await gear(dialog, ['115', '115', '326'], ['crit', 'spd', 'bonus', 'atkPct'])
    assert.equal(await grade('低').getAttribute('aria-pressed'), 'true')
    assert.equal(await cone.inputValue(), '22008', '未固定时沿用新定位的光锥')

    await cone.selectOption('21003')
    await rank.selectOption('3')
    await pin.check()
    await role(dialog, 'support').click()
    await selected(dialog, 'support')
    await gear(dialog, ['110', '110', '308'], ['hpPct', 'spd', 'defPct', 'err'])
    assert.equal(await grade('低').getAttribute('aria-pressed'), 'true')
    assert.deepEqual(
      [await cone.inputValue(), await rank.inputValue(), await pin.isChecked()],
      ['21003', '3', true],
    )
    await layout(page, width + ' 像素不死途定位编辑器')
    await apply('切换定位并保留固定光锥')
    await open(root + '/?view=bench')
    await openMember(0)
    await selected(dialog, 'support')
    assert.deepEqual(
      [await cone.inputValue(), await rank.inputValue(), await pin.isChecked()],
      ['21003', '3', true],
    )
    await apply('刷新后检查定位和固定光锥')

    await openMember(1)
    await selector.selectOption('1004')
    await selected(dialog, 'main')
    await scores(dialog, { spd: 10, ehr: 5 })
    await gear(dialog, ['110', '110', '317'], ['ehr', 'spd', 'hpPct', 'err'])
    await role(dialog, 'damage').click()
    await selected(dialog, 'damage')
    await scores(dialog, { spd: 8, crit: 10, cd: 9, ehr: 7 })
    await gear(dialog, ['117', '117', '303'], ['crit', 'spd', 'bonus', 'atkPct'])
    assert.equal(await cone.inputValue(), '23004')
    await layout(page, width + ' 像素瓦尔特输出定位')
    await apply('瓦尔特辅助切换输出')

    await openMember(2)
    await selector.selectOption('1213')
    await selected(dialog, 'main')
    await gear(dialog, ['134', '134', '324'], ['crit', 'atkPct', 'bonus', 'err'])
    assert.match(await dialog.locator('.relic-fit').innerText(), /回能合计 125，充能绳后约 149/)
    await role(dialog, 'supply').click()
    await selected(dialog, 'supply')
    await gear(dialog, ['134', '134', '324'], ['crit', 'atkPct', 'bonus', 'atkPct'])
    await role(dialog, 'main').click()
    await selected(dialog, 'main')
    await gear(dialog, ['134', '134', '324'], ['crit', 'atkPct', 'bonus', 'err'])
    await apply('饮月在充能绳与外部供能攻击绳之间切换')

    await openMember(3)
    await selector.selectOption('1506')
    await selected(dialog, 'main')
    await scores(dialog, { spd: 10, crit: 6, cd: 6 })
    await role(dialog, 'rush').click()
    await selected(dialog, 'rush')
    await scores(dialog, { spd: 10, crit: 4, cd: 3 })
    assert.equal(await cone.inputValue(), '21065')
    const speed = dialog.getByLabel('固定速度', { exact: true })
    const conversion = dialog.locator('.speed-conversion')
    for (const [fixed, entry, elation, note] of [
      [40, 159, 0, '未到 160 速'],
      [41, 160, 50, '260 速封顶'],
      [42, 161, 52, '260 速封顶'],
      [141, 260, 250, '已达上限'],
      [151, 270, 250, '已达上限'],
    ]) {
      await speed.fill(String(fixed))
      await speed.press('Tab')
      const text = await conversion.innerText()
      assert.ok(text.includes('入场速度 ' + entry.toFixed(1)), text)
      assert.equal(await conversion.locator('b').innerText(), elation.toFixed(1) + '%')
      assert.ok(text.includes(note), text)
    }
    await layout(page, width + ' 像素银狼速度行迹预览')
    await button('恢复推荐配装').click()
    await button('直接替换').click()
    await selected(dialog, 'rush')
    await scores(dialog, { spd: 10, crit: 4, cd: 3 })
    await apply('银狼速度行迹与配装恢复')

    await page.getByLabel('推演预算', { exact: true }).selectOption('single')
    const answer = await launch()
    const { config } = answer.request().postDataJSON()
    assert.deepEqual(
      config.team.map(({ id, relicRole, relicFit, cone, rank, conePinned }) => [
        id,
        relicRole ?? 'main',
        relicFit.grade,
        relicFit.mains[3],
        cone,
        rank,
        !!conePinned,
      ]),
      [
        ['1504', 'support', '低', 'err', '21003', 3, true],
        ['1004', 'damage', '中', 'atkPct', '23004', 1, false],
        ['1213', 'main', '中', 'err', '24000', 5, false],
        ['1506', 'rush', '中', 'defPct', '21065', 5, false],
      ],
    )
    assert.equal(config.team[0].eidolon ?? 0, 0)
    assert.equal(config.team[0].buildGrade, undefined)
    assert.ok((await answer.json()).report.first.events.length > 0)

    await openMember(1)
    await role(dialog, 'main').click()
    await apply('已有推演结果时切换定位')
    await page
      .getByText(/上次结果已失效/)
      .first()
      .waitFor()
    assert.equal(await page.locator('.big').count(), 0)
    await layout(page, width + ' 像素返回推演台')
    assert.deepEqual(errors, [])
    console.log(width, '资料库定位、套装主属性、固定光锥、饮月充能、银狼行迹与手动提交通过')
  } catch (error) {
    if (errors.length) console.error(width, errors)
    throw error
  } finally {
    await page.close()
  }
}

;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,390').split(',').map(Number))
      await verify(browser, width)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
