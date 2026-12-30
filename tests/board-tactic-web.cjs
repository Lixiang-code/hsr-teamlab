// 测试只替换浏览器读取的节点快照。第 2 场用同一引擎直接算一次，核对客户端实际重放。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { join } = require('node:path')
require('tsx/cjs/api').register()
const { lineupById, lineups } = require('../src/engine/lineups.ts')
const { resolve } = require('../src/engine/model.ts')
const { prepareParty } = require('../src/engine/teamBench.ts')
const { optimize, run } = require('../src/engine/rotation.ts')

const root = process.env.TEST_URL || 'http://127.0.0.1:8897'
const stage = 'as-3023-4-3'
const tier = 1
const line = lineupById.get('wolf-aha')
const choice = '3111089'
const sample = 1
const tactic = {
  v: 1,
  stage,
  choice,
  team: line.team,
  aim: 'center',
  window: 'channel',
  at: 2,
  hold: [
    { slot: 1, cast: 2 },
    { slot: 3, cast: 2 },
  ],
}
const cfg = { ...prepareParty(line, '高')(stage, choice), tactic }
const units = cfg.team.map(resolve)
const trace = run(cfg, units, optimize(cfg, units), sample)
const { stageScore: score, clearAV: bestAV } = trace.combat
const snapshot = structuredClone(require('../public/season/' + stage + '.json'))
const row = {
  id: line.id,
  roles: line.roles ?? {},
  choice,
  candidates: 1,
  samples: cfg.samples,
  sample,
  score,
  bestTurn: null,
  bestAV,
  damage300: trace.damage300,
  clear: Number(bestAV != null),
  zero: 0,
  flawless: 0,
  tactic,
  beforeTactic: { sample: 0, score: 123, bestTurn: null, bestAV: null, damage300: 10 },
}
snapshot.rows[tier] = [row]

