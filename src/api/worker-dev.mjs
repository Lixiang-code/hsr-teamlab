// 本地 CLI 和测试直接运行 TypeScript，生产通过打包后的 job.mjs 启动。
import { register } from 'tsx/esm/api'
register()
await import('./job.ts')
