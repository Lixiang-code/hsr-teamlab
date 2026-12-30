import { existsSync, realpathSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { guardRules } from './boardRuleCache'

export function cacheDirectory() {
  if (!process.env.BOARD_CACHE) throw Error('请在 BOARD_CACHE 指定仓库外部的计算目录')
  const dir = resolve(process.env.BOARD_CACHE)
  const repo = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
  let parent = dir
  while (!existsSync(parent)) parent = dirname(parent)
  const base = realpathSync(parent)
  if ((parent === dir && base === '/') || base === repo || base.startsWith(repo + '/'))
    throw Error('BOARD_CACHE 不能指向项目目录或根目录')
  return dir
}

export function claim(dir: string, name = 'control.lock') {
  if (name !== 'score.lock' && name !== 'control.lock') guardRules(dir)
  const path = join(dir, name)
  if (existsSync(path)) {
    const pid = Number(readFileSync(path, 'utf8'))
    if (!Number.isSafeInteger(pid) || pid < 1) throw Error('计算锁异常，请检查 control.lock')
    try {
      process.kill(pid, 0)
      throw Error('该目录已有调度进程 ' + pid)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e
      unlinkSync(path)
    }
  }
  writeFileSync(path, String(process.pid), { flag: 'wx' })
  return () => unlinkSync(path)
}
