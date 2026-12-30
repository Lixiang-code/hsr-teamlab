// 与增量维护命令共用同一份规则。每完成一组立即回传，断线前完整的各行均可独立合并。
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { computePatch, type PatchJob } from './box-cone-cache'

async function main() {
  const plan: PatchJob[] = JSON.parse(readFileSync(process.argv[2] ?? 0, 'utf8'))
  for (const job of plan) {
    if (!process.stdout.write(JSON.stringify(computePatch(job)) + '\n'))
      await once(process.stdout, 'drain')
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
