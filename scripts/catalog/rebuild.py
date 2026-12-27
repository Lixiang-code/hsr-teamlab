#!/usr/bin/env python3
"""重建基础属性与上线批次。仅保留分析所需事实字段。"""
from __future__ import annotations

import argparse
import concurrent.futures
import json
import time
import urllib.request
from pathlib import Path

# 早期索引可能包含正式推出前的条目，发行批次另据版本新增内容表核对。
HISTORY = {
    '1.0': '6bd6bb2151b027b4f8b2d07c4ff13344371d6ff7',
    '1.1': '0b4922357e0faafe5a6593f1375bcef6574d33fe',
    '1.2': '49b0d3031e1d35c5cba936233af3a33a7237e8c9',
    '1.3': 'a9b9342b0a6f6860eb3af4763dd7b7032cf07282',
    '1.4': '72d2a593f6311b36f2b3a66999ea4db6cdb5b88a',
    '1.5': '600a52380c37a1358906bf92d0c120ca439d05da',
    '1.6': 'bbe4da36a0e17410267c4dc53ada41716dee813f',
}
REV = '03907e798b46f9eb109a1f882055cdf49ce3d374'
FAMILY = {'characters': 'characters', 'light_cones': 'cones', 'relic_sets': 'sets'}
TABLES = [*FAMILY, 'character_promotions', 'light_cone_promotions', 'paths', 'elements']
ATTR = ['hp', 'atk', 'def']

def fetch(rev, table):
    url = f'https://raw.githubusercontent.com/Mar-7th/StarRailRes/{rev}/index_min/cn/{table}.json'
    for i in range(3):
        try:
            with urllib.request.urlopen(url, timeout=30) as response:
                return json.load(response)
        except (OSError, ValueError):
            if i == 2:
                raise
            time.sleep(i + 1)

def history():
    previous = {key: set() for key in FAMILY.values()}
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        pending = {(version, key):pool.submit(fetch, rev, table)
            for version, rev in HISTORY.items() for table, key in FAMILY.items()}
        for (version, key), future in pending.items():
            records = future.result()
            ids = set(records)
            print(version, key, '总数', len(ids), '新增', sorted(ids - previous[key]),
                  '移除', sorted(previous[key] - ids))
            previous[key] = ids

# 按首次可获取版本分组，开拓者的同一命途只保留一条。
BATCHES = {
    'characters': [
        (1001,1002,1003,1004,1008,1009,1013,1101,1102,1103,1104,1105,1106,
         1107,1108,1109,1201,1202,1204,1206,1209,1211,8001,8003),
        (1006,1203,1207), (1005,1111,1205), (1110,1208,1213), (1112,1210,1212),
        (1215,1217,1302), (1214,1303,1305),
    ],
    'cones': [
        (*range(20000,20021), *range(21000,21035), *range(23000,23006),
         23010,23012,23013,24000,24001,24002),
        (22000,23007,23008), (23006,23009), (23011,23015,24003), (23014,23016),
        (22001,23017,23018), (23019,23020),
    ],
    'sets': [
        (*range(101,113), *range(301,309)), (), (113,114,309,310), (), (),
        (115,116,311,312), (),
    ],
}

PENACONY = {
    'characters': [
        (1306,1307,1312), (1301,1304,1308), (1309,1315,8005), (1310,1314),
        (1218,1221,1224), (1220,1222,1223), (1317,), (1225,1313),
    ],
    'cones': [
        (*range(21035,21043),23021,23022), (21043,23023,23024), (21044,22002,23026,23027),
        (21045,23025,23028,24004), (21046,23029,23030), (21047,23031,23032),
        (21048,22003,23033), (23034,23035),
    ],
    'sets': [
        (117,118), (313,314), (), (119,120,315,316), (), (317,318), (121,122), (),
    ],
}

AMPHOREUS = {
    'characters': [
        (1401,1402,8007), (1403,1404), (1405,1407), (1406,1409),
        (1014,1015,1408), (1410,1412), (1413,1414), (1415,), (1321,),
    ],
    'cones': [
        (20021,20022,21050,21051,21052,23036,23037), (23038,23039,24005),
        (22004,23040,23041), (23042,23043),
        (*range(21053,21059),21060,21061,21062,23044,23045,23046),
        (22005,23047,23048), (23049,23051), (22006,23052), (23050,),
    ],
    'sets': [
        (123,124), (319,320), (), (125,126), (321,322), (), (127,128), (323,324), (),
    ],
}

PLANARCADIA = {
    'characters': [
        (1501,1502), (1504,), (1505,1506,8009), (1507,), (1508,1509,1510),
        (1512,1513), (1503,), (1511,), (1514,1515),
    ],
    'cones': [
        (20023,20024,21064,21065,23053,23054), (23056,24006), (22007,23057,23058),
        (23059,), (23060,23061,23062), (21066,22008,23063,23064),
        (23055,), (22009,23065), (23066,23067),
    ],
    'sets': [
        (129,130), (325,326), (), (131,132), (327,328), (), (133,134), (329,330), (),
    ],
}

def release_map(kind):
    return {str(i): f'{major}.{v}' for major, batches in enumerate([BATCHES,PENACONY,AMPHOREUS,PLANARCADIA],1)
            for v, ids in enumerate(batches[kind]) for i in ids}

def stats(values, release):
    assert len(values) == 7
    growth = {}
    for key in ATTR:
        base = [v[key]['base'] for v in values]
        step = values[0][key]['step']
        assert all(v[key]['step'] == step for v in values)
        growth[key] = [*base, step]
    result = {key: round(nums[6] + 79 * nums[7], 6) for key, nums in growth.items()}
    if release != '2+':
        result['growth'] = growth
    return result

