"""生成可调技能等级。保持现有满级表的参数位置和不随等级变化的常数。"""
import argparse
import json
from pathlib import Path
from rebuild import fetch

REVISION = '47227e0b17da0e97a112c2c0bced77173bac7af8'
ENGINE = Path(__file__).resolve().parents[2] / 'src' / 'engine'
NODES = {'001':'basic', '002':'skill', '003':'ult', '004':'talent',
         '301':'memoSkill', '302':'memoTalent', '420':'elation'}
# 4.8 增补表与上游新索引的参数位置不同。None 表示沿用旧表的固定常数。
REMAP = {'151402':[0,1,2,None,4], '151404':[1,0,None], '151405':[0],
         '151502':[0,2,1], '151503':[0,2,3,1], '151504':[0,2]}

def generate(data, trees):
    levels = {k['id']: (NODES[key[-3:]], node['max_level']) for key,node in trees.items()
              if node['max_level'] > 1 and key[-3:] in NODES for k in node['level_up_skills']}
    reference = json.loads((ENGINE/'eidolonParams.json').read_text())
    raised = json.loads((ENGINE/'mocSkill3.json').read_text())
    out = {}
    for char, params in reference.items():
        rows = out[char] = {}
        for name, table in params.items():
            code = dict(zip(list(NODES.values())[:4], ['01','02','03','04'])).get(name,name.lstrip('m'))
            for prefix in ['1'+char, char]:
                uid = prefix+code
                if uid not in levels or uid not in data: continue
                if name.startswith('m') and prefix==char: continue
                key, n = levels[uid]
                assert n in (6,10)
                values = data[uid]['params'][:n+(1 if n==6 else 2)]
                if uid in REMAP:
                    values = [[v[k] if k is not None else table['base'][j]
                               for j,k in enumerate(REMAP[uid])] for v in values]
                if values[n-1]!=table['base'] or values[-1]!=table['up']: continue
                if name in raised.get(char, {}):
                    bonus = 2 if key == 'memoSkill' else 3
                    expanded = data[uid]['params'][:len(values)+bonus]
                    assert expanded[:len(values)] == values, (char, name)
                    assert expanded[n+bonus-1] == raised[char][name]['base'], (char, name)
                    assert expanded[-1] == raised[char][name]['up'], (char, name)
                    values = expanded
                rows[name]=[key,values]
                break
            else: raise ValueError((char,name))
    return out

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--source-dir',type=Path)
    args=cli.parse_args()
    def get(key):
        return json.loads((args.source_dir/(key+'.json')).read_text()) if args.source_dir else fetch(REVISION,key)
    index=generate(get('character_skills'),get('character_skill_trees'))
    (ENGINE/'skillLevels.json').write_text(json.dumps(index,separators=(',',':'))+'\n')
