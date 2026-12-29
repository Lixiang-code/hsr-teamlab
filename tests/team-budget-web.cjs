// 对照同一发布批次的配装，检查列表、只读预览、全队换档和实际载入，浏览过程不执行战斗。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
require('tsx/cjs/api').register()
const { lineupById } = require('../src/engine/lineups.ts')
const { rankedEntries, seasonEntries, originalId } = require('../src/engine/boardVariants.ts')
const { installIndexes, winningLine } = require('../src/engine/benchWinners.ts')
const { benchGrades, buildParty } = require('../src/engine/teamBench.ts')
const { gradeStars, buildGrade } = require('../src/engine/gradeStars.ts')
const { budgetCap, outfitCost, coneGold, isPaidCone } = require('../src/engine/teamBudget.ts')
const { memberCode } = require('../src/ui/investment.ts')
const { character, configSchema } = require('../src/engine/model.ts')
const { teamOutfits } = require('../src/engine/benchKits.ts')
const { relicGradeBase } = require('../src/engine/gearChoices.ts')
const { changeRole } = require('../src/engine/relics.ts')
const { recordChoice, recoverConfig, reviewSwitch } = require('../src/ui/manualChanges.ts')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const shots = process.env.SCREENSHOTS
const grades = ['低配', '高配', '顶配', '中配']
const stage = 'rating-moc'
const target = 'hall-1037-upper'
const tag = (m) => [m.id, m.eidolon ?? 0, coneGold(m.cone, m.rank)]
const config = (m) => [
  m.id,
  m.eidolon ?? 0,
  m.cone,
  m.rank,
  m.relicRole ?? 'main',
  buildGrade(m),
  m.relicFit?.grade,
]
function checkRelics(team, grade, roles) {
  for (const m of team) {
    const promoted = (m.eidolon ?? 0) > gradeStars(m.id, grade)
    const paid = roles?.['!' + m.id]
    let expected = grade
    if (grade === '高' && roles?.['#' + m.id] === '6' && promoted) expected = '极高'
    if ((grade === '低' || grade === '中') && (promoted || (paid && isPaidCone(paid))))
      expected = grade === '低' ? '中' : '高'
    assert.equal(buildGrade(m), grade, '保持原来的整体档位')
    assert.equal(m.relicFit.grade, expected, '遗器按本人分金最多升一档')
  }
}
// 独立覆盖同时升星魂和光锥的分配，即使当前快照没有选中它也要验证手改保护。
async function checkProtection() {
  const line = lineupById.get('wolf-aha')
  const roles = teamOutfits(line, '中').find((o) => o['#1506'] === '2' && o['!1506'])
  assert.ok(roles)
  const party = buildParty({ ...line, roles }, stage, '中')
  const recover = (c) => recoverConfig(configSchema.parse(JSON.parse(JSON.stringify(c))))
  const initial = recover(party)
  checkRelics(initial.team, '中', roles)
  const lead = initial.team[0]
  assert.equal(lead.relicFit.grade, '高')
  const basic = buildParty(line, stage, '低')
  assert.equal(reviewSwitch([initial], [basic]).groups.length, 0)
  const custom = recordChoice(lead, relicGradeBase(lead, '中'), 'relicGrade')
  const before = recover({ ...initial, team: [custom, ...initial.team.slice(1)] })
  const confirm = reviewSwitch([before], [party])
  assert.deepEqual(
    confirm.groups.map((g) => g.changes.map((c) => c.name)),
    [['遗器档位']],
  )
  const [kept] = await confirm.keep(async () => {
    throw Error('预置档位不应启动计算')
  })
  assert.deepEqual(config(kept.team[0]), config(custom))
  assert.deepEqual(config(confirm.replace[0].team[0]), config(lead))
  const alt = lead.relicRole === 'rush' ? 'diviner' : 'rush'
  const earlier = recordChoice(basic.team[0], changeRole(basic.team[0], alt), 'role')
  const switchRole = reviewSwitch([{ ...basic, team: [earlier, ...basic.team.slice(1)] }], [party])
  const [retained] = await switchRole.keep(async () => {
    throw Error('保留预设定位不应启动计算')
  })
  assert.deepEqual(config(retained.team[0]), config({ ...lead, relicRole: alt }))
}
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 1080 },
    locale: 'zh-CN',
    colorScheme: width === 390 ? 'light' : 'dark',
  })
  p.setDefaultTimeout(15000)
  const errors = []
  const documents = new Map()
  p.on('worker', (w) => errors.push('浏览页面启动了计算线程 ' + w.url()))
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.method() !== 'GET' || /\/api\/analyze/.test(r.url())) errors.push(r.url())
  })
  p.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (!r.ok()) return
    const file = path.split('/').at(-1)
    if (/^(benchPicks|seasonPicks|team-scores)\.json$/.test(file) || file === target + '.json')
      documents.set(file, r.json())
  })
  const btn = (name, scope = p) => scope.getByRole('button', { name, exact: true })
  const group = (name) => p.getByRole('group', { name, exact: true })
  const read = () => p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
  async function open(path) {
    documents.clear()
    await p.goto(root + '/?' + path)
    await p.waitForLoadState('networkidle')
    const season =
      (await documents.get('seasonPicks.json')) ?? require('../src/engine/seasonPicks.json')
    const bench = (await documents.get('benchPicks.json')) ?? require('../src/engine/benchPicks.json')
    installIndexes(bench, season)
    if (path.startsWith('view=rank')) {
      const data = (await documents.get('team-scores.json')) ?? require('../public/team-scores.json')
      assert.equal(data.stamp, bench.stamp)
      for (const tier of [0, 1, 3]) rankedEntries(data, tier, 'output', 0)
    }
    return season
  }
  async function layout(k) {
    const bad = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,.rk-list,.rk-line,.sb-row,.tb-strip,.sp-row,.sp-team,.team-faces,.sd-card,.choose-line,.relic-preview,dialog[open]',
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
    )
    assert.deepEqual(bad, [], k + ' @ ' + width + ' ' + JSON.stringify(bad))
    if (shots) await p.screenshot({ path: join(shots, 'budget-' + k + '-' + width + '.png') })
  }
  async function validate(row, tier, stageId = stage, lineId) {
    const id = lineId ?? (await row.getAttribute('data-lineup'))
    const derived = stageId === target && (await row.getAttribute('data-variant'))
    const source = lineupById.get(derived ? originalId(id) : id)
    assert.ok(source, id)
    let line
    if (derived) {
      const snapshot =
        (await documents.get(target + '.json')) ?? require('../public/season/' + target + '.json')
      const ranked = seasonEntries(snapshot.rows[tier], tier, 'moc').find(
        (v) => v.id === id && v.variant === derived,
      )
      assert.ok(ranked, id)
      line = { ...source, roles: ranked.roles }
    } else line = winningLine(source, tier, stageId)
    const expected = buildParty(line, stageId, benchGrades[tier])
    checkRelics(expected.team, benchGrades[tier], line.roles)
    const badges = await row.locator('.tb-member').evaluateAll((items) =>
      items.map((e) => ({
        data: [e.dataset.id, Number(e.dataset.stars), Number(e.dataset.paid ?? 0)],
        relic: e.dataset.relicGrade,
        arrow: !!e.querySelector('.tb-up'),
        visible: e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0,
        text: e.textContent.replaceAll(/\s/g, ''),
      })),
    )
    assert.deepEqual(
      badges.map((b) => b.data),
      expected.team.map(tag),
      id + ' ' + stageId,
    )
    for (const [j, b] of badges.entries()) {
      assert.equal(b.relic, expected.team[j].relicFit.grade)
      assert.equal(b.arrow, b.relic !== benchGrades[tier])
      assert.ok(b.visible, '队员星魂应直接可见')
      assert.equal(b.text, memberCode(expected.team[j]))
    }
    const cap = budgetCap(benchGrades[tier]),
      chip = row.locator('.tb-tag').first()
    if (cap != null) {
      const spent = outfitCost(line.team, benchGrades[tier], line.roles)
      assert.equal(await chip.getAttribute('data-cost'), String(spent))
      assert.equal(await chip.getAttribute('data-cap'), String(cap))
      assert.ok(spent <= cap)
    } else
      assert.equal(
        await chip.getAttribute('data-cost'),
        String(outfitCost(line.team, benchGrades[tier], line.roles)),
      )
    return expected.team
  }
  try {
    await open('view=rank&tier=3&mode=0')
    const main = p.locator('.rk-list > .rk-group > .rk-line')
    await main.first().waitFor()
    const chosen = main.filter({ has: p.locator('.tb-member[data-paid]') })
    const winner = ((await chosen.count()) ? chosen : main).first()
    const id = await winner.getAttribute('data-lineup')
    const team = await validate(winner, 3)
    await layout('mid')
    const expand = main.locator('.rk-expand').first()
    if (await expand.count()) {
      await expand.click()
      await validate(p.locator('.rk-derived .rk-line').first(), 3)
      await expand.click()
    }
    await winner.locator('.rk-identity').click()
    const rec = p.locator('dialog .recommend-row')
    await validate(rec, 3, stage, id)
    await btn('查看配装').click()
    const gear = p.locator('dialog.rank-gear-view')
    await gear.waitFor()
    for (const [i, m] of team.entries()) {
      const tab = gear.locator('.party-tabs button').nth(i)
      assert.equal((await tab.locator('small').textContent()).split(' · ')[0], memberCode(m))
      await tab.click()
      const panel = gear.locator('.gp-preview')
      assert.equal(await panel.getAttribute('data-grade'), '中')
      assert.equal(await panel.getAttribute('data-relic-grade'), m.relicFit.grade)
      assert.equal(await panel.getAttribute('data-eidolon'), String(m.eidolon ?? 0))
      assert.equal(await panel.getAttribute('data-cone'), m.cone)
      assert.equal(await panel.getAttribute('data-rank'), String(m.rank))
    }
    await btn('使用这套配装').click()
    await p.locator('.four-cards').waitFor()
    assert.deepEqual((await read()).team.map(config), team.map(config))
    assert.deepEqual(
      await p
        .locator('.squad-member .tier-label')
        .evaluateAll((ns) => ns.map((e) => e.textContent.split(' · ')[0])),
      team.map((m) => memberCode(m)),
    )
    const line = lineupById.get(originalId(id))
    assert.deepEqual(
      await p.locator('.squad-member').evaluateAll((ns) => ns.map((e) => e.dataset.relicGrade)),
      team.map((m) => m.relicFit.grade),
    )
    for (const [tier, label] of [
      [0, '基础'],
      [1, '高配'],
      [3, '中配'],
    ]) {
      await btn('全队配装').click()
      await group('全队遗器档位')
        .getByRole('button', { name: new RegExp('^' + label) })
        .click()
      await p.locator('dialog .tb-tag').waitFor()
      const kit = winningLine(line, tier, stage)
      const expected = buildParty(kit, stage, benchGrades[tier]).team
      checkRelics(expected, benchGrades[tier], kit.roles)
      const preview = p.locator('dialog .relic-preview')
      const keep = p.getByLabel('本次更换遗器与星魂，保留全队光锥和叠影')
      for (const pinned of [true, false]) {
        await keep.setChecked(pinned)
        assert.deepEqual(
          await preview.evaluateAll((ns) => ns.map((e) => e.dataset.relicGrade)),
          expected.map((m) => m.relicFit.grade),
        )
      }
      await btn('应用全队配装').click()
      assert.equal(await p.locator('.switch-review').count(), 0)
      const actual = (await read()).team
      assert.deepEqual(actual.map(config), expected.map(config))
    }
    // 自动分配必须在恢复存档后仍被识别为自动来源，手动固定的星魂仍需保护。
    await open('view=rank&tier=3&mode=0')
    await main.locator('.rk-load').first().click()
    await p.locator('.four-cards').waitFor()
    assert.equal(await p.locator('.switch-review').count(), 0)
    const before = (await read()).team[0]
    await btn('配装').click()
    const override = (before.eidolon ?? 0) === 3 ? 4 : 3
    await btn('E' + override).click()
    await open('view=rank&tier=3&mode=0')
    await main.locator('.rk-load').first().click()
    await p.locator('.switch-review').waitFor()
    assert.ok((await p.locator('.switch-review').innerText()).includes('星魂'))
    await btn('保留手动修改').click()
    await p.locator('.four-cards').waitFor()
    assert.equal((await read()).team.find((m) => m.id === before.id).eidolon, override)
    await open('view=rank&tier=0&mode=0')
    for (const g of [0, 1, 2]) {
      await btn(grades[g], group('预设档位')).click()
      const sample = await validate(main.first(), g)
      if (g === 2)
        assert.deepEqual(
          sample.map((m) => m.eidolon ?? 0),
          sample.map((m) => gradeStars(m.id, benchGrades[g])),
        )
    }
    await btn('角色榜', p.getByRole('navigation', { name: '主导航' })).click()
    const hero = main.first()
    const ids = await hero.locator('.tb-member').evaluateAll((ns) => ns.map((e) => e.dataset.id))
    const best = [...lineupById.values()].find((l) => l.team.join('/') === ids.join('/'))
    assert.ok(best)
    await validate(hero, 2, stage, best.id)
    await layout('heroes')
    const index = await open('view=season&stage=' + target + '&tier=3')
    const head = p.locator('.sb-group > .sb-row').first()
    await validate(head, 3, target)
    await layout('season')
    await btn('整套推荐', group('攻略视图')).click()
    const plan = p.locator('.sp-row[data-tier="3"] .sp-team').first()
    await validate(plan, 3, target)
    await layout('plans')
    if (index.findings?.items?.length) {
      await btn('本期发现', group('攻略视图')).click()
      const card = p.locator('.sd-card').first()
      const node = await card.getAttribute('data-node')
      const g = Number(await card.getAttribute('data-tier'))
      await validate(card, g, node)
      await layout('discoveries')
    }
    console.log(
      width,
      character(team[0].id).name,
      team.map(tag),
      '星魂、付费锥、上限、预览、换档、手改保护通过',
    )
  } finally {
    await p.close()
    assert.deepEqual(errors, [])
  }
}
;(async () => {
  await checkProtection()
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  })
  try {
    if (shots) mkdirSync(shots, { recursive: true })
    for (const width of (process.env.W || '1360,390,320').split(',').map(Number))
      await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
