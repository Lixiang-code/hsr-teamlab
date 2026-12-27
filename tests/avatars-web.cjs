const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { characters } = require('../src/engine/catalog.json')
const base = (process.env.TEST_URL || 'http://127.0.0.1:8942').replace(/\/$/, '')
;(async () => {
  const b = await chromium.launch({
    executablePath: '/usr/bin/chromium-browser',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    const p = await b.newPage()
    const runs = []
    p.on('request', (r) => {
      if (r.method() === 'POST') runs.push(r.url())
    })
    await p.goto(base + '/?view=library')
    const list = p.locator('.lib-row .hsr-face img')
    await list.first().waitFor()
    // 读取组件选中的真实资源，含滚动区外的懒加载图片。按可见像素中的有色比例识别灰度文件。
    const rows = await list.evaluateAll((imgs) =>
      Promise.all(
        imgs.map(async (img) => {
          img.loading = 'eager'
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = img.naturalWidth
          canvas.height = img.naturalHeight
          const ctx = canvas.getContext('2d')
          ctx.drawImage(img, 0, 0)
          const buf = ctx.getImageData(0, 0, canvas.width, canvas.height).data
          let n = 0,
            color = 0,
            gray = false
          for (let i = 0; i < buf.length; i += 4)
            if (buf[i + 3] > 170) {
              n++
              if (
                Math.max(buf[i], buf[i + 1], buf[i + 2]) - Math.min(buf[i], buf[i + 1], buf[i + 2]) >
                20
              )
                color++
            }
          for (let a = img; a; a = a.parentElement)
            if (getComputedStyle(a).filter.includes('grayscale')) gray = true
          return { id: img.src.split('/').pop().split('.')[0], ratio: n ? color / n : 0, gray }
        }),
      ),
    )
    assert.deepEqual(rows.map((r) => r.id).sort(), characters.map((c) => c.id).sort())
    assert.deepEqual(
      rows.filter((r) => r.gray || r.ratio < 0.05),
      [],
    )
    assert.deepEqual(runs, [])
    console.log(rows.length, '个角色圆形头像均为彩色，未启动推演')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
