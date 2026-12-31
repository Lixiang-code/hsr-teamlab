import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Plugin } from 'vite'

// 只处理图标清单中的本地文件。每张图独立命名，更新一个角色不会使整套图片缓存失效。
export async function iconAssets(directory: string, files: string[]): Promise<Plugin> {
  const { default: sharp } = await import('sharp')
  const assets: { fileName: string; source: Buffer }[] = []
  const catalog = new Map<string, [string, ...number[]]>()
  async function encode(file: string) {
    const type = file.split('/')[0]
    const input = await readFile(join(directory, file))
    const image = sharp(input)
    const { width, height, format } = await image.metadata()
    if (!width || width !== height) throw Error('图标应为方形 ' + file)
    const small = type === 'element' || type === 'path' || type === 'stat'
    const widths = small ? [64] : type === 'character' ? [64, 96, 160, width] : [64, 96, width]
    const digest = createHash('sha256')
    const versions = new Map<number, Buffer>()
    for (const size of new Set(widths.map((w) => Math.min(w, width)))) {
      // 不重压已有的同尺寸 WebP。保留描边和透明通道，细线图标采用无损编码。
      const source =
        size === width && format === 'webp'
          ? input
          : await image
              .clone()
              .resize(size, size, { withoutEnlargement: true })
              .webp({
                quality: 86,
                alphaQuality: 100,
                lossless: small,
                effort: 5,
                smartSubsample: true,
              })
              .toBuffer()
      digest.update(size + ':' + source.length + ':').update(source)
      versions.set(size, source)
    }
    // 每张原图的全部尺寸共用一个内容版本，客户端仅需保存一份短标识。
    const hash = digest.digest('hex').slice(0, 16)
    for (const [size, source] of versions) {
      const fileName =
        'assets/icons/' + file.slice(0, file.lastIndexOf('.')) + '-' + size + '-' + hash + '.webp'
      assets.push({ fileName, source })
    }
    catalog.set(file, [hash, ...versions.keys()])
  }
  // 限制并发，避免构建时同时解码整个图库。
  const queue = files.values()
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (const file of queue) await encode(file)
    }),
  )
  // 编码完成顺序不固定，写入前按原清单排列以保持脚本哈希稳定。
  return {
    name: 'local-icon-sizes',
    config() {
      return {
        define: {
          __HSR_ICON_SOURCES__: JSON.stringify(
            Object.fromEntries(files.map((file) => ['/icons/' + file, catalog.get(file)])),
          ),
        },
      }
    },
    buildStart() {
      for (const asset of assets) this.emitFile({ type: 'asset', ...asset })
    },
  }
}
