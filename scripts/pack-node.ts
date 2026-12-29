// 离线构建时显式选择独立节点结果，再由 season-index 同步对应的配装和增益。
import { createHash } from 'node:crypto'
import { writeFileSync, renameSync } from 'node:fs'
import { readNodeReplacement, replaceNode, siegeNode } from './nodeReplacement'
import { real, battleSchema, specs } from './boardRound'
import { cacheDirectory } from './boardLock'
const target = real.find((t) => t.id === siegeNode)!
const dir = cacheDirectory()
const snapshot = readNodeReplacement(dir, target)
if (snapshot.engine !== battleSchema) throw Error('请在相同战斗版本下打包复算快照')
const replay = replaceNode(target, snapshot, specs())
const { version, id, samples, runs, rows } = snapshot
const stamp = createHash('sha256')
  .update(JSON.stringify([version, id, rows]))
  .digest('hex')
  .slice(0, 12)
const dest = new URL('../public/season/' + id + '.json', import.meta.url)
const temp = new URL(dest.href + '.tmp')
writeFileSync(temp, JSON.stringify({ version, id, stamp, samples, runs, rows, replay }) + '\n')
renameSync(temp, dest)
console.log(id, stamp, replay)
