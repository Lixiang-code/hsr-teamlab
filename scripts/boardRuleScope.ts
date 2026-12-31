// 正式战斗的输入指纹。只在控制端拆分语义范围，工作进程可快速核对原文件指纹。
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Node, Statement } from 'typescript'

const requireModule = createRequire(import.meta.url)
const project = fileURLToPath(new URL('../', import.meta.url))
const version = 1
export type RuleSnapshot = {
  version: number
  sourceHash: string
  hash: string
  parts: Record<string, string>
}
export type RuleScope = { full: boolean; heroes: string[]; nodes: string[]; changes: string[] }
const hash = (text: string) => createHash('sha256').update(text).digest('hex')

// 排除发布结果、个人 BOX 与界面。新增引擎文件默认纳入，无法确定边界时走全量。
// 只检查成绩生成和选择，不让发布、重试、校验脚本的调整触发战斗。
const results = new Set(['benchPicks.json', 'seasonPicks.json'])
const calculation =
  /^(board(Round|Plan|Aggregate|Screen|Defense|Variants|Order|Tactic|Warehouse|RoleFeed|Roster)|board-(worker|outlook)\.|outlookRanking\.|scout[A-Z])/
function inputs(root: string, visit?: (file: string, text: string) => void) {
  const files = readdirSync(join(root, 'src/engine'), { recursive: true, encoding: 'utf8' })
    .filter(
      (name) =>
        /\.(?:[cm]?[tj]s|json)$/.test(name) &&
        !results.has(name) &&
        !/^(box[A-Z]|personalBox\.|boardDelivery\.|boardPatch\.|displayTerms\.)/.test(name),
    )
    .map((name) => 'src/engine/' + name)
  for (const name of readdirSync(join(root, 'scripts')))
    if (calculation.test(name) && name.endsWith('.ts')) files.push('scripts/' + name)
  if (!files.length) throw Error('规则源文件为空')
  const digest = createHash('sha256').update(String(version))
  for (const file of files.sort()) {
    const text = readFileSync(join(root, file), 'utf8')
    digest.update(JSON.stringify([file, hash(text)]))
    visit?.(file, text)
  }
  return digest.digest('hex')
}

export function readRuleSourceHash(root = project) {
  return inputs(root)
}

// 实关独有的规则。通用靶无实关机制，校准数据单独计入对应的输出和速通两列。
function modeOf(name: string) {
  if (/^(bossAS\d*|challengeAS(\d*Data)?)\./.test(name)) return 'as'
  if (/^challengePF(Data)?\./.test(name)) return 'pf'
  // challengeKing 的轮盘参数也供普通周本首领使用。Turbulence 包装器在所有战斗中构造。
  if (/^(challengePeak|peakRules|peakData)\./.test(name)) return 'king'
  if (/^(moc(Amphoreus|Legacy|Planarcadia|Penacony)?(Data)?|mocWeather\d+)\./.test(name)) return 'moc'
}

type RecordPart = (key: string, value: string) => void
function splitData(name: string, text: string, add: RecordPart) {
  const data = JSON.parse(text)
  if (/^(eidolonParams|eidolons|elationLevel11|mocSkill3)\.json$/.test(name)) {
    for (const [id, value] of Object.entries(data)) {
      if (!/^\d{4}$/.test(id)) return add('', JSON.stringify(data))
      add('hero=' + id, JSON.stringify(value))
    }
    return
  }
  if (name === 'catalog.json' && Array.isArray(data.characters)) {
    // 未上阵的阿哈也会读取基础速度。光锥、套装以及角色集合的结构变化同样按全局处理。
    data.characters = data.characters.map((row: { id: string }) => {
      if (!/^\d{4}$/.test(row.id) || row.id === '1511') return row
      add('hero=' + row.id, JSON.stringify(row))
      return row.id
    })
  }
  if (name === 'neutralCalibration.json') {
    for (const mode of ['moc', 'as', 'pf', 'king']) {
      if (!Object.hasOwn(data, mode)) continue
      add('target=' + mode, JSON.stringify(data[mode]))
      delete data[mode]
    }
  }
  if (/^challengeAS\d*Data\.json$/.test(name) && Array.isArray(data.stages)) {
    data.stages = data.stages.map((row: { season: string; floor: number; node: number }) => {
      const key = ['as', row.season, row.floor, row.node].join('-')
      add('node=' + key, JSON.stringify(row))
      return key
    })
  }
  add('', JSON.stringify(data))
}

