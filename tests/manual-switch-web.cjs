const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
require('tsx/cjs/api').register()
const { newMember, newLineup } = require('../src/engine/relics.ts')
const { buildParty } = require('../src/engine/teamBench.ts')
const { lineups } = require('../src/engine/lineups.ts')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8957').replace(/\/$/, '')
async function run() {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await b.newPage({ viewport: { width, height: 840 }, locale: 'zh-CN' })
      p.setDefaultTimeout(12000)
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('worker', (w) => errors.push(w.url()))
      p.on('request', (r) => {
        if (r.method() === 'POST') errors.push(r.url())
      })
      const c = buildParty(lineups.find((x) => x.id === 'wolf-aha'))
      const target = { ...c, team: [...c.team].reverse().map((x) => newMember(x.id, '低')) }
      const other = newLineup()
      await p.addInitScript(
        ({ c, target, other }) => {
          if (localStorage.getItem('hsr:last:1')) return
          localStorage.setItem('hsr:last:1', JSON.stringify(c))
          localStorage.setItem(
            'hsr:presets:1',
            JSON.stringify([
              { name: '换位', config: target },
              { name: '换队', config: other },
            ]),
          )
        },
        { c, target, other },
      )
      const read = () => p.evaluate(() => JSON.parse(localStorage.getItem('hsr:last:1')))
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hsr:presets:1')))
      const btn = (name) => p.getByRole('button', { name, exact: true })
      const dialog = p.locator('.switch-review')
      const apply = (name) => dialog.getByRole('button', { name, exact: true }).click()
      const load = async (name) => {
        await btn('我的方案').click()
        await p
          .locator('.savedItem')
          .filter({ hasText: name })
          .getByRole('button', { name: '载入' })
          .click()
      }
      const inspect = async () => {
        await dialog.waitFor()
        assert.equal(
          await dialog.evaluate((d) =>
            [d, ...d.querySelectorAll('.switch-diff,.switch-actions,.switch-rows')].every(
              (x) => x.scrollWidth <= x.clientWidth + 1,
            ),
          ),
          true,
        )
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      }
      await p.goto(root + '/?view=gear')
      await btn('配装档位 · 低').click()
      assert.equal(await dialog.count(), 0)
      assert.equal((await read()).team[0].relicFit.grade, '低')
      await btn('叠影 3').click()
      const edited = await read()
      await btn('配装档位 · 高').click()
      await inspect()
      assert.match(await dialog.innerText(), /银狼LV.999/)
      assert.match(await dialog.innerText(), /叠 3/)
      assert.match(await dialog.innerText(), /叠 1/)
      assert.deepEqual(await read(), edited)
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/keep' + width + '.png' })
      await apply('取消')
      assert.deepEqual(await read(), edited)
      await btn('配装档位 · 高').click()
      await apply('保留手动修改')
      await dialog.waitFor({ state: 'hidden' })
      const after = await read()
      assert.equal(after.team[0].rank, 3)
      assert.equal(after.team[0].relicFit.grade, '高')
      assert.equal(after.team[0].cone, edited.team[0].cone)
      await p.reload()
      await btn('配装档位 · 中').click()
      await apply('直接替换')
      assert.notEqual((await read()).team[0].rank, 3)
      assert.deepEqual((await read()).team[0].manualFields, ['grade'])
      await btn('E3').click()
      await btn('叠影 3').click()
      const changed = await read()
      await btn('全队配装').click()
      await p.locator('.relic-grades button').first().click()
      await btn('应用全队配装').click()
      await inspect()
      assert.match(await dialog.innerText(), /个人配装档位/)
      await p.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.deepEqual(await read(), changed)
      await p.keyboard.press('Escape')
      await load('换位')
      await inspect()
      assert.match(await dialog.innerText(), /星魂/)
      await apply('保留手动修改')
      await dialog.waitFor({ state: 'hidden' })
      const moved = await read()
      assert.equal(moved.team[3].id, c.team[0].id)
      assert.equal(moved.team[3].eidolon, 3)
      assert.equal(moved.team[3].rank, 3)
      assert.equal(moved.team[0].relicFit.grade, '低')
      assert.equal((await saved()).length, 2)
      await load('换队')
      await inspect()
      assert.match(await dialog.innerText(), /未入队/)
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/backup' + width + '.png' })
      await p.evaluate(() => {
        window.original = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
          if (key === 'hsr:presets:1') throw Error('quota')
          window.original.call(this, key, value)
        }
      })
      await apply('保留手动修改')
      await dialog.getByRole('alert').waitFor()
      assert.deepEqual(await read(), moved)
      assert.equal((await saved()).length, 2)
      await p.evaluate(() => {
        Storage.prototype.setItem = window.original
      })
      await apply('保留手动修改')
      await dialog.waitFor({ state: 'hidden' })
      const list = await saved()
      assert.equal(list.length, 3)
      assert.match(list[0].name, /^切换前/)
      assert.deepEqual(list[0].config, moved)
      assert.deepEqual(
        (await read()).team.map((m) => m.id),
        other.team.map((m) => m.id),
      )
      await load('切换前')
      assert.equal(await dialog.count(), 0)
      assert.deepEqual(await read(), moved)
      assert.deepEqual(errors, [])
      console.log(width, '换档、取消、跨页换位、备份失败重试、恢复与零推演通过')
      await p.close()
    }
  } finally {
    await b.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
