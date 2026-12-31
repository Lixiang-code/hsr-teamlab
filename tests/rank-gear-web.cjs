const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const scores = require('../public/team-scores.json')
const season = require('../public/season/as-3023-4-3.json')
const { lineups } = require('../src/engine/lineups.ts')
const { benchGrades, buildParty, benchModes, sprintModes } = require('../src/engine/teamBench.ts')
const { roleRankings } = require('../src/engine/roleRankings.ts')
const { sortBoard } = require('../src/engine/leaderboard.ts')
const { rankedEntries } = require('../src/engine/boardVariants.ts')
const { lineupById } = require('../src/engine/lineups.ts')
const { teamOutfits } = require('../src/engine/benchKits.ts')
const { rankedParty, fitStages } = require('../src/engine/benchWinners.ts')
const { character, defaultConfig, resolve } = require('../src/engine/model.ts')
const { savedKit } = require('../src/engine/relics.ts')
const { gradeLabel } = require('../src/engine/gradeStars.ts')
const { displayRank, coneSuffix } = require('../src/ui/investment.ts')
const { planFor } = require('../src/engine/relicPlans.ts')
const { itemName } = require('../src/engine/gearChoices.ts')
const { subKeys } = require('../src/engine/relicTypes.ts')
const { stat } = require('../src/ui/numbers.ts')

const root = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const shots = process.env.SCREENSHOTS
const labels = ['低配', '高配', '顶配', '中配']
const scored = new Set(scores.rows.map((r) => r.id))
const available = lineups.filter(
  (l) => scored.has(l.id) && season.rows.every((rows) => rows.some((r) => r.id === l.id)),
)
const line = available.find((l) => l.name === '格调 · 升格结界') ?? available[0]
assert.ok(line, '需要一支常规榜和本期四档都有成绩的队伍')
const original = JSON.stringify({ ...defaultConfig(), seed: 49087, threshold: 347511 })
const presets = JSON.stringify([{ name: '保留这套自选', config: JSON.parse(original) }])
const amount = (key, value, relic = false) =>
  (relic && value > 0 && value < 0.05 ? '＜0.1' : stat(value)) +
  (['hp', 'atk', 'def', 'spd'].includes(key) ? '' : '%')

function verifyValues(rows, source, keys, relic) {
  assert.deepEqual(rows.map(([key]) => key).sort(), [...keys].sort())
  for (const [key, text, raw] of rows) {
    const expected = source[key] ?? 0
    assert.ok(Math.abs(raw - expected) < 1e-8, key + ' ' + raw + ' / ' + expected)
    assert.equal(text, amount(key, expected, relic), key)
  }
}

