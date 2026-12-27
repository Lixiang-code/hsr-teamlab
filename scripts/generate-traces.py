"""从固定公开目录核对小行迹及五星满级主词条。"""
import argparse
import concurrent.futures
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path
from catalog.rebuild import REV, fetch
from catalog.penacony import ENHANCED, SECOND, THIRD, derive, read
from catalog.planarcadia import FOURTH, SUPPLEMENT, local, indexed_traces, supplemental_traces

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, default=ROOT.parent/'src'/'engine'/'traces.ts',
                    help='行迹输出文件。核对时可指定临时文件')
args = parser.parse_args()
assert REV == '03907e798b46f9eb109a1f882055cdf49ce3d374'
db = json.loads((ROOT.parent / 'src' / 'engine' / 'catalog.json').read_text(encoding='utf-8'))
early = [r for r in db['characters'] if r['release'].startswith('1.')]
assert len(early) == 42
# 旧生成器会整表写出。缺少任一批次即停止，避免把后续已接入的行迹静默删除。
expected = {}
published = list(early)
for batch in (SECOND, THIRD):
    subset = [r for r in db['characters'] if r['release'].startswith(f'{batch.major}.')]
    from_reference, _, _ = derive(read(batch.reference), batch)
    if len(subset) != len(from_reference) or {r['id'] for r in subset} != set(from_reference):
        raise ValueError(f'{batch.major}.x 目录缺项，未写出行迹')
    expected.update(from_reference)
    published.extend(subset)
fourth = [r for r in db['characters'] if r['release'].startswith('4.')]
if len(fourth) != FOURTH.character_count or {r['id'] for r in fourth} != set(FOURTH.ids):
    raise ValueError('4.x 目录缺项，未写出行迹')
expected.update(local()['traces'])
published.extend(fourth)
if len(published) != len(db['characters']):
    raise ValueError('存在生成器尚未识别的批次，未写出行迹')
mappings = {
    'HPAddedRatio': 'hpPct', 'AttackAddedRatio': 'atkPct', 'DefenceAddedRatio': 'defPct',
    'CriticalChanceBase': 'crit', 'CriticalDamageBase': 'cd', 'SpeedDelta': 'spd',
    'StatusProbabilityBase': 'ehr', 'StatusResistanceBase': 'res', 'BreakDamageAddedRatioBase': 'break',
}
extra = {
    'SPRatioBase': 'err', 'HealRatioBase': 'heal', 'HPDelta': 'hp', 'AttackDelta': 'atk',
    **{k + 'AddedRatio': 'bonus' for k in ('Physical', 'Wind', 'Ice', 'Fire', 'Thunder', 'Quantum', 'Imaginary')},
}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    chars, nodes, affixes = pool.map(lambda t: fetch(REV,t), ('characters','character_skill_trees','relic_main_affixes'))

def n(v):
    return format(v.normalize(),'f')

def total(c, enhanced):
    code = c['id']
    base = chars[code]
    prefix = ('1' if enhanced else '') + code
    valid_keys = {**mappings, base['element']+'AddedRatio':'bonus'}
    values = Counter()
    for pos in range(201,211):
        key = prefix + str(pos)
        assert key in base['skill_trees'],key
        node = nodes[key]
        assert node['max_level']==1 and len(node['levels'])==1
        props = node['levels'][0]['properties']
        assert len(props)==1
        prop = props[0]
        attr = valid_keys[prop['type']]
        values[attr] += Decimal(str(prop['value'])) * (1 if attr=='spd' else 100)
    assert len(values)==3
    return values

content = [
    '// StarRailRes 4.7.0, ' + REV,
    '// index_min/cn/{characters,character_skill_trees,relic_main_affixes}.json',
    '// 4.8 补录取自 scripts/catalog/planarcadia.py 中 SUPPLEMENT 的二十个节点。',
    '// 只计满解锁小行迹。强化角色只计强化后分支，速度为固定值，百分比 10 表示 10%。',
    "export const traces: Record<string, Partial<Record<'atkPct' | 'hpPct' | 'defPct' | 'spd' | 'crit' | 'cd' | 'bonus' | 'ehr' | 'res' | 'break' | 'elation', number>>> = {",
]
allstats = {}
enhanced_ids = set()
for c in published:
    code = c['id']
    if code in FOURTH.ids:
        enhanced = False
        values = supplemental_traces(code) if code in SUPPLEMENT else indexed_traces(chars,nodes,code)
    else:
        found = [k for k in chars[code]['skill_trees'] if nodes[k]['levels'][0]['properties']]
        enhanced = '1' + code + '201' in found
        assert len(found)==(20 if enhanced else 10)
        values = total(c,enhanced)
        if enhanced:
            enhanced_ids.add(code)
            if code not in expected:
                before = total(c,False)
                assert (values == before) == (code!='1004')
    if code in expected and {k: float(v) for k, v in values.items()} != expected[code]:
        raise ValueError(f'{code} 的小行迹与固定索引不符，未写出行迹')
    allstats[code]=values
    text = ', '.join(key + ': ' + n(value) for key,value in values.items())
    content.append("  '"+code+"': { "+text+" }, // "+c['name']+('（强化后）' if enhanced else ''))
assert enhanced_ids == set('1004 1005 1006 1102 1205 1212 1217'.split()) | ENHANCED
assert allstats['1004']['ehr']==28 and allstats['1212']['spd']==9 and allstats['1303']['spd']==5
content.extend(['}', '', '// 五星 +15 主词条。按公开表中十进制 base + 15 × step 计算，保留来源小数。', 'export const mainStats5Max = {'])
numeric={}
for i in range(51,57):
    props=affixes[str(i)]['affixes']
    for item in props.values():
        name = {**mappings, **extra}[item['property']]
        v = Decimal(str(item['base']))+15*Decimal(str(item['step']))
        if name not in {'atk','hp','spd'}:
            v*=100
        assert numeric.setdefault(name,v)==v
assert len(numeric)==13
for key,value in numeric.items():
    content.append('  '+key+': '+n(value)+',')
content.extend(['} as const',''])
args.output.write_text('\n'.join(content),encoding='utf-8')
print('核对通过',len(allstats),'个角色形态，',len(enhanced_ids),'个强化分支，',len(numeric),'种主词条数值')
