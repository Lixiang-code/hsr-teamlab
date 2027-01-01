import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import type { Plugin } from 'vite'
import { writeRankViews } from './boardViews'
import type { BenchData } from '../src/engine/teamBench'

export function boardAssets(): Plugin {
  return {
    name: 'board-startup-assets',
    apply: 'build',
    buildStart() {
      // 网络等待超时时，随包榜也只需取当前档位和玩法。目录带批次，避免旧页面混入新版成绩。
      const data: BenchData = JSON.parse(readFileSync('public/team-scores.json', 'utf8'))
      const { stamp } = data
      if (!stamp || stamp !== JSON.parse(readFileSync('src/engine/benchPicks.json', 'utf8')).stamp)
        throw Error('随包榜单与配装索引不匹配')
      writeRankViews(data, (name, page) => {
        this.emitFile({
          type: 'asset',
          fileName: 'fallback/' + stamp + '/views/' + name + '.json',
          source: JSON.stringify(page),
        })
      })
    },
    writeBundle({ dir }, bundle) {
      // 对首屏公共脚本和样式预压缩，首个访客无需等待服务端压缩。直接使用最终落盘的字节。
      if (!dir) return
      for (const name of Object.keys(bundle)) {
        if (
          !/^assets\/(?:index|react|relic-expected|season-picks|schema|style)-.*\.(?:js|css)$/.test(
            name,
          )
        )
          continue
        const path = join(dir, name)
        const bytes = readFileSync(path)
        writeFileSync(
          path + '.br',
          brotliCompressSync(bytes, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 10 },
          }),
        )
      }
    },
  }
}
