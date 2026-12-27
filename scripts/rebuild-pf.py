"""从固定版本关卡数据提取出场顺序、战斗属性和评分规则。"""

import argparse
import json
from math import floor
from pathlib import Path
from urllib.request import urlopen


REVISION = "dde48a7383175f4f12782d145f57c3054d3a5c93"
SOURCE = f"https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/{REVISION}/ExcelOutput/"
OUTPUT = Path(__file__).resolve().parents[1] / "src/engine/challengePFData.json"
SEASONS = {2001: "游辞漫说", 2002: "羁鸟奇谭", 2028: "虚事成理"}
ELEMENTS = dict(Physical="物理", Fire="火", Ice="冰", Thunder="雷", Wind="风", Quantum="量子", Imaginary="虚数")
ENGINE_VARIANTS = {3024012: 3024010, 5024014: 5024010}
ENSEMBLE = 8003060


def extract(source_dir):
    def read(name):
        name += ".json"
        if source_dir:
            return json.loads((source_dir / name).read_text(encoding="utf8"))
        with urlopen(SOURCE + name, timeout=30) as stream:
            return json.load(stream)

    def indexed(name, key):
        return {row[key]: row for row in read(name)}

    def num(row, field, default=0):
        return row.get(field, {}).get("Value", default)

    def quantize(n):
        return round(n, 6)

    def health_int(n):
        return floor(n + 0.5)

    monsters = indexed("MonsterConfig", "MonsterID")
    templates = indexed("MonsterTemplateConfig", "MonsterTemplateID")
    stages = indexed("StageConfig", "StageID")
    infinite = indexed("StageInfiniteGroup", "WaveGroupID")
    waves = indexed("StageInfiniteWaveConfig", "InfiniteWaveID")
    enemies = indexed("StageInfiniteMonsterGroup", "InfiniteMonsterGroupID")
    levels = {(row["HardLevelGroup"], row["Level"]): row for row in read("HardLevelGroup")}
    groups = indexed("EliteGroup", "EliteGroup")
    mazes = indexed("ChallengeStoryMazeConfig", "ID")
    limits = indexed("ChallengeStoryMazeExtra", "ID")
    schedules = indexed("ScheduleDataChallengeStory", "ID")
    tierce = indexed("ChallengeStoryMazeTierce", "PHFMCACHFIJ")
    invasions = indexed("StageInvasionConfig", "StageID")

    def enemy(id_, level, elite, attack_add, hp_add):
        unit = monsters[id_]
        template = templates[unit["MonsterTemplateID"]]
        rank = template["Rank"]
        weakness = unit["StanceWeakList"]
        elemental = {v: 0 if k in weakness else 20 for k, v in ELEMENTS.items()}
        for x in unit["DamageTypeResistance"]:
            elemental[ELEMENTS[x["DamageType"]]] = quantize(x["Value"]["Value"] * 100)
        return {
            "id": str(ENGINE_VARIANTS.get(unit["MonsterTemplateID"], unit["MonsterTemplateID"])),
            "instance": str(id_),
            "kind": "trotter" if "Monster_Minion04" in unit["CustomValueTags"] else
            "normal" if rank.startswith("Minion") else "elite" if rank == "Elite" else "boss",
            "hp": health_int(num(template, "HPBase") * num(unit, "HPModifyRatio", 1) *
                             num(level, "HPRatio", 1) * num(elite, "HPRatio", 1) * (1 + hp_add)),
            "attack": quantize(num(template, "AttackBase") * num(unit, "AttackModifyRatio", 1) *
                               num(level, "AttackRatio", 1) * num(elite, "AttackRatio", 1) * (1 + attack_add)),
            "speed": quantize((num(template, "SpeedBase") * num(unit, "SpeedModifyRatio", 1) +
                               num(unit, "SpeedModifyValue")) * num(level, "SpeedRatio", 1) * num(elite, "SpeedRatio", 1)),
            "toughness": quantize((num(template, "StanceBase") * num(unit, "StanceModifyRatio", 1) +
                                   num(unit, "StanceModifyValue")) * num(level, "StanceRatio", 1) * num(elite, "StanceRatio", 1) / 3),
            "effectRes": quantize((num(template, "StatusResistanceBase") + num(level, "StatusResistance")) * 100),
            "effectHit": quantize(num(level, "StatusProbability") * 100),
            "weaknesses": [ELEMENTS[x] for x in weakness],
            "elemental": elemental,
        }

    def battle(stage_id):
        stage = stages[stage_id]
        level = levels[stage["HardLevelGroup"], stage["Level"]]
        rows = []
        invasion = invasions.get(stage_id, {})
        masks = {row["DBLDCKODNEN"]: row["LMEBOHHDIAG"] for row in invasion.get("MonsterInvasionList", [])}
        seen = dict.fromkeys(masks, 0)
        for wave_id in infinite[stage_id]["WaveIDList"]:
            wave = waves[wave_id]
            if wave["Ability"] not in ("", "FantasticStory_Wave_Ability_0001"):
                raise ValueError(f"波次 {wave_id} 的属性修正尚未复核")
            attack_add, hp_add = [x["Value"] for x in wave["ParamList"]] or [0, 0]
            (group_id,) = wave["MonsterGroupIDList"]
            group = enemies[group_id]
            elite = groups[group["EliteGroup"]]
            # 虚构集合体是现代虚构第一波的隐形计分对象，其余编号才占战斗槽位。
            lineup = [id_ for id_ in group["MonsterList"] if id_ != ENSEMBLE]
            catalogue = {str(id_): enemy(id_, level, elite, attack_add, hp_add) for id_ in dict.fromkeys(lineup)}
            wave_data = {"id": wave_id, "size": wave["MaxTeammateCount"],
                         "queue": [str(x) for x in lineup], "enemies": catalogue}
            if invasion:
                pollution = []
                for id_ in lineup:
                    mask = masks.get(id_)
                    active = False
                    if mask is not None:
                        active = not mask or bool(mask[seen[id_] % len(mask)])
                        seen[id_] += 1
                    pollution.append(invasion["InvasionID"] if active else 0)
                if any(pollution):
                    wave_data["pollution"] = pollution
            rows.append(wave_data)
        return {"id": stage_id, "level": stage["Level"], "scoring": stage["BattleScoringGroup"], "waves": rows}

    output = {"revision": REVISION, "seasons": []}
    for season, name in SEASONS.items():
        maze_id = season * 10 + 4
        settings = mazes[maze_id]
        (upper,) = settings["EventIDList1"]
        (lower,) = settings["EventIDList2"]
        row = {"id": season, "name": name, "schedule": schedules[season + 200000],
               "cycles": limits[maze_id]["TurnLimit"], "clear": limits[maze_id]["ClearScore"],
               "upper": battle(upper), "lower": battle(lower)}
        if season == 2028:
            (third,) = tierce[maze_id + 1]["HFIAAGAKFMD"]
            row["third"] = battle(third)
        output["seasons"].append(row)
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, help="已下载的同版 ExcelOutput")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    content = json.dumps(extract(args.source_dir), ensure_ascii=False, indent=2) + "\n"
    if args.check:
        if content != args.output.read_text(encoding="utf8"):
            raise SystemExit("虚构叙事数据与正式服表不一致")
    else:
        args.output.write_text(content, encoding="utf8")


if __name__ == "__main__":
    main()
