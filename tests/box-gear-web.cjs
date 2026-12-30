// 用演示 BOX 和可控的同号成绩区分整套与单路，打开预览本身不能发起试算。
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
require('tsx/cjs/api').register()
const { autoVersion } = require('../src/engine/auto.ts')
const { guideBuilds, guideKey, guideSources } = require('../src/engine/boxGuide.ts')
const { itemName } = require('../src/engine/gearChoices.ts')
const { lineupById } = require('../src/engine/lineups.ts')
const { character, defaultConfig, resolve, version } = require('../src/engine/model.ts')
const { savedKit } = require('../src/engine/relics.ts')
const { seasonTargets } = require('../src/engine/seasonTargets.ts')
const { gearRevision, guideRevision } = require('../src/ui/boxGuideCache.ts')
const { exportBox } = require('../src/ui/boxSession.ts')
const demo = require('../examples/demo-box.json')
const scores = require('../public/box-cone-scores.json')
const snapshot = require('../public/season/as-3023-4-1.json')
const targets = seasonTargets.filter((t) => t.mode === 'as')
const grade = '中'
const url = (process.env.TEST_URL || 'http://127.0.0.1:8897').replace(/\/$/, '')
const button = (root, name) => root.getByRole('button', { name, exact: true })

function builds(id, lane) {
  const line = lineupById.get(id)
  return guideBuilds({ line, target: targets[lane] }, demo.box, grade, scores, 6)
}
const cast = builds('cast-mem', 0)
const usesSong = (cfg) => cfg.team.some((m) => m.cone === '23063')
const solo = cast.find(usesSong)
const shared = cast.find((c) => !usesSong(c))
const song = builds('voyage-song', 1).find(usesSong)
const wolf = builds('wolf-aha', 2)[0]
function result(id, lane, config, first, second) {
  const key = guideKey(targets[lane].id, config)
  return {
    key,
    line: id,
    name: lineupById.get(id).name,
    trials: [first, second].map((n) => [n, null, 4000 - n, 1]),
    damage: [1010000, 2020000],
  }
}
// 第二路占用「你将起身歌唱」。首路单打最佳取第 2 场，整套必须让锥并取第 1 场。
const rows = [
  result('cast-mem', 0, solo, 3650, 3850),
  result('cast-mem', 0, shared, 3456, 3700),
  result('voyage-song', 1, song, 3750, 3120),
  result('wolf-aha', 2, wolf, 3770, 3400),
]
const backup = exportBox(demo, {
  schema: 1,
  rules: [guideRevision, version, autoVersion, gearRevision].join('/'),
  inventory: JSON.stringify(demo.box),
  settings: { mode: 'as', scope: 'trio', grade },
  groups: [{ grade, rows }],
})
const initial = JSON.stringify({ ...defaultConfig(), seed: 456780 })

