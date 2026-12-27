#!/usr/bin/env python3
"""仅复核 2.0 至 2.7 的小行迹、技能两档参数及星魂升级表。默认离线，只读引擎。"""
from __future__ import annotations

import argparse
import concurrent.futures
import json
import re
from collections import Counter
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

if __package__:
    from .rebuild import AMPHOREUS, PENACONY, REV, fetch
else:
    from rebuild import AMPHOREUS, PENACONY, REV, fetch

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parents[1] / 'src' / 'engine'
REFERENCE = HERE / 'penacony-reference.json'
IDS = tuple(str(code) for batch in PENACONY['characters'] for code in batch)
TABLES = ('characters', 'character_ranks', 'character_skills', 'character_skill_trees')
ENHANCED = {'1306', '1307', '1310'}
@dataclass(frozen=True)
class Batch:
    major: int
    name: str
    ids: tuple[str, ...]
    enhanced: frozenset[str]
    character_count: int
    skill_count: int
    empty: frozenset[tuple[str, str]]

    @property
    def reference(self):
        return HERE / (self.name + '-reference.json')


SECOND = Batch(2, 'penacony', IDS, frozenset(ENHANCED), 20, 97,
               frozenset(('1317', str(k)) for k in range(14, 18)))
THIRD = Batch(3, 'amphoreus',
              tuple(str(code) for batch in AMPHOREUS['characters'] for code in batch),
              frozenset(), 18, 127,
              frozenset({('8007','09'), ('1413','m05'), ('1415','m05')}))

ALIASES = {'01': 'basic', '02': 'skill', '03': 'ult', '04': 'talent'}
ATTR = {
    'HPAddedRatio': 'hpPct', 'AttackAddedRatio': 'atkPct', 'DefenceAddedRatio': 'defPct',
    'CriticalChanceBase': 'crit', 'CriticalDamageBase': 'cd', 'SpeedDelta': 'spd',
    'StatusProbabilityBase': 'ehr', 'StatusResistanceBase': 'res',
    'BreakDamageAddedRatioBase': 'break', 'HealRatioBase': 'heal',
}


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def verify(a, b, label):
    if a != b:
        raise ValueError(f'{label} 不一致。实际 {a!r}，预期 {b!r}')


def collect(directory=None, batch=SECOND):
    """从四张公开表抽取必要的事实字段。排除描述、图像路径和非目标角色。"""
    def get(table):
        if directory is None:
            return fetch(REV, table)
        return read(directory / (table + '.json'))

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        chars, ranks, skills, nodes = pool.map(get, TABLES)
    rows = {}
    skipped = set()
    for code in batch.ids:
        # 2.x 前缀 1 表示强化分支，3.x 同样的前缀指向忆灵技能。
        prefix = ('1' if code in batch.enhanced else '') + code
        prefixes = {prefix: ''}
        if batch.major == 3:
            prefixes['1' + code] = 'm'

        def skill_key(raw):
            return prefixes[raw[:-2]] + raw[-2:]
        minor = []
        for n in range(201, 211):
            key = prefix + str(n)
            verify(key in chars[code]['skill_trees'], True, key + ' 行迹归属')
            (level,) = nodes[key]['levels']
            (prop,) = level['properties']
            minor.append([prop['type'], prop['value']])
        stars = []
        for k in range(1, 7):
            star = ranks[prefix + f'{k:02d}']
            upgrades = {skill_key(q['id']): q['num'] for q in star['level_up_skills']}
            stars.append([star['name'], upgrades])
        params = {}
        for key, skill in skills.items():
            if key[:-2] not in prefixes or skill['max_level'] <= 1:
                continue
            suffix = skill_key(key)
            values = skill['params']
            # 空占位项没有可供计算的参数。遐蝶 m10、m11 为逐级相同的常量。
            if not any(values):
                skipped.add((code, suffix))
                continue
            if code == '1407' and suffix in ('m10', 'm11'):
                verify(values, [[0.25]] * 10, key + ' 固定值')
                continue
            # Archer 普攻最大等级为 9，仍与其他普攻一样取满行迹 6 级和星魂提升后的 7 级。
            verify(skill['max_level'] in (9, 10, 15), True, key + ' 技能等级上限')
            base = 6 if skill['max_level'] in (9, 10) else 10
            plus = 7 if base == 6 else 12
            params[suffix] = [base, values[base - 1], values[plus - 1]]
        rows[code] = {'prefix': prefix, 'element': chars[code]['element'],
                      'nodes': minor, 'ranks': stars, 'skills': params}
    verify(skipped, batch.empty, '空参数占位项')
    return {'revision': REV, 'rows': rows}


