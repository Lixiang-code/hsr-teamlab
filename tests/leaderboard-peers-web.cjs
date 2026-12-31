// 用已发布的真实分金成绩验证双排。只读取一代快照，不发起战斗或筛选计算。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
require('tsx/cjs/api').register()
const { lineupById } = require('../src/engine/lineups.ts')
const { installIndexes } = require('../src/engine/benchWinners.ts')
const { teamOutfits } = require('../src/engine/benchKits.ts')
const { benchModes, benchGrades, buildParty, outputMark } = require('../src/engine/teamBench.ts')
const { memberCode } = require('../src/ui/investment.ts')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
function sample(scores) {
  for (const tier of [1, 3, 0])
    for (const [mode, stage] of benchModes.entries()) {
      const score = (t) => outputMark(t.modes[mode].front, scores.anchors[mode])
      const marks = scores.rows.flatMap((row) => {
        const t = row.tiers[tier]
        const v = t.variants
        if (!v) return [score(t)]
        const base = score(v.base.mark),
          gold = score(v.gold.mark)
        return gold > base ? [gold, base] : [base]
      })
      for (const row of scores.rows) {
        const v = row.tiers[tier].variants
        if (!v || score(v.gold.mark) <= score(v.base.mark)) continue
        const line = lineupById.get(row.id)
        const grade = benchGrades[tier]
        const kits = teamOutfits(line, grade)
        const side = (n) => {
          const team = buildParty({ ...line, roles: kits[v[n].picks[mode]] }, stage, grade).team
          return { team, rank: 1 + marks.filter((m) => m > score(v[n].mark)).length }
        }
        const base = side('base'),
          gold = side('gold')
        const slot = gold.team.findIndex((m, j) => m.eidolon !== base.team[j].eidolon)
        if (slot >= 0) return { tier, mode, stage, base, gold, line, slot }
      }
    }
  throw Error('尚无星魂分配不同且优于原配的正式双排样本')
}
const config = (m) => [
  m.id,
  m.eidolon ?? 0,
  m.cone,
  m.rank,
  m.relicRole ?? 'main',
  m.relicFit.grade,
  m.relicFit.mains,
]
async function run(b, width) {
  const p = await b.newPage({ locale: 'zh-CN', viewport: { width, height: 915 } })
  p.setDefaultTimeout(10000)
  try {
    const raw = {}
    const get = async (path) => {
      const r = await p.request.get(root + path)
      assert.ok(r.ok(), path + ' ' + r.status())
      // 用原始字节回送，避免重新序列化丢失末尾换行、触发摘要校验回退。
      raw[path] = await r.body()
      return r.json()
    }
    const manifest = await get('/api/boards')
    assert.ok(manifest.active, '需要动态榜单')
    const prefix = '/api/boards/' + manifest.revision + '/'
    const files = {}
    for (const key of ['team-scores', 'benchPicks', 'seasonPicks'])
      files[key] = await get(prefix + key + '.json')
    installIndexes(files.benchPicks, files.seasonPicks)
    await p.route('**/api/boards', (r) => r.fulfill({ json: manifest }))
    await p.route('**' + prefix + '*.json', (r) => {
      const key = new URL(r.request().url()).pathname.slice(prefix.length, -5)
      return files[key]
        ? r.fulfill({ body: raw[prefix + key + '.json'], contentType: 'application/json' })
        : r.continue()
    })
    const errors = []
    p.on('worker', (w) => errors.push(w.url()))
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (r.method() !== 'GET') errors.push(r.url())
    })
    const picked = sample(files['team-scores'])
    const { line, tier, mode, slot, stage } = picked
    const row = (side) => p.locator('.rk-results .rk-line[data-variant="' + side + '"]')
    const open = async (side) => {
      const q = new URLSearchParams({ view: 'rank', tier, mode })
      line.team.forEach((id, i) =>
        q.append('member', side && i === slot ? id + '-' + (picked[side].team[i].eidolon ?? 0) : id),
      )
      await p.goto(root + '/?' + q)
      await row(side || 'gold')
        .first()
        .waitFor()
      assert.equal(await p.locator('.rk-results [data-lineup]').count(), side ? 1 : 2)
    }
    const absolute = p.getByRole('checkbox', { name: '绝对排名' })
    // 同队原配的相对名次不能挤占后续代表队。展开原配也不应该打开整组派生队伍。
    await p.goto(root + '/?view=rank&tier=' + tier + '&mode=' + mode)
    const leadRows = p.locator('.rk-list > .rk-group > .rk-line:first-child')
    const toggle = p.locator('.rk-original').first()
    await toggle.waitFor()
    const group = p
      .locator('.rk-list > .rk-group')
      .filter({ has: p.locator('.rk-original') })
      .first()
    const peer = group.locator('.rk-peer')
    const positions = () => leadRows.locator('.rk-position').allTextContents()
    const ranks = await positions()
    assert.ok(ranks.every((rank, i) => +rank === i + 1 || (i && ranks[i - 1] === rank)))
    assert.equal(await p.locator('.rk-peer').count(), 0)
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    await toggle.click()
    assert.equal(await toggle.innerText(), '收起原配')
    assert.equal(await peer.getAttribute('data-variant'), 'base')
    assert.equal(await peer.locator('.rk-position').innerText(), '')
    assert.equal(await group.locator('.rk-derived').count(), 0)
    assert.deepEqual(await positions(), ranks)
    const overflow = await p
      .locator('.rk-line,.rk-options,.rk-original')
      .evaluateAll((nodes) =>
        nodes.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.className),
      )
    assert.deepEqual(overflow, [])
    await absolute.check()
    assert.ok(Number(await peer.locator('.rk-position').innerText()) > 0)
    await toggle.click()
    assert.equal(await peer.count(), 0)
    await absolute.uncheck()
    assert.deepEqual(await positions(), ranks)
    await open()
    for (const side of ['gold', 'base']) {
      assert.equal(
        await row(side).locator('.rk-allocation').innerText(),
        side === 'gold' ? '金数分配变体' : '原分配',
      )
      assert.equal(await row(side).locator('.rk-position').innerText(), side === 'gold' ? '1' : '2')
      assert.deepEqual(
        await row(side).locator('.tb-member').allTextContents(),
        picked[side].team.map(memberCode),
      )
    }
    await absolute.check()
    for (const side of ['gold', 'base']) {
      assert.equal(Number(await row(side).locator('.rk-position').innerText()), picked[side].rank)
      await row(side).locator('.rk-identity').click()
      await p.getByRole('button', { name: '查看配装', exact: true }).click()
      const preview = p.locator('.rank-gear-view')
      await preview.waitFor()
      const labels = await preview.locator('.party-tabs button small').allTextContents()
      assert.deepEqual(
        labels.map((s) => s.split(' · ')[0]),
        picked[side].team.map(memberCode),
      )
      await p.keyboard.press('Escape')
      await preview.waitFor({ state: 'detached' })
      await p.keyboard.press('Escape')
    }
    for (const side of ['gold', 'base']) {
      await open(side)
      assert.equal(await row(side).locator('.rk-position').innerText(), '1')
      await row(side).locator('.rk-load').click()
      await p.locator('.four-cards').waitFor()
      const loaded = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
      assert.equal(loaded.encounter.challenge, stage)
      assert.deepEqual(loaded.team.map(config), picked[side].team.map(config))
    }
    assert.deepEqual(errors, [])
    console.log(
      width,
      line.name,
      benchGrades[tier],
      stage,
      '原配折叠、相对与绝对名次、星魂筛选、预览与载入通过',
    )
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
    for (const width of (process.env.W || '1360,390').split(',').map(Number)) await run(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
