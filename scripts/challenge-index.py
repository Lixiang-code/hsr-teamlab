"""按 4.8 固定资料和客户端实际关卡注册表输出赛期索引。只读元数据，不调用战斗引擎。"""
import argparse
import json
from pathlib import Path
import subprocess
from urllib.request import urlopen

REVISION = 'dde48a7383175f4f12782d145f57c3054d3a5c93'
CUTOFF = '2026-12-28'
REPO = Path(__file__).resolve().parents[1]
UPSTREAM = 'DimbreathBot/TurnBasedGameData'
TABLES = f'https://github.com/{UPSTREAM}/blob/{REVISION}/ExcelOutput/'
ARCHIVE = 'https://www.hsrarchive.cc/endgame/'
LAB = 'http://127.0.0.1:8897/'

# 资料摘要与机制实现分开。改版后需先复核新词条的触发条件和量纲。
PF = {
    3031001: '终结技叠爆裂，上限 6 层。敌人回合初或退场时引爆，波及邻位。',
    3031002: '持续伤害易伤 35%。带持续伤害的敌人输出降低 35%，受击后行动提前 35%。',
    3031003: '追击伤害积满 100% 时，向敌方全体结算固定伤害。',
    3031004: '按追击命中敌人数充能，满 10 点时随机打击 10 次。',
    3031005: '击破弱点充能，满 6 点时随机打击 10 次。',
    3031202: '战技每命中一敌加 5 战意并附固定伤害。汹涌开启时全队行动提前 100%，期间固定伤害波及邻位。',
    3031207: '终结技每命中一敌加 5 战意。击杀叠回音，进入汹涌及期间攒足 10 层时清空，每层随机打击一次。',
    3031212: '普攻和终结技每命中一敌加 3 战意并叠爆裂，最多 3 层。汹涌开启时回能 30%，可溢出，期间爆裂波及邻位。',
    3031217: '持续伤害每次加 2 战意。敌人入场和行动后各叠一层迷音，上限 10 层。汹涌开启时加 5 层并按 100% 结算持续伤害，期间敌人输出降低 35%，速度提高 50%。',
    3031222: '每个笑点加 2 战意，击杀给 1 笑点，阿哈时刻附 15 段随机虚数欢愉伤害。汹涌开启时追加固定 20 笑点的半伤时刻，不消耗笑点，期间阿哈速度加 40。',
    3031227: '施加负面加 1 战意，每敌限 10 次。敌人效果抵抗降低 30%，负面 ≥ 4 时易伤 20%。汹涌开启时按负面数打击，期间每个新负面再减全抗 1%，最多 20 层，持续 2 回合。',
    3031232: '追击每命中一敌加 8 战意。追击和终结技附加 80% 攻击力与 40% 生命上限的伤害。汹涌开启时回能 20%，期间附伤翻倍并算作追击。',
}
# 各期公用规则由难度节点上的 MazeBuffID 决定，不能按大组的占位值取。
AS = {
    3110001: ('恢复战技点、激活终结技', '击破 15%，超击破另加 25%'),
    3110002: ('行动提前 100%、激活终结技', '追击 15%，反击另加 25%'),
    3110003: ('行动提前、恢复战技点', '追击 25%，终结技 15%'),
    3110004: ('恢复战技点、激活终结技', '击破和追击各 20%'),
    3110005: ('行动提前、恢复战技点', '击破和追击各 20%'),
    3110006: ('解控、恢复战技点、激活终结技', '战技 25%，终结技 15%'),
    3110007: ('解控、恢复战技点、回血', '普攻 15%，战技 25%'),
    3110008: ('解控、立即行动、回血', '忆灵技 25%，战技 15%'),
    3110009: ('解控、恢复战技点、激活终结技', '我方受治疗量提高 50%'),
    3110010: ('解控、恢复战技点、激活终结技', '战技 25%'),
    3110011: ('解控、恢复战技点、激活终结技', '持续伤害 25%，战技 15%'),
    3110012: ('解控、激活终结技、回血', '忆灵技 10%，战技 30%'),
    3110013: ('解控、立即行动、回血', '忆灵技 15%，终结技 25%'),
    3110014: ('解控、立即行动、恢复战技点', '击破 25%，忆灵技 15%'),
    3110015: ('解控、恢复战技点、立即行动，阿哈额外行动一次，固定 10 笑点', '欢愉 25%，击破 15%'),
    3110016: ('解控、激活终结技', '欢愉 25%，击破 15%'),
    3110017: ('解控、行动提前，阿哈额外行动一次，固定 10 笑点', '终结技 25%，欢愉 15%'),
    3110018: ('解控、激活终结技', '战技 25%，欢愉 15%'),
    3110019: ('解控、行动提前 100%', '普攻 25%，欢愉 15%'),
}


