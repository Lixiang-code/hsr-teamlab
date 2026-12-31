const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const scores = require('../public/team-scores.json')
require('tsx/cjs/api').register()
const { roleRankings } = require('../src/engine/roleRankings.ts')
const { rankedEntries } = require('../src/engine/boardVariants.ts')
const { buildLeaderboard, visiblePeers, compareTeams } = require('../src/engine/leaderboard.ts')
const { lineupById } = require('../src/engine/lineups.ts')
const { character } = require('../src/engine/model.ts')
const { gradeStars, buildGrade } = require('../src/engine/gradeStars.ts')
const { isPaidCone } = require('../src/engine/teamBudget.ts')
const rows = rankedEntries(scores, 1, 'output', -1)
const board = buildLeaderboard(
  { ...scores, rows },
  { tier: 1, mode: -1, style: 'all', kind: 'output' },
  rows.map((r) => lineupById.get(r.id)),
)
const grouped = visiblePeers(board.teams, compareTeams).groups
const withMembers = (...ids) =>
  board.ordered.filter(({ line }) => ids.every((id) => line.team.includes(id)))

// 预期结果直接按角色编号取交集，不复用页面的分词和匹配逻辑。
async function checkPositions(rows, teams, absolute = false, page = 1) {
  const actual = await rows.evaluateAll((nodes) =>
    nodes.map((row) => [row.dataset.lineup, row.querySelector('.rk-position').innerText]),
  )
  let rank = 0
  const expected = teams.map(({ line, score }, i) => {
    if (!i || score !== teams[i - 1].score) rank = i + 1
    return [line.id, String(absolute ? board.absoluteRanks.get(line.id) : rank)]
  })
  assert.deepEqual(actual, page ? expected.slice((page - 1) * 10, page * 10) : expected)
}