async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: width < 700 ? 880 : 1030 },
    locale: 'zh-CN',
    colorScheme: width < 700 ? 'dark' : 'light',
  })
  p.setDefaultTimeout(20000)
  const errors = []
  p.on('worker', (worker) => errors.push('浏览榜单配装启动了计算线程 ' + worker.url()))
  p.on('request', (r) => {
    if (r.method() === 'POST' || r.url().includes('/api/analyze')) errors.push(r.url())
  })
  p.on('pageerror', (error) => errors.push(error.message))
  // 固定随包索引与对应的静态成绩，关闭更新轮询。保留真实页面、成绩请求与本机存档。
  await p.route('**/api/boards', (route) => route.fulfill({ json: { active: false } }))
  await p.addInitScript(
    ({ original, presets }) => {
      if (!localStorage.getItem('hsr:last:1')) localStorage.setItem('hsr:last:1', original)
      if (!localStorage.getItem('hsr:presets:1')) localStorage.setItem('hsr:presets:1', presets)
    },
    { original, presets },
  )

  const dialog = p.locator('dialog.rank-gear-view[open]')
  const preview = dialog.locator('.rank-gear')
  const tabs = preview.locator('.party-tabs button')
  const panel = preview.locator('.gp-root.gp-preview')
  const environment = preview.getByLabel('查看配装环境', { exact: true })
  const openGear = p.locator('dialog[open]').getByRole('button', { name: '查看配装', exact: true })
  const details = p.locator('dialog[open]:not(.rank-gear-view)')
  const pageUrl = (options) => root + '/?' + new URLSearchParams(options)

  async function quiet() {
    const current = await p.evaluate(() => [
      localStorage.getItem('hsr:last:1'),
      localStorage.getItem('hsr:presets:1'),
    ])
    assert.deepEqual(current, [original, presets], '查看上榜配装不得改写当前队伍或已保存方案')
    assert.deepEqual(errors, [])
  }
  async function layout(name) {
    const overflow = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,dialog[open],.rank-gear,.rank-gear .party-tabs,.gp-preview,.gp-stats,.rb-slot,.rb-values,.rb-piece,.relic-board,.gp-preview [data-gear]',
        ),
      ]
        .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 2)
        .map((node) => [node.className, node.scrollWidth, node.clientWidth]),
    )
    assert.deepEqual(overflow, [], name + ' ' + width + ' ' + JSON.stringify(overflow))
    if (shots) {
      await p.evaluate(() => document.fonts.ready.then(() => true))
      await p.screenshot({ path: join(shots, 'rank-gear-' + name + '-' + width + '.png') })
    }
  }
  async function member(m, grade) {
    const unit = resolve(m)
    const kit = savedKit(m)
    assert.ok(kit, m.id)
    const got = await panel.evaluate((node) => {
      const values = (selector) =>
        [...node.querySelectorAll(selector + ' [data-stat]')].map((row) => {
          const value = row.querySelector('dd')
          return [row.dataset.stat, value.textContent.trim(), Number(value.title)]
        })
      return {
        meta: ['member', 'role', 'grade', 'eidolon', 'cone', 'rank'].map((key) => node.dataset[key]),
        edits: node.querySelectorAll(
          'select, input:not([type=checkbox]), .editable, .gp-choices, .gp-apply, .gp-recs, .gp-pin',
        ).length,
        stars: node.querySelectorAll('.gp-stars .eid-list li.eid-enabled').length,
        role: node.querySelector('.gp-tier .gp-labeled > b').textContent.trim(),
        gear: Object.fromEntries(
          [...node.querySelectorAll('[data-gear]')].map((e) => [e.dataset.gear, e.innerText]),
        ),
        items: [...node.querySelectorAll('[data-gear] [data-item]')].map((e) => e.dataset.item),
        stats: values('.gp-stats'),
        totals: values('.rb-values'),
        mains: [...node.querySelectorAll('.rb-slot')].map((el) => [
          Number(el.dataset.index),
          el.dataset.main,
          el.querySelector('b').textContent.trim(),
        ]),
      }
    })
    const stars = m.eidolon ?? 0
    assert.deepEqual(got.meta, [
      m.id,
      m.relicRole ?? 'main',
      grade,
      String(stars),
      m.cone,
      String(m.rank),
    ])
    assert.equal(got.edits, 0, '配装预览出现了修改入口')
    assert.equal(got.stars, stars)
    assert.equal(got.role, planFor(m.id, m.relicRole, grade).title)
    assert.deepEqual(got.items, [...new Set([m.cone, m.set1, m.set2, m.planar])].filter(Boolean))
    assert.ok(got.gear.cone.includes(itemName(m.cone)))
    assert.match(got.gear.cone, new RegExp('(?:叠影|叠|S)\\s*' + m.rank))
    for (const set of [m.set1, m.set2]) assert.ok(got.gear.cavern.includes(itemName(set)))
    assert.ok(got.gear.planar.includes(itemName(m.planar)))
    const keys = [
      'atk',
      'def',
      'hp',
      'spd',
      'crit',
      'cd',
      'break',
      'err',
      'ehr',
      'heal',
      'res',
      'bonus',
    ]
    if (unit.c.path === '欢愉' || unit.elation) keys.push('elation')
    verifyValues(got.stats, unit, keys, false)
    verifyValues(
      got.totals,
      m,
      [...subKeys, 'bonus', 'err', 'heal', 'spdPct'].filter((k) => m[k]),
      true,
    )
    assert.deepEqual(
      got.mains,
      kit.pieces.map((piece, i) => [i, piece.main, amount(piece.main, piece.value, true)]),
    )
  }
  async function party(team, tier, name) {
    assert.equal(await tabs.count(), 4)
    assert.equal(await preview.locator('.rg-grade').innerText(), labels[tier])
    for (const [i, m] of team.entries()) {
      const tab = tabs.nth(i)
      assert.equal(await tab.locator('b').textContent(), character(m.id).name)
      assert.equal(
        await tab.locator('small').textContent(),
        (m.eidolon ?? 0) +
          '+' +
          displayRank(m.cone, m.rank) +
          (m.exRank ? ' · 奇缘' : '') +
          coneSuffix(m.cone, m.rank) +
          (m.relicFit && m.relicFit.grade !== benchGrades[tier]
            ? ' · 遗器' + gradeLabel(m.relicFit.grade)
            : ''),
      )
      await tab.click()
      await preview.locator('.gp-preview[data-member="' + m.id + '"]').waitFor()
      assert.equal(await tab.getAttribute('aria-pressed'), 'true')
      await member(m, benchGrades[tier])
      if (i === 0) await layout(name)
    }
    await quiet()
  }
  async function inspect(row, trigger, query, verify, memberShortcut) {
    await row.waitFor()
    const state = async () => [
      p.url(),
      await query.inputValue(),
      await row.locator('.rk-position').innerText(),
    ]
    const before = await state()
    await trigger.click()
    const title = await details.locator('.modalTop h2').innerText()
    await openGear.click()
    await panel.waitFor()
    await verify()
    await dialog.getByRole('button', { name: '返回成绩', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    await openGear.waitFor()
    assert.equal(await details.locator('.modalTop h2').innerText(), title)
    if (memberShortcut) {
      const name = character(memberShortcut.id).name
      await details.getByRole('button', { name: '查看' + name + '的配装', exact: true }).click()
      await panel.waitFor()
      await member(memberShortcut, memberShortcut.relicFit.grade)
      await p.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      await openGear.waitFor()
    }
    await p.keyboard.press('Escape')
    await details.waitFor({ state: 'hidden' })
    assert.deepEqual(await state(), before, '返回后榜单、搜索、名次应保持')
    await quiet()
  }
  try {
    const query = p.getByLabel('筛选本期队员')
    await p.goto(pageUrl({ view: 'season', stage: season.id, tier: 2, q: line.name, absolute: 1 }))
    await p.locator('.sb-coverage[data-stamp="' + season.stamp + '"]').waitFor()
    const row = p.locator('.sb-row[data-lineup="' + line.id + '"]')
    let changed = false
    for (const tier of [2, 0, 3, 1]) {
      await p.locator('.sb-bar').getByRole('button', { name: labels[tier], exact: true }).click()
      await p.waitForURL((url) => url.searchParams.get('tier') === String(tier))
      const r = season.rows[tier].find((r) => r.id === line.id)
      changed ||= line.team.some((id) => (line.roles?.[id] ?? 'main') !== (r.roles[id] ?? 'main'))
      const team = buildParty({ ...line, roles: r.roles }, season.id, benchGrades[tier]).team
      await inspect(
        row,
        row.locator('.sb-team'),
        query,
        async () => {
          assert.equal(await environment.count(), 0)
          await party(team, tier, 'season-' + tier)
          if (tier === 1) {
            await panel.locator('.rb-slot[data-index="3"] .rb-peek').click()
            const piece = panel.locator('.rb-piece')
            await piece.waitFor()
            const pieces = savedKit(team[3]).pieces
            const values = await piece
              .locator('dd')
              .evaluateAll((rows) => rows.map((dd) => Number(dd.title)))
            assert.deepEqual(values, subKeys.map((k) => pieces[3].subs[k]).filter(Boolean))
            await layout('piece')
            const toggle = panel.getByLabel('仅显示副属性合计', { exact: true })
            await toggle.check()
            const rows = await panel
              .locator('.rb-values [data-stat]')
              .evaluateAll((nodes) =>
                nodes.map((node) => [node.dataset.stat, Number(node.querySelector('dd').title)]),
              )
            assert.ok(rows.length)
            for (const [k, value] of rows) {
              assert.ok(
                Math.abs(value - pieces.reduce((sum, piece) => sum + (piece.subs[k] ?? 0), 0)) < 1e-8,
                k,
              )
            }
            await toggle.uncheck()
          }
        },
        tier === 1 ? team[1] : undefined,
      )
    }
    assert.ok(changed, '至少一档需要验证区别于原配的关卡分支')

    for (const heroes of [false, true]) {
      const id = line.team[1],
        tier = heroes ? 3 : 1,
        mode = heroes ? 3 : 0
      const opts = heroes ? { list: 'heroes', q: character(id).name } : { absolute: 1, q: line.name }
      await p.goto(pageUrl({ view: 'rank', tier, mode, ...opts }))
      const search = p.getByLabel(heroes ? '搜索榜单角色' : '搜索阵容或队员')
      const teamRow = heroes
        ? p
            .locator('.rk-line.rk-hero')
            .filter({ has: p.locator('.rk-person').getByText(character(id).name, { exact: true }) })
        : p
            .locator(
              '.rk-list > .rk-group > .rk-line:is([data-lineup="' +
                line.id +
                '"],[data-lineup^="' +
                line.id +
                '~"])',
            )
            .first()
      await teamRow.waitFor()
      const name = await teamRow.locator('.rk-names b').innerText()
      const rows = rankedEntries(scores, tier, 'output', mode)
      const { all } = sortBoard(
        { ...scores, rows },
        { tier, mode, kind: 'output' },
        rows.map((r) => lineupById.get(r.id)),
      )
      const best = heroes
        ? roleRankings(all, { tier, mode, kind: 'output', role: 'damage' }).rows.find(
            (r) => r.hero.id === id,
          )?.hero.groups[0].lead.line
        : lineupById.get(await teamRow.getAttribute('data-lineup'))
      assert.equal(best?.name, name)
      assert.ok(best?.team.includes(id))
      await inspect(teamRow, teamRow.locator('.rk-identity'), search, async () => {
        const scope = heroes ? 'hero' : 'team'
        assert.equal(await panel.getAttribute('data-member'), heroes ? id : best.team[0])
        assert.deepEqual(
          (
            await environment.locator('option').evaluateAll((list) => list.map((opt) => opt.value))
          ).sort(),
          [...benchModes, ...sprintModes].sort(),
        )
        assert.equal(await environment.inputValue(), fitStages[mode])
        for (const index of [mode, 5, 7]) {
          const stage = fitStages[index]
          await environment.selectOption(stage)
          await party(rankedParty(best, tier, stage).team, tier, scope + '-' + stage)
        }
      })
    }
    // 分项对照中的备选本身也要能够打开，不能偷偷换成这一关的优胜分支。
    // 旧的下半链接不能被解读为虚构靶，也不能恢复已关闭的实关标签。
    await p.goto(pageUrl({ view: 'rank', tier: 3, kind: 'pressure', mode: 1, q: line.name }))
    await p.waitForURL((u) => !u.searchParams.has('kind') && u.searchParams.get('mode') === '-1')
    assert.equal(
      await p.getByLabel('排行环境').locator('[aria-pressed=true]').getAttribute('data-mode'),
      'all',
    )
    assert.equal(await p.getByLabel('搜索阵容或队员').inputValue(), line.name)
    await p.locator('.rk-list > .rk-group > .rk-line .rk-identity').first().click()
    await p.locator('dialog .bf > button').click()
    const alt = p
      .locator('.bf-rows [data-kit]:not(:has(b))')
      .filter({ has: p.locator('.bf-inspect') })
      .first()
    const k = Number(await alt.getAttribute('data-kit'))
    const roles = teamOutfits(line, benchGrades[3])[k]
    await alt.locator('.bf-inspect').click()
    await panel.waitFor()
    const config = buildParty({ ...line, roles }, 'rating-moc', benchGrades[3])
    await party(config.team, 3, 'alt')
    await quiet()
    await dialog.getByRole('button', { name: '使用这套配装', exact: true }).click()
    const replace = p.getByRole('button', { name: '直接替换', exact: true })
    if (await replace.count()) await replace.click()
    await p.locator('.four-cards').waitFor()
    const used = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
    assert.deepEqual(used.team, JSON.parse(JSON.stringify(config.team)))
    assert.equal(used.encounter.challenge, 'rating-moc')
    assert.deepEqual(errors, [])
    console.log(width, line.name, '本期四档、双榜分环境配装、只读返回与载入指定备选通过')
  } finally {
    await p.close()
  }
}

;(async () => {
  if (shots) mkdirSync(shots, { recursive: true })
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
