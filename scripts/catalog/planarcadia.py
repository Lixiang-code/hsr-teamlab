#!/usr/bin/env python3
"""校验 4.0 至 4.8 小行迹、技能两档及欢愉技中间档。默认只读本地数值表。"""
from __future__ import annotations

import argparse
import concurrent.futures
import json
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

if __package__:
    from .rebuild import PLANARCADIA, REV, fetch
    from .penacony import ALIASES, ATTR, ENGINE, TABLES, Batch, check, read, verify
else:
    from rebuild import PLANARCADIA, REV, fetch
    from penacony import ALIASES, ATTR, ENGINE, TABLES, Batch, check, read, verify


FOURTH = Batch(4, 'planarcadia',
               tuple(str(code) for ids in PLANARCADIA['characters'] for code in ids),
               frozenset(), 16, 96, frozenset({('1506', '10'), ('1506', '12'), ('1506', '18')}))
# 4.8 尚未进入 4.7 的固定索引。按资料页 201 至 210 的面板节点依次排列，百分数为百分点。
SUPPLEMENT = {
    '1514': (('crit', 2.7), ('bonus', 3.2), ('crit', 2.7), ('spd', 2), ('crit', 4),
             ('bonus', 4.8), ('crit', 4), ('spd', 3), ('bonus', 6.4), ('crit', 5.3)),
    '1515': (('bonus', 3.2), ('atkPct', 4), ('bonus', 3.2), ('spd', 2), ('bonus', 4.8),
             ('atkPct', 6), ('bonus', 4.8), ('spd', 3), ('atkPct', 8), ('bonus', 6.4)),
}
# 额外动作按其行迹依附项升级。151405 依赖天赋 1514004，不能随普攻升阶。
EXTRA = {
    '1514': {'08': 'basic', '05': 'talent'},
    '1515': {'08': 'basic', '12': 'basic'},
}
# 29 为命途升格两档。其余是无独立星魂等级的分支，不能当成常规星魂升阶。
NO_RANK = {
    ('1501', '10'), ('1503', '08'), ('1503', '10'), ('1507', '09'), ('1509', '09'),
    *((code, '29') for code in ('1501','1502','1503','1505','1506','1511','1513','8009')),
}


def supplemental_traces(code):
    totals = Counter()
    for attr, value in SUPPLEMENT[code]:
        totals[attr] += Decimal(str(value))
    return totals


def indexed_traces(chars, nodes, code):
    mapping = {**ATTR, 'ElationDamageAddedRatioBase': 'elation',
               chars[code]['element'] + 'AddedRatio': 'bonus'}
    totals = Counter()
    for num in range(201, 211):
        key = code + str(num)
        verify(key in chars[code]['skill_trees'], True, key + ' 行迹归属')
        (level,) = nodes[key]['levels']
        (prop,) = level['properties']
        attr = mapping[prop['type']]
        totals[attr] += Decimal(str(prop['value'])) * (1 if attr == 'spd' else 100)
    return totals


def local():
    data = read(FOURTH.reference)
    for name in ('traces', 'params', 'ranks'):
        verify(set(data[name]), set(FOURTH.ids), '4.x ' + name + ' 目录范围')
    verify(sum(map(len, data['params'].values())), FOURTH.skill_count, '常规技能参数总行数')
    verify(sum(map(len, data['level11'].values())), 10, '欢愉技 11 级行数')
    for code in FOURTH.ids:
        ranks = data['ranks'][code]
        verify(len(ranks), 6, code + ' 星魂数量')
        v = data['params'][code]
        verify(set(ALIASES.values()).issubset(v), True, code + ' 四技能')
        verify(set(data['level11'].get(code,{})), set(v) & {'20', '21'}, code + ' 中间档')
        for suffix, row in v.items():
            label = code + '/' + suffix
            verify(row['eidolon'] in (3, 5), True, label + ' 升级阶数')
            verify(len(row['base']), len(row['up']), label + ' 参数列数')
            if suffix in ('20', '21'):
                verify(len(data['level11'][code][suffix]), len(row['base']), label + ' 11 级参数列数')
                verify(row['eidolon'], 5, label + ' 最高档星魂')
            if code in EXTRA:
                parent = EXTRA[code].get(suffix, suffix)
                levels = ranks[row['eidolon']-1]['levels']
                verify(levels.get(parent), 1 if parent=='basic' else 2, label + ' 行迹依附')
        if code in SUPPLEMENT:
            verify({key:float(v) for key,v in supplemental_traces(code).items()},
                   data['traces'][code], code + ' 4.8 行迹')
    return data


