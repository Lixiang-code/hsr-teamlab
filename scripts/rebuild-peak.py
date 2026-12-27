"""从 4.8 表重建异相仲裁。使用战斗波次和候补序列，不使用关卡头像预览。"""
import argparse
import json
from math import floor
from pathlib import Path
from urllib.request import urlopen

REVISION = "dde48a7383175f4f12782d145f57c3054d3a5c93"
ROOT = f"https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/{REVISION}/"
OUTPUT = Path(__file__).resolve().parents[1] / "src/engine/peakData.json"
ELEMENTS = dict(Physical="物理", Fire="火", Ice="冰", Thunder="雷", Wind="风", Quantum="量子", Imaginary="虚数")
# 变体逐阶段比例，普通和绝境各自从未舍入的第一条血计算。其余用对应首领动作模板。
HEALTH = {401501101: [1, 1.4, 2.2], 3025016: [1, 1, .8], 802501003: [1, 1.4],
          403501001: [1, 1.25, 1], 503401002: [1, 2], 801503006: [1, 1.2, 1.65], 503501202: [1, 1, 2.35]}


def extract(directory):
    def read(name):
        file = name + ".json"
        if directory:
            return json.loads((directory / file).read_text(encoding="utf8"))
        folder = "TextMap" if name == "TextMapCHS" else "ExcelOutput"
        with urlopen(ROOT + folder + "/" + file, timeout=90) as stream:
            return json.load(stream)

    def index(name, key="ID"):
        return {row[key]: row for row in read(name)}

    def num(obj, field, default=0):
        return obj.get(field, {}).get("Value", default)

    def loc(ref):
        k = ref["Hash"]
        return text.get(str(k)) or text[str(k - 2**64)]

    peaks = index("ChallengePeakConfig")
    bosses = index("ChallengePeakBossConfig")
    seasons = index("ChallengePeakGroupConfig")
    stages = index("StageConfig", "StageID")
    waves = index("StageInfiniteWaveConfig", "InfiniteWaveID")
    rosters = index("StageInfiniteMonsterGroup", "InfiniteMonsterGroupID")
    links = index("StageInfiniteGroup", "WaveGroupID")
    levels = {(x["HardLevelGroup"], x["Level"]): x for x in read("HardLevelGroup")}
    elite = index("EliteGroup", "EliteGroup") | index("InfiniteEliteGroup", "EliteGroup")
    monsters = index("MonsterConfig", "MonsterID")
    templates = index("MonsterTemplateConfig", "MonsterTemplateID")
    invasions = index("StageInvasionConfig", "StageID")
    buffs = index("MazeBuff")
    text = read("TextMapCHS")
    resistances = {}
    names = {}

    def ids(values):
        for i in values:
            names[i - 3033000] = loc(buffs[i]["BuffName"])
        return [i - 3033000 for i in values]

    def unit(mid, level, group):
        m = monsters[mid]
        tid = m["MonsterTemplateID"]
        t = templates[tid]

        def stat(key):
            base = num(t, key + "Base") * num(m, key + "ModifyRatio", 1) + num(m, key + "ModifyValue")
            return base * num(level, key + "Ratio", 1) * num(group, key + "Ratio", 1)

        hp = stat("HP")
        resistances[mid] = {v: 0 if k in m["StanceWeakList"] else 20 for k, v in ELEMENTS.items()}
        for x in m["DamageTypeResistance"]:
            resistances[mid][ELEMENTS[x["DamageType"]]] = round(num(x, "Value") * 100, 6)
        out = dict(enemyId=str(3025010 if tid == 3025016 else tid), autoId=str(mid),
                   rank="normal" if t["Rank"].startswith("Minion") else "elite",
                   hp=max(1, floor(hp + .5)), spd=max(1, round(stat("Speed"), 6)),
                   toughness=max(1, round(stat("Stance") * t.get("StanceCount", 1) / 3, 6)),
                   rawDamage=round(stat("Attack"), 6),
                   weaknesses=[ELEMENTS[k] for k in m["StanceWeakList"]],
                   effectRes=round((num(t, "StatusResistanceBase") + num(level, "StatusResistance")) * 100, 6))
        for effect in m["DebuffResist"]:
            if effect["Key"] == "STAT_CTRL":
                out["controlRes"] = round(num(effect, "Value") * 100, 6)
        if mid in HEALTH:
            out.update(phases=len(HEALTH[mid]), phaseHP=[floor(hp * n + .5) for n in HEALTH[mid]])
        return out

    def battle(sid, tags, choice):
        stage = stages[sid]
        level = levels[stage["HardLevelGroup"], stage["Level"]]
        inv = invasions.get(sid, {})
        masks = {z["DBLDCKODNEN"]: z["LMEBOHHDIAG"] for z in inv.get("MonsterInvasionList", [])}
        data = []
        for wid in links[sid]["WaveIDList"]:
            wave = waves[wid]
            assert not wave["Ability"] and not wave["ParamList"], wid
            gid, = wave["MonsterGroupIDList"]
            group = rosters[gid]
            eg = group["EliteGroup"]
            lineup = group["MonsterList"]
            catalogue = {}
            pending = list(lineup)
            while pending:
                mid = pending.pop(0)
                if mid in catalogue:
                    continue
                catalogue[mid] = unit(mid, level, elite[eg])
                pending.extend(monsters[mid]["SummonIDList"])
            data.append(dict(eliteGroup=eg, slots=wave["MaxTeammateCount"], queue=lineup, units=catalogue))
        out = dict(gameStageId=sid, level=stage["Level"], tags=ids(tags), choices=ids(choice), waves=data)
        if masks:
            out.update(invasion=inv["InvasionID"], masks=masks)
        return out

    rows = []
    for p in sorted(seasons, reverse=True):
        for role in [1, 2, 3, 4, 5]:
            key = p * 100 + min(4, role)
            hard = role == 5
            src = bosses[key] if hard else peaks[key]
            sid, = src["HardEventIDList" if hard else "EventIDList"]
            entry = battle(sid, src["HardTagList" if hard else "TagList"], bosses.get(key, {}).get("BuffList", []))
            rows.append(dict(period=p, title=loc(seasons[p]["Title"]), node=role, **entry))
    return dict(stages=rows, names=names, resistances=resistances)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", type=Path, help="本地 ExcelOutput 及 TextMapCHS.json 目录")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    data = extract(args.source)
    content = json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n"
    if args.check:
        if OUTPUT.read_text(encoding="utf8") != content:
            raise SystemExit("异相仲裁数据与固定版本不匹配")
    else:
        OUTPUT.write_text(content, encoding="utf8")
    print(len(data["stages"]), "个节点", sum(len(s["waves"]) for s in data["stages"]), "波")
