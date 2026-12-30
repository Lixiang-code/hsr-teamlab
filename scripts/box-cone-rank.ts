// 顺序读取评测结果，不调用战斗引擎。
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { rankCones } from './box-cone-ranking'
async function main() {
  const files = process.argv.slice(2)
  if (!files.length) throw Error('请指定一个或多个换锥试验 JSONL 文件')
  for (const file of files) {
    for await (const row of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      if (row.trim()) console.log(JSON.stringify(rankCones(JSON.parse(row))))
    }
  }
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
