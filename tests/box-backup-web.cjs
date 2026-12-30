// 用隔离的桌面和手机浏览器迁移同一份演示 BOX，只通过下载和上传文件交换数据。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const button = (root, name) => root.getByRole('button', { name, exact: true })
const local = (page) => page.locator('.bpg-results .bpg-team[data-source="local"]')

async function restore(page, file, mode = 'confirm') {
  await button(page, '备份与恢复').click()
  const dialog = page.locator('dialog[open].bx-modal')
  await dialog.locator('input[type=file]').setInputFiles(file)
  await button(dialog, '确认恢复').waitFor()
  assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1), '导入预览溢出')
  const merge = dialog.getByRole('checkbox', { name: '同时恢复试算数据' })
  if (mode === 'preview' || mode === 'boxOnly') {
    assert.ok(await merge.isChecked())
    if (mode === 'boxOnly') await merge.uncheck()
  }
  await button(dialog, mode === 'preview' ? '关闭' : '确认恢复').click()
  await dialog.waitFor({ state: 'hidden' })
  if (mode !== 'preview') await page.locator('.bx-inventory').waitFor()
}

async function backup(page, include) {
  await button(page, '备份与恢复').click()
  const dialog = page.locator('dialog[open].bx-modal')
  const checkbox = dialog.getByRole('checkbox', { name: '包含我的攻略试算数据' })
  assert.equal(await checkbox.isChecked(), false)
  if (include) await checkbox.check()
  const event = page.waitForEvent('download')
  await button(dialog, '导出备份').click()
  const file = await event
  const buffer = await readFile(await file.path())
  assert.equal(!!JSON.parse(buffer).guide, include)
  await button(dialog, '关闭').click()
  return { name: file.suggestedFilename(), mimeType: 'application/json', buffer }
}

async function select(page, grade, scope) {
  await button(page, '我的攻略').click()
  await button(page, '末日幻影').click()
  await page.getByLabel('挑战范围').selectOption({ label: scope })
  await page.getByLabel('遗器期望').selectOption(grade)
  await page.locator('.bpg-results .bpg-team').first().waitFor()
}

async function lastSelection(page) {
  await button(page, '我的攻略').click()
  assert.equal(await page.getByLabel('遗器期望').inputValue(), '低')
  assert.equal(await page.locator('[aria-label="挑战范围"] option:checked').textContent(), '节点一')
}

async function quick(page) {
  await page.locator('.bpg-choices [data-depth=quick]').click()
  await page.locator('.bpg-run .primary').click()
  await page.getByText('快速试算完成', { exact: true }).waitFor({ timeout: 75000 })
  return page.locator('.bpg-track progress').evaluate((e) => e.max)
}

