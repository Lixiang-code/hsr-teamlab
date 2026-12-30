const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const { manualRuns } = require('./web.cjs')
const scores = require('../public/team-scores.json')
require('tsx/cjs/api').register()
const { teamOutfits } = require('../src/engine/benchKits.ts')
const { lineups } = require('../src/engine/lineups.ts')
const { buildParty } = require('../src/engine/teamBench.ts')
const { fitStages } = require('../src/engine/benchWinners.ts')
const snapshot = require('../src/engine/benchPicks.json')
const example = require('../examples/rush-luna-lower.json')
const base = (process.env.TEST_URL || 'http://127.0.0.1:8942').replace(/\/$/, '')
async function check(b, width) {
  const p = await b.newPage({
    viewport: { width, height: width < 500 ? 844 : 980 },
    colorScheme: width < 500 ? 'dark' : 'light',
    locale: 'zh-CN',
  })
  p.setDefaultTimeout(40000)
  const { open, quiet, launch, replay } = manualRuns(p)
  const errors = []
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url() + r.status())
  })
  p.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const snap = async (k) => {
    await p.waitForTimeout(150)
    const bad = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,dialog[open],.race-tabs,.race-panel,.race-table,.recommend-list,.recommend-row,.race-strip,.race-info,.team-rating,.race-launch',
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
    )
    assert.deepEqual(bad, [], k)
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: path.join(process.env.SCREENSHOTS, k + width + '.png') })
  }
  try {
    await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
    await open(base + '/?hero=1213&style=rush', '.recommend-row >> nth=0')
    assert.equal(await p.getByLabel('队伍类型').inputValue(), 'rush')
    await btn('速通优先').click()
    await p.getByLabel('推荐队伍排序').selectOption('1')
    assert.ok(await p.locator('.recommend-family').count())
    const leaders = await p.locator('.race-tag').allTextContents()
    assert.ok(leaders.every((v) => v === '三拐一'))
    await snap('luna')
    const row = p.locator('.recommend-row').first()
    await row.locator('.show-mark').click()
    await row.locator('.race-compare').click()
    await row.locator('.race-table').scrollIntoViewIfNeeded()
    await snap('duel')
    assert.equal(await row.getByRole('button', { name: '混沌实关' }).count(), 0)
    await row.locator('.race-launch').scrollIntoViewIfNeeded()
    assert.equal(await row.locator('.race-table .race-dual').count(), 4)
    assert.match(await row.locator('.race-head').innerText(), /最快行动值/)
    await snap('sprint-compare')
    assert.equal(
      await p
        .locator('dialog[open]')
        .first()
        .evaluate((el) => el.scrollTop),
      0,
    )

    await row.getByLabel('复核环境').selectOption('1')
    await row.getByRole('button', { name: '只换第四位复核' }).click()
    await p.locator('.battle-start').waitFor()
    await quiet('三拐一筛选切换与带入对照')
    await snap('fight')
    const response = await launch('.ch-original')
    const q = response.request().postDataJSON()
    assert.equal(q.config.encounter.challenge, 'sprint-pf')
    assert.equal(q.baseline.encounter.challenge, 'sprint-pf')
    assert.deepEqual(response.budget, { seconds: 2 })
    assert.notEqual(q.config.team[3].id, q.baseline.team[3].id)
    assert.deepEqual(q.config.team.slice(0, 3), q.baseline.team.slice(0, 3))
    const report = await response.json()
    assert.ok(report.report.mean > 0 && report.reference.mean > 0)
    assert.ok(report.report.n >= 2)
    assert.equal(report.report.n, report.reference.n)
    assert.equal(report.report.first, undefined)
    assert.equal(report.reference.first, undefined)
    await p.locator('.player-report').waitFor()
    await open(base + '/?hero=1308', '.recommend-row >> nth=0')
    await btn('速通优先').click()
    await p.getByLabel('队伍类型').selectOption('duo')
    await p.getByLabel('推荐队伍排序').selectOption('1')
    await p.locator('.choose-line').first().click()
    await btn('挑战').click()
    assert.equal(await p.getByLabel('通用假想敌', { exact: true }).inputValue(), 'sprint-pf')
    await p.locator('.race-info').waitFor()
    await snap('sprint')
    await open(base + '/?view=challenge&lineup=fire-race&tier=0&target=sprint-as', '.battle-start')
    await p.locator('.tactic-bar .link').click()
    assert.equal(await p.locator('.tactic-bar .rest').count(), 4)
    const gray = await p
      .locator('.tactic-bar .hsr-face')
      .evaluateAll((list) =>
        list.some((x) => getComputedStyle(x.parentElement).filter.includes('grayscale')),
      )
    assert.equal(gray, false)
    await snap('faces')
    await quiet('换环境、切换秘技')
    await p.locator('.ch-advanced summary').first().click()
    const r = await launch('.ch-original')
    const v = await r.json()
    await btn('行动回放').click()
    await quiet('打开回放页不触发计算')
    const trace = await replay(v.report)
    assert.ok(
      trace.events.some((e) => /夜间喧嚣不止|基础雷击/.test(e.action)),
      '首领未正常释放招式',
    )
    assert.ok(!trace.events.some((e) => /言灵|支配/.test(e.action)))
    await open(base + '/?view=team&lineup=luna-spark', '.squad-member >> nth=0')
    assert.equal(await p.locator('.squad-member .hsr-face img[src*="character/1217.png"]').count(), 1)
    await snap('team')
    await quiet('浏览队伍')
    await open(
      base + '/?view=challenge&lineup=rush-luna-fox&tier=1&target=hall-1037-lower&compare=sustain',
      '.battle-start',
    )
    await quiet('换位对照直达链接')
    const battle = await launch('.ch-original')
    const params = battle.request().postDataJSON()
    // 分享链接使用当前关卡胜出配装。示例保留当时的装备，其余战斗设置和换位规则仍应逐项一致。
    const line = lineups.find((l) => l.id === 'rush-luna-fox')
    const stage = 'hall-1037-lower'
    assert.equal(snapshot.stamp, scores.stamp)
    const best = snapshot.picks[line.id][1][fitStages.indexOf(stage)]
    const roles = teamOutfits(line, '高')[best]
    assert.ok(roles)
    const team = JSON.parse(JSON.stringify(buildParty({ ...line, roles }, stage, '高').team))
    assert.deepEqual(params.config, { ...example.config, team })
    const replacement = [...team.slice(0, 3), example.baseline.team[3]]
    assert.deepEqual(params.baseline, { ...example.baseline, team: replacement })
    assert.deepEqual(errors, [])
    console.log(width, '三拐一、多核、实关只换第四位、速通靶出招和圆图通过')
  } finally {
    await p.close()
  }
}
;(async () => {
  assert.deepEqual(
    scores.rows.map((x) => x.id).sort(),
    [...require('../src/engine/seasonPicks.json').ids].sort(),
  )
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const width of (process.env.W || '1360,390').split(',').map(Number)) await check(b, width)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