def collect(directory, source):
    def table(name):
        return read(directory / (name+'.json')) if directory else fetch(REV,name)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        chars, ranks, skills, nodes = pool.map(table, TABLES)
    empty, omitted = set(), set()
    result = {'traces': {}, 'params': {}, 'ranks': {}, 'level11': {}}
    for code in FOURTH.ids:
        if code in SUPPLEMENT:
            for k in ('traces','params','ranks'):
                result[k][code] = source[k][code]
            continue
        result['traces'][code] = {k: float(v) for k,v in indexed_traces(chars,nodes,code).items()}
        upgrades = defaultdict(list)
        rows = []
        for tier in range(1,7):
            eid = ranks[code+f'{tier:02d}']
            base = {}
            for skill in eid['level_up_skills']:
                uid, step = skill['id'], skill['num']
                upgrades[uid].append((tier,step))
                if uid[:-2]==code and uid[-2:] in ALIASES:
                    base[ALIASES[uid[-2:]]] = step
            rows.append({'name': eid['name'], 'levels': base or None})
        result['ranks'][code] = rows
        selected = {}
        for uid, skill in skills.items():
            if uid[:-2] not in (code,'1'+code) or skill['max_level']<=1:
                continue
            key = ('m' if uid[:-2]!=code else '') + uid[-2:]
            values = skill['params']
            if not upgrades[uid]:
                omitted.add((code,key))
                continue
            if not any(values):
                empty.add((code,key))
                continue
            verify(skill['max_level'] in (10,15), True, uid + ' 技能等级上限')
            base_level = 6 if skill['max_level']==10 else 10
            n = sum(delta for _, delta in upgrades[uid])
            verify((base_level,n) in ((6,1),(10,2)), True, uid + ' 技能升阶数')
            if len(upgrades[uid])>1:
                verify(upgrades[uid], [(3,1),(5,1)], uid + ' 双阶升级')
                result['level11'].setdefault(code,{})[key] = values[10]
            selected[ALIASES.get(key,key)] = {
                'base': values[base_level-1], 'up': values[base_level+n-1],
                'eidolon': upgrades[uid][-1][0],
            }
        result['params'][code] = selected
    verify(empty, FOURTH.empty, '4.x 空行')
    verify(omitted, NO_RANK, '4.x 无独立升阶项')
    return result


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    source = cli.add_mutually_exclusive_group()
    source.add_argument('--source-dir', type=Path, help='固定版本 index_min/cn 目录')
    source.add_argument('--online', action='store_true', help='联网重新提取固定 4.7 表。4.8 沿用本地补录。')
    cli.add_argument('--check', action='store_true', help='与引擎数值比较，不更改引擎')
    cli.add_argument('--output', type=Path, help='将复核结果写入指定目录')
    cli.add_argument('--engine-dir', type=Path, default=ENGINE)
    args = cli.parse_args()
    offline = local()
    data = collect(args.source_dir,offline) if args.online or args.source_dir else offline
    if args.check or not args.output:
        for name in data:
            for code,value in data[name].items():
                verify(value, offline[name][code], f'{code} {name} 对照固定索引')
        tiers = {i:[{k:x for k,x in r.items() if x is not None} for r in rows]
                 for i,rows in data['ranks'].items()}
        check(args.engine_dir,(data['traces'],data['params'],tiers),FOURTH)
        verify(read(args.engine_dir/'elationLevel11.json'),data['level11'],'4.x 欢愉技中间档')
        print('4.x 核对通过，16 个角色形态，160 个小行迹节点，96 行两档参数，'
              '另有 10 行欢愉技中间档和 96 阶星魂名称与升级关系')
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
        for name,rows in data.items():
            path = args.output / (name+'-4.json')
            path.write_text(json.dumps(rows, ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

if __name__=='__main__':
    main()
