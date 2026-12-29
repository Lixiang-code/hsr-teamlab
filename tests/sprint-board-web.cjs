// 只替换浏览器读取的成绩，验证完整战斗、旧 300 窗口和失败推进度在同一页的显示。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const data = require('../public/team-scores.json')
const {
  as: { limit },
} = require('../src/engine/neutralCalibration.json')
const ids = ['ellen-concert', 'wolf-aha', 'tide-forge', 'kings-spark', 'archer-shield', 'voyage-welt']
const samples = [
  { bestAV: 299.99, fast300: 1 },
  { bestAV: 300 },
  { bestAV: limit - 21.7 },
  { progress: 0.99997, bestWipe: false },
  { progress: 0.5911, bestWipe: true },
  {},
]
data.rows = ids
  .map((id, n) => {
    const row = data.rows.find((r) => r.id === id)
    const tier = row.tiers[0]
    delete tier.variants
    const trial = samples[n]
    const clear = Number(trial.bestAV != null)
    tier.modes[2].sprint = {
      bestAV: null,
      meanAV: trial.bestAV ?? null,
      clear,
      flawless: clear,
      wipe: Number(trial.bestWipe ?? false),
      zero: 0,
      samples: 4,
      ...(n === 5 ? {} : { limit, sample: 0, progress: 1, fast300: 0, damage300: 110000 }),
      ...trial,
    }
    return row
  })
  .reverse()

async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 880 },
    locale: 'zh-CN',
    colorScheme: width === 390 ? 'light' : 'dark',
  })
  p.setDefaultTimeout(10000)
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('worker', (w) => errors.push(w.url()))
  p.on('request', (r) => {
    if (r.method() !== 'GET') errors.push(r.url())
  })
  await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  await p.route('**/team-scores.json*', (r) => r.fulfill({ json: data }))
  const rows = p.locator('.rk-list > .rk-group > .rk-line')
  async function layout() {
    const bad = await p
      .locator(
        'html,.rk-line,.rk-list,.rk-time,.rk-summary,dialog[open],.race-sprint,.race-record,.bf-rows',
      )
      .evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
      )
    assert.deepEqual(bad, [])
  }
  try {
    await p.goto(url + '/?view=rank&tier=0&kind=sprint&mode=2')
    await rows.first().waitFor()
    assert.deepEqual(await rows.evaluateAll((els) => els.map((el) => el.dataset.lineup)), ids)
    const summary = await p.locator('.rk-sprint-summary').innerText()
    assert.ok(summary.includes(limit + ' 行动值'))
    assert.match(summary, /3 套通关.*1 套待补测/)
    const text = await rows.locator('.rk-time').allInnerTexts()
    assert.match(text[0], /<300 行动值/)
    assert.match(text[0], /300 内/)
    assert.match(text[1], /300\.0 行动值/)
    assert.doesNotMatch(text[1], /300 内/)
    assert.match(text[2], /行动值/)
    assert.match(text[3], /99\.9%[\s\S]*超时/)
    assert.match(text[4], /59\.1%[\s\S]*团灭/)
    assert.match(text[5], /待补测[\s\S]*仅测 300/)
    assert.doesNotMatch(text[5], /未过|未通关|超时/)
    await layout()
    await rows.nth(3).locator('.rk-identity').click()
    const chosen = p.locator('dialog .race-sprint [data-selected]')
    await chosen.waitFor()
    assert.match(await chosen.innerText(), /99\.9%[\s\S]*超时/)
    await layout()
    await p.locator('dialog .bf > button').click()
    const best = p.locator('dialog .bf-rows > div').first()
    await best.waitFor()
    assert.match(await best.innerText(), /上榜[\s\S]*99\.9%/)
    await layout()
    assert.deepEqual(errors, [])
    console.log(width, '速通完整时限、300 边界、失败推进、上榜配装与待补测展示通过')
  } finally {
    await p.close()
  }
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    for (const width of (process.env.W || '1360,390,320').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
