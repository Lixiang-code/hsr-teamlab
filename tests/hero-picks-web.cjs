// 从真实末日成绩独立核对最优分路、每人数字与载入的挑战，不启动战斗。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { seasonTargets } = require('../src/engine/seasonTargets.ts')
const { appendFindings, getDiscoveries } = require('../src/engine/discoveries.ts')
const { lineupById } = require('../src/engine/lineups.ts')
const { benchGrades, buildParty } = require('../src/engine/teamBench.ts')
const { outfitStars } = require('../src/engine/teamBudget.ts')
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
const hero = '1505'
const routes = seasonTargets.filter((t) => t.mode === 'as')
const expected = new Map()
for (const t of routes) {
  const data = appendFindings(require('../public/season/' + t.id + '.json'), getDiscoveries())
  data.rows.forEach((scores, tier) => {
    for (const r of scores) {
      if (
        !lineupById.get(r.id)?.team.includes(hero) ||
        r.pending ||
        outfitStars(hero, benchGrades[tier], r.roles) !== 2
      )
        continue
      const prev = expected.get(r.id) ?? -1
      expected.set(r.id, Math.max(prev, r.score ?? 0))
    }
  })
}
const signature = (m) => [m.id, m.cone, m.rank, m.relicFit.grade, m.relicFit.mains, m.eidolon ?? 0]
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 850 },
    locale: 'zh-CN',
    colorScheme: 'dark',
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('worker', (w) => errors.push(w.url()))
  p.on('request', (r) => {
    if (r.method() !== 'GET') errors.push(r.url())
  })
  await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  p.setDefaultTimeout(10000)
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const rows = p.locator('.hr-row')
  const soul = (n) =>
    p.getByRole('group', { name: '登记星魂' }).getByRole('button', { name: n + '魂', exact: true })
  const getRows = () =>
    rows.evaluateAll((xs) =>
      xs.map((x) => ({
        id: x.dataset.lineup,
        stage: x.dataset.stage,
        tier: Number(x.dataset.tier),
        score: Number(x.querySelector('.hr-metric b').innerText.replace(/[^0-9]/g, '')),
      })),
    )
  const checkLayout = async (label) => {
    const { visible, bad } = await p.evaluate(() => {
      const list = document.querySelector('.hr-list').getBoundingClientRect()
      const visible = [...document.querySelectorAll('.hr-row')].filter(
        (r) => r.getBoundingClientRect().bottom <= list.bottom + 1,
      ).length
      const bad = []
      for (const x of document.querySelectorAll(
        '.hr-list,.hr-row,.hr-pick,.hr-faces,.hr-metric,.hr-tags,.hr-controls,.hr-controls button,.hr-summary,.hr-modal',
      )) {
        if (x.scrollWidth > x.clientWidth + 1) bad.push([x.className, x.scrollWidth, x.clientWidth])
      }
      for (const face of document.querySelectorAll('.hr-faces')) {
        let prev = 0
        for (const el of face.querySelectorAll('.tb-member')) {
          const a = el.parentElement.querySelector('.hsr-face').getBoundingClientRect()
          const b = el.getBoundingClientRect()
          if (Math.abs(a.x + a.width / 2 - b.x - b.width / 2) > 1 || b.top < a.bottom || prev >= b.left)
            bad.push([el.dataset.id, '错位'])
          prev = b.right
        }
      }
      return { visible, bad }
    })
    assert.deepEqual(bad, [], label + ': ' + JSON.stringify(bad.slice(0, 3)))
    return visible
  }
  try {
    await p.goto(root + '/?hero=' + hero)
    await rows.first().waitFor()
    assert.equal(await p.locator('.hr-levels button').count(), 7)
    await btn('逐队排名').click()
    const first = await getRows()
    assert.deepEqual(
      first.map((r) => r.score),
      [...expected.values()].sort((a, b) => b - a),
    )
    assert.ok(first.every((r) => r.score === expected.get(r.id)))
    const visible = await checkLayout('末日')
    assert.ok(visible >= Math.min(first.length, 4), '首屏不足四队 ' + visible)
    for (const n of [3, 4, 5]) {
      await soul(n).click()
      assert.deepEqual(await getRows(), first)
      assert.match(await p.locator('.hr-summary').innerText(), /参考 2 魂/)
    }
    await p.reload()
    await rows.first().waitFor()
    assert.equal(await soul(5).getAttribute('aria-pressed'), 'true')
    const input = p.getByLabel('推荐队伍排序')
    for (const mode of ['moc', 'pf', 'king', 'as']) {
      await input.selectOption(mode)
      await rows.first().waitFor()
      assert.ok(
        (await getRows()).every((r) => seasonTargets.find((t) => t.id === r.stage)?.mode === mode),
      )
      await checkLayout(mode)
    }
    await input.selectOption(routes[1].id)
    await rows.first().waitFor()
    assert.ok((await getRows()).every((r) => r.stage === routes[1].id))
    const [{ id, stage, tier }] = await getRows()
    const record = appendFindings(
      require('../public/season/' + stage + '.json'),
      getDiscoveries(),
    ).rows[tier].find((r) => r.id === id)
    const party = buildParty({ ...lineupById.get(id), roles: record.roles }, stage, benchGrades[tier])
    if (width === 1360) {
      await rows.first().locator('.show-mark').click()
      await btn('使用这套配装').click()
    } else await rows.first().locator('.choose-line').click()
    await p.locator('.four-cards').waitFor()
    const cfg = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
    assert.equal(cfg.encounter.challenge, stage)
    assert.equal(cfg.encounter.challengeChoice, record.choice)
    assert.deepEqual(
      cfg.team.map(signature),
      party.team.map((m) => signature(m.id === hero ? { ...m, eidolon: 5 } : m)),
    )
    assert.deepEqual(errors, [])
    console.log(
      width,
      '首屏完整显示',
      visible,
      '队。跨档最高分、四玩法、3至5魂参考、单分路实装及光锥遗器验证通过',
    )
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
    for (const width of (process.env.W || '1360,390,320').split(',').map(Number)) await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