def derive(reference, batch=SECOND):
    """按节点相加，按星魂对技能编码的等级增量选择进阶参数。"""
    verify(reference['revision'], REV, '索引版本')
    verify(set(reference['rows']), set(batch.ids), f'{batch.major}.x 角色编号')
    verify(len(batch.ids), batch.character_count, f'{batch.major}.x 形态数量')
    traces, params, ranks = {}, {}, {}
    for code in batch.ids:
        row = reference['rows'][code]
        prefix = ('1' if code in batch.enhanced else '') + code
        verify(row['prefix'], prefix, code + ' 强化分支')
        verify(len(row['nodes']), 10, code + ' 行迹节点数')
        attrs = {**ATTR, row['element'] + 'AddedRatio': 'bonus'}
        total = Counter()
        for name, value in row['nodes']:
            attr = attrs[name]
            total[attr] += Decimal(str(value)) * (1 if attr == 'spd' else 100)
        traces[code] = {attr: float(value) for attr, value in total.items()}
        verify(len(row['ranks']), 6, code + ' 星魂数量')
        ranks[code] = []
        level_up = {}
        for tier, (name, increases) in enumerate(row['ranks'], 1):
            core = {}
            for key, step in increases.items():
                if tier not in (3, 5) or key in level_up:
                    raise ValueError(f'{code} 技能 {key} 升级阶数异常')
                level_up[key] = (tier, step)
                if key in ALIASES:
                    core[ALIASES[key]] = step
            ranks[code].append({'name': name, **({'levels': core} if core else {})})
        params[code] = {}
        for suffix, (level, normal, upgraded) in row['skills'].items():
            tier, step = level_up[suffix]
            verify((level, step) in ((6, 1), (10, 2)), True, code + '/' + suffix + ' 等级')
            verify(len(upgraded), len(normal), code + '/' + suffix + ' 参数列数')
            params[code][ALIASES.get(suffix, suffix)] = {
                'base': normal, 'up': upgraded, 'eidolon': tier,
            }
        verify(set(ALIASES.values()) <= set(params[code]), True, code + ' 四项常规技能')
    verify(sum(map(len, params.values())), batch.skill_count, '技能行数')
    return traces, params, ranks


def trace_rows(path, batch=SECOND):
    # 只接受数值对象，不执行 TypeScript。兼容生成脚本与 Prettier 的键名和换行。
    source = path.read_text(encoding='utf-8').split('export const traces', 1)[1].split(
        'export const mainStats5Max', 1)[0]
    result = {}
    for code, body in re.findall(r"""['"](\d{4})['"]\s*:\s*\{([^{}]+)\}""", source):
        if code not in batch.ids:
            continue
        if code in result:
            raise ValueError(f'小行迹编号重复 {code}')
        body = re.sub(r"""['"]?([a-zA-Z]+)['"]?\s*:""", r'"\1":', body.strip().rstrip(','))
        result[code] = json.loads('{' + body + '}')
    return result


def check(engine, tables, batch=SECOND):
    traces, params, ranks = tables
    db = read(engine / 'catalog.json')
    verify({r['id'] for r in db['characters'] if r['release'].startswith(f'{batch.major}.')},
           set(batch.ids), f'已上线 {batch.major}.x 角色范围')
    actual = trace_rows(engine / 'traces.ts', batch)
    skills = read(engine / 'eidolonParams.json')
    stars = read(engine / 'eidolons.json')
    for code in batch.ids:
        verify(actual.get(code), traces[code], code + ' 小行迹')
        verify(set(skills.get(code, {})), set(params[code]), code + ' 技能编码')
        for key, expected in params[code].items():
            verify(skills[code][key], expected, code + '/' + key + ' 技能参数')
        # 描述由项目编写，校验只对照星魂名称和等级，不覆盖解释文本。
        observed = [{k: v for k, v in entry.items() if k in ('name', 'levels')}
                    for entry in stars.get(code, [])]
        verify(observed, ranks[code], code + ' 星魂升级表')


def main(batch=SECOND):
    cli = argparse.ArgumentParser(description=f'仅复核 {batch.major}.x 角色的小行迹、技能参数与星魂。')
    src = cli.add_mutually_exclusive_group()
    src.add_argument('--source-dir', type=Path, help='本地 index_min/cn 目录')
    src.add_argument('--online', action='store_true', help='从固定提交重新提取')
    cli.add_argument('--engine-dir', type=Path, default=ENGINE, help='待核对的引擎目录')
    cli.add_argument('--check', action='store_true', help='核对引擎，未指定输出时默认启用')
    cli.add_argument('--output', type=Path, help='仅导出带版本标识的独立片段')
    args = cli.parse_args()
    reference = collect(args.source_dir, batch) if args.source_dir or args.online else read(batch.reference)
    tables = derive(reference, batch)
    if args.check or not args.output:
        if args.source_dir or args.online:
            saved = read(batch.reference)
            verify(saved['revision'], reference['revision'], '离线资料版本')
            for code in batch.ids:
                verify(saved['rows'][code], reference['rows'][code], code + ' 离线资料')
        check(args.engine_dir, tables, batch)
        n = len(batch.ids)
        print(f'{batch.major}.x 核对通过，{n} 个角色形态，{10*n} 个小行迹节点，'
              f'{batch.skill_count} 行两档参数，{6*n} 阶星魂名称与升级关系')
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
        names = [batch.name + '-reference'] + [f'{name}-{batch.major}' for name in ('traces','params','ranks')]
        for name, data in zip(names, (reference, *tables)):
            path = args.output / (name + '.json')
            path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n',
                            encoding='utf-8')
        print(f'已在独立目录导出 {batch.major}.x 资料', args.output)


if __name__ == '__main__':
    main()
