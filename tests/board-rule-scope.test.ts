import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  diffRuleSnapshots,
  readRuleSnapshot,
  readRuleSourceHash,
  ruleAffected,
} from '../scripts/boardRuleScope'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'board-rules-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['scripts', 'src/engine', 'src/ui', 'public'])
    mkdirSync(join(root, dir), { recursive: true })
  const put = (file: string, text: string) =>
    writeFileSync(join(root, file.includes('/') ? file : 'src/engine/' + file), text)
  const snapshot = () => readRuleSnapshot(root)
  put('hits.ts', 'export function hits(n:number) {return n * 2}')
  return { put, root, snapshot }
}

test('战斗核心、计算脚本以及无法解释的旧快照都保守全量失效', (t) => {
  const { put, snapshot } = fixture(t)
  const base = snapshot()
  for (const before of [
    undefined,
    null,
    { ...base, version: 0 },
    { ...base, parts: { 'hits.ts': 'fake' } },
  ]) {
    assert.equal(diffRuleSnapshots(before, base).full, true)
  }
  put('hits.ts', 'export function hits(n:number) {return n * 1.5}')
  const current = snapshot()
  const scope = diffRuleSnapshots(base, current)
  assert.equal(scope.full, true)
  assert.deepEqual(scope.changes, ['src/engine/hits.ts'])
  put('scripts/boardRound.ts', 'export const seed = 2026')
  assert.equal(diffRuleSnapshots(current, snapshot()).full, true)
  assert.equal(ruleAffected(scope, { team: [] }, 'rating-as'), true)
})

test('源码快速检查与语义指纹分离，注释、类型标注、界面和榜分文件不会触发重算', (t) => {
  const { put, root, snapshot } = fixture(t)
  const base = snapshot()
  assert.equal(readRuleSourceHash(root), base.sourceHash)
  for (const file of [
    'src/ui/client.tsx',
    'public/team-scores.json',
    'benchPicks.json',
    'seasonPicks.json',
    'scripts/board-publish.ts',
    'scripts/board-control.ts',
    'scripts/board-replay-check.ts',
  ])
    put(file, '{}')
  assert.equal(readRuleSourceHash(root), base.sourceHash)
  put('hits.ts', '// 变更注释\nexport function hits(n: number): number { return n * 2; }')
  const current = snapshot()
  assert.notEqual(current.sourceHash, base.sourceHash)
  assert.equal(current.hash, base.hash)
  const scope = diffRuleSnapshots(base, current)
  assert.deepEqual(scope, { full: false, changes: [], heroes: [], nodes: [] })
  assert.equal(ruleAffected(scope, { team: ['1512'] }), false)
})

test('晴歌开局、缇宝回能、银狼强普与末日实关修改取并集，其他列保持可用', (t) => {
  const { put, snapshot } = fixture(t)
  const set = (v: number) => {
    put(
      'planarcadia.ts',
      `class Planarcadia {
      lively(i:number) { const j = this.get('1512'); if (j < 0 || this.music) return; this.rhythm += ${v} }
      move(id:string){ switch(id){ case '1501': break; case '1506': this.score(${v}); break } }
    }`,
    )
    put(
      'amphoreus.ts',
      `class Amphoreus { tribbieEnergy(attacker:number,targets:number) {
      if(this.team[attacker].id !== '1403') this.charge('1403',targets * ${v})
    } }`,
    )
    put(
      'challengeAS3023Data.json',
      JSON.stringify({
        stages: [
          { season: '3023', floor: 4, node: 1, hp: v },
          { season: '3023', floor: 4, node: 2, hp: 3 },
        ],
      }),
    )
  }
  set(1)
  const base = snapshot()
  set(2)
  const scope = diffRuleSnapshots(JSON.parse(JSON.stringify(base)), snapshot())
  assert.deepEqual(scope.heroes, ['1403', '1506', '1512'])
  assert.deepEqual(scope.nodes, ['as-3023-4-1'])
  assert.equal(scope.full, false)
  assert.equal(ruleAffected(scope, { team: ['1506'] }, 'rating-king'), true)
  assert.equal(ruleAffected(scope, { team: ['1402'] }, 'as-3023-4-1'), true)
  assert.equal(ruleAffected(scope, { team: ['1402'] }, 'as-3023-4-2'), false)
  assert.equal(ruleAffected(scope, { team: ['1402'] }), true)
})