def build():
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        data = dict(zip(TABLES, pool.map(lambda table: fetch(REV, table), TABLES)))
    result = {
        'source': f'https://github.com/Mar-7th/StarRailRes/tree/{REV}/index_min/cn',
        'version': '4.7.0 + 4.8 增补',
        'supplements': ['https://sr.appfeng.com/' + part for part in
            ('character/1514','character/1515','lightCone/23066','lightCone/23067')],
    }
    for src, kind in FAMILY.items():
        releases = release_map(kind)
        items = result[kind] = []
        for code, record in data[src].items():
            assert code == str(record['id'])
            name = record['name'].replace('•', '·')
            release = releases.get(code, '2+')
            row = dict(id=code, name=name, release=release)
            if kind == 'sets':
                row.update(kind='planar' if len(record['properties']) == 1 else 'cavern')
            else:
                path = data['paths'][record['path']]['name']
                row.update(path=path, rarity=record['rarity'])
                if kind == 'characters':
                    values = data['character_promotions'][code]['values']
                    if name == '{NICKNAME}':
                        if int(code) % 2 == 0:
                            assert values == data['character_promotions'][str(int(code)-1)]['values']
                            continue
                        row['name'] = '开拓者·' + path
                    if code == '1224':
                        row['name'] = '三月七·巡猎'
                    row.update(element=data['elements'][record['element']]['name'],
                               spd=values[-1]['spd']['base'], taunt=values[-1]['taunt']['base'],
                               maxEnergy=record['max_sp'])
                else:
                    values = data['light_cone_promotions'][code]['values']
                row.update(stats(values, release))
            items.append(row)
    # 4.8 的独立表暂未进入固定索引。逐属性对照 1、20 至 70 突破前后、80 级的面板，
    # 以同一类别中所有档位都相符的已有曲线还原小数。来源与假设见目录说明。
    def supplement(kind, code, name, path, refs, **kwargs):
        mapping = 'character_promotions' if kind == 'characters' else 'light_cone_promotions'
        release = release_map(kind)[str(code)]
        rows = [{key:data[mapping][str(ref)]['values'][n][key]
                 for key,ref in zip(ATTR,refs)} for n in range(7)]
        result[kind].append(dict(id=str(code),name=name,release=release,path=path,rarity=5,
                                 **kwargs,**stats(rows,release)))
    supplement('characters',1514,'艾莲','毁灭',(1304,1003,1101),
               element='冰',spd=96,taunt=125,maxEnergy=240)
    supplement('characters',1515,'耀嘉音','同谐',(1014,1303,1006),
               element='量子',spd=99,taunt=100,maxEnergy=240)
    supplement('cones',23066,'雨天请勿排班','毁灭',(20001,23000,21030))
    supplement('cones',23067,'闪亮如她','同谐',(20001,23000,21030))
    for key in FAMILY.values():
        result[key].sort(key=lambda r: (r['release'], int(r['id'])))
        assert set(release_map(key)) == {r['id'] for r in result[key]}
    return result

def check(catalog):
    for kind, total, first, second, third, fourth in [('characters',96,42,20,18,16),
                                             ('cones',174,83,32,35,24),('sets',64,28,12,12,12)]:
        rows = catalog[kind]
        assert len({row['id'] for row in rows}) == len(rows) == total
        early = [r for r in rows if r['release'] != '2+']
        assert len(early) == first + second + third + fourth
        assert sum(r['release'].startswith('1.') for r in early) == first
        assert sum(r['release'].startswith('2.') for r in early) == second
        assert sum(r['release'].startswith('3.') for r in early) == third
        assert sum(r['release'].startswith('4.') for r in early) == fourth
        print(kind, '总计', total, '其中 1.x', first, '2.x', second, '3.x', third, '4.x', fourth)
        for r in rows:
            assert r['name'] and '{' not in r['name']
            assert r['release'] == release_map(kind).get(r['id'], '2+')
            if kind == 'characters':
                assert r['spd'] > 0
                if r['id']=='1407':
                    assert r['maxEnergy'] is None  # 遐蝶使用新蕊，不补造普通能量上限
                elif r['release']!='2+':
                    assert r['maxEnergy']>0
            if r['release'] != '2+' and kind != 'sets':
                for key, nums in r['growth'].items():
                    assert len(nums) == 8
                    assert round(nums[6] + 79*nums[7], 6) == r[key]
    assert sum(s['kind']=='planar' and s['release']!='2+' for s in catalog['sets']) == 30
    db = {r['id']:r for r in catalog['characters']}
    assert db['1001']['atk'] == 511.56 and db['1001']['spd'] == 101
    assert db['1102']['spd'] == 115 and db['1101']['spd'] == 99
    assert db['8001']['path'] == '毁灭' and db['8003']['path'] == '存护' and db['8005']['path'] == '同谐'
    assert db['8007']['path'] == '记忆' and db['1414']['name'] == '丹恒·腾荒'

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--history', action='store_true', help='在线对比 1.0 到 1.6 的索引差异')
    mode.add_argument('--check', action='store_true', help='离线校验本地文件')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[2] / 'src' / 'engine' / 'catalog.json')
    args = parser.parse_args()
    if args.history:
        history()
    elif args.check:
        check(json.loads(args.output.read_text(encoding='utf-8')))
    else:
        catalog = build()
        check(catalog)
        args.output.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',',':'))+'\n',encoding='utf-8')