// 只摘出可证明未携带该角色时不会执行的分支。条件、分发顺序、贯穿 case、共用辅助函数
// 留在公共指纹。按出现次序记录片段，防止同一角色两个分支互换却得到相同摘要。
function splitCode(name: string, code: string, add: RecordPart) {
  // 行动入口中独立的角色终结技分支。无此角色时整句不会执行，公共语句仍按原顺序核对。
  // 保留分支位置，移动到另一项触发效果前后也需要重测。带 else 或复合副作用的条件走全量。
  if (name === 'rotation.ts') {
    const ts: typeof import('typescript') = requireModule('typescript')
    const file = ts.createSourceFile(name, code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
    let shared = '',
      offset = 0
    function visit(node: Node) {
      if (ts.isIfStatement(node) && !node.elseStatement && ts.isBlock(node.parent)) {
        const owner = /^u\.id==="(\d{4})"&&ult$/.exec(node.expression.getText(file))
        if (owner) {
          const start = node.getStart(file)
          shared += code.slice(offset, start)
          add('hero=' + owner[1], shared.length + ':' + code.slice(start, node.end))
          offset = node.end
          return
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
    return add('', shared + code.slice(offset))
  }
  const table = /^(profiles|traces|techniques|(role|cone|attribute)Plans\d+)\.ts$/.test(name)
  const era = /^(planarcadia|amphoreus|penacony|auto[234])\.ts$/.test(name)
  if (!table && !era) return add('', code)
  const ts: typeof import('typescript') = requireModule('typescript')
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
  let cursor = 0
  const extract = (id: string, start: number, end: number) => {
    if (!/^\d{4}$/.test(id) || end <= start) return false
    add('', code.slice(cursor, start))
    add('hero=' + id, code.slice(start, end))
    cursor = end
    return true
  }
  function ends(statements: readonly Statement[]): boolean {
    const last = statements.at(-1)
    return (
      !!last &&
      (ts.isBreakStatement(last) ||
        ts.isReturnStatement(last) ||
        ts.isThrowStatement(last) ||
        (ts.isBlock(last) && ends(last.statements)))
    )
  }
  function visit(node: Node) {
    if (
      table &&
      ts.isPropertyAssignment(node) &&
      ts.isStringLiteral(node.name) &&
      ts.isVariableDeclaration(node.parent.parent) &&
      extract(node.name.text, node.initializer.getStart(file), node.end)
    )
      return
    if (era && ts.isCaseClause(node) && ts.isStringLiteral(node.expression)) {
      const parent = node.parent
      const prev = parent.clauses.indexOf(node) - 1
      if (
        /^(id|this\.team\[\w+\]\.id)$/.test(parent.parent.expression.getText(file)) &&
        (prev < 0 || ends(parent.clauses[prev].statements)) &&
        ends(node.statements) &&
        extract(node.expression.text, node.statements.pos, node.statements.end)
      )
        return
    }
    if (era && ts.isIfStatement(node)) {
      // 只取 && 最左端的正向检查；含 || 的条件不能据此推断队员一定在场。
      let check = node.expression
      while (
        ts.isBinaryExpression(check) &&
        check.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
      )
        check = check.left
      const guard = check.getText(file)
      const owner = /^id==="(\d{4})"$/.exec(guard) ?? /^this\.e\("(\d{4})"(?:,\d+)?\)$/.exec(guard)
      if (owner && extract(owner[1], node.thenStatement.getStart(file), node.thenStatement.end)) return
    }
    if (era && ts.isMethodDeclaration(node) && node.body) {
      // 处理以角色存活检查开头的独立动作，如晴空乐手登台。提前返回前的语句始终属公共指纹。
      const [lookup, guard, rest] = node.body.statements
      const owner =
        lookup && /^const (\w+)=this\.(?:owner|get)\("(\d{4})"\);$/.exec(lookup.getText(file))
      if (
        owner &&
        rest &&
        ts.isIfStatement(guard) &&
        !guard.elseStatement &&
        ts.isReturnStatement(guard.thenStatement)
      ) {
        let condition = guard.expression
        while (
          ts.isBinaryExpression(condition) &&
          condition.operatorToken.kind === ts.SyntaxKind.BarBarToken
        )
          condition = condition.left
        if (
          condition.getText(file) === owner[1] + '<0' &&
          extract(owner[2], rest.getStart(file), node.body.statements.end)
        )
          return
      }
    }
    // Amphoreus.charge 只向在场持有者回能。仅识别无副作用的数值参数。
    if (
      name === 'amphoreus.ts' &&
      ts.isCallExpression(node) &&
      node.expression.getText(file) === 'this.charge' &&
      node.arguments.length === 2
    ) {
      const [who, amount] = node.arguments
      if (
        ts.isStringLiteral(who) &&
        /^(?:(?:targets|n)\*)?[\d.]+$/.test(amount.getText(file)) &&
        extract(who.text, amount.getStart(file), amount.end)
      )
        return
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  add('', code.slice(cursor))
}

function checksum(parts: RuleSnapshot['parts']) {
  return hash(
    JSON.stringify(
      Object.keys(parts)
        .sort()
        .map((k) => [k, parts[k]]),
    ),
  )
}
export function readRuleSnapshot(root = project): RuleSnapshot {
  const builder: typeof import('esbuild') = requireModule('esbuild')
  const parts: RuleSnapshot['parts'] = {}
  const sourceHash = inputs(root, (file, text) => {
    const name = file.slice(file.lastIndexOf('/') + 1)
    const mode = modeOf(name)
    const pieces = new Map<string, string[]>()
    const add: RecordPart = (key, value) => {
      const scope = key || (mode ? 'mode=' + mode : '')
      const entries = pieces.get(scope) ?? []
      entries.push(value)
      pieces.set(scope, entries)
    }
    if (file.endsWith('.json')) splitData(name, text, add)
    else {
      const { code } = builder.transformSync(text, {
        loader: 'ts',
        target: 'esnext',
        minifyWhitespace: true,
        legalComments: 'none',
        charset: 'utf8',
      })
      splitCode(name, code, add)
    }
    for (const [key, values] of pieces)
      parts[file + (key ? '#' + key : '')] = hash(JSON.stringify(values))
  })
  return { version, sourceHash, parts, hash: checksum(parts) }
}

export function diffRuleSnapshots(
  before: RuleSnapshot | null | undefined,
  after: RuleSnapshot,
): RuleScope {
  const full = (changes: string[]): RuleScope => ({ full: true, heroes: [], nodes: [], changes })
  for (const s of [before, after]) {
    if (
      !s ||
      s.version !== version ||
      !s.parts ||
      !Object.keys(s.parts).length ||
      checksum(s.parts) !== s.hash
    )
      return full(['缺少有效的同版规则指纹'])
  }
  const previous = before!.parts
  const changes = [...new Set([...Object.keys(previous), ...Object.keys(after.parts)])]
    .filter((k) => previous[k] !== after.parts[k])
    .sort()
  const heroes = new Set<string>()
  const nodes = new Set<string>()
  for (const key of changes) {
    const scope = key.split('#')[1] ?? ''
    if (/^hero=\d{4}$/.test(scope)) heroes.add(scope.slice(5))
    else if (/^target=(as|moc|pf|king)$/.test(scope)) {
      nodes.add('rating-' + scope.slice(7))
      nodes.add('sprint-' + scope.slice(7))
    } else if (scope.startsWith('mode=') || scope.startsWith('node=')) {
      const { seasonTargets }: typeof import('../src/engine/seasonTargets') = requireModule(
        '../src/engine/seasonTargets.ts',
      )
      const targets = seasonTargets.filter(
        (t) => scope === 'mode=' + t.mode || scope === 'node=' + t.id,
      )
      if (!targets.length) return full(changes)
      for (const t of targets) nodes.add(t.id)
    } else return full(changes)
  }
  return { full: false, heroes: [...heroes].sort(), nodes: [...nodes].sort(), changes }
}

// 角色和节点的失效范围取并集。省略节点只判断这支队伍是否有需要重算的目标。
export function ruleAffected(scope: RuleScope, line: { team: readonly string[] }, node?: string) {
  return (
    scope.full ||
    line.team.some((id) => scope.heroes.includes(id)) ||
    (node == null ? scope.nodes.length > 0 : scope.nodes.includes(node))
  )
}
