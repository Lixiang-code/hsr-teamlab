// 从真实末日成绩独立核对最优分路、每人数字与载入的挑战，不启动战斗。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { seasonTargets } = require('../src/engine/seasonTargets.ts')
const { appendFindings, getDiscoveries } = require('../src/engine/discoveries.ts')
const { lineupById } = require('../src/engine/lineups.ts')
const { character } = require('../src/engine/model.ts')
const { benchGrades, buildParty } = require('../src/engine/teamBench.ts')
const { outfitStars } = require('../src/engine/teamBudget.ts')
const { memberCode } = require('../src/ui/investment.ts')
const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
const hero = '1505'
const routes = seasonTargets.filter((t) => t.mode === 'as')
// 高配分金可能将本人升到 6 魂。先逐路筛掉未持有的星魂，再比较原配和变体。
function expected(stars) {
  const best = new Map()
  for (const t of routes) {
    const data = appendFindings(require('../public/season/' + t.id + '.json'), getDiscoveries())
    for (const row of data.rows[1]) {
      if (!lineupById.get(row.id)?.team.includes(hero)) continue
      for (const r of [row, row.paired]) {
        if (!r || r.pending || outfitStars(hero, '高', r.roles) > stars) continue
        best.set(row.id, Math.max(best.get(row.id) ?? -1, r.score ?? 0))
      }
    }
  }
  return best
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
  const tiers = p.getByRole('group', { name: '队伍档位' })
  const stars = p.getByRole('group', { name: '登记星魂' })
  const tierNames = ['低配', '高配', '顶配', '中配']
  const soul = (n) => stars.getByRole('button', { name: n + '魂', exact: true })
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
      const summary = document.querySelector('.hr-summary')
      if (summary.offsetHeight > 32) bad.push(['推荐摘要折行', summary.offsetHeight])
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
  async function switchHero(id) {
    await p.keyboard.press('Escape')
    await p.locator('.hr-modal').waitFor({ state: 'detached' })
    await p.getByLabel('搜索角色', { exact: true }).fill(id)
    await btn(character(id).name).click()
    await tiers.waitFor()
  }
  async function checkTier(id, tier, measured) {
    const pick = tiers.getByRole('button', { name: tierNames[tier], exact: true })
    await pick.click()
    await rows.first().waitFor()
    assert.equal(await pick.getAttribute('aria-pressed'), 'true')
    const entries = await getRows()
    assert.ok(entries.length && entries.every((r) => r.tier === tier))
    const marks = await rows
      .locator('.hr-selected .tb-member')
      .evaluateAll((items) => items.map((m) => [m.dataset.id, Number(m.dataset.stars)]))
    assert.deepEqual(
      marks,
      entries.map((r) => [id, typeof measured === 'function' ? measured(r) : measured]),
    )
    await checkLayout(character(id).name + tierNames[tier])
    return entries[0]
  }
  async function loadFirst(party, id) {
    // 仅本人使用登记星魂，队友、光锥和遗器仍对应选中档位的胜出记录。
    const team = party.team.map((m) => (m.id === id ? { ...m, eidolon: 6 } : m))
    if (width === 1360) {
      await rows.first().locator('.show-mark').click()
      const preview = p.locator('dialog.rank-gear-view[open]')
      await preview.waitFor()
      const panel = preview.locator('.gp-preview')
      assert.equal(await panel.getAttribute('data-eidolon'), '6')
      const codes = await preview
        .locator('.party-tabs button small')
        .evaluateAll((labels) => labels.map((label) => label.textContent.split(' · ')[0]))
      assert.deepEqual(
        codes,
        team.map((m) => memberCode(m)),
      )
      await btn('使用这套配装').click()
    } else await rows.first().locator('.choose-line').click()
    await p.locator('.four-cards').waitFor()
    const loaded = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
    assert.deepEqual(loaded.team.map(signature), team.map(signature))
    return loaded
  }
  try {
    await p.goto(root + '/?hero=' + hero)
    await rows.first().waitFor()
    assert.equal(await stars.getByRole('button').count(), 7)
    assert.equal(await tiers.getByRole('button', { name: '高配' }).getAttribute('aria-pressed'), 'true')
    await btn('逐队排名').click()
    async function checkScores(n) {
      const list = await getRows()
      const best = expected(n)
      assert.deepEqual(
        list.map((r) => r.score),
        [...best.values()].sort((a, b) => b - a),
      )
      assert.ok(list.every((r) => r.score === best.get(r.id)))
      return list
    }
    const first = await checkScores(2)
    const visible = await checkLayout('末日')
    assert.ok(visible >= Math.min(first.length, 4), '首屏不足四队 ' + visible)
    for (const n of [3, 4, 5, 6]) {
      await soul(n).click()
      await checkScores(n)
    }
    await checkTier(hero, 1, ({ id, stage }) => {
      const win = appendFindings(
        require('../public/season/' + stage + '.json'),
        getDiscoveries(),
      ).rows[1].find((r) => r.id === id)
      return outfitStars(hero, '高', win.roles)
    })
    assert.match(await p.locator('.hr-modal').innerText(), /实测\s*2–6\s*魂\s*·\s*载入\s*6\s*魂/)
    await p.reload()
    await rows.first().waitFor()
    assert.equal(await soul(6).getAttribute('aria-pressed'), 'true')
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
    assert.equal(tier, 1)
    assert.equal(party.team.find((m) => m.id === hero).eidolon, 2)
    const cfg = await loadFirst(party, hero)
    assert.equal(cfg.encounter.challenge, stage)
    assert.equal(cfg.encounter.challengeChoice, record.choice)
    // 清除上一个用例载入的手改，避免换队保护弹窗影响本次验收。
    await p.evaluate(() => localStorage.removeItem('hsr:last:1'))
    await p.goto(root + '/?hero=8003')
    await tiers.waitFor()
    for (const id of ['8003', '1224']) {
      if (id === '1224') await switchHero(id)
      assert.equal(await stars.count(), 0)
      assert.deepEqual(await tiers.getByRole('button').allTextContents(), [
        '低配',
        '中配',
        '高配',
        '顶配',
      ])
      for (const g of [0, 3, 1, 2]) await checkTier(id, g, 6)
      await btn('输出优先').click()
      await checkTier(id, 0, 6)
      await btn('速通优先').click()
      await checkTier(id, 3, 6)
    }
    await switchHero('1004')
    assert.equal(await stars.getByRole('button').count(), 7)
    await soul(6).click()
    await checkTier('1004', 0, 2)
    await soul(1).click()
    await p.locator('.hr-empty').waitFor()
    assert.equal(await rows.count(), 0)
    await soul(4).click()
    await checkTier('1004', 3, 4)
    await soul(6).click()
    const welt = await checkTier('1004', 0, 2)
    const measured = appendFindings(
      require('../public/season/' + welt.stage + '.json'),
      getDiscoveries(),
    ).rows[0].find((r) => r.id === welt.id)
    assert.equal(welt.score, measured.score)
    const low = buildParty({ ...lineupById.get(welt.id), roles: measured.roles }, welt.stage, '低')
    await loadFirst(low, '1004')
    assert.deepEqual(errors, [])
    console.log(
      width,
      '首屏完整显示',
      visible,
      '队。按档选队、五星向下匹配、四玩法、预览载入星魂及队友装配验证通过',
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
