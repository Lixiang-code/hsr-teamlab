# 角色与装备数值索引

本表按**首次可获取的版本**划分批次。基础属性可以用于计算配速与满级面板。仅凭这份表无法判断技能、自动战斗和装备效果是否已经实现。

| 批次 | 角色形态 | 光锥 | 隧洞遗器 | 位面饰品 |
|---|---:|---:|---:|---:|
| 1.0 | 24 | 68 | 12 | 8 |
| 1.1 | 3 | 3 | 0 | 0 |
| 1.2 | 3 | 2 | 2 | 2 |
| 1.3 | 3 | 3 | 0 | 0 |
| 1.4 | 3 | 2 | 0 | 0 |
| 1.5 | 3 | 3 | 2 | 2 |
| 1.6 | 3 | 2 | 0 | 0 |
| **1.x 小计** | **42** | **83** | **16** | **12** |
| 2.0 | 3 | 10 | 2 | 0 |
| 2.1 | 3 | 3 | 0 | 2 |
| 2.2 | 3 | 4 | 0 | 0 |
| 2.3 | 2 | 4 | 2 | 2 |
| 2.4 | 3 | 3 | 0 | 0 |
| 2.5 | 3 | 3 | 0 | 2 |
| 2.6 | 1 | 3 | 2 | 0 |
| 2.7 | 2 | 2 | 0 | 0 |
| **2.x 小计** | **20** | **32** | **6** | **6** |
| 3.0 | 3 | 7 | 2 | 0 |
| 3.1 | 2 | 3 | 0 | 2 |
| 3.2 | 2 | 3 | 0 | 0 |
| 3.3 | 2 | 2 | 2 | 0 |
| 3.4 | 3 | 12 | 0 | 2 |
| 3.5 | 2 | 3 | 0 | 0 |
| 3.6 | 2 | 2 | 2 | 0 |
| 3.7 | 1 | 2 | 0 | 2 |
| 3.8 | 1 | 1 | 0 | 0 |
| **3.x 小计** | **18** | **35** | **6** | **6** |
| 4.0 | 2 | 6 | 2 | 0 |
| 4.1 | 1 | 2 | 0 | 2 |
| 4.2 | 3 | 3 | 0 | 0 |
| 4.3 | 1 | 1 | 2 | 0 |
| 4.4 | 3 | 3 | 0 | 2 |
| 4.5 | 2 | 4 | 0 | 0 |
| 4.6 | 1 | 1 | 2 | 0 |
| 4.7 | 1 | 2 | 0 | 2 |
| 4.8 | 2 | 2 | 0 | 0 |
| **4.x 小计** | **16** | **24** | **6** | **6** |
| **1.x 至 4.x 合计** | **96** | **174** | **34** | **30** |

各条目的 `release` 是表中版本号字符串。开拓者按命途分列，男女共享数值。毁灭、存护、同谐、记忆、欢愉分别用 `8001`、`8003`、`8005`、`8007`、`8009`，同一开拓者不能同时使用多个命途。三月七的存护与巡猎分别为 `1001` 和 `1224`。套装的 `kind` 为 `cavern`（隧洞遗器）或 `planar`（位面饰品）。

## 属性口径

- `hp`、`atk`、`def` 是 80 级满突破的基础生命、攻击、防御，角色和光锥分别存储。角色的 `spd` 是裸速。均未计入行迹、光锥被动、遗器和战斗效果。
- 1.x 至 4.x 的 `growth` 提供逐级计算所需的各阶截距及增量。对任一属性，令 `a = growth.atk`，当前攻击力等于 `a[突破阶数] + (等级 - 1) * a[7]`。突破阶数为 0 至 6。20、30、40、50、60、70 级分别存在突破前后两档，需显式区分。例如三月七 80 级基础攻击为 236.64 + 79 × 3.48 = 511.56。
- `taunt` 是仇恨基础权重。`maxEnergy` 为资料中的终结技资源上限，部分后续角色使用特殊资源或无常规能量，不能统一套用回能公式。遐蝶（`1407`）在基础索引中保留来源空值，其新蕊另行结算。

## 依据与复核

