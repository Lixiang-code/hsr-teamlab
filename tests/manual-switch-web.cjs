const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
require('tsx/cjs/api').register()
const { newMember, newLineup } = require('../src/engine/relics.ts')
const { buildParty, startingSkills } = require('../src/engine/teamBench.ts')
const { character } = require('../src/engine/model.ts')
const { lineups } = require('../src/engine/lineups.ts')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8957').replace(/\/$/, '')
async function run() {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    for (const width of (process.env.W || '1360,390').split(',').map(Number)) {
      const p = await b.newPage({ viewport: { width, height: 840 }, locale: 'zh-CN' })
      p.setDefaultTimeout(12000)
      await p.route(
        (u) => u.pathname === '/api/boards',
        (route) => route.fulfill({ json: { active: false } }),
      )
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
        const buttons = await dialog.locator('.switch-actions > button').evaluateAll((els) =>
          els.map((el) => {
            const { top, bottom } = el.getBoundingClientRect()
            return [top, bottom]
          }),
        )
        assert.equal(buttons.length, 3)
        for (const rect of buttons.slice(1)) {
          assert.ok(
            rect.every((v, i) => Math.abs(v - buttons[0][i]) < 0.5),
            '三个操作按钮上下边缘应对齐 ' + JSON.stringify(buttons),
          )
        }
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
      // 分开检查换人自动剔除旧秘技，以及玩家明确改动仍在队的同形态角色。
      const swap = buildParty(lineups.find((l) => l.id === 'wolf-duo'))
      swap.team.reverse()
      swap.encounter.techniques = startingSkills(swap.team.map((m) => m.id))
      await p.evaluate(
        ({ c, swap }) => {
          localStorage.setItem('hsr:last:1', JSON.stringify(c))
          localStorage.setItem(
            'hsr:presets:1',
            JSON.stringify([
              { name: '秘技甲', config: c },
              { name: '秘技乙', config: swap },
            ]),
          )
        },
        { c, swap },
      )
      const checkTeam = async (expected, disabled) => {
        await p.locator('.savedItem').first().waitFor({ state: 'detached' })
        await p.locator('.four-cards').waitFor()
        assert.equal(await dialog.count(), 0)
        const actual = await read()
        assert.deepEqual(
          actual.team.map((m) => m.id),
          expected.team.map((m) => m.id),
        )
        assert.deepEqual(
          actual.encounter.techniques,
          expected.encounter.techniques.filter((id) => id !== disabled),
        )
        assert.deepEqual(actual.manualTechniques ?? [], disabled ? [disabled] : [])
        assert.equal(!!actual.manualSettings?.includes('techniques'), !!disabled)
        assert.equal((await saved()).length, 2)
      }
      const toggleTechnique = async (id, on) => {
        await btn('挑战').click()
        await btn('敌人、秘技与起始资源').click()
        await p.locator('dialog[open] .tech-root summary').click()
        const control = btn(character(id).name + '的战前秘技')
        assert.equal(await control.getAttribute('aria-pressed'), String(!on))
        await control.click()
        assert.equal(await control.getAttribute('aria-pressed'), String(on))
        await btn('应用').click()
        await p.locator('dialog[open] .tech-root').waitFor({ state: 'detached' })
        const actual = await read()
        assert.equal(actual.encounter.techniques.includes(id), on)
        assert.deepEqual(actual.manualTechniques ?? [], on ? [] : [id])
      }
      const confirmTechnique = async () => {
        await inspect()
        const differences = dialog.locator('.switch-diff:not(.switch-head)')
        assert.equal(await differences.count(), 1)
        assert.equal(
          await differences.locator('span').first().innerText(),
          '战前秘技 · ' + character('1506').name,
        )
        assert.equal(await differences.locator('strong').innerText(), '关闭')
        assert.equal(await differences.locator('span').last().innerText(), '开启 ×1')
        assert.equal(await dialog.locator('.switch-backup').count(), 0)
      }

      await p.goto(root + '/?view=team')
      await btn('更换爻光').click()
      const picker = p.getByRole('dialog')
      await picker.getByLabel('搜索角色', { exact: true }).fill('火花')
      await picker.getByRole('button', { name: '火花', exact: true }).click()
      await picker.waitFor({ state: 'hidden' })
      const replaced = await read()
      assert.equal(replaced.team[1].id, '1501')
      assert.ok(!replaced.encounter.techniques.includes('1502'))
      assert.ok(!replaced.manualSettings?.includes('techniques'))
      assert.equal(await dialog.count(), 0)
      await load('秘技甲')
      await checkTeam(c)

      // 只动了即将离队者的秘技时，不弹窗、不备份，也不把标签传给新人。
      await toggleTechnique('1502', false)
      await load('秘技乙')
      await checkTeam(swap)

      // 同一名队员从末位换到首位，确认只列出其手动关闭的秘技。
      await toggleTechnique('1506', false)
      const manual = await read()
      await load('秘技甲')
      await confirmTechnique()
      await apply('取消')
      await dialog.waitFor({ state: 'detached' })
      assert.deepEqual(await read(), manual)
      await p.keyboard.press('Escape')
      await load('秘技甲')
      await confirmTechnique()
      await apply('直接替换')
      await checkTeam(c)

      // 反向换位保留。新入队成员仍用新方案秘技，恢复推荐后标记应清除。
      await toggleTechnique('1506', false)
      await load('秘技乙')
      await confirmTechnique()
      await apply('保留手动修改')
      await checkTeam(swap, '1506')
      await p.reload()
      await checkTeam(swap, '1506')
      await toggleTechnique('1506', true)
      await load('秘技甲')
      await checkTeam(c)
      assert.deepEqual(errors, [])
      console.log(width, '换档、秘技换人、确认与取消、跨页换位、备份失败重试、恢复与零推演通过')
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
