const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const { manualRuns, referenceSummary } = require('./battle-runs.cjs')
const base = process.env.TEST_URL || 'http://127.0.0.1:8931'
const data = require('../public/evidence.json')
;(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox'],
  })
  try {
    for (const width of [1360, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 975 } })
      const err = []
      p.on('pageerror', (e) => err.push(e.message))
      const { open, launch, quiet } = manualRuns(p)
      await open(base + '/?view=evidence&study=welt-0-三目标', '.ev-metrics')
      assert.match(await p.locator('.ev-read h2').innerText(), /黄泉队/)
      const role = p.locator('.ev-picker select').first(),
        item = p.locator('.ev-picker select').last()
      for (const key of ['ash-support-黄泉-1034', 'il-中0-单体', 'silver-高-单体']) {
        const entry = data.rows.find((x) => x.key === key)
        await role.selectOption(entry.id)
        await item.selectOption(key)
        await quiet('查看固定快照')
        assert.ok(
          await p
            .locator('.ev-read h2')
            .innerText()
            .then((s) => s === entry.title),
        )
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
          false,
        )
      }
      if (process.env.SCREENSHOTS)
        await p.screenshot({
          path: path.join(process.env.SCREENSHOTS, 'evidence' + width + '.png'),
          fullPage: true,
        })
      const row = data.rows.find((x) => x.key === 'silver-高-单体')
      const before = await p.evaluate(() => localStorage.getItem('hsr:last:1'))
      const download = p.waitForEvent('download')
      await p.getByRole('button', { name: '导出对照' }).click()
      const file = await download
      const json = JSON.parse(require('node:fs').readFileSync(await file.path(), 'utf8'))
      assert.deepEqual(json, { config: row.config, baseline: row.baseline })
      await p.getByRole('button', { name: '载入两套配置' }).click()
      await p.locator('.config .launch').waitFor()
      await quiet('载入双方配置')
      const res = await launch(),
        sent = res.request().postDataJSON(),
        report = await res.json()
      assert.deepEqual(sent, json)
      const fixed = referenceSummary(json, json.config.samples)
      assert.ok(Math.abs(fixed.report.mean - row.a.damage) < 1e-6)
      assert.ok(Math.abs(fixed.reference.mean - row.b.damage) < 1e-6)
      const check = referenceSummary(sent, report.report.n)
      assert.equal(report.report.mean, check.report.mean)
      assert.equal(report.reference.mean, check.reference.mean)
      assert.equal(report.report.n, report.reference.n)
      assert.equal(report.environmentDiff, false)
      assert.equal(await p.evaluate(() => localStorage.getItem('hsr:last:1')), before)
      const click = (name) => p.getByRole('button', { name, exact: true }).click()
      await click('交换方案和基准')
      await click('保存方案')
      await p.getByLabel('方案名称').fill('我的双侧测试')
      await click('保存')
      const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('hsr:presets:1'))[0])
      assert.deepEqual(saved.config, json.baseline)
      assert.deepEqual(saved.reference.config, json.config)
      await click('移除对照')
      await p.getByRole('button', { name: '我的方案', exact: true }).click()
      await p.locator('.savedItem').getByRole('button', { name: '载入' }).click()
      await p.locator('.pinned').waitFor()
      await quiet('恢复成对保存')
      await click('移除对照')
      await p.getByRole('button', { name: '我的方案', exact: true }).click()
      await p
        .locator('input[type=file]')
        .first()
        .setInputFiles(await file.path())
      await p.locator('.pinned').waitFor()
      await quiet('重新导入双侧对照')
      const replay = await launch()
      const restored = replay.request().postDataJSON()
      // 旧文件没有手改来源。回读只允许补充保护标记，双方的实际装备、星魂、队友和环境均须完全一致。
      for (const side of ['config', 'baseline']) {
        restored[side].team.forEach((member, slot) => {
          if (member.manualFields && !json[side].team[slot].manualFields) {
            assert.deepEqual(member.manualFields, ['eidolon'])
            delete member.manualFields
          }
        })
      }
      assert.deepEqual(restored, json)
      await p.getByRole('button', { name: '返回配装对照' }).click()
      await p.locator('.ev-metrics').waitFor()
      assert.equal(await item.inputValue(), row.key)
      await quiet('返回对照页')
      assert.deepEqual(err, [])
      console.log(width, '导出与重放相同，选择、载入、返回均无计算请求，没有改动原队伍。')
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