async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 900 },
    locale: 'zh-CN',
    colorScheme: width < 700 ? 'dark' : 'light',
  })
  p.setDefaultTimeout(15000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    const req = route.request()
    if (['GET', 'HEAD'].includes(req.method())) return route.continue()
    errors.push(req.url())
    return route.abort()
  })
  await p.addInitScript((current) => {
    localStorage.setItem('hsr:last:1', current)
    window.battleRequests = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.type !== 'joint') {
        window.battleRequests.push(message.type)
        return
      }
      return post.call(this, message, ...args)
    }
  }, initial)
  await p.route('**/api/boards', (r) => r.fulfill({ json: { active: false } }))
  // 故意缺少第二路公开快照，同时验证本地预设入口。
  await p.route('**/season/' + targets[1].id + '.json*', (r) => r.fulfill({ status: 404, body: '' }))
  const details = p.locator('dialog.sb-detail[open]')
  const gear = p.locator('dialog.rank-gear-view[open]')
  const panel = gear.locator('.gp-preview')
  const tabs = gear.locator('.party-tabs button')
  const resultList = p.locator('.bpg-results')
  const stored = () => p.evaluate(() => localStorage.getItem('hsr:last:1'))
  async function layout() {
    const overflow = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,dialog[open],.bpg-row,.sb-panels,.sb-inspect,.gp-preview,.rb-slot',
        ),
      ]
        .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
        .map((n) => [n.className, n.clientWidth, n.scrollWidth]),
    )
    assert.deepEqual(overflow, [], width + 'px 时存在横向溢出 ' + JSON.stringify(overflow))
  }
  async function member(m) {
    await panel.waitFor()
    const actual = await panel.evaluate((el) => {
      const values = (selector) =>
        [...el.querySelectorAll(selector + ' [data-stat]')].map((i) => [
          i.dataset.stat,
          Number(i.querySelector('dd').title),
        ])
      return {
        meta: ['member', 'role', 'relicGrade', 'eidolon', 'cone', 'rank'].map((k) => el.dataset[k]),
        items: [...el.querySelectorAll('[data-gear] [data-item]')].map((i) => i.dataset.item),
        mains: [...el.querySelectorAll('.rb-slot')].map((i) => i.dataset.main),
        stats: values('.gp-stats'),
        totals: values('.rb-values'),
        stars: el.querySelectorAll('.gp-stars .eid-enabled').length,
        edits: el.querySelectorAll('select,.editable,.gp-apply,.gp-pin').length,
      }
    })
    assert.equal(actual.stars, m.eidolon ?? 0)
    assert.deepEqual(actual.meta, [
      m.id,
      m.relicRole ?? 'main',
      grade,
      String(m.eidolon ?? 0),
      m.cone,
      String(m.rank),
    ])
    assert.deepEqual(actual.items, [...new Set([m.cone, m.set1, m.set2, m.planar])])
    assert.deepEqual(
      actual.mains,
      savedKit(m).pieces.map((i) => i.main),
    )
    const unit = resolve(m)
    assert.ok(actual.stats.length >= 12)
    for (const [key, value] of actual.stats)
      assert.ok(Math.abs((unit[key] ?? 0) - value) < 1e-8, m.id + ' / ' + key)
    assert.ok(actual.totals.length)
    for (const [key, value] of actual.totals)
      assert.ok(Math.abs((m[key] ?? 0) - value) < 1e-8, m.id + ' 遗器 / ' + key)
    assert.equal(actual.edits, 0)
  }
  async function inspect(card, config, start = 0) {
    const name = await card.locator('.bpg-info strong').innerText()
    const measured = Number(config === shared || config === solo)
    assert.equal(await button(card, '战斗回放').count(), measured)
    await card.locator('.bpg-info').click()
    await details.waitFor()
    assert.equal(await button(details, '战斗回放').count(), measured)
    assert.ok((await details.locator('h2').first().innerText()).includes(name))
    const overview = await details.locator('.sb-overview').innerText()
    if (config === shared) {
      assert.match(overview, /3,456/)
      assert.match(overview, /第 1 场 · 整套同场/)
      assert.match(overview, /前 300 行动值伤害 · 1,010,000/)
    } else if (config === solo) {
      assert.match(overview, /3,850/)
      assert.match(overview, /第 2 场 · 单路最佳/)
      assert.match(overview, /前 300 行动值伤害 · 2,020,000/)
    } else {
      assert.match(overview, /(?:榜参考|本地预设) · 我的配装待试算/)
      assert.equal(await details.locator('.sb-attempts').count(), 0)
    }
    assert.ok(await details.locator('.sb-rationale p').isVisible())
    const people = details.locator('.sb-inspect')
    assert.equal(await people.count(), 4)
    for (const [i, m] of config.team.entries()) {
      const text = await people.nth(i).innerText()
      assert.ok(text.includes(character(m.id).name))
      assert.ok(text.includes(itemName(m.cone)))
      assert.ok(text.includes('叠影 ' + m.rank))
      const sets = await people
        .nth(i)
        .locator('.mc-set')
        .evaluateAll((els) => els.map((el) => el.dataset.set))
      assert.deepEqual(sets, [...new Set([m.set1, m.set2, m.planar])])
      const stats = await people
        .nth(i)
        .locator('.stat-pairs > div')
        .evaluateAll((els) => els.map((el) => [el.dataset.stat, Number(el.querySelector('dd').title)]))
      const unit = resolve(m)
      assert.ok(stats.length >= 4)
      assert.equal(stats[0][0], 'spd')
      for (const [key, value] of stats) assert.equal(value, unit[key] ?? 0, m.id + ' / ' + key)
    }
    await layout()
    await button(details, '查看配装').click()
    await panel.waitFor()
    assert.equal(await tabs.count(), 4)
    assert.equal(await panel.getAttribute('data-member'), config.team[start].id)
    assert.match(await gear.locator('.rg-heading').innerText(), /只读/)
    assert.equal(await gear.locator('.tb-strip').count(), 0)
    for (const [i, m] of config.team.entries()) {
      assert.equal(await tabs.nth(i).locator('b').innerText(), character(m.id).name)
      await tabs.nth(i).click()
      await member(m)
    }
    await panel.locator('.rb-slot[data-index="3"] .rb-peek').click()
    await panel.locator('.rb-piece').waitFor()
    await layout()
    await button(gear, '返回成绩').click()
    await gear.waitFor({ state: 'hidden' })
    await people.nth(1).click()
    await member(config.team[1])
    await p.keyboard.press('Escape')
    await gear.waitFor({ state: 'hidden' })
    await details.waitFor()
    await p.keyboard.press('Escape')
    await details.waitFor({ state: 'hidden' })
    assert.equal(await card.locator('.bpg-info strong').innerText(), name)
    assert.equal(await stored(), initial)
  }
  try {
    await p.goto(url + '/?view=box')
    await button(p, '备份与恢复').click()
    await p
      .locator('.bx-backup input[type=file]')
      .setInputFiles({ name: 'sample.json', mimeType: 'application/json', buffer: Buffer.from(backup) })
    await button(p, '确认恢复').click()
    await button(p, '我的攻略').click()
    const combined = p.locator('.bpg-combined .bpg-team').first()
    const local = resultList.locator('[data-source="local"]').first()
    await combined.waitFor()
    assert.match(await combined.locator('.bpg-score').innerText(), /3,456/)
    await inspect(combined, shared)
    assert.match(await local.locator('.bpg-score').innerText(), /3,850/)
    const search = resultList.getByRole('searchbox')
    await search.fill('遐蝶')
    await inspect(local, solo)
    assert.equal(await search.inputValue(), '遐蝶')
    await search.fill('')
    async function fitted(kind, target, data) {
      const card = resultList.locator('[data-source="' + kind + '"]').first()
      const name = await card.locator('.bpg-info strong').innerText()
      const source = guideSources(demo.box, target, data).find((s) => s.line.name === name)
      await inspect(card, guideBuilds(source, demo.box, grade, scores, 1)[0])
    }
    await fitted('rank', targets[0], snapshot)
    await button(resultList, targets[1].label).click()
    await fitted('preset', targets[1])
    await button(p, '角色').click()
    await p.locator('[data-owned="1413"] .bx-view-hero').click()
    const hero = p.locator('dialog.bpg-modal[open]')
    await inspect(hero.locator('[data-source="local"]').first(), solo, 1)
    await button(hero, '关闭').click()
    await button(p, '我的攻略').click()
    const direct = button(combined.locator('.bpg-ops'), '配装')
    await direct.click()
    await member(shared.team[0])
    assert.equal(await details.count(), 0)
    await button(gear, '返回列表').click()
    await gear.waitFor({ state: 'hidden' })
    assert.equal(await stored(), initial)
    await direct.click()
    await button(gear, '使用这套配装').click()
    const replace = button(p, '直接替换')
    if (await replace.isVisible()) await replace.click()
    await p.locator('.party-heading').waitFor()
    const applied = JSON.parse(await stored())
    assert.deepEqual(applied.team, JSON.parse(JSON.stringify(shared.team)))
    assert.equal(applied.encounter.challengeChoice, shared.encounter.challengeChoice)
    assert.deepEqual(await p.evaluate(() => window.battleRequests), [])
    assert.deepEqual(errors, [])
    console.log(width, 'BOX 整套与单路、拟合与预设、角色推荐、只读配装与显式载入通过')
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
    for (const width of [1440, 390]) await check(browser, width)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
