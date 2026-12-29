// 跨机同步时以本站最后一次成功发布为基准，源站可能已经多发布了几轮。
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { prepareTransfers, readTransferManifest } from './boardTransfers'

const [folder, incoming, root] = process.argv.slice(2)
if (!folder || !incoming || !root) throw Error('需要新目录、新清单路径和正式榜根目录')
const current = readTransferManifest(incoming)
const old = join(root, 'manifest.json')
const manifest = existsSync(old) ? readTransferManifest(old) : undefined
const previous = manifest && { folder: join(root, manifest.revision), manifest }
process.stdout.write(JSON.stringify(prepareTransfers(folder, current, previous)) + '\n')
