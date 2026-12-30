// 每个窗口都从空白浏览器开始，只通过客户端操作录入，刷新后再从界面确认存档。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { readFile } = require('node:fs/promises')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')

async function check(browser, width, full) {
  const page = await browser.newPage({
    viewport: { width, height: 860 },
    locale: 'zh-CN',
    colorScheme: full ? 'light' : 'dark',
  })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('worker', (w) => errors.push(w.url()))
  page.on('request', (r) => {
    if (r.method() === 'POST') errors.push(r.url())
  })
  const button = (name, within = page) => within.getByRole('button', { name, exact: true })
  const tab = (name) => button(name, page.locator('.bx-switch')).click()
  const candidate = (id) => page.locator(`.bx-candidate[data-id="${id}"]`)
  const owned = (id) => page.locator(`[data-owned="${id}"]`)
  const dial = page.locator('dialog.box-dial[open]')
  const inventory = page.locator('.bx-inventory')
  const group = () => page.locator('.bx-groups [aria-pressed=true]').innerText()
  async function openList() {
    const open = page.locator('.bx-next .bx-mobile')
    if (await open.isVisible()) await open.click()
    await inventory.waitFor()
  }
  async function back() {
    const back = button('返回候选')
    if (await back.isVisible()) await back.click()
    await page.locator('.bx-candidates').waitFor()
  }
  async function layout() {
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    assert.ok(size[0] <= size[1] + 1, '页面宽度溢出 ' + size)
  }
  async function readOnly(kind) {
    await button('编辑 BOX').waitFor()
    await inventory.waitFor()
    const tabs = page.locator('.bx-switch')
    assert.equal(await button(kind, tabs).getAttribute('aria-pressed'), 'true')
    assert.equal(await button('我的攻略', tabs).count(), 1)
    assert.equal(await page.locator('.bx-candidates, .bx-groups, .bx-counter, .bx-remove').count(), 0)
    assert.equal(
      await inventory.locator('button.bx-extra, .bx-change-hero, .bx-change-cone, input').count(),
      0,
    )
    assert.equal(await button('撤销上次修改').count(), 0)
    assert.equal(await button('完成编辑').count(), 0)
    const overlaps = await page.locator('.bx-heading').evaluate((bar) => {
      const parts = Array.from(bar.children, (node) => node.getBoundingClientRect())
      return parts.some((a, i) =>
        parts
          .slice(i + 1)
          .some(
            (b) =>
              Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
              Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top),
          ),
      )
    })
    assert.equal(overlaps, false, 'BOX 顶部分类和工具重叠')
    await layout()
  }
  async function viewHero() {
    const hero = owned('1308')
    await button('黄泉 4 魂 奇缘，查看推荐队伍').waitFor()
    assert.equal(await hero.locator('.bx-extra').innerText(), '有奇缘')
    for (const selector of ['.bx-view-hero .bx-art', '.bx-name']) {
      await hero.locator(selector).click()
      const dialog = page.locator('dialog[open]')
      await dialog.waitFor()
      assert.equal(await dial.count(), 0)
      assert.match(await dialog.innerText(), /黄泉/)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }
  }
  async function checkConeRules() {
    const note = button('普通四星 · 叠 5 不限量')
    await note.click()
    const dialog = page.getByRole('dialog', { name: '光锥库存规则' })
    const text = await dialog.innerText()
    assert.match(text, /任务光锥各 1 份叠 5.*不计入「已登记」/)
    assert.match(text, /舞！舞！舞！.*大月卡.*活动.*黑塔商店.*五星光锥/)
    await button('关闭', dialog).click()
    await layout()
  }
  async function checkDial(id, name, below = false) {
    const label = dial.locator('.box-dial-label')
    assert.ok((await label.innerText()).includes(name))
    const art = id.length === 4 ? '.hsr-face img' : 'img.hsr-cone'
    if (await candidate(id).locator(art).count()) {
      const icon = label.locator(art)
      await icon.waitFor()
      assert.ok((await icon.getAttribute('src')).includes('/' + id + '.'))
    }
    const issues = await dial.evaluate((d, below) => {
      const errors = []
      const wheel = d.querySelector('.box-dial-wheel')
      const style = getComputedStyle(wheel)
      if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none')
        errors.push('选盘底色')
      const label = d.querySelector('.box-dial-label').getBoundingClientRect()
      const ring = wheel.getBoundingClientRect()
      if (below ? label.top < ring.bottom : label.bottom > ring.top) errors.push('标题位置')
      const levels = [...wheel.querySelectorAll('button')]
      const rects = levels.map((el) => el.getBoundingClientRect())
      for (const r of [label, ...rects]) {
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
          errors.push('控件越界')
      }
      levels.forEach((el, i) => {
        const css = getComputedStyle(el)
        if (css.opacity !== '1' || /rgba|[/]/.test(css.backgroundColor)) errors.push('透明选项 ' + i)
        // 圆形按钮的矩形边角可相交，只检查实际圆心距。
        const a = rects[i]
        for (const b of rects.slice(0, i)) {
          const dx = a.left + a.right - b.left - b.right
          const dy = a.top + a.bottom - b.top - b.bottom
          if (Math.hypot(dx, dy) < a.width + b.width - 1) errors.push('按钮重叠 ' + i)
        }
      })
      return errors
    }, below)
    assert.deepEqual(issues, [], width + ' ' + name + ' ' + issues.join('、'))
  }
  async function confirmEx(id, name, level, answer) {
    const record = () =>
      owned(id)
        .locator('.bx-change-hero')
        .evaluateAll((list) => list.map((el) => el.getAttribute('aria-label')))
    const before = await record()
    assert.equal(await dial.getByRole('checkbox').count(), 0)
    const trigger = level === null ? owned(id).locator('button.bx-extra') : button(level + ' 魂', dial)
    if (level === null) await trigger.click({ trial: true })
    const rank = await trigger.boundingBox()
    const x = Math.floor(rank.x + rank.width / 2)
    const y = Math.floor(rank.y + rank.height / 2)
    await page.mouse.click(x, y)
    const confirm = dial.locator('.box-ex-confirm')
    await confirm.waitFor()
    if (level === null) assert.equal(await dial.locator('.box-dial-wheel').count(), 0)
    const title = await dial.getAttribute('aria-label')
    assert.ok(title.includes(name) && title.includes('奇缘星魂'), title)
    assert.deepEqual(await record(), before, '尚未选择奇缘时不能提交星魂')
    const yes = await button('有', confirm).boundingBox()
    const no = await button('没有', confirm).boundingBox()
    assert.ok(yes.x + yes.width < x && x < no.x, JSON.stringify({ name, x, yes, no }))
    for (const b of [yes, no]) assert.ok(b.y <= y && y < b.y + b.height)
    // 在原点击位置再点一下，误触不应提交或关闭确认框。
    await page.mouse.click(x, y)
    assert.ok(await confirm.isVisible())
    assert.deepEqual(await record(), before)
    if (answer) await button(answer, confirm).click()
    else {
      await page.keyboard.press('Escape')
      await confirm.waitFor({ state: 'hidden' })
      if (await dial.locator('.box-dial-wheel').isVisible()) await page.keyboard.press('Escape')
    }
    await dial.waitFor({ state: 'hidden' })
    if (!answer) assert.deepEqual(await record(), before, '取消奇缘确认须保留原记录')
  }
  async function editExtra(level, answer) {
    const hero = owned('1308')
    const extra = hero.locator('button.bx-extra')
    const before = answer === '有' ? 'false' : 'true'
    assert.equal(await extra.getAttribute('aria-pressed'), before)
    assert.equal(await extra.innerText(), before === 'true' ? '有奇缘' : '无奇缘')
    const inside = await hero.evaluate((card) => {
      const rect = (sel) => card.querySelector(sel).getBoundingClientRect()
      const art = rect('.bx-art')
      const mark = rect('.bx-extra')
      const name = rect('.bx-name')
      return (
        mark.left >= art.left &&
        mark.right <= art.right &&
        mark.bottom <= art.bottom &&
        mark.top >= (art.top + art.bottom) / 2 &&
        mark.top >= rect('.bx-rank').bottom &&
        name.top >= art.bottom &&
        name.bottom >= card.getBoundingClientRect().bottom - 2
      )
    })
    assert(inside, '奇缘按钮应在头像下半部，不能占用姓名行或遮住星魂')
    assert.equal(await owned('1408').locator('.bx-extra').count(), 0)
    await confirmEx('1308', '黄泉', null, answer)
    assert.equal(await extra.getAttribute('aria-pressed'), answer ? String(answer === '有') : before)
    assert.equal(await extra.innerText(), answer === '没有' ? '无奇缘' : '有奇缘')
    assert.equal(await hero.locator('.bx-rank').innerText(), level + ' 魂')
  }
  async function tutorial(steps) {
    const guide = page.locator('.bx-guide')
    await guide.waitFor()
    for (let i = 1; i <= steps; i++) {
      const images = guide.locator('.bx-picture img')
      await images.first().waitFor()
      await images.evaluateAll((list) => Promise.all(list.map((img) => img.decode())))
      if (steps === 4 && i === 2) {
        assert.match(await guide.innerText(), /左侧「角色列表」.*取消选择/)
        assert.equal(await images.first().getAttribute('src'), '/box-guide/character-list.webp')
        assert.equal(await guide.locator('.bx-character-list i').count(), 5)
      }
      assert.ok(await guide.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
      await button(i < steps ? '下一步' : '开始录入', guide).click()
    }
    await guide.waitFor({ state: 'hidden' })
  }
  try {
    await page.goto(url + '/?view=box')
    await button(full ? '我自己录入' : '引导我录入').click()
    await button(full ? '4 星全满' : '4 星不满').click()
    if (!full) await tutorial(4)
    await page.locator('.bx-candidates').waitFor()
    assert.equal(await group(), '物理')
    await layout()
    if (full) {
      await openList()
      for (const id of ['8001', '8003', '8005', '8007', '8009', '1206']) {
        assert.equal(await owned(id).locator('.bx-rank').innerText(), '6 魂')
      }
      await button('移除素裳').click()
      await back()
      await candidate('1206').waitFor()
    } else assert.equal(await inventory.locator('[data-owned]').count(), 0)

    await candidate('1408').click()
    await dial.waitFor()
    assert.equal(await dial.locator('[data-level]').count(), 7)
    await checkDial('1408', '白厄')
    await page.keyboard.press('Escape')
    await dial.waitFor({ state: 'hidden' })
    assert.equal(await owned('1408').count(), 0)
    // 模拟滚动到视口左上角的候选，顶部空间不足时标题应翻到下方。
    await candidate('1408').dispatchEvent('click', { detail: 1, clientX: 18, clientY: 24 })
    await checkDial('1408', '白厄', true)
    await button('取消选择', dial).click()
    await candidate('1408').click()
    await button('0 魂', dial).click()
    await candidate('1408').waitFor({ state: 'detached' })
    await button('物理选完，下一个').click()
    assert.equal(await group(), '火')
    assert.match(
      await page.locator('.bx-reminder').innerText(),
      /左侧「角色列表」.*带编号.*取消选择.*火/,
    )
    await button('雷', page.locator('.bx-groups')).click()
    await candidate('1308').click()
    await checkDial('1308', '黄泉')
    await confirmEx('1308', '黄泉', 2, '有')
    await candidate('1308').waitFor({ state: 'detached' })
    await candidate('1204').click()
    await confirmEx('1204', '景元', 0)
    await candidate('1204').waitFor()
    await button('雷选完，下一个').click()
    assert.equal(await group(), '风')
    await openList()
    await editExtra(2)
    await editExtra(2, '没有')
    await editExtra(2, '有')
    await owned('1308').locator('.bx-name').click()
    await dial.locator('.box-dial-wheel').waitFor()
    await page.keyboard.press('Escape')
    await dial.waitFor({ state: 'hidden' })
    await owned('1308').locator('.bx-change-hero .bx-art').click()
    await dial.locator('.box-dial-wheel').waitFor()
    await page.keyboard.press('Escape')
    await dial.waitFor({ state: 'hidden' })
    await button('黄泉 2 魂 奇缘，修改星魂').click()
    await confirmEx('1308', '黄泉', 5)
    await button('黄泉 2 魂 奇缘，修改星魂').click()
    await confirmEx('1308', '黄泉', 3, '没有')
    await button('黄泉 3 魂，修改星魂').click()
    await confirmEx('1308', '黄泉', 4, '有')
    await button('移除白厄').click()
    await button('撤销上次修改').click()
    await owned('1408').waitFor()
    await button('移除白厄').click()
    await page.reload()
    // 未核对完的进度仍然保存，浏览和切换“我的攻略”不能直接进入编辑。
    await readOnly('角色')
    await button('虚无', inventory).click()
    await button('雷', inventory).click()
    await owned('1308').waitFor()
    await button('冰', inventory).click()
    assert.equal(await owned('1308').count(), 0)
    await button('重置', inventory).click()
    await viewHero()
    await tab('我的攻略')
    await inventory.waitFor({ state: 'hidden' })
    assert.equal(
      await button('我的攻略', page.locator('.bx-switch')).getAttribute('aria-pressed'),
      'true',
    )
    await layout()
    await tab('光锥')
    await readOnly('光锥')
    await tab('角色')
    await button('编辑 BOX').click()
    await page.locator('.bx-candidates').waitFor()
    assert.equal(await group(), '风')
    await openList()
    await button('黄泉 4 魂 奇缘，修改星魂').waitFor()
    assert.equal(await owned('1408').count(), 0)
    assert.equal(await owned('1206').count(), 0)
    await back()
    await button('虚数', page.locator('.bx-groups')).click()
    await candidate('1213').click()
    await confirmEx('1213', '丹恒·饮月', 2)
    await candidate('1213').waitFor()
    await button('物理，已核对').click()
    await candidate('1408').waitFor()
    await button('录入教学').click()
    await button('跳过教学').click()

    await tab('光锥')
    await button(full ? '引导我录入光锥' : '我自己录入光锥').click()
    if (full) await tutorial(3)
    await page.locator('.bx-candidates').waitFor()
    await checkConeRules()
    assert.equal(await group(), '毁灭')
    const paths = await page.locator('.bx-groups button').all()
    assert.equal(paths.length, 9)
    const tail = new Set(['黑塔商店', '活动'])
    const seen = new Set()
    for (const path of paths) {
      await path.click()
      assert.equal(await path.getAttribute('aria-pressed'), 'true')
      const tags = await page
        .locator('.bx-candidate')
        .evaluateAll((cards) =>
          cards.map((card) => card.querySelector('.bx-category')?.textContent ?? '五星'),
        )
      const special = tags.filter((tag) => tail.has(tag))
      assert.deepEqual(tags.slice(tags.length - special.length), special, (await group()) + '光锥排序')
      for (const tag of special) seen.add(tag)
    }
    assert.deepEqual(seen, tail)
    await paths[0].click()
    assert.equal(await group(), '毁灭')
    assert.equal(await page.locator('.bx-groups .bx-tick').count(), 0)
    if (full) {
      await openList()
      for (const id of ['24000', '22000']) {
        assert.equal(await owned(id).locator('em').innerText(), '叠影 5')
        assert.equal(await owned(id).locator('input').inputValue(), '1')
      }
      for (const id of ['21018', '21033']) assert.equal(await owned(id).count(), 0)
      await back()
    }
    for (const rank of [1, 1, 5]) {
      await candidate('23015').click()
      await dial.waitFor()
      assert.equal(await dial.locator('[data-level]').count(), 5)
      if (rank === 5) await checkDial('23015', '比阳光更明亮的')
      await button('叠影 ' + rank, dial).click()
    }
    assert.equal(await candidate('23015').locator('.bx-owned-count').textContent(), '3')
    await button('毁灭选完，下一个').click()
    assert.equal(await group(), '巡猎')
    await openList()
    await layout()
    const quantity = (rank) => page.getByLabel('比阳光更明亮的 叠影 ' + rank + ' 数量')
    assert.equal(await quantity(1).inputValue(), '2')
    assert.equal(await quantity(5).inputValue(), '1')
    const row = inventory.locator('[data-owned="23015"][data-rank="1"]')
    const remove = await row.locator('.bx-remove').boundingBox()
    const edit = await row.locator('.bx-change-cone').boundingBox()
    const plus = await row.locator('.bx-counter button').last().boundingBox()
    assert.ok(remove.x + remove.width < edit.x && edit.x + edit.width < plus.x)
    await button('比阳光更明亮的 叠影 1 增加一份').click()
    assert.equal(await quantity(1).inputValue(), '3')
    await button('比阳光更明亮的 叠影 1 减少一份').click()
    assert.equal(await quantity(1).inputValue(), '2')
    await quantity(1).fill('3')
    await quantity(1).press('Enter')
    await button('比阳光更明亮的 叠影 1，修改叠影').click()
    await button('叠影 5', dial).click()
    assert.equal(await quantity(5).inputValue(), '4')
    assert.equal(await owned('23015').count(), 1)
    await back()
    await button('完成编辑').click()
    await readOnly('光锥')
    await page.reload()
    await readOnly('光锥')
    await checkConeRules()
    await button('毁灭', inventory).click()
    await button('4 星', inventory).click()
    assert.equal(await owned('23015').count(), 0)
    await button('5 星', inventory).click()
    await owned('23015').waitFor()
    await button('重置', inventory).click()
    assert.equal(await owned('23015').locator('.bx-quantity').innerText(), '4 份')
    assert.equal(await owned('23015').locator('button').count(), 0)
    await tab('角色')
    await readOnly('角色')
    await button('编辑 BOX').click()
    await openList()
    await editExtra(4, '没有')
    await editExtra(4, '有')
    await tab('光锥')
    await openList()
    assert.equal(await quantity(5).inputValue(), '4')
    await button('移除比阳光更明亮的 叠影 5').click()
    assert.equal(await owned('23015').count(), 0)
    await back()
    await button('同谐', page.locator('.bx-groups')).click()
    await page.getByLabel('搜索本组光锥').fill('舞舞舞')
    assert.equal(await page.locator('.bx-candidate').count(), 1)
    await candidate('21018').click()
    await page.keyboard.press('5')
    assert.equal(await candidate('21018').locator('.bx-owned-count').textContent(), '1')

    // 导出后多加一份。打开文件和读取无效的备份都不能覆盖当前数据。
    await button('备份与恢复').click()
    const download = page.waitForEvent('download')
    await button('导出备份').click()
    const file = await (await download).path()
    const { coneDefaults } = JSON.parse(await readFile(file, 'utf8'))
    assert.deepEqual(coneDefaults, {
      ordinaryFourStar: { rank: 5, copies: 'unlimited' },
      quest: { rank: 5, copies: 1 },
    })
    await button('关闭', page.locator('.bx-modal')).click()
    await candidate('21018').click()
    await button('叠影 5', dial).click()
    await button('备份与恢复').click()
    const upload = page.locator('.bx-backup input')
    await upload.setInputFiles({
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{}'),
    })
    await page.locator('.bx-modal [role="alert"]').waitFor()
    assert.equal(await button('确认恢复').count(), 0)
    await upload.setInputFiles(file)
    await button('确认恢复').waitFor()
    assert.equal(await candidate('21018').locator('.bx-owned-count').textContent(), '2')
    await button('确认恢复').click()
    await readOnly('光锥')
    assert.equal(await owned('21018').locator('.bx-quantity').innerText(), '1 份')
    await page.reload()
    await readOnly('光锥')
    await button('编辑 BOX').click()
    await candidate('21018').waitFor()
    assert.equal(await candidate('21018').locator('.bx-owned-count').textContent(), '1')
    assert.deepEqual(errors, [])
    console.log(width, 'BOX 教学、预填、星魂、光锥、跨组编辑与本机存档通过')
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
    await check(browser, 1440, false)
    await check(browser, 390, true)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
