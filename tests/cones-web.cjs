// 逐档核对光锥、叠影、手选和固定。所有配置调整共用一个显式推演计数器。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8931').replace(/\/$/, '')
const levels = ['低', '中', '高', '极高', '作弊']

async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 940 }, locale: 'zh-CN' })
  page.setDefaultTimeout(22000)
  await page.route(
    (u) => u.pathname === '/api/boards',
    (route) => route.fulfill({ json: { active: false } }),
  )
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { open, quiet, launch } = manualRuns(page)
  const dialog = page.locator('dialog[open]')
  const cone = dialog.getByLabel('光锥 · 80 级', { exact: true })
  const rank = dialog.getByLabel('叠影等级', { exact: true })
  const pin = dialog.getByLabel('固定光锥', { exact: true })
  const body = dialog.getByLabel('遗器主属性 · 躯干', { exact: true })
  const rope = dialog.getByLabel('遗器主属性 · 连结绳', { exact: true })
  const panel = dialog.locator('.cone-fit')
  const grade = (g) => dialog.getByRole('button', { name: '遗器档位 · ' + g, exact: true })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const showRows = async () => {
    const details = panel.locator('details')
    if (!(await details.evaluate((e) => e.open))) await details.locator('summary').click()
    await panel.locator('.cone-line').first().waitFor()
    assert.deepEqual(await panel.locator('.cone-tier').allTextContents(), ['低配', '中配', '高配'])
    assert.equal(await panel.locator('.cone-ranks button').count(), 4)
    assert.match(await panel.locator('.cone-source a').getAttribute('href'), /^https:\/\//)
  }
  const check = async (label) => {
    await quiet(label)
    const bad = await page.evaluate(() => {
      const bad = []
      if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('整页')
      for (const el of document.querySelectorAll(
        'dialog[open],.gp-root,.gp-cone-option,.gp-cone-ranks,.cone-fit,.cone-current,.cone-line,.cone-ranks,.cone-source,.relic-preview,.party-cone,.relic-keep',
      )) {
        if (!el.getClientRects().length) continue
        const rect = el.getBoundingClientRect()
        if (rect.left < -1 || rect.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1)
          bad.push([el.className, el.scrollWidth, el.clientWidth])
      }
      return bad
    })
    assert.deepEqual(bad, [], width + ' 像素 ' + label + ' 横向溢出 ' + JSON.stringify(bad))
  }
  const capture = async (key) => {
    if (!process.env.SCREENSHOTS) return
    await page.screenshot({
      path: path.join(process.env.SCREENSHOTS, 'cones-' + key + '-' + width + '.png'),
    })
  }
  const edit = async (i) => {
    await page.locator('.members .member').nth(i).click()
    await panel.waitFor()
    await quiet('编辑第 ' + (i + 1) + ' 人')
  }
  const verifyCone = async (g, id, r, pinned = false) => {
    await dialog.locator('.relic-pending').waitFor({ state: 'hidden' })
    assert.equal(await grade(g).getAttribute('aria-pressed'), 'true', g + '档未高亮')
    assert.deepEqual(
      [await cone.inputValue(), Number(await rank.inputValue()), await pin.isChecked()],
      [id, r, pinned],
    )
    assert.equal(
      await panel.locator('.cone-current strong').innerText(),
      (await cone.locator('option:checked').innerText()).split(' · ')[0],
    )
    assert.equal(await panel.locator('.cone-current > span').innerText(), '叠影 ' + r)
    await check('检查 ' + g + '档 ' + id + ' 叠影 ' + r)
  }
  const apply = async () => {
    await button('应用配置').click()
    await dialog.waitFor({ state: 'hidden' })
    await quiet('应用队员配置')
  }
  const applyParty = async (g, onlyRelics, expected) => {
    await button('全队配装').click()
    const keep = dialog.locator('.relic-keep input')
    assert.equal(await keep.isChecked(), false, '仅换遗器的选项应只在本次生效')
    await dialog.locator('.relic-grades button').nth(levels.indexOf(g)).click()
    if (onlyRelics) await keep.check()
    const preview = await dialog.locator('.party-cone').allInnerTexts()
    assert.equal(preview.length, 4)
    for (const [i, x] of expected.entries()) {
      assert.ok(preview[i].includes(x), '第 ' + (i + 1) + ' 人预览 ' + preview[i] + ' 未显示 ' + x)
      assert.equal(preview[i].includes('保留'), i === 0 || onlyRelics)
    }
    await check('全队' + g + '档')
    if (onlyRelics) await capture('keep')
    await button('应用全队配装').click()
    if (!onlyRelics) await button('直接替换').click()
    await dialog.waitFor({ state: 'hidden' })
    await quiet('全队应用后')
  }
  try {
    await open(root + '/?view=bench')
    await edit(0)
    await verifyCone('中', '24001', 5)
    await showRows()
    assert.match(await panel.locator('[data-tier=mid]').innerText(), /黑塔商店/)
    await panel.scrollIntoViewIfNeeded()
    await capture('three')
    // 高级编辑只改遗器档位，光锥与叠影继续跟随原来的整体档位。
    for (const g of [...levels, '中']) {
      await grade(g).click()
      await verifyCone(g, '24001', 5)
    }
    await apply()
    // 整体档位仍需要同步更新推荐光锥，并对过量暴击自动调整躯干。
    await open(root + '/?view=gear', '.gp-root')
    const current = () => page.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')).team[0])
    for (const [i, g] of levels.entries()) {
      await button('配装档位 · ' + g).click()
      const m = await current()
      assert.equal(m.id, '1002')
      assert.equal(m.buildGrade, undefined)
      assert.equal(m.relicFit.grade, g)
      assert.equal(m.cone, ['21010', '24001', '23001', '23001', '23001'][i])
      assert.equal(m.rank, [5, 5, 1, 5, 5][i])
      const ranks = page.locator('.gp-cone-option.is-on .gp-cone-ranks button')
      assert.equal(await ranks.count(), 5)
      assert.equal(await ranks.nth(m.rank - 1).getAttribute('aria-pressed'), 'true')
      assert.equal(await page.locator('.gp-cone-option.is-on [data-filled]').count(), m.rank)
      assert.equal(await button('遗器档位 · ' + g).getAttribute('aria-pressed'), 'true')
      if (g === '极高') {
        assert.equal(
          await page.getByLabel('主属性 · 躯干', { exact: true }).inputValue(),
          'cd',
          '丹恒的极高档应避开暴击溢出',
        )
        await button('高级编辑').click()
        await verifyCone('极高', '23001', 5)
        assert.match(await panel.innerText(), /暴伤衣/)
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'detached' })
      }
      await check('整体切档 ' + g)
    }
    await button('配装档位 · 中').click()
    await open(root + '/?view=bench')
    await edit(0)
    await verifyCone('中', '24001', 5)

    // 手选光锥不改遗器。随后只换遗器仍保留它，整体切换才需要确认替换。
    await showRows()
    await button('仅更换光锥 · 高配 · 叠影 1').click()
    await verifyCone('中', '23001', 1)
    await grade('极高').click()
    await verifyCone('极高', '23001', 1)
    await grade('中').click()
    await verifyCone('中', '23001', 1)
    await apply()
    await open(root + '/?view=gear', '.gp-root')
    await button('配装档位 · 极高').click()
    const guard = page.locator('.switch-review')
    await guard.waitFor()
    assert.match(await guard.innerText(), /光锥与叠影/)
    await button('直接替换').click()
    await guard.waitFor({ state: 'detached' })
    await open(root + '/?view=bench')
    await edit(0)
    await verifyCone('极高', '23001', 5)
    await body.selectOption('crit')
    await button('计算并填入').click()
    await verifyCone('极高', '23001', 5)
    assert.equal(await body.inputValue(), 'crit')
    assert.equal(await panel.locator('.cone-warning').count(), 1)
    await grade('低').click()
    await verifyCone('低', '23001', 5)
    assert.equal(await body.inputValue(), 'crit')
    await grade('极高').click()
    // 若中间一档与自选主属性重合，仍须能保留之前手选的暴击衣。
    await page
      .locator(
        '.switch-review,.relic-fit .relic-grades [aria-label="遗器档位 · 极高"][aria-pressed=true]',
      )
      .first()
      .waitFor()
    if (await guard.isVisible()) {
      assert.match(await guard.innerText(), /躯干/)
      await button('保留手动修改').click()
      await guard.waitFor({ state: 'detached' })
    }
    await verifyCone('极高', '23001', 5)
    assert.equal(await body.inputValue(), 'crit', '切档覆盖了指定的暴击躯干')
    await rope.selectOption('break')
    await button('计算并填入').click()
    await verifyCone('极高', '23001', 5)
    assert.equal(await rope.inputValue(), 'break')
    await button('恢复推荐配装').click()
    await button('直接替换').click()
    await verifyCone('中', '24001', 5)
    assert.equal(await rope.inputValue(), 'atkPct')
    // 保留非默认光锥和非标准叠影，刷新后检验保存值，再分别走全队两种切档。
    await cone.selectOption('21003')
    await rank.selectOption('3')
    await pin.check()
    await grade('高').click()
    await verifyCone('高', '21003', 3, true)
    await apply()
    await open(root + '/?view=bench')
    await edit(0)
    await verifyCone('高', '21003', 3, true)
    await apply()
    await edit(1)
    await verifyCone('中', '23003', 1)
    await showRows()
    assert.match(await panel.locator('[data-tier=mid]').innerText(), /聚灵铸星.*4 光锥碎忆/)
    await check('聚灵铸星')
    await apply()
    const team = [
      '唯有沉默 · 叠影 3',
      '过往未来 · 叠影 5',
      '舞！舞！舞！ · 叠影 5',
      '一场术后对话 · 叠影 5',
    ]
    await applyParty('低', false, team)
    await edit(1)
    await verifyCone('低', '21025', 5)
    await apply()
    await applyParty('高', true, team)
    await edit(0)
    await verifyCone('高', '21003', 3, true)
    await dialog.getByLabel('选择角色', { exact: true }).selectOption('1308')
    await button('直接替换').click()
    await verifyCone('中', '21061', 5)
    await showRows()
    assert.match(await panel.locator('[data-tier=mid]').innerText(), /无名勋礼/)
    await check('换角色后清除固定并恢复勋礼中配')
    await apply()
    await page.getByLabel('推演预算', { exact: true }).selectOption('single')
    await quiet('所有切档与改装结束')
    const answer = await launch()
    const { config } = answer.request().postDataJSON()
    assert.deepEqual(
      config.team.map((x) => [x.id, x.relicFit.grade, x.cone, x.rank, !!x.conePinned]),
      [
        ['1308', '中', '21061', 5, false],
        ['1101', '高', '21025', 5, false],
        ['1202', '高', '21018', 5, false],
        ['1105', '高', '21000', 5, false],
      ],
    )
    assert.ok((await answer.json()).report.first.events.length > 0)
    await quiet('手动提交一次')
    assert.deepEqual(errors, [])
    console.log(width, '三档来源、五档叠影、溢出换衣、手选主属性、固定与刷新、全队保留和换人复位通过')
  } catch (e) {
    await capture('failure')
    console.error(width, errors)
    throw e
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
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
