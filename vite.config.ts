import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { iconAssets } from './scripts/iconAssets'
import { boardAssets } from './scripts/boardAssets'
// GitHub 发行版可直接离线运行。只有图标目录齐全时才启用本机资源，不对缺图逐项发请求。
const iconFiles = readFileSync('scripts/icons.sha256', 'utf8')
  .trim()
  .split(/\r?\n/)
  .map((row) => row.slice(66))
const localArt = iconFiles.every((file) => existsSync('public/icons/' + file))
// 大表独立成内容寻址的资源。页面与求解线程使用相同的分块名，UI 变更无需重下整张表。
function dataChunk(id: string) {
  if (id.endsWith('/engine/relicExpected.json')) return 'relic-expected'
  if (id.endsWith('/engine/seasonPicks.json')) return 'season-picks'
  if (id.includes('node_modules/zod/')) return 'schema'
}
export default defineConfig(({ command }) => ({
  define: {
    __HSR_LOCAL_ART__: JSON.stringify(localArt),
    // 内置调速方案预先验证，动态批次只需重新复核发生变化的组。
    __HSR_ORDER_SIZES__:
      command === 'build'
        ? execFileSync(process.execPath, ['--import', 'tsx', 'scripts/board-build-catalog.ts'], {
            encoding: 'utf8',
          })
        : 'undefined',
  },
  plugins: [
    react(),
    boardAssets(),
    command === 'build' && localArt && iconAssets('public/icons', iconFiles),
  ],
  // 本期索引由主页面和两个 Worker 共用。按完整 JSON 打包，避免各自生成字段不同的副本。
  json: { namedExports: false },
  server: { proxy: { '/api': 'http://127.0.0.1:8897' } },
  worker: {
    format: 'es',
    rollupOptions: { output: { manualChunks: dataChunk, generatedCode: { constBindings: true } } },
  },
  build: {
    cssCodeSplit: false,
    outDir: 'dist/web',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const chunk = dataChunk(id)
          if (chunk) return chunk
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
        },
      },
    },
  },
}))