async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 900 },
    locale: 'zh-CN',
    colorScheme: 'light',
  })
  p.setDefaultTimeout(12000)
  const errors = [],
    runs = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.url().includes('/api/analyze')) runs.push('api')
  })
  p.on('worker', (w) => runs.push(w.url()))
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const groups = p.locator('.rk-list > .rk-group')
  const group = groups.first()
  const rows = p.locator('.rk-list > .rk-group > .rk-line')
  const absolute = p.getByRole('checkbox', { name: '绝对排名' })
  const query = p.getByLabel('搜索阵容或队员')
  const style = p.getByLabel('队伍类型')
  const leads = board.teams.map((g) => g.lead)
  async function checkHits(teams, page = 1) {
    const slice = teams.slice((page - 1) * 10, page * 10)
    assert.equal(await groups.count(), slice.length)
    assert.equal(await groups.locator('.rk-expand,.rk-derived').count(), 0)
    assert.equal(await p.locator('.rk-summary b').innerText(), String(teams.length))
    await checkPositions(rows, teams, await absolute.isChecked(), page)
    assert.deepEqual(
      await rows.locator('.rk-names b').allTextContents(),
      slice.map(({ line }) => line.name),
    )
    assert.deepEqual(
      await rows.locator('.rk-names small').allTextContents(),
      slice.map(({ line }) => line.team.map((id) => character(id).name).join(' / ')),
    )
  }
  async function layout(name) {
    const overflow = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.rk-line,.rk-list,.rk-filters,.rk-summary,.rk-title,.rk-absolute,.rk-position,.rk-pages,.rk-derived,dialog[open],.rs-triplet,.hero-title,.client-inner,.team-rating',
        ),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    )
    assert.deepEqual(overflow, [], name + ' ' + width + ' ' + JSON.stringify(overflow))
    if (process.env.SCREENSHOTS) {
      await p.waitForTimeout(200)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/' + name + width + '.png' })
    }
  }
  try {
    // 动态换榜另由 live-board-web 覆盖，固定本次跨页操作的成绩快照。
    await p.route('**/api/boards', (route) => route.fulfill({ json: { active: false } }))
    await p.goto(url + '/')
    await button('队伍榜').click()
    const env = p.getByRole('group', { name: '排行环境' })
    await env.locator('[data-mode=all]').click()
    await group.waitFor()
    await layout('team')
    const tabs = p.getByRole('group', { name: '排行依据' }).getByRole('button')
    assert.deepEqual(await tabs.allTextContents(), ['输出分', '速通'])
    await button('说明 · 排行榜怎么算').click()
    await p.locator('.rk-targets > summary').click()
    await p.locator('.rk-targets[open] > p').first().waitFor()
    const info = await p.locator('.rk-targets').innerText()
    assert.match(info, /混沌回忆.*总生命/)
    assert.match(info, /游戏换期/)
    assert.equal(await p.locator('.rk-targets .cal-check').count(), 4)
    await p.locator('.rk-targets .cal-check summary').first().click()
    await p.locator('.cal-check table').first().waitFor()
    assert.match(await p.locator('.rk-targets .cal-check').first().innerText(), /实关模拟/)
    await layout('targets')
    await p.keyboard.press('Escape')
    assert.ok((await p.locator('.rk-summary').innerText()).includes(String(board.ordered.length)))
    assert.equal(await p.locator('.rk-derived').count(), 0)
    assert.equal(await absolute.isChecked(), false)
    await checkPositions(rows, leads)
    const toggle = group.locator('.rk-expand')
    await toggle.click()
    const n = Number((await toggle.innerText()).match(/\d+/)[0])
    assert.ok(n > 0)
    assert.equal(await group.locator('.rk-derived .rk-line').count(), n)
    await layout('derived')
    await absolute.check()
    await p.waitForURL((u) => u.searchParams.get('absolute') === '1')
    await checkPositions(rows, leads, true)
    await checkPositions(group.locator('.rk-derived .rk-line'), grouped[0].variants, true, 0)
    await layout('derived-absolute')
    await absolute.uncheck()
    await p.waitForURL((u) => !u.searchParams.has('absolute'))
    await group.locator('.rk-derived .rk-identity').first().click()
    await p.locator('dialog .race-table').waitFor()
    assert.equal(await p.locator('.rs-triplet b').count(), 4)
    assert.deepEqual(await p.locator('dialog .race-tabs button').allTextContents(), [
      '输出分',
      '速通靶',
    ])
    await layout('details')
    await p.keyboard.press('Escape')
    await button('下一页').click()
    await checkPositions(rows, leads, false, 2)
    await absolute.check()
    await checkPositions(rows, leads, true, 2)
    await absolute.uncheck()
    // 九套白厄预设全部共享刻律德菈。按成员命中后要解开派生，逐行显示完整队员。
    const phainon = withMembers('1408')
    assert.ok(phainon.length > 1 && phainon.some((t) => !leads.includes(t)))
    await query.fill('白厄')
    await checkHits(phainon)
    await layout('phainon')
    await query.fill('白厄 刻律德菈')
    await checkHits(withMembers('1408', '1412'))
    const sunday = withMembers('1408', '1313')
    assert.ok(sunday.some(({ line }) => !line.name.includes('星期日')))
    await query.fill('白厄，星期日')
    await checkHits(sunday)
    await query.fill('Phainon / 盾丹')
    await checkHits(withMembers('1408', '1414'))
    await query.fill('军功 星期日')
    await checkHits(withMembers('1313').filter(({ line }) => line.name.includes('军功')))
    await query.fill('白厄')
    await style.selectOption('rush')
    const rush = phainon.filter(({ line }) => line.style === 'rush')
    assert.ok(rush.length && rush.length < phainon.length)
    await checkHits(rush)
    await absolute.check()
    await checkHits(rush)
    await p.waitForURL((u) => u.searchParams.get('absolute') === '1')
    await p.reload()
    await group.waitFor()
    assert.equal(await absolute.isChecked(), true)
    assert.equal(await query.inputValue(), '白厄')
    assert.equal(await style.inputValue(), 'rush')
    await checkHits(rush)
    await layout('phainon-absolute')
    await style.selectOption('all')
    await checkHits(phainon)
    // 搜索后的次页在切换两种名次时应留在原页，且相对名次从第一页延续。
    const cyrene = withMembers('1415')
    assert.ok(cyrene.length > 10)
    await query.fill('1415')
    await checkHits(cyrene)
    await button('下一页').click()
    await checkHits(cyrene, 2)
    await layout('search-next')
    await absolute.uncheck()
    await checkHits(cyrene, 2)
    await query.fill('')
    await checkPositions(rows, leads)
    await button('角色榜').click()
    const first = rows.filter({ has: p.locator('.rk-position[data-pos="1"]') })
    await first.locator('.rk-person').first().waitFor()
    const names = await first.locator('.rk-person b').allTextContents()
    const personal = roleRankings(board.ordered, {
      tier: 1,
      mode: -1,
      kind: 'output',
      role: 'damage',
    }).rows
    const top = personal.filter((r) => r.rank === 1).map((r) => character(r.hero.id))
    assert.deepEqual(
      names,
      top.map((c) => c.name),
    )
    const shown = await rows
      .locator('.rk-individual')
      .evaluateAll((xs) => xs.map((x) => Number(x.dataset.amount)))
    assert.deepEqual(
      shown,
      personal.slice(0, 10).map((r) => r.hero.proof.amount),
    )
    assert.ok(shown.every((x, i) => !i || shown[i - 1] >= x))
    const versions = names.map((name) => Number(top.find((hero) => hero.name === name).release))
    assert.ok(versions.every(Number.isFinite))
    assert.deepEqual(
      versions,
      [...versions].sort((a, b) => b - a),
    )
    await layout('hero-ties')
    await button('队伍榜').click()
    for (const [label, index] of [
      ['低配', 0],
      ['顶配', 2],
      ['高配', 1],
      ['中配', 3],
    ]) {
      await button(label).click()
      await env.locator('[data-mode=king]').click()
      const max = Math.max(...scores.rows.map((row) => row.tiers[index].modes[3].front))
      const shown = (await group.locator('.rk-value > span').innerText()).replace(/^300 行动值\s*/, '')
      assert.equal(shown, Math.round(max).toLocaleString('en-US'))
    }
    await p.getByLabel('数值显示').selectOption('han')
    assert.match(await group.locator('.rk-value > span').innerText(), /[万亿]/)
    await p.getByLabel('队伍类型').selectOption('rush')
    assert.equal(await group.locator('.race-tag').innerText(), '三拐一')
    await button('速通').click()
    assert.match(await group.locator('.rk-time').innerText(), /行动值|推进|待补测/)
    assert.equal(await env.locator('[aria-pressed=true]').getAttribute('data-mode'), 'king')
    await env.locator('[data-mode=pf]').click()
    await layout('sprint')
    await button('输出分').click()
    await p.getByLabel('队伍类型').selectOption('all')
    await p.getByLabel('搜索阵容或队员').fill('查无此队')
    await button('清除筛选').click()
    await button('角色榜').click()
    assert.equal(await button('高配').getAttribute('aria-pressed'), 'true')
    await button('中配').click()
    await env.locator('[data-mode=pf]').click()
    await button('夜间模式').click()
    assert.equal(await p.getByLabel('角色排序').count(), 0)
    await layout('heroes')
    assert.deepEqual(await tabs.allTextContents(), ['输出分', '速通'])
    await p.getByLabel('命途或属性').selectOption('欢愉')
    await p.getByLabel('搜索榜单角色').fill('银狼999')
    await p.waitForURL((u) => u.searchParams.get('q') === '银狼999')
    await p.reload()
    await group.waitFor()
    assert.equal(await button('输出榜').getAttribute('aria-pressed'), 'true')
    assert.equal(await p.getByLabel('命途或属性').inputValue(), '欢愉')
    assert.equal(await button('中配').getAttribute('aria-pressed'), 'true')
    assert.equal(await p.locator('.rk-person').count(), 1)
    await group.locator('.rk-person').click()
    await p.locator('.rk-combos .rk-expand').first().click()
    await layout('combos')
    await env.locator('[data-mode=as]').click()
    await group.locator('.rk-person').click()
    await group.locator('.rk-load').first().click()
    await p.locator('.four-cards').waitFor()
    const config = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
    assert.equal(config.encounter.challenge, 'rating-as')
    for (const m of config.team) {
      assert.equal(buildGrade(m), '中')
      const raised = (m.eidolon ?? 0) > gradeStars(m.id, '中') || isPaidCone(m.cone)
      assert.equal(m.relicFit.grade, raised ? '高' : '中')
    }
    assert.ok(config.team.some((m) => m.id === '1506'))
    await layout('party')
    await p.goBack()
    await group.waitFor()
    assert.equal(await env.locator('[aria-pressed=true]').getAttribute('data-mode'), 'as')
    await button('队伍榜').click()
    await group.locator('.rk-expand').first().click()
    const row = group.locator('.rk-derived .rk-line').first()
    const expected = await row.locator('.rk-names b').innerText()
    await row.locator('.rk-load').click()
    await p.locator('.four-cards').waitFor()
    assert.equal(await p.locator('.party-heading h1').innerText(), expected)
    assert.deepEqual(errors, [])
    assert.deepEqual(runs, [])
    console.log(width, '四档双榜、队员搜索、绝对名次、并列顺序、分页、展开与载入通过，无自动推演')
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
    for (const width of (process.env.W || '1360,768,390,320').split(',').map(Number))
      await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
