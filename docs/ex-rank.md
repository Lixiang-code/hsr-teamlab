# 奇缘星魂与触发顺序

在队员面板选择黄泉、丹恒·饮月或景元，单独勾选「奇缘星魂」。开关独立于 E0 至 E6，换档和切换面板模式会保留。旧配置未填写 `team[i].exRank` 时保持关闭。固定单靶省略追击队列和召唤行动，比较奇缘请选战斗场景。重负载推演只在点击按钮后执行。

[4.7 更新说明](https://www.hoyolab.com/article/47394097?lang=zh-tw) · [4.8 独立星魂表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/AvatarExRankConfig.json) · [触发队列](../src/engine/exRank.ts) · [回合结算](../src/engine/rotation.ts)

## 黄泉

[虚隙一顾…枯骨眠霜](https://www.hsrarchive.cc/characters/1308/)在队友出手前记录带「集真赤」的敌方个体。命中其中至少一个，攻击结算后入队一次。新挂的首枚印不倒推生效。击杀原持有者后，印记转移与后续追击按仍存活的个体处理。黄泉本人出手不触发，进入本人回合重置资格，拉条能改变重置频率。同一招多段和同时命中多个带印敌人都只触发一次。

- 先对每个目标造成 300% 伤害、削韧 10，再弹射六次各 80%，弹射不再削韧。按终结技伤害与追击处理，适用奈落。追击不消耗 9 点残梦，不计施放终结技，不触发翔鹰四件套的施放后拉条。
- 追击自身固定给 1 点残梦和一层印记。光锥、击破或千冶·刃的结界等使本次攻击施加负面时，另由天赋合计再给 1 点。同招同时施加多种负面也只增加一次天赋计数。不死途的战技和终结技会重施饲饵，同目标也计入，追击本身不重复挂饵。
- 停转的萨尔索图在暴击条件达标后，对同时具有追击和终结技标签的一次伤害只提供一次 15% 增伤。

[黄泉技能配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Avatar/Avatar_Acheron_00_Ability.json) · [负面与配队参考](https://www.taptap.cn/moment/869481077134066931) · [遗器触发条件](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Equip/RelicAbility.json)

## 丹恒·饮月

[沧溟间，月落潮平](https://www.hsrarchive.cc/characters/1213/)把逆鳞上限提高至 4。全队每消耗 5 点战技点排入一次追击，保留余数。按本次确认，三阶普攻消耗 2 片逆鳞和 1 点共享战技点时，计数增加 3，共享池只扣 1。敌方效果造成的实际扣点亦参与。回点不冲减消耗。火花单招耗点可以跨多个阈值。

- 出手前先获得 3 回合 240% 增伤，随后对每个目标攻击六段，倍率为 80%、80%、80%、80%、80%、100%，每个目标合计削韧 10。适用普攻伤害与追击加成，逐段处理亢心。追击一次获得 5 点基础能量，结束获得 1 片逆鳞。
- 以固定种子 15 的火花测试为例，余 4 点时一次消耗 13 点，同一行动值连续追击三次，剩 2 点。不会创建三个自然回合。
- 按角色通用说明，共享战技点余额和视为消耗的点数分别记账。混沌「难舍梦乡」也按含逆鳞的消耗计段。该期没有找到仅针对逆鳞的单独实测。

[饮月技能配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Avatar/Avatar_DanHengIL_00_Ability.json) · [逆鳞说明](https://wiki.hoyolab.com/pc/hsr/entry/1226?lang=en-us) · [多次追击参考](https://www.taptap.cn/moment/869479544556357248) · [第 20 期紊流](https://www.hsrarchive.cc/endgame/moc/1011/)

## 景元

[万钧入盏，风静灯明](https://www.hsrarchive.cc/characters/1204/)将神君段数上限提高到 30。开战和神君行动后刷新持续 4 回合的 240% 增伤。强化中战技合计加 8 段，终结技合计加 15 段。神君起始 3 段、60 速，26 段时为 290 速。满 30 段时剩余行动值归零，神君出手后重置至 3 段。与其他已经归零的单位撞在同一时刻时沿用行动队列的顺序，这一优先级仍待实战复核。

**四魂回能待核。** 按每段主命中回 2 点基础能量处理，邻位扩散不重复计。当前保留充能效率加成。无击杀、能量未触顶、30 段和 119.44% 充能效率时，模型回复 71.664，界面显示 71.7。若实际固定回能，同条件应为 60。两种说法的差距可能改变下一次终结技时点。

[景元技能配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Avatar/Avatar_JingYuan_00_Ability.json) · [神君行动参考](https://www.miyoushe.com/wd/article/79448725) · [回能异议](https://wikiwiki.jp/star-rail/景元)

## 如何比较

[黄泉](http://127.0.0.1:8897/?view=evidence&study=ex-acheron-10-avg-moc)、[饮月](http://127.0.0.1:8897/?view=evidence&study=ex-luna-10-avg-moc)和[景元](http://127.0.0.1:8897/?view=evidence&study=ex-yuan-10-avg-moc)各有纯开关对照。两侧保持同一队员、装备、普通星魂、敌人和种子。再固定开启奇缘，比较[黄泉遗器](http://127.0.0.1:8897/?view=lab&decision=ex-eagle&stage=avg-moc)、[不死途定位](http://127.0.0.1:8897/?view=lab&decision=ex-ash&stage=avg-moc)、[饮月绳子](http://127.0.0.1:8897/?view=lab&decision=ex-rope&stage=avg-moc)或[星期日速度](http://127.0.0.1:8897/?view=lab&decision=ex-sunday&stage=avg-moc)。每类有三个环境，每侧 16 个同号样本。比较位是队友时，奇缘相关次数仍统计实际的奇缘角色。景元两侧都统计神君出手与主命中，黄泉和饮月只统计独立新增的追击。

[独立星魂测试](../tests/ex-rank.test.ts) · [交叉验证](../tests/ex-rank-boundaries.test.ts) · [浏览器复跑](../tests/ex-rank-web.cjs) · [固定结果](../public/evidence.json)

## 实例 · 黄泉用翔鹰还是死水

固定奇缘黄泉、千冶·刃、不死途、风堇，零魂高档成品，双方保留相同光锥和站位。黄泉「翔鹰高频残梦」面板 108.1 速，「死水单次爆发」103.6 速。这里比较的是同预算的整套成品，包含副属性变化。以死水为基准，主样本与第二批样本各跑 16 对。

| 环境 | 主样本前 300 AV 全队均伤差 | 第二批均伤差 | 主样本成绩（翔鹰 / 死水） | 第二批成绩（翔鹰 / 死水） |
| --- | ---: | ---: | ---: | ---: |
| [通用混沌](http://127.0.0.1:8897/?view=evidence&study=ex-eagle-10-avg-moc) | +9.7% | +11.8% | 无积分 | 无积分 |
| [虚事成理上半](http://127.0.0.1:8897/?view=evidence&study=ex-eagle-10-pf-2028-4-upper) | +29.3% | +28.6% | 28,787.5 / 26,770.0 分 | 28,920.0 / 26,775.0 分 |
| [领航冥茫第三节点](http://127.0.0.1:8897/?view=evidence&study=ex-eagle-10-as-3022-4-3) | −24.9% | −22.7% | 5 / 14 场通关 | 4 / 10 场通关 |

0.23.0 的[通用混沌](laboratory.md)每波由普通卡芙卡正常出招，首波另有重子。翔鹰的两批前 300 AV 均伤都较高，但整场 550 AV 全员存活分别为 14 和 15 场，死水两批均为 16 场。

虚构中的主样本两侧均无减员。翔鹰场均触发 7.8 次奇缘，死水 5.0 次。到了末日，翔鹰和死水的整场触发次数为 11.0 和 10.8 次，双方通关时长和减员差别也很大。主样本中翔鹰全员存活 5 场，死水 11 场。此时单看追击次数会漏掉生存风险，单看成功样本的平均用时也容易偏向通关更少的一侧。

第二批使用种子 482027，输入沿用第一批存档。执行 `node --import tsx scripts/verify-ex-rank.ts` 可复算[每一对的明细](ex-rank-check.json)。两批方向相同只说明这组模型结果对随机样本有一定稳定性。敌人选人、银骑士召回和治疗策略仍需实战校准。