def registration():
    # 只导入静态关卡。混沌回忆以客户端实际采用的历史校正日期为准。
    js = """
      import {mocSeasons} from './src/engine/moc.ts'
      import {stageList} from './src/engine/stages.ts'
      const moc = mocSeasons.map(({floors,id,number,name,start,end,summary}) => ({
        id, number, name, start, end, summary, count:floors.length, third:!!floors.at(-1)?.third
      }))
      console.log(JSON.stringify({moc, stages:stageList.map(s=>s.id)}))
    """
    cmd = ['node', '--import', 'tsx', '--input-type=module', '-e', js]
    return json.loads(subprocess.check_output(cmd, cwd=REPO))


def generate(directory):
    def read(key):
        name = key + '.json'
        folder = 'TextMap' if key == 'TextMapCHS' else 'ExcelOutput'
        if directory:
            local = directory / folder / name
            return json.loads((local if local.exists() else directory / name).read_text(encoding='utf8'))
        with urlopen(f'https://raw.githubusercontent.com/{UPSTREAM}/{REVISION}/{folder}/{name}', timeout=90) as source:
            return json.load(source)

    def indexed(key, field='ID'):
        return {x[field]: x for x in read(key)}

    def title(ref):
        k = ref['Hash']
        return text.get(str(k)) or text[str(k - 2**64)]

    def names(keys):
        return '、'.join(title(buff[i]['BuffName']) for i in keys) or '—'

    def source(key, label):
        return f'[{label}]({TABLES}{key}.json)'

    client = registration()
    stages = set(client['stages'])
    moc = sorted(client['moc'], key=lambda x: -x['number'])
    text, buff = read('TextMapCHS'), indexed('MazeBuff')
    counts, tables = {}, {}
    guide = {'pf': [], 'as': [], 'moc': []}

    def add(mode, key, title, start, end, effect, coverage):
        guide[mode].append(dict(id=str(key), title=title, dates=f'{start} ～ {end}',
                                effect=effect, coverage=coverage, source=f'{ARCHIVE}{mode}/{key}/'))

    for mode, kind in [('pf', 'Story'), ('as', 'Boss')]:
        groups = indexed(f'Challenge{kind}GroupConfig', 'GroupID')
        extra = indexed(f'Challenge{kind}GroupExtra', 'GroupID')
        schedule = indexed(f'ScheduleDataChallenge{kind}')
        floors = read(f'Challenge{kind}MazeConfig')
        rows, setup = [], []
        found = total = included = 0
        for key, group in sorted(groups.items(), reverse=True):
            date = schedule[group['ScheduleDataID']]
            start, end = date['BeginTime'][:10], date['EndTime'][:10]
            if start > CUTOFF:
                continue
            third = bool(group.get('TierceID'))
            levels = [s for s in floors if s['GroupID'] == key]
            total += len(levels) * 2 + int(third)
            node_ids = sorted(s for s in stages if s.startswith(f'{mode}-{key}-'))
            included += bool(node_ids)
            found += len(node_ids)
            play = coverage = '仅资料'
            if node_ids:
                available = sorted({int(i.split('-')[2]) for i in node_ids})
                label = str(available[0]) if len(available) == 1 else '、'.join(map(str, available))
                if available == [1, 2, 3, 4]:
                    label = '1–4'
                target = node_ids[-1].rsplit('-', 1)[0] + ('-upper' if mode == 'pf' else '-1')
                if target not in node_ids:
                    target = node_ids[0]
                label = ('第 ' + label + ' 层') if mode == 'pf' else ('难度 ' + label)
                coverage = '可推演 · ' + label + (' · 含星启' if third else '')
                play = f'[{label} · {len(node_ids)} 节点]({LAB}?view=lab&stage={target})'
            name = title(group['GroupName'])
            prefix = f'| [{key} {name}]({ARCHIVE}{mode}/{key}/)' + (' ★' if third else '') + f' | {start} 至 {end} | {play} |'
            item = extra[key]
            if mode == 'pf':
                # 2011 起，子效果表与大组 ID 可能指向不同主题。
                rule = item['SubMazeBuffList'][0] if item.get('SubMazeBuffList') else group['MazeBuffID']
                rows.append(f"{prefix} {PF[rule]} | {names(item['BuffList'])} |")
                effect = PF[rule] + ('汹涌期间敌方易伤 50%。' if item.get('SubMazeBuffList') else '')
            else:
                rule, = {s['MazeBuffID'] for s in levels}
                breach, effect = AS[rule]
                rows.append(f'{prefix} {breach} | {effect} |')
                slots = [names(item['BuffList' + str(j)]) for j in range(1, 4)]
                setup.append('| ' + ' | '.join([f'{key} {name}', *slots]) + ' |')
                constant = effect if rule == 3110009 else '敌方易伤为' + effect
                effect = f'击破坚防守备后，全队{breach}。{constant}。'
            add(mode, key, name, start, end, effect, coverage)
        counts[mode] = f'{included} / {len(rows)} | {found} / {total}'
        tables[mode] = '\n'.join(rows)
        if setup:
            tables['axioms'] = '\n'.join(setup)

    halves = sum(2 * x['count'] + x['third'] for x in moc)
    benchmarks = [s for s in stages if s.startswith('hall-')]
    singles = {x.split('-')[1] for x in benchmarks}
    halls = []
    for row in moc:
        key, top, name = row['id'], row['count'], row['name']
        mark = ' ★' if row['third'] else ''
        access = f'[1–{top} 层]({LAB}?moc={key}&floor={top})' + (' · 单队' if key in singles else '')
        coverage = f'可推演 · 1–{top} 层' + (' · 含星启' if row['third'] else '')
        add('moc', key, name, row['start'], row['end'], row['summary'], coverage)
        halls.append(f"| [{row['number']} {name}]({ARCHIVE}moc/{key}/){mark} | {row['start']} 至 {row['end']} | {access} | {row['summary']} |")
    return guide, f"""# 赛期索引与可推演范围

按 {CUTOFF} 04:00 服务器时间的赛期排表和 4.8 资料核对。日期含已结束的历史赛期。**点赛期名查资料，点层数或难度打开模拟器。** 标为「仅资料」的赛期没有加入可计算关卡。同一主题在不同期可能使用不同敌人、增益、积分和时间规则。

| 玩法 | 已接入期数 / 已开放期数 | 可推演节点 / 已开放节点 | 当前覆盖上限 |
| --- | ---: | ---: | --- |
| [虚构叙事](#虚构叙事) | {counts['pf']} | 已接 2001、2002、2028 第 4 层。缺 2003–2027 全部关卡和已接三期的 1–3 层。 |
| [末日幻影](#末日幻影) | {counts['as']} | 已接 3001、3022、3023 全四档。缺 3002–3021。 |
| [混沌回忆](#混沌回忆) | {len(moc)} / 46 | {halves:,} / 1,041 | [多队混沌回忆]({LAB}?moc=1037&floor=12) 收录 {sum(x['count'] for x in moc)} 层。单队挑战快捷入口仅列 {len(singles)} 期最高层的 {len(benchmarks)} 个节点。 |

一个节点指一支队伍在某层或某档打完的整场战斗。★ 表示本期最高难度有星启第三队，原有两队不重复计数。可推演仅表示有可运行的关卡和规则，敌人变体、操作时点与固定伤害仍存在校准项。各期使用模拟器当前的角色与装备版本。

## 虚构叙事

[已接入的计分、后备和适用范围](challenge-pf.md)。每节点最高 40,000 分，双队合计 80,000 分，星启三队合计 120,000 分。双队三星需 60,000 分，星启三星需 90,000 分，棱彩星需 99,000 分。

2011 起按各期战意子效果归类。下表的「汹涌」指战意汹涌，这些赛期均有汹涌期间敌方易伤 50% 的效果。表内固定伤害只列触发条件，不把不同难度的倍率当作固定伤害值。

| 赛期与资料 | 开始至结束 | 可推演 | 怪诞逸闻与战意 | 荒腔走板 |
| --- | --- | --- | --- | --- |
{tables['pf']}

依据 {source('ChallengeStoryGroupConfig','赛期表')}、{source('ScheduleDataChallengeStory','排期表')}、{source('ChallengeStoryGroupExtra','战意子效果与荒腔走板')}、{source('ChallengeStoryMazeConfig','关卡表')}和 [客户端虚构叙事](../src/engine/challengePF.ts)。例如 2019 的大组字段与子效果指向不同主题，本表使用子效果中的持续伤害和迷音。

## 末日幻影

[已接入的首领、坚防守备和计分](challenge-as.md)。每节点 2,000 AV，通关基础 2,000 分，每剩余 1 整 AV 多得 1 分，单节点上限 4,000 分。双队三星需 6,600 分，星启三星需 9,900 分，棱彩星需 10,200 分。

「破守备时」指击破具有坚防守备的目标时，我方全队获得的效果。「常驻效果」除特别说明外，列出敌人额外承受的对应类别伤害。资料只说明行动提前或恢复战技点时，不补猜比例或点数。

| 赛期与资料 | 开始至结束 | 可推演 | 破守备时 | 常驻效果 |
| --- | --- | --- | --- | --- |
{tables['as']}

<details>
<summary>各节点可选的终焉公理</summary>

| 赛期 | 节点一 | 节点二 | 星启第三队 |
| --- | --- | --- | --- |
{tables['axioms']}

</details>

依据 {source('ChallengeBossGroupConfig','赛期表')}、{source('ScheduleDataChallengeBoss','排期表')}、{source('ChallengeBossMazeConfig','各档末法余烬')}、{source('ChallengeBossGroupExtra','终焉公理分组')}和 [客户端末日幻影](../src/engine/challengeAS.ts)。

## 混沌回忆

每层在多队模式下均可推演。第 1–17 期最高 10 层，第 18 期起最高 12 层。★ 标记的第 42–46 期只在第 12 层增加第三队。星启三队共用 45 轮，通关时剩余至少 15 轮、至少 30 轮、无人倒下分别计一星，三星且剩余至少 33 轮得棱彩星。

表中「单队」表示另有单队挑战入口，按 5 轮起始预算比较一个节点。联合通关和星数在多队模式结算。**第 7、11 期缺少可靠的固定伤害值，默认不计这部分伤害，可在记忆紊流旁手填。**

| 期数与资料 | 开始至结束 | 可推演 | 记忆紊流 |
| --- | --- | --- | --- |
{chr(10).join(halls)}

混沌沿用[模型登记表](../src/engine/moc.ts)及 [1.x 历史考据](moc.md)、[2.x](moc-2.x.md)、[3.x](moc-3.x.md)、[4.x](moc-4.x.md) 的日期和效果摘要。开服前的测试排期不计入，第 1 期从正式开服日开始，第 17、18 期的分界采用 1.6 更新日。第 23、43、44 期的 {source('ChallengeGroupConfig','大组表')} 缺排期编号，采用已核对的历史日期。其他日期可对照 {source('ScheduleDataChallengeMaze','排期表')}。

## 已有资料但尚未开放

以下按上述截止日划分，不计入已开放期数和节点。客户端未注册这些关卡。

| 玩法 | 档案编号 | 名称 | 表内计划日期 |
| --- | --- | --- | --- |
| 虚构叙事 | 2029 | 添笔生境 | 2027-01-11 至 2027-02-22 |
| 混沌回忆 | 1038 | 往生莲华 | 2027-01-25 至 2027-03-08 |
| 末日幻影 | 3024 | 未命名，常规四档敌人、事件及增益均与 3023 重复，单独赛期内容待确认 | 2027-02-08 至 2027-04-08 |

资料固定在 [4.8 数据快照](https://github.com/{UPSTREAM}/tree/{REVISION})。主题效果按 {source('MazeBuff','增益参数')}与[中文文案](https://github.com/{UPSTREAM}/blob/{REVISION}/TextMap/TextMapCHS.json)交叉核对。更新登记后，在项目根目录运行 `python3 scripts/challenge-index.py --source /path/to/TurnBasedGameData` 重建本页和[客户端赛期指南](../src/ui/seasonGuide.json)。此步骤只读取静态数据，无需执行战斗。更换快照时应同步复核截止日、新增效果和待开列表。
"""


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, help='固定版本数据根目录，省略则读取上述在线快照')
    guide, output = generate(parser.parse_args().source)
    (REPO / 'src/ui/seasonGuide.json').write_text(
        json.dumps(guide, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    (REPO / 'docs/challenge-index.md').write_text(output, encoding='utf8')
