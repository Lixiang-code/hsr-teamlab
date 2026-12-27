"""复核末日幻影的公开档案面板及已发布的正式服关卡和实例表。"""

import argparse
import json
import re
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from urllib.request import Request, urlopen

REVISION = 'dde48a7383175f4f12782d145f57c3054d3a5c93'
GAME_DATA = f'https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/{REVISION}/ExcelOutput/'
ARCHIVE = 'https://www.hsrarchive.cc/endgame/as/'
SEASONS = {'3022': '领航冥茫', '3001': '冽风骑士'}
ELEMENTS = dict(Physical='物理', Fire='火', Ice='冰', Thunder='雷', Wind='风', Quantum='量子', Imaginary='虚数')

STAGE = re.compile(r'key:"(420\d+)-0",index:1,level:(\d+),waves:')
ENEMY = re.compile(r'(?:voracityLevel:([123]),)?monsterId:(\d+),monsterTemplateId:(\d+),name:"([^"]+)"')
ARCHIVE_FIELDS = re.compile(
    r'hp:\{display:"[^"]+".*?\},speed:\{exact:"([\d.]+)"[^}]*\},'
    r'toughness:\{exactPerBar:"([\d.]+)"',
    re.S,
)
OUTPUT = Path(__file__).resolve().parents[1] / 'src' / 'engine' / 'challengeASData.json'


def get(url):
    request = Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urlopen(request, timeout=35) as response:
        return response.read().decode('utf-8')


def table(name, key):
    return {row[key]: row for row in json.loads(get(GAME_DATA + name + '.json'))}


def decimal(value):
    return Decimal(str(value))


def property_value(row, key, default):
    return decimal(row.get(key, {}).get('Value', default))


def archive_stages(html):
    stages = {}
    for stage in STAGE.finditer(html):
        content = html[stage.end():].split(',axiomSet:', 1)[0]
        enemies = list(ENEMY.finditer(content))
        assert enemies, stage.group(1)
        stats = {}
        for index, enemy in enumerate(enemies):
            end = enemies[index + 1].start() if index + 1 < len(enemies) else len(content)
            piece = content[enemy.end():end]
            match = ARCHIVE_FIELDS.search(piece)
            assert match, enemy.group(2)
            phase = re.findall(r'phase:\d+,exact:"([\d.]+)"', match.group(0))
            if not phase:
                bars = re.search(r'exactPerBar:"([\d.]+)"', match.group(0))
                phase = [bars[1]] if bars and 'display:"shared"' not in match.group(0) else []
            pollution, instance, template, name = enemy.groups()
            stats[int(instance)] = {
                'instance': instance,
                'template': template,
                'name': name.replace('•', '·'),
                'hp': [int(decimal(value).to_integral_value(rounding=ROUND_HALF_UP)) for value in phase],
                'spd': float(match[1]),
                'toughness': float(match[2]),
                **({'pollution': int(pollution)} if pollution else {}),
            }
        stages[int(stage[1])] = (int(stage[2]), stats)
    return stages