// 混沌上下半另有旧的常规配装编号，新版必须整套读取本期配装和操作。
async function linked(p) {
  const { highBudgetRule } = require('../src/engine/liveBoard.ts')
  const {
    validateOrderPlans,
    installIndexes,
    kitIndex,
    rankedParty,
  } = require('../src/engine/benchWinners.ts')
  const bench = structuredClone(require('../src/engine/benchPicks.json'))
  const monthly = structuredClone(require('../src/engine/seasonPicks.json'))
  const team = require('../public/team-scores.json')
  const hall = 'hall-1037-upper'
  const key = line.id + '/' + tier
  const index = monthly.ids.indexOf(line.id)
  const plan = { ...tactic, stage: hall, window: 'wave', choice: undefined }
  monthly.targets[stage][tier][index] = [0, choice]
  monthly.targets[hall][tier][index] = [0, null]
  monthly.tactics = { [stage]: { [key]: tactic }, [hall]: { [key]: plan } }
  validateOrderPlans(lineups, monthly)
  assert.throws(() =>
    validateOrderPlans(lineups, { ...monthly, tactics: { [hall]: { [key]: tactic } } }),
  )
  const other = structuredClone(bench)
  other.picks[line.id][tier][8] = 1
  installIndexes(other, monthly)
  assert.equal(kitIndex(line.id, tier, hall), 0)
  assert.deepEqual(rankedParty(line, tier, hall).tactic, plan)
  const revision = 'tactic-browser'
  const files = { 'seasonPicks.json': monthly, 'benchPicks.json': bench, 'team-scores.json': team }
  await p.route('**/api/boards', (r) =>
    r.fulfill({
      json: {
        active: true,
        revision,
        stamp: team.stamp,
        version: team.version,
        budgetRule: highBudgetRule,
        publishedAt: Date.now(),
        state: 'done',
        kind: 'incremental',
        completed: 1,
        total: 1,
        expected: 1,
        covered: 1,
        round: 0,
        kit: 0,
        errors: 0,
        tacticDone: 2,
        tacticTotal: 2,
        tacticWins: 2,
      },
    }),
  )
  await p.route('**/api/boards/' + revision + '/**', (r) =>
    r.fulfill({ json: files[new URL(r.request().url()).pathname.split('/').at(-1)] }),
  )
  const url = root + '/?view=challenge&lineup=' + line.id + '&tier=' + tier + '&target='
  await p.goto(url + hall)
  const guide = p.locator('.battle-card .board-tactic-guide')
  assert.match(await guide.innerText(), /波/)
  await p.goto(url + stage + '&choice=3111093')
  await p.locator('.battle-area').waitFor()
  assert.equal(await guide.count(), 0, '指定其他增益时不能套用原操作')
}
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 960 },
    locale: 'zh-CN',
    colorScheme: width > 500 ? 'dark' : 'light',
  })
  p.setDefaultTimeout(14000)
  const problems = []
  let starts = 0
  p.on('pageerror', (e) => problems.push(e.message))
  p.on('worker', () => starts++)
  await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  await p.route('**/season/' + stage + '.json*', (r) => r.fulfill({ json: snapshot }))
  const checkSize = async (name) => {
    const overflow = await p
      .locator('html,dialog[open],.sb-row,.board-tactic-guide,.battle-card')
      .evaluateAll((items) =>
        items.filter((x) => x.scrollWidth > x.clientWidth + 2).map((x) => x.className),
      )
    assert.deepEqual(overflow, [], name + ' 水平溢出')
    if (process.env.SCREENSHOTS) {
      await p.screenshot({
        path: join(process.env.SCREENSHOTS, 'board-tactic-' + name + '-' + width + '.png'),
      })
    }
  }
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const current = () => p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1') || 'null'))
  try {
    await p.goto(root + '/?view=season&stage=' + stage + '&q=1506&tier=' + tier)
    const tag = p.locator('.sb-team .board-tactic').first()
    await tag.waitFor()
    const saved = await current()
    await checkSize('row')
    await tag.click()
    const detail = p.locator('.sb-record .board-tactic-guide')
    assert.match(await detail.innerText(), /连麦/)
    assert.match(await detail.innerText(), /原方案最佳.*第 1 场.*123/)
    await checkSize('detail')
    assert.equal(starts, 0)
    await btn('回放最佳场').click()
    const replay = p.locator('dialog.tactic-replay-modal')
    await replay.locator('.timeline').waitFor()
    assert.match(await replay.innerText(), /样本 2/)
    assert.deepEqual(await current(), saved, '查看最佳场不得替换本地配置')
    await replay.locator('.sb-replay-tactics summary').click()
    assert.match(await replay.locator('.board-tactic-guide').innerText(), /连麦/)
    await replay.locator('.sb-replay-tactics summary').click()
    await checkSize('replay')
    await replay.getByRole('button', { name: '关闭', exact: true }).click()
    await btn('查看配装').click()
    await p.locator('.rank-gear .board-tactic-guide').waitFor()
    await btn('使用这套配装').click()
    if (await btn('直接替换').count()) await btn('直接替换').click()
    await p.locator('.battle-card .board-tactic-guide').waitFor()
    assert.deepEqual((await current()).tactic, tactic)
    await checkSize('challenge')
    await btn('移除操作').click()
    assert.equal((await current()).tactic, undefined)
    await p.goBack()
    await tag.click()
    await btn('带入本关挑战').click()
    if (await btn('直接替换').count()) await btn('直接替换').click()
    await p.locator('.battle-card .board-tactic-guide').waitFor()
    assert.deepEqual((await current()).tactic, tactic)
    await p.locator('.ch-stage .season-tabs').getByRole('button', { name: '混沌回忆' }).click()
    await p.locator('.battle-card .board-tactic-guide').waitFor({ state: 'hidden' })
    assert.equal((await current()).tactic, undefined)
    if (width > 500) await linked(p)
    assert.deepEqual(problems, [])
    console.log(width, '攻略操作步骤、按需最佳场回放、预览冻结和换关清理通过')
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
    for (const width of (process.env.W || '1360,390').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