async function scores(page) {
  await local(page).first().waitFor()
  return local(page).evaluateAll((cards) =>
    cards.map((card) => ['.bpg-info', '.bpg-score'].map((s) => card.querySelector(s).textContent)),
  )
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  const errors = []
  async function device(width) {
    const context = await browser.newContext({
      viewport: { width, height: 860 },
      locale: 'zh-CN',
      colorScheme: width > 600 ? 'light' : 'dark',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(45000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (!['GET', 'HEAD'].includes(r.method())) errors.push(r.method() + ' ' + r.url())
    })
    await page.goto(url + '/?view=box')
    await button(page, '我自己录入').waitFor()
    return page
  }
  try {
    const source = await device(1440)
    await restore(source, join(__dirname, '../examples/demo-box.json'))
    await select(source, '中', '星启三队')
    const total = await quick(source)
    const middle = await scores(source)
    const team = await source.locator('.bpg-combined .bpg-head').textContent()
    await select(source, '低', '节点一')
    await quick(source)
    const low = await scores(source)
    const plain = await backup(source, false)
    const full = await backup(source, true)
    await source.close()

    const dest = await device(390)
    // 前面的行可读，最后一个配置键无效。确认失败时库存和已处理的试算都不能写入。
    const broken = JSON.parse(full.buffer)
    broken.guide.groups.at(-1).rows.at(-1).key = 'bad'
    await button(dest, '备份与恢复').click()
    const dialog = dest.locator('dialog[open].bx-modal')
    await dialog.locator('input[type=file]').setInputFiles({
      ...full,
      buffer: Buffer.from(JSON.stringify(broken)),
    })
    await button(dialog, '确认恢复').click()
    await dialog.getByRole('alert').waitFor()
    await button(dialog, '关闭').click()
    await button(dest, '我自己录入').waitFor()
    await restore(dest, plain)
    await restore(dest, full, 'preview')
    await select(dest, '中', '星启三队')
    assert.equal(await local(dest).count(), 0, '合并失败、仅恢复库存、取消预览都不应写入试算数据')

    await restore(dest, full, 'boxOnly')
    await button(dest, '我的攻略').click()
    assert.equal(await dest.getByLabel('遗器期望').inputValue(), '中')
    await dest.locator('.bpg-results .bpg-team').first().waitFor()
    assert.equal(await local(dest).count(), 0, '取消勾选后只恢复库存')

    // 同浏览器另一页只看到了空进度，之后再保存两场也不应覆盖六场实测。
    const stale = await dest.context().newPage()
    await stale.goto(url + '/?view=box')
    await select(stale, '中', '星启三队')
    assert.equal(await local(stale).count(), 0)
    await restore(dest, full)
    await lastSelection(dest)
    assert.deepEqual(await scores(dest), low)
    await select(dest, '中', '星启三队')
    assert.deepEqual(await scores(dest), middle)
    assert.equal(await dest.locator('.bpg-combined .bpg-head').textContent(), team)
    // 首次加载慢时可能先用随包榜，另一台设备已切换到动态榜。逐条核对原样本，
    // 新增的配装或增益才允许消耗场次。同一批候选再次试算必须全部复用。
    const records = (file) => JSON.parse(file.buffer).guide.groups.find((g) => g.grade === '中').rows
    const imported = records(full)
    assert.equal(
      imported.reduce((n, row) => n + row.trials.length, 0),
      total,
    )
    assert.deepEqual(records(await backup(dest, true)), imported)
    assert.equal(await quick(dest), total)
    const after = records(await backup(dest, true))
    const index = new Map(after.map((row) => [row.key, row]))
    for (const row of imported) assert.deepEqual(index.get(row.key), row)
    const added = after.reduce((n, row) => n + row.trials.length, 0) - total
    const track = await dest.locator('.bpg-track').innerText()
    assert.equal(Number(track.match(/复用 (\d+) 场/)?.[1] ?? 0), total - added)
    if (added) assert.equal(await quick(dest), total)
    assert.ok((await dest.locator('.bpg-track').innerText()).includes('复用 ' + total + ' 场'))
    console.log('原有 ' + total + ' 场完整保留，新增候选 ' + added + ' 场，同候选复用 ' + total + ' 场')

    const verified = (await scores(dest)).filter(([, score]) => score.includes('实测')).length
    assert(verified >= 3)
    await button(local(dest).filter({ hasText: '初测' }).first(), '补满 6 场').click()
    await dest.getByText(/· 6 场完成/).waitFor()
    assert.match(await dest.locator('.bpg-track').innerText(), /复用 2 场/)
    const updated = await scores(dest)
    assert.equal(updated.filter(([, score]) => score.includes('实测')).length, verified + 1)
    await quick(stale)
    await backup(stale, true) // 等候该标签页已提交的写事务结束。
    await stale.close()
    await restore(dest, full)
    await dest.reload()
    await lastSelection(dest)
    assert.deepEqual(await scores(dest), low)
    await select(dest, '中', '星启三队')
    assert.deepEqual(await scores(dest), updated, '重复导入旧档应保留本机已补满的记录')
    assert.deepEqual(errors, [])
    console.log('BOX 跨设备迁移、仅库存、取消恢复、多档多路试算、补测与旧档合并通过')
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