def compile_data():
    with ThreadPoolExecutor(max_workers=6) as pool:
        stages_future = pool.submit(table, 'StageConfig', 'StageID')
        maze_future = pool.submit(table, 'ChallengeBossMazeConfig', 'ID')
        group_future = pool.submit(table, 'ChallengeBossGroupExtra', 'GroupID')
        monster_future = pool.submit(table, 'MonsterConfig', 'MonsterID')
        template_future = pool.submit(table, 'MonsterTemplateConfig', 'MonsterTemplateID')
        elite_future = pool.submit(table, 'EliteGroup', 'EliteGroup')
        level_future = pool.submit(get, GAME_DATA + 'HardLevelGroup.json')
        pages = {season: pool.submit(get, ARCHIVE + season + '/') for season in SEASONS}
        stages, maze, groups, monsters, templates, elites = (
            job.result() for job in (
                stages_future, maze_future, group_future, monster_future, template_future, elite_future
            )
        )
        levels = {
            (row['HardLevelGroup'], row['Level']): row for row in json.loads(level_future.result())
        }

    def process(stage, archive, instance):
        monster = monsters[instance]
        template = templates[monster['MonsterTemplateID']]
        level = levels[(stage['HardLevelGroup'], stage['Level'])]
        elite = elites[stage['EliteGroup']]
        row = archive.get(instance)
        if row is None:
            assert template['MonsterTemplateID'] in {1002060, 1002061, 1002062, 1002063}
            def stat(base, mod, fixed, scaling):
                value = property_value(template, base, 0) * property_value(monster, mod, 1)
                value += property_value(monster, fixed, 0)
                return value * property_value(level, scaling, 1) * property_value(elite, scaling, 1)
            row = {
                'instance': str(instance),
                'template': str(template['MonsterTemplateID']),
                'name': '无尽寒冬之槊',
                'hp': [int(stat('HPBase', 'HPModifyRatio', 'HPModifyValue', 'HPRatio').to_integral_value(rounding=ROUND_HALF_UP))],
                'spd': float(stat('SpeedBase', 'SpeedModifyRatio', 'SpeedModifyValue', 'SpeedRatio')),
                'toughness': float(stat('StanceBase', 'StanceModifyRatio', 'StanceModifyValue', 'StanceRatio') / 3),
            }
        assert str(template['MonsterTemplateID']) == row['template']
        attack = (
            property_value(template, 'AttackBase', 0) * property_value(monster, 'AttackModifyRatio', 1)
            + property_value(monster, 'AttackModifyValue', 0)
        )
        attack *= property_value(level, 'AttackRatio', 1) * property_value(elite, 'AttackRatio', 1)
        res = {
            ELEMENTS[item['DamageType']]: float(decimal(item['Value']['Value']) * 100)
            for item in monster.get('DamageTypeResistance', [])
        }
        control = next(
            (item['Value']['Value'] for item in monster.get('DebuffResist', []) if item['Key'] == 'STAT_CTRL'),
            0,
        )
        effect = property_value(template, 'StatusResistanceBase', 0) + property_value(level, 'StatusResistance', 0)
        return {
            **row,
            'rawDamage': float(attack),
            'rank': 'elite' if template['Rank'] in {'Elite', 'LittleBoss', 'BigBoss'} else 'normal',
            'weaknesses': [ELEMENTS[el] for el in monster['StanceWeakList']],
            'resistance': res,
            'controlRes': float(decimal(control) * 100),
            'effectRes': float(effect * 100),
        }

    entries = []
    for season, name in SEASONS.items():
        records = archive_stages(pages[season].result())
        rows = sorted((row for row in maze.values() if row['GroupID'] == int(season)), key=lambda row: -row['Floor'])
        regular = [
            (row['Floor'], node, stage_ids[0])
            for row in rows
            for node, stage_ids in enumerate((row['EventIDList1'], row['EventIDList2']), 1)
        ]
        extras = [(4, 3, 420584)] if season == '3022' else []
        assert set(records) == {stage_id for _, _, stage_id in regular + extras}
        for floor, node, stage_id in regular + extras:
            stage = stages[stage_id]
            level, archived = records[stage_id]
            assert stage['Level'] == level and stage['BattleScoringGroup'] == 902
            waves = [
                [process(stage, archived, ids[k]) for k in sorted(ids, key=lambda x: int(x[7:]))]
                for ids in stage['MonsterList']
            ]
            assert len(waves) == 1 and waves[0][0]['hp']
            summon_ids = monsters[int(waves[0][0]['instance'])]['SummonIDList']
            if waves[0][0]['template'] == '1004014':
                phase_two = next(i for i in summon_ids if monsters[i]['MonsterTemplateID'] == 1005014)
                summon_ids = [*summon_ids, *monsters[phase_two]['SummonIDList']]
            summons = [process(stage, archived, instance) for instance in summon_ids]
            entries.append({
                'season': season, 'name': name, 'floor': floor, 'node': node, 'stageId': stage_id,
                'level': level, 'eliteGroup': stage['EliteGroup'], 'waves': waves, 'summons': summons,
                'axioms': groups[int(season)][f'BuffList{node}'],
            })
    return {'revision': REVISION, 'stages': entries}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='对比已提交快照')
    args = parser.parse_args()
    fresh = compile_data()
    if args.check:
        if json.loads(OUTPUT.read_text(encoding='utf-8')) != fresh:
            raise SystemExit('末日幻影档案快照发生变化')
    else:
        OUTPUT.write_text(json.dumps(fresh, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'末日幻影 {len(fresh["stages"])} 个节点，正式服版本 {REVISION[:8]}')


if __name__ == '__main__':
    main()
