// 每个宽度单独开全新浏览器上下文。只在最后点击一次正式计算，核对该次实际请求。
const { chromium } = require('playwright-core')
const { manualRuns } = require('./web.cjs')
const assert = require('node:assert/strict')
const path = require('node:path')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8931').replace(/\/$/, '')
const grades = ['低', '中', '高', '极高', '作弊']

async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 920 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(22000)
  const { open, quiet, launch } = manualRuns(page)
  const dialog = page.locator('dialog[open]')
  const editor = dialog.locator('.relic-fit')
  const pieces = dialog.locator('details.relic-breakdown .relic-piece')
  const grade = (key) => editor.getByRole('button', { name: '遗器档位 · ' + key, exact: true })
  const rope = dialog.locator('select[aria-label="遗器主属性 · 连结绳"]')
  const recalc = async () => {
    await editor.getByRole('button', { name: '计算并填入', exact: true }).click()
    await editor.locator('.relic-pending').waitFor({ state: 'hidden' })
  }
  const speed = dialog.getByLabel('固定速度', { exact: true })
  const selected = async (key) => {
    await grade(key).waitFor()
    const active = await Promise.all(grades.map((name) => grade(name).getAttribute('aria-pressed')))
    assert.deepEqual(
      active,
      grades.map((name) => String(key === name)),
      '遗器应只高亮' + key + '档',
    )
  }
  const showPieces = async () => {
    const list = dialog.locator('details.relic-breakdown')
    if (!(await list.evaluate((el) => el.open))) await list.locator('summary').click()
    await pieces.last().waitFor()
    assert.equal(await pieces.count(), 6)
  }
  const choose = async (id) => {
    await dialog.locator('select[aria-label="选择角色"]').selectOption(id)
    await page.getByRole('button', { name: '直接替换' }).click()
    await selected('中')
    await quiet('切换至 ' + id)
  }
  const edit = async (slot) => {
    await page.locator('.members .member').nth(slot).click()
    await editor.waitFor()
    await quiet('打开第 ' + (slot + 1) + ' 位')
  }
  const apply = async () => {
    await dialog.getByRole('button', { name: '应用配置', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    await quiet('应用装备')
  }
  const fit = async (label) => {
    await quiet(label)
    const issues = await page.evaluate(() => {
      const bad = []
      if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('整页溢出')
      for (const e of document.querySelectorAll(
        'dialog[open],.relic-fit,.relic-breakdown,.relic-piece',
      )) {
        if (!e.getClientRects().length) continue
        const b = e.getBoundingClientRect()
        if (b.left < -1 || b.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1) {
          bad.push([e.className, b.left, b.right, e.scrollWidth, e.clientWidth])
        }
      }
      return bad
    })
    assert.deepEqual(issues, [], width + 'px ' + label + ' 横向溢出 ' + JSON.stringify(issues))
  }
  const snap = async (key) => {
    if (!process.env.SCREENSHOTS) return
    await page.screenshot({
      path: path.join(process.env.SCREENSHOTS, 'relic-' + key + '-' + width + '.png'),
    })
  }
  try {
    await open(root + '/?view=bench')
    await edit(0)
    await selected('中')
    await showPieces()
    for (const item of await pieces.allInnerTexts()) {
      assert.match(item, /\d(?:\.\d+)?\s*%/, '每件应展示主属性概率')
      assert.ok((item.match(/\d+(?:\.\d+)?/g) ?? []).length >= 3, '每件应展示数值和期望')
    }
    await fit('默认六件')
    await editor.scrollIntoViewIfNeeded()
    await snap('default')

    // 多次切换只查表，回到相同档位的属性应能精确复现。
    const snapshots = new Map()
    for (const key of [...grades, '中']) {
      await grade(key).click()
      await selected(key)
      await showPieces()
      const values = await pieces.allInnerTexts()
      if (snapshots.has(key))
        assert.deepEqual(values, snapshots.get(key), '重复选择同档不应重新随机生成')
      snapshots.set(key, values)
      await fit(key + '档')
    }
    assert.equal(
      new Set([...snapshots.values()].map((v) => JSON.stringify(v))).size,
      5,
      '五档数值未区分',
    )

    // 生命路线和击破路线互换时应按新角色重建推荐，不能继承旧队员主属性。
    await choose('1407')
    assert.equal(await rope.inputValue(), 'hpPct')
    await grade('极高').click()
    await choose('1310')
    assert.equal(await rope.inputValue(), 'break')
    await grade('高').click()
    await selected('高')
    await rope.selectOption('err')
    await quiet('已修改，等待手动重算')
    await recalc()
    await showPieces()
    await fit('换回能绳')
    assert.equal(await rope.inputValue(), 'err')
    assert.match(await pieces.last().innerText(), /5\.5(?:0*)?\s*%/, '回能绳主属性命中率')
    await dialog.getByRole('button', { name: '恢复推荐配装', exact: true }).click()
    await page.getByRole('button', { name: '直接替换' }).click()
    assert.equal(await rope.inputValue(), 'break')
    await grade('高').click()
    await rope.selectOption('err')
    await recalc()
    await selected('高')
    const displayedSpeed = await speed.inputValue()
    assert.match(displayedSpeed, /^\d+\.\d$/)
    const observedSpeed = Number(await speed.getAttribute('title'))
    assert.equal(displayedSpeed, observedSpeed.toFixed(1))
    await speed.focus()
    assert.equal(Number(await speed.inputValue()), observedSpeed)
    await speed.blur()
    assert.ok(observedSpeed > 25.032, '流萤速度鞋还应计入其他部位的速度期望')
    await fit('恢复后自选')
    await rope.scrollIntoViewIfNeeded()
    await snap('custom')
    await apply()

    await open(root + '/?view=bench')
    await edit(0)
    await selected('高')
    assert.equal(await rope.inputValue(), 'err', '刷新后丢失自选主属性')
    assert.equal(await speed.inputValue(), displayedSpeed)
    assert.equal(Number(await speed.getAttribute('title')), observedSpeed)
    await apply()

    // 第二名队员手动改固定速度，最终提交应保留手填值并取消自动配装标记。
    await edit(1)
    await selected('中')
    await speed.fill('13.5678')
    await speed.blur()
    assert.equal(await speed.inputValue(), '13.6')
    await fit('手填属性')
    await apply()
    await page.getByLabel('推演预算', { exact: true }).selectOption('single')
    await fit('启动前')
    const response = await launch()
    const { config } = response.request().postDataJSON()
    const [first, second, third, fourth] = config.team
    assert.equal(config.samples, 1)
    assert.equal(first.id, '1310')
    assert.equal(first.mode, 'gear')
    assert.equal(first.relicFit.grade, '高')
    assert.deepEqual(first.relicFit.mains, ['atkPct', 'spd', 'atkPct', 'err'])
    assert.deepEqual([first.set1, first.set2, first.planar], ['119', '119', '316'])
    assert.ok(Math.abs(first.err - 19.4394015) < 1e-6, '回能绳未按原始小数计入')
    assert.ok(Math.abs(first.spd - observedSpeed) < 1e-6, '显示和提交的固定速度不符')
    assert.ok(first.hp >= 705.6 && first.atk >= 352.8 && first.atkPct >= 86.4 && first.break > 0)
    assert.equal(second.spd, 13.5678)
    assert.ok(second.relicFit == null, '手改速度后仍带旧推荐标记')
    for (const unit of [third, fourth]) {
      assert.equal(unit.mode, 'gear')
      assert.equal(unit.relicFit.grade, '中')
      assert.ok(unit.set1 && unit.set2 && unit.planar)
    }
    assert.ok((await response.json()).report.first.events.length > 0, '缺少实际推演结果')
    await page.locator('.big').first().waitFor()
    await quiet('手动单次启动')
    assert.deepEqual(errors, [])
    console.log(width, '默认配装、五档、换人、六件、充能绳、恢复、刷新、手填与显式单次启动通过')
  } catch (e) {
    await snap('failure')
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
    for (const width of [1360, 390]) await verify(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
