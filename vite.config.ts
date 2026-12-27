import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// GitHub 发行版可直接离线运行。只有图标目录齐全时才启用本机资源，不对缺图逐项发请求。
const localArt =
  existsSync('public/icons') &&
  readFileSync('scripts/icons.sha256', 'utf8')
    .trim()
    .split(/\r?\n/)
    .every((row) => existsSync('public/icons/' + row.slice(66)))
export default defineConfig({
  define: { __HSR_LOCAL_ART__: JSON.stringify(localArt) },
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:8897' } },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/zod/')) return 'schema'
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
        },
      },
    },
  },
})
