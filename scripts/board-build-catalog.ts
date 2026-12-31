// 只在打包时生成随包目录的档位大小。网页仅复用与随包逐项相同的组。
import { builtInLineups } from '../src/engine/lineups'
import { validateOrderPlans, type SeasonIndex } from '../src/engine/benchWinners'
import data from '../src/engine/seasonPicks.json'

const index = data as unknown as SeasonIndex
const sizes = validateOrderPlans([...builtInLineups, ...(index.discoveries ?? [])], index)
process.stdout.write(JSON.stringify(Object.fromEntries(sizes)))
