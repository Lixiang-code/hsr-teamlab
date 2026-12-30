const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { manualRuns } = require('./battle-runs.cjs')
const path = require('node:path')
const root = (process.env.TEST_URL || 'http://127.0.0.1:8935').replace(/\/$/, '')
;(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await browser.newPage({
        viewport: { width, height: 960 },
        locale: 'zh-CN',
        colorScheme: width === 390 ? 'dark' : 'light',
      })
      p.setDefaultTimeout(45000)
      const { open, quiet } = manualRuns(p)
      const errors = [],
        workers = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('worker', (w) => workers.push(w.url()))
      const button = (name) => p.getByRole('button', { name, exact: true })
      const select = (name) => p.getByLabel(name, { exact: true })
      const effect = p.locator('.stage-effect-text')
      const rules = p.locator('.stage-rules')
      const check = async (where) => {
        await quiet(where)
        assert.equal(workers.length, 0, '只切换关卡或增益时不应启动计算')
        assert.deepEqual(
          await p.evaluate(() =>
            Array.from(
              document.querySelectorAll(
                'html,dialog[open],.stage-profile,.stage-select,.stage-rules,.stage-benefit,.stage-goals,.lab-card,.lab-report,.current-rules',
              ),
            )
              .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
              .map((e) => e.className),
          ),
          [],
          where,
        )
        if (process.env.SCREENSHOTS)
          await p.screenshot({ path: path.join(process.env.SCREENSHOTS, where + width + '.png') })
      }
      const target = '&lineup=wolf-aha&target=king-48-plight&choice=chortle'
      await open(root + '/?view=challenge' + target, '.battle-start')
      const selected = () => p.locator('[data-stage][aria-pressed=true]').getAttribute('data-stage')
      const stage = (id) => p.locator('[data-stage="' + id + '"]').click()
      const buff = (key) => p.locator('[data-choice="' + key + '"]').click()
      const expand = async () => {
        const closed = p.locator('.ch-rules:not([open]) summary')
        if (await closed.count()) await closed.click()
      }
      assert.equal(await selected(), 'king-48-plight')
      assert.equal(await p.locator('.stage-profile details[open]').count(), 0)
      await expand()
      assert.match(await rules.innerText(), /70%/)
      assert.match(await rules.innerText(), /20 层鳞甲/)
      assert.match(await effect.innerText(), /10 个笑点/)
      await check('peakPlight')
      await button('对照效果').click()
      const choices = p.locator('.stage-compare-cards button')
      assert.equal(await choices.count(), 3)
      assert.match(await p.locator('.stage-compare-cards').innerText(), /60%/)
      await check('peakChoice')
      await choices.filter({ hasText: '领航誓言' }).click()
      assert.equal(
        await p.locator('[data-choice][aria-pressed=true]').getAttribute('data-choice'),
        'navigator',
      )
      assert.match(await effect.innerText(), /50%/)
      await button('末日幻影').click()
      await button('历史挑战').click()
      await select('历史赛期').selectOption('3022')
      await stage('as-3022-4-1')
      await expand()
      await buff('3111094')
      assert.match(await effect.innerText(), /10%、20%、30%、60%/)
      assert.match(await rules.innerText(), /坚防/)
      await check('asAxiom')
      await button('虚构叙事').click()
      await select('历史赛期').selectOption('2002')
      await stage('pf-2002-4-upper')
      await expand()
      await buff('vilification')
      assert.match(await effect.innerText(), /10%.*8%/)
      assert.match(await rules.innerText(), /35%/)
      await button('混沌回忆').click()
      await button('本期挑战').click()
      await stage('hall-1037-upper')
      await expand()
      assert.match(await rules.innerText(), /记忆紊流/)
      await check('mocChallenge')
      await button('异相仲裁').click()
      assert.equal(await selected(), 'king-48-plight')
      const ids = new Set()
      for (const period of width === 1360 ? Array.from({ length: 12 }, (_, i) => 12 - i) : [12, 1]) {
        if (period !== 12) {
          await button('历史挑战').click()
          assert.equal(await select('历史赛期').locator('option').count(), 11)
          await select('历史赛期').selectOption(String(period))
        }
        const options = await p
          .locator('.ch-nodes button')
          .evaluateAll((els) => els.map((e) => e.dataset.stage))
        assert.equal(options.length, 5)
        for (const id of options) {
          ids.add(id)
          await stage(id)
          await expand()
          assert.equal(await selected(), id)
          const text = await rules.innerText()
          assert.doesNotMatch(text, /undefined|NaN|暂缺/)
          assert.match(text, /300/)
          if (/^peak-\d+-[123]$/.test(id)) {
            assert.match(text, /无人倒下|全员存活/)
            assert.equal(await p.locator('[data-choice]').count(), 0)
          } else {
            assert.equal(await p.locator('[data-choice]').count(), 3)
            assert.doesNotMatch(await effect.innerText(), /undefined|暂缺/)
          }
        }
      }
      assert.equal(ids.size, width === 1360 ? 60 : 10)
      await stage('peak-1-3')
      await button('本期挑战').click()
      assert.equal(await selected(), 'peak-12-3')
      await expand()
      await check('peakKnight')
      await p.locator('.ch-advanced summary').first().click()
      await button('三骑士分队').click()
      await p.locator('.team-choices').waitFor()
      assert.equal(await select('挑战赛期').inputValue(), 'peak-12-knights')
      assert.equal(await rules.count(), 3)
      assert.equal(await effect.count(), 0)
      assert.match(await p.locator('.stage-goals').innerText(), /9 星/)
      assert.match(await p.locator('.stage-goals').innerText(), /4 轮起.*50%/)
      assert.ok((await p.locator('.stage-elite').count()) >= 3)
      assert.match(await p.locator('.laboratory').innerText(), /角色与单份光锥互斥/)
      assert.ok(await p.locator('.team-choice input').first().isChecked())
      await check('peakAssignments')
      await select('挑战赛期').selectOption('as-3022-4-starward')
      await select('节点 3 增益').selectOption('3111092')
      assert.match(await effect.nth(2).innerText(), /30%/)
      await check('asAssignments')
      await open(root + '/?view=bench' + target, '.stage-profile')
      assert.match(await effect.innerText(), /10 个笑点/)
      await button('选择挑战关卡').click()
      await select('玩法 1').selectOption('pf')
      await select('关卡 1').selectOption('pf-2028-4-upper')
      await select('关卡增益 1').selectOption('delirium')
      assert.match(await p.locator('dialog .stage-effect-text').innerText(), /50%/)
      await check('stageDialog')
      await open(root + '/?view=speed' + target, '.current-rules')
      assert.match(await effect.innerText(), /10 个笑点/)
      await open(root + '/?moc=1037&floor=12&starward=1', '.hall-effect')
      assert.match(await p.locator('.stage-goals').innerText(), /33 轮/)
      await check('hallGoals')
      await open(root + '/?view=lab&decision=effects&stage=as-3022-4-2', '.stage-benefit')
      assert.ok((await p.locator('.lab-effect-card p:visible').count()) >= 2)
      await check('labOptions')
      assert.deepEqual(errors, [])
      console.log(width, '挑战、仲裁 ' + ids.size + ' 关、骑士分队、关卡增益与多环境说明通过')
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