test('独立终结技扣费按角色失效，触发顺序变化也会命中，公共及 else 分支仍全量复核', (t) => {
  const { put, snapshot } = fixture(t)
  const record = (code: string) => {
    put('rotation.ts', 'function act(u, ult) { start();' + code + 'end(); }')
    return snapshot()
  }
  const charge = 'if (u.id === "1506" && ult) pay(60);'
  const base = record('bonus();')
  const early = record(charge + 'bonus();')
  const late = record('bonus();' + charge)
  for (const before of [base, late]) {
    const scope = diffRuleSnapshots(before, early)
    assert.equal(scope.full, false)
    assert.deepEqual(scope.heroes, ['1506'])
    assert.equal(ruleAffected(scope, { team: ['1502', '1511'] }), false)
  }
  for (const code of [
    charge + 'bonus(1);',
    charge + 'else pay(1);bonus();',
    'if (u.id === "1506" || ult) pay(60);bonus();',
  ]) {
    assert.equal(diffRuleSnapshots(early, record(code)).full, true)
  }
})

test('角色参数、技能和遗器配置仅命中含该角色的队伍。未知公共逻辑不根据出现过的角色编号猜测', (t) => {
  const { put, snapshot } = fixture(t)
  const set = (v: number) => {
    put(
      'catalog.json',
      JSON.stringify({
        characters: [
          { id: '1512', spd: v },
          { id: '1511', spd: 94 },
        ],
      }),
    )
    put('rolePlans4.ts', `export const rolePlans4 = {'1501':[ {crit:${v}} ]}`)
    put('eidolonParams.json', JSON.stringify({ '1408': { basic: { base: [v] } } }))
    put(
      'penacony.ts',
      `class Penacony { open() {if (this.e('1223',1) && this.alive()) this.energy += ${v}} }`,
    )
  }
  set(1)
  const base = snapshot()
  set(2)
  const current = snapshot()
  const scope = diffRuleSnapshots(base, current)
  assert.equal(scope.full, false)
  assert.deepEqual(scope.heroes, ['1223', '1408', '1501', '1512'])
  assert.equal(ruleAffected(scope, { team: ['1414'] }), false)
  put('penacony.ts', "export const op = (id:string)=> id === '1223' ? 0 : 10")
  assert.equal(diffRuleSnapshots(current, snapshot()).full, true)
})

test('仓库光锥、队外阿哈、共享行动与可能贯穿的 case 均不能仅按角色过滤', (t) => {
  const { put, snapshot } = fixture(t)
  for (const [file, code] of [
    ['catalog.json', '{"characters":[{"id":"1511","spd":94}]}'],
    ['catalog.json', '{"cones":[{"id":"23065","spd":94}]}'],
    [
      'planarcadia.ts',
      'class Planarcadia { speed(){if (this.e("1511") || this.offTeamBase) return 94} }',
    ],
    ['planarcadia.ts', 'function run(id:string){switch(id){case "1502":case "1506":return 94}}'],
    [
      'planarcadia.ts',
      'function run(id:string){switch(id){case "1502":console.log(1);case "1506":return 94}}',
    ],
    ['warehouse.ts', 'export const offTeamBase = 94'],
    ['challengeKing.ts', 'export const kingBossTuning = {misfirePunchline:94}'],
    ['turbulence.ts', 'export class Turbulence { loss(){return 94} }'],
  ]) {
    put(file, code)
    const before = snapshot()
    put(file, code.replaceAll('94', '95'))
    assert.equal(diffRuleSnapshots(before, snapshot()).full, true, file)
  }
})

test('关卡规则按当前赛期分路，校准面板只重算同玩法输出和速通', (t) => {
  const { put, snapshot } = fixture(t)
  put('bossAS3023.ts', 'export const armor=10')
  put('neutralCalibration.json', '{"pf":{"level":90},"as":{"level":90}}')
  const base = snapshot()
  put('bossAS3023.ts', 'export const armor=8')
  put('neutralCalibration.json', '{"pf":{"level":95},"as":{"level":90}}')
  const scope = diffRuleSnapshots(base, snapshot())
  assert.equal(scope.full, false)
  assert.deepEqual(scope.nodes, ['as-3023-4-1', 'as-3023-4-2', 'as-3023-4-3', 'rating-pf', 'sprint-pf'])
  assert.equal(ruleAffected(scope, { team: [] }, 'rating-as'), false)
})
