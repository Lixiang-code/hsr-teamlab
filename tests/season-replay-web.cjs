// 选择无操作标签、无仓库技的分金变体。核对同号回放、日志和返回路径，拒绝过期成绩。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { watchBattles } = require('./battle-runs.cjs')
const { join } = require('node:path')
require('tsx/cjs/api').register()
const { lineupById } = require('../src/engine/lineups.ts')
const { prepareParty } = require('../src/engine/teamBench.ts')
const { resolve } = require('../src/engine/model.ts')
const { optimize, run } = require('../src/engine/rotation.ts')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const live = !!process.env.LIVE_SEASON
const stage = 'pf-2028-4-lower'
const snapshot = structuredClone(require('../public/season/' + stage + '.json'))
const id = 'tide-energy'
const roles = { '#1513': '1', '#1217': '0' }
const cfg = prepareParty({ ...lineupById.get(id), roles }, '低')(stage, 'euphoria')
const units = cfg.team.map(resolve)
const trace = run(cfg, units, optimize(cfg, units), 0, true)
const { stageScore: score, clearAV: bestAV, alive } = trace.combat
const row = {
  id,
  roles,
  variant: 'gold',
  choice: 'euphoria',
  sample: 0,
  bestTurn: null,
  score,
  bestAV,
  damage300: trace.damage300,
  candidates: 20,
  clear: Number(bestAV != null),
  zero: 0,
  flawless: Number(alive && bestAV != null),
  samples: 1,
  trials: [[score, null, bestAV, Number(alive)]],
}
snapshot.rows[0] = [row]
const url = root + '/?view=season&stage=' + stage + '&tier=0&q=' + encodeURIComponent('热意 藿藿供能')
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: width > 600 ? 900 : 824 },
    locale: 'zh-CN',
    isMobile: width <= 430,
    hasTouch: width <= 430,
    colorScheme: width === 390 ? 'dark' : 'light',
  })
  p.setDefaultTimeout(18000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (req) => {
    if (req.method() === 'POST') errors.push(req.url())
  })
  const probe = watchBattles(p)
  await probe.ready
  if (!live) {
    await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
    await p.route('**/season/' + stage + '.json*', (r) => r.fulfill({ json: snapshot }))
  }
  const draft = () => p.evaluate(() => localStorage.getItem('hsr:last:1'))
  const detail = p.locator('dialog.sb-detail[open]')
  const modal = p.locator('dialog.tactic-replay-modal[open]')
  const start = detail.locator('.board-tactic-replay')
  const btn = (name) => modal.getByRole('button', { name, exact: true }).first()
  const open = async () => {
    await p.goto(url)
    await p
      .locator('.sb-row[data-lineup="' + id + '"] .sb-team')
      .first()
      .click()
    await start.waitFor()
  }
  const fit = async (label) => {
    const bad = await p
      .locator(
        'dialog[open],.sb-official-actions,.sb-replay-caption,.tactic-replay-modal .rp,.rd-tools',
      )
      .evaluateAll((list) =>
        list
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
          .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
      )
    assert.deepEqual(bad, [], label + ' width ' + width)
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: join(process.env.SCREENSHOTS, label + '-' + width + '.png') })
  }
  try {
    await open()
    const original = await draft()
    const before = p.url()
    assert.equal((await probe.snapshot()).count, 0)
    assert.match(await start.innerText(), /回放最佳场/)
    await fit('team')
    await start.click()
    await modal.locator('.timeline.rp').waitFor()
    const info = await probe.snapshot()
    assert.equal(info.count, 1)
    const sample = JSON.parse(info.last.replay).index
    if (!live) {
      assert.equal(sample, 0)
      assert.equal(
        await modal.locator('[aria-label="回放进度"]').getAttribute('max'),
        String(trace.events.length - 1),
      )
      assert.equal(await detail.locator('.board-tactic-guide,.board-warehouse').count(), 0)
    }
    assert.match(await modal.innerText(), /成绩已核对/)
    await fit('play')
    await btn('下一步').click()
    const pos = () => modal.locator('[aria-label="回放进度"]').inputValue()
    const n = Number(await pos())
    assert(n > 0)
    await btn('查看日志').click()
    await modal.locator('.rp-table [aria-current]').waitFor()
    await btn('回放第 ' + (n + 2) + ' 条事件').click()
    assert.equal(Number(await pos()), n + 1)
    await btn('行动轴分析').click()
    await btn('事件视图').waitFor()
    await fit('axis')
    await btn('战斗播放').click()
    await btn('全屏播放').click()
    await btn('退出全屏').waitFor()
    await p.keyboard.press('Escape')
    await btn('全屏播放').waitFor()
    await btn('关闭').click()
    await modal.waitFor({ state: 'hidden' })
    assert.equal(await draft(), original)
    assert.equal(p.url(), before)
    assert.ok(await detail.isVisible())
    assert.equal((await probe.snapshot()).count, 1)
    if (width === 1360 && !live) {
      row.damage300 += 1000
      await open()
      await start.click()
      await detail.getByRole('alert').waitFor()
      assert.match(await detail.innerText(), /成绩不一致/)
      assert.equal(await modal.count(), 0)
      await fit('mismatch')
      row.damage300 -= 1000
    }
    assert.deepEqual(errors, [])
    console.log(width, '正式第', sample + 1, '场，回放、日志、行动轴、全屏及原队伍保护通过')
  } finally {
    await p.close()
  }
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of [1360, 390, 320]) await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