1. 1.0 至 4.8 角色、光锥和套装逐版对照 [BWIKI 的版本新增内容](https://wiki.biligame.com/sr/%E7%89%88%E6%9C%AC%E6%96%B0%E5%A2%9E%E5%86%85%E5%AE%B9)，按正式获取时间计。剧情试用、索引提前出现均不视为已上线。
2. 数值参考 [StarRailRes 4.7 的中文索引](https://github.com/Mar-7th/StarRailRes/tree/03907e798b46f9eb109a1f882055cdf49ce3d374/index_min/cn)。首批末阶生命、攻击、防御的截距与增量，以及速度、仇恨和能量上限，已与 [1.6 快照](https://github.com/Mar-7th/StarRailRes/tree/bbe4da36a0e17410267c4dc53ada41716dee813f/index_min/cn) 对照。角色后续的技能调整需要另行验证。
3. 扩展索引另据 [4.8 更新说明](https://hsr.hoyoverse.com/zh-cn/news/168353) 和星穹智库的 [艾莲](https://sr.appfeng.com/character/1514)、[耀嘉音](https://sr.appfeng.com/character/1515)、[雨天请勿排班](https://sr.appfeng.com/lightCone/23066)、[闪亮如她](https://sr.appfeng.com/lightCone/23067) 手工增补。对照 BWIKI 的[艾莲](https://wiki.biligame.com/sr/艾莲)、[耀嘉音](https://wiki.biligame.com/sr/耀嘉音)、[雨天请勿排班](https://wiki.biligame.com/sr/雨天请勿排班)及[闪亮如她](https://wiki.biligame.com/sr/闪亮如她)各 1 级、20 至 70 级突破前后及满级的三项整数面板，借用同类别各档完全相符的已知升阶曲线还原小数。80 级均与星穹智库公布的显示位数相符，4.8 的精确内部小数仍待独立数据复核。扩展索引共 96 个角色形态、174 件光锥、64 套遗器，未计 5.0 预告内容。
4. 本索引只保留名称、分类与基础数值。外部项目的许可、数据来源及维护信息见 [StarRailRes 项目说明](https://github.com/Mar-7th/StarRailRes)。

## 重建

在此目录运行，依赖 Python 3.9 或更新版本，仅使用标准库。

```sh
python3 rebuild.py --check
python3 rebuild.py --output ./rebuilt.json
python3 rebuild.py --history
```

第一条离线校验现有索引。第二条从固定版本在线重建，写入指定文件，可以用 `cmp ../../src/engine/catalog.json rebuilt.json` 比对。第三条在线打印早期索引的条目差异，便于复核版本归属。

## 2.x 小行迹、技能和星魂等级

从项目根目录运行以下命令。默认检查全程离线，仅读取 2.0 至 2.7 的 20 个角色形态。1.x 和更晚版本的参数不参加比对。

```sh
python3 scripts/catalog/penacony.py --check
python3 scripts/catalog/penacony.py --output /tmp/hsr-2-offline
python3 scripts/catalog/penacony.py --online --check --output /tmp/hsr-2-rebuilt
cmp scripts/catalog/penacony-reference.json /tmp/hsr-2-rebuilt/penacony-reference.json
```

- 第一条以 [penacony-reference.json](penacony-reference.json) 中的固定数值为依据，检查引擎的 `catalog.json`、`traces.ts`、`eidolonParams.json` 和 `eidolons.json`。任一差异均以非零状态退出，报出有关角色或技能。
- 第二条用离线资料复算，导出独立的 `traces-2.json`、`params-2.json`、`ranks-2.json` 和对应参考数据。这些片段只包含 2.x，不能直接覆盖完整引擎表。
- 第三条从 [StarRailRes 固定提交](https://github.com/Mar-7th/StarRailRes/tree/03907e798b46f9eb109a1f882055cdf49ce3d374/index_min/cn) 重新抽取并比对参考数据和工程。若已保存同一提交的 `characters.json`、`character_skill_trees.json`、`character_skills.json` 和 `character_ranks.json`，把 `--online` 换成 `--source-dir /path/to/index_min/cn` 即可离线重新抽取。指定 `--engine-dir` 可核对临时工程副本。
- 参考数据仅保留数值复算所需的节点属性、分支、两档技能参数、星魂名称及技能升级关系。每个角色汇总 201 至 210 的十个小行迹，速度按固定值、其他属性转成百分数。花火、黑天鹅采用 4.0 强化分支，流萤采用 4.2 强化分支。首次登场版本按原批次保留。
- 技能按 6 级与 7 级或 10 级与 12 级各取一档，按星魂表确定升级阶数。分支技能保留两位后缀。乱破 14 至 17 为空参数占位，未作为可计算技能。合计检查 200 个行迹节点、97 行两档技能和 120 阶星魂的名称与升级关系。星魂说明、出手顺序、伤害分段和动态机制需要独立验证。

行迹生成器会整表写出。写出前检查 1.x 至 4.x 的目录完整性，并复核 2.x 至 4.x 行迹是否与固定数值相同。可以将输出重定向到临时文件，复核全部 96 个形态及 13 种五星满级主词条。

```sh
python3 scripts/generate-traces.py --output /tmp/hsr-traces.ts
```


## 3.x 角色与忆灵复现

采用与 2.x 相同的固定提交和四张索引表。执行以下命令时，核对范围限定为 3.0 至 3.8 的 18 个形态，不改写引擎目录。

```sh
python3 scripts/catalog/amphoreus.py --check
python3 scripts/catalog/amphoreus.py --online --check --output /tmp/hsr-3-rebuilt
cmp scripts/catalog/amphoreus-reference.json /tmp/hsr-3-rebuilt/amphoreus-reference.json
```

首条从 [amphoreus-reference.json](amphoreus-reference.json) 离线复算。第二条可把 `--online` 换成 `--source-dir /path/to/index_min/cn`，从本地原始表重建。输出文件包括 `traces-3.json`、`params-3.json`、`ranks-3.json` 和数值参考片段。第三条确认重新提取的参考数据与仓库一致。

- 3.x 的角色本体技能直接使用角色编号，同编号前加 1 的技能按忆灵分支保存为 `m` 加两位后缀。按完整编号查找星魂升级，不混用本体和忆灵的同名后缀。
- 共 180 个小行迹节点、127 行两档技能和 108 阶星魂名称与升级关系，其中 40 行为忆灵技能。记忆开拓者 09、长夜月 m05、昔涟 m05 是空参数占位。遐蝶 m10 与 m11 的索引每级均为 0.25，已检查为常量，不作为星魂升级行导出。
- Archer 的普攻在公开表内有九档，正常满行迹和三魂仍分别取第六、第七档，即攻击力的 100% 和 110%。3.x 其余技能仍遵循 6/7 级或 10/12 级的通常约定。
- 两个核对入口共享 [读表实现](penacony.py)，分别选择批次、忆灵和强化分支。1.x 不参与两份独立核对。完整行迹生成器会在写出前检查全部已开放批次，缺项即中止。


## 4.x 角色、欢愉技中间档和装备

[离线参考表](planarcadia-reference.json)记录 16 个角色形态的小行迹汇总、96 行基础与升阶技能数值、10 行欢愉技中间档、96 阶星魂名称和升级关系。4.0 至 4.7 的 14 名角色共有 140 个小行迹节点及 84 行技能，联网时从上述固定提交抽取并与本地表逐项比较。4.8 两名角色另外补录 20 个小行迹节点和 12 行技能。下列命令均不会改写引擎文件。

```sh
python3 scripts/catalog/planarcadia.py --check
python3 scripts/catalog/planarcadia.py --online --check
python3 scripts/catalog/planarcadia.py --source-dir /path/to/index_min/cn --output /tmp/hsr-4 --check
```

- 普攻及其同等级分支默认取六级和七级，其他技能取十级和十二级。八名欢愉角色共有十行欢愉技数值，三魂和五魂各升一级，十一级单独保存在 [elationLevel11.json](../../src/engine/elationLevel11.json)。同一技能的两次升阶不能相互覆盖。知更鸟·晴歌的忆灵技能使用 m 前缀。
- 真珠 08、10 和另一些无独立升级关系的技能，由专属机制处理。银狼 LV.999 的 10、12、18 参数为空，不纳入表内。29 为命途升格分支，不以本体普通星魂的口径升级。
- [艾莲](https://www.hsrarchive.cc/characters/1514/)与[耀嘉音](https://www.hsrarchive.cc/characters/1515/)按行迹节点、星魂和技能依附项补录。艾莲 05 随天赋于三魂升级。耀嘉音的[小行迹](https://myhsr.wiki/character/1515)合计攻击 18%、量子增伤 22.4%、速度 5。十二级战技加攻 26.4% 加 330、终结技易伤 35.2% 另参考[详细等级表](https://d.namu.moe/w/아스트라%20야오%28붕괴%3A%20스타레일%29)，保留资料中未四舍五入为整数的显示值。联动补录不参与固定提交在线复核，仍会校验本地数值及升级关系。
- [装备与门槛](../../docs/equipment-4.md)列出 24 张光锥与 12 套遗器的五档或部件规则。另可运行 `node --import tsx scripts/check-gear4.ts` 检查装备条件下的多敌和多星魂组合。
