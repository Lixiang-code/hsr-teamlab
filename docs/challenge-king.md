# 异相仲裁

按 [仲裁一览](https://wiki.biligame.com/sr/仲裁一览)和 [4.8 赛期表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ChallengePeakGroupConfig.json)收录第 001 至 012 期，共 60 个关卡。表中每个链接会带入相同的参考队，打开时不执行推演。

## 选关与比较

三关骑士分别计时。胜利后，用时不超过 4 轮、用时不超过 2 轮、结算时无人倒下各一星。每期三关合计最多 9 星。在任意骑士关点击「三骑士分队」，从 3 至 5 支候选中为该期三关各选一支队，比较可行方案的平均总星数和各星级达成率。队伍间检查角色身份互斥，暂不核验账号里是否确有足够的同名光锥或相同属性遗器。普通王棋和绝境独立选择队伍，按三骑士均已完成计算。[玩法规则](https://wiki.biligame.com/sr/异相仲裁) · [成绩判定](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/BattleTargetConfig.json)

第一轮为 300 AV，此后每轮 100 AV，换波不重置。300 AV 恰好进入下一轮，0T 只计此前通关的样本。骑士和普通王棋须在 900 AV 前通关，从剩余 4 轮起每轮叠加 50% 独立增伤。绝境须在 500 AV 前完成，无此加成。普通王棋按 6、4、2 轮判星。绝境计算通关率。[倒计时参数 30502 至 30504](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/BattleEventConfig.json)

## 各期入口

王棋两列为各波敌人和全部阶段的**初始生命合计**，含同波后备。仅统计预排阵容，不计临时召唤物、途中回复、护盾、污染新血条和压制折算。第 012 期绝境计入首次回满的口径见[单独核算](king-reconciliation.md)。

| 期数           | 骑士一                                                                                | 骑士二                                                                                | 骑士三                                                                                |                                                                                          普通王棋 |                                                                                              绝境 | 裁决象限                     |
| -------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------: | ------------------------------------------------------------------------------------------------: | ---------------------------- |
| 012 喜笑与悲泣 | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-12-1) | [3 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-12-2) | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-12-3) | [112,452,872](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=king-48-normal) | [580,401,908](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=king-48-plight) | 清扫时间、捧腹大笑、领航誓言 |
| 011 隐藏关卡   | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-11-1) | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-11-2) | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-11-3) |  [64,558,205](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-11-normal) | [333,203,633](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-11-plight) | 无上喜悦、终结之吻、锤砧战术 |
| 010 落叶归根   | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-10-1) | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-10-2) | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-10-3) |  [28,364,228](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-10-normal) | [104,126,130](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-10-plight) | 狂喜之夜、领航誓言、胞吞作用 |
| 009 军团再临   | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-9-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-9-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-9-3)  |   [40,286,902](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-9-normal) |  [161,147,604](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-9-plight) | 美妙奇笑、终结之吻、蜂群忆质 |
| 008 尘世卷中   | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-8-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-8-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-8-3)  |   [57,174,705](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-8-normal) |  [217,808,398](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-8-plight) | 领航誓言、落井下石、狂欢不息 |
| 007 嗡鸣如笑   | [1 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-7-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-7-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-7-3)  |   [45,058,224](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-7-normal) |  [164,329,995](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-7-plight) | 捧腹大笑、烈火轰雷、破坚摧刚 |
| 006 幸福语法   | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-6-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-6-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-6-3)  |   [32,373,763](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-6-normal) |  [122,679,520](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-6-plight) | 拍手称快、摧枯拉朽、灵威御邪 |
| 005 别惹帕姆   | [1 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-5-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-5-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-5-3)  |   [27,262,113](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-5-normal) |  [126,574,107](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-5-plight) | 喜笑颜开、落井下石、后勤发力 |
| 004 网络风波   | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-4-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-4-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-4-3)  |   [30,291,238](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-4-normal) |  [146,407,688](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-4-plight) | 欢愉瞬间、笑中带泪、心花怒放 |
| 003 不协和音   | [1 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-3-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-3-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-3-3)  |   [30,291,240](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-3-normal) |  [142,368,825](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-3-plight) | 不破不立、意气激昂、乘间击瑕 |
| 002 烈阳幻域   | [1 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-2-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-2-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-2-3)  |   [58,317,422](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-2-normal) |  [259,188,535](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-2-plight) | 狂戮生息、火力激增、穿流疾驰 |
| 001 智械残局   | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-1-1)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-1-2)  | [2 波](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-1-3)  |   [51,927,840](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-1-normal) |  [207,711,356](http://127.0.0.1:8897/?view=challenge&lineup=wolf-aha&tier=1&target=peak-1-plight) | 出奇制胜、步骑协同、锤砧战术 |

## 面板与实际出场

[重建脚本](../scripts/rebuild-peak.py)从固定提交读取关卡、实际队列、单位变体、精英组、等级成长、污染掩码和技能标签。用 `python3 scripts/rebuild-peak.py --check` 比对已收录的数据。离线可指定 `--source`，目录中需要 ExcelOutput 的对应 JSON 表及同版 TextMapCHS.json。

- 109 波，含后备共 239 个原始出场位置。10 波有候补，譬如第 005 期骑士一的 16 名敌人分成首批 4 名和候补 12 名。同一攻击的多段与连锁结束后才补位。共享生命控制器在战斗内展开，按实例记账。[波次配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/StageInfiniteWaveConfig.json) · [完整队列](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/StageInfiniteMonsterGroup.json)
- [规则实现](../src/engine/peakRules.ts)分别处理入场、整次攻击、受击、击破、换相和回合。普通与绝境分别取标签。第 009 至 011 期部分敌人另有污染，其中四级污染的单阶段和多阶段新血条分别按 1.2 和 1.8 倍计算，压制门槛为 77%。[污染参数](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/StageMonsterInvasionParam.json)
- 第 002 期虹彩、第 003 期列车、第 004 期连麦战场、第 005 期合金保姆、第 010 期血脑屏障与第 011 期破空斩有专门的[场地用例](../tests/peak-support.test.ts)。参考[虹彩](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEvent/Avatar_MissionBattleEvent60037_Ability.json)、[列车](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEvent/Avatar_MissionBattleEvent60038_Ability.json)和[场地技能参数](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/BattleEventSkillConfig.json)。
- 已核对出场与面板。变体出招沿用同型敌人的逻辑。长音暂按初始 12.5、非终结技行动 12.5、实际击破 50 充能。列车与保姆的助战伤害用场地基准估算，独立削韧、破空斩倒计时、部分控制与插队时点仍需逐帧实测。三骑士只评价当前候选队，不模拟账号解锁或奖励领取。

## 第 012 期 · 喜笑与悲泣

下文单列 4.8 正式服第 012 期「喜笑与悲泣」的普通王棋和绝境。两种难度都是单队挑战、一波、贪欢的神颅三阶段。波次中的首领阶段和临时召唤物仍沿用绝对行动值；召出的手不会另占开场波次。普通场景按骑士关已打完设置。 [4.8 官方公告](https://hsr.hoyoverse.com/zh-cn/news/168353) [第 012 期属性与关卡目标](https://wiki.biligame.com/sr/仲裁一览)

[血量收支与银狼四欢愉同输入复算](king-reconciliation.md)

## 关卡数据

下表的生命是每个阶段的初始生命上限，二阶段的饕噬阶段会另行压低生命上限，轮盘伤害也会改变阶段内需要打出的伤害。护甲减伤与压制未包含在生命值。攻击为技能倍率计算前的攻击基准。 [实装数据提交](https://github.com/DimbreathBot/TurnBasedGameData/tree/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput) [关卡配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ChallengePeakBossConfig.json)

| 难度 | 关卡编号 | 等级 | 一、二阶段生命各 |  三阶段生命 | 一、二阶段速度 | 三阶段速度 |   基准攻击 | 效果抵抗 |
| ---- | -------- | ---: | ---------------: | ----------: | -------------: | ---------: | ---------: | -------: |
| 普通 | 30512021 |  100 |       25,851,235 |  60,750,402 |          211.2 |        264 |  705.43731 |      40% |
| 绝境 | 30512022 |  120 |      133,425,726 | 313,550,456 |            240 |        300 | 897.829308 |      50% |

- 两档都使用敌方配置 503501202，角色模板 5035012。弱点为物理、量子和虚数，另四属性抗性为 20%，效果抵抗及等级分开计。960 原始韧性按推演室口径显示为 320。普通取等级组 3 的 100 级系数和无限战斗精英组 369，绝境取等级组 3 的 120 级系数和精英组 169。生命使用模板基本生命 16,740、变体倍率 0.513889、等级生命倍率及精英生命倍率，保留未舍入乘积取得三阶段的 2.35 倍生命。阶段速度比由 200 与 160 的基础速度计算。 [敌方变体配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MonsterConfig.json) [阶段比率绑定](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigCharacter/Monster/Monster_W5_Gluttony_02_Config.json)
- 出现的普通左手、右手和紧握左手、右手分别是变体 503202201、503203201、503202301、503203301。前两类共享首领生命，后两类独立。推演继续以已有图鉴动作辨认它们，但按各难度的等级与精英组缩放变体属性。绝境手部取 120 级硬度系数，普通与紧握的派生生命约 18,030,507 和 9,375,871。手部套用同关精英系数的继承方式仍待逐场校准。 [角色模板](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MonsterTemplateConfig.json) [敌方变体配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MonsterConfig.json)

## 时间、判定与环境

- 首轮 300 AV，后续每轮 100 AV，波次和阶段都不重置。普通在 900 AV 前通关，按已过 6、4、2 轮各记一星。绝境在 500 AV 前通关，单列绝境目标与头像框条件。普通在首轮结束前满星以及绝境通关可达成最高头像框条件。推演提供单场结果，帐号的骑士解锁与奖励领取由游戏处理。普通剩 4 轮起，每轮累积 50% 独立增伤，绝境无此援助。 [正式轮数常量](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ChallengePeakCommonConst.json) [倒计时动作与乘区](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEventAbility_ChallengePeakBattle.json) [头像框规则](https://wiki.biligame.com/sr/异相仲裁)
- 普通开场损失 50% 最大生命，速度最高一人降低 20%，最低一人提高 15%。绝境的削血是 70%，减速扩至最快两人。速度按开始时排序，速度一样时推演按队伍顺序解开并列。绝境敌人有 20 层鳞甲，每层减伤 3%，同一次独立攻击对同个目标只减一层，多段攻击保留同一层数直到攻击结束。首领换相时为场上敌人重置层数。 [第 012 期效果](https://wiki.biligame.com/sr/仲裁一览) [关卡增益与鳞甲触发](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEventAbility_ChallengePeakBattle.json)
- 裁决象限三选一。清扫时间给普攻 60% 全抗穿透，普攻与欢愉伤害具有同样的饕噬压制效率。捧腹大笑给全体 50% 欢愉度，每次阿哈时刻额外 10 笑点。领航誓言给首位战技和终结技 50% 全抗穿透。按伤害实际类型应用象限。 [第 012 期裁决象限](https://hsrtierlist.net/anomaly-arbitration/4-8) [普通与绝境增益配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MazeBuff.json)

## 贪欢的神颅

首领位于左右手之间，扩散选敌和邻位按站位计算。槽位编号仍按入场顺序保存。

4.8 普通王棋的首次藏人有一项单独的时序对照。玩家实录中首领首次行动约在 47.35 AV，63.52 AV 自然阿哈时刻的轴上，下一次首领行动还要约 79 AV。此后剩余 67、17 的两帧也指向约 142 AV。按速度 211.2 计算，第一次与第二次间隔约为两个基础回合。只凭这段录像无法确定触发原因，因此默认仍按一个间隔处理。对照选项只延后普通王棋首次藏人之后的下一次行动，不固定抓取或解救结果。独立的时刻补点对照在四欢愉队每次额外补 4 点，两个选项都默认关闭。

4.8 普通王棋另有一个默认关闭的「神颅二阶段本体未击破时的直伤与附伤」对照项。依据是同一场玩家录像中绯英打三个目标的暴击读数，轴数均为倒计时。该项只把二阶段本体的未击破伤害倍率从 0.9 换成 1。它保留真实韧性与削韧、击破判定，不调整双手、轮盘、真实伤害、击破伤害及其他阶段。

| 轴与动作                     | 录像单侧手部 | 录像本体 | 同状态按 0.9 计算本体 | 同状态按 1 计算本体 |
| ---------------------------- | -----------: | -------: | --------------------: | ------------------: |
| 175 一阶段战技附伤           |      122,698 |  128,833 |               128,838 |             143,154 |
| 111 二阶段首次击空前的欢愉技 |      164,722 |  219,629 |               197,642 |             219,602 |
| 91 二阶段饕噬中的欢愉技      |      220,715 |  264,858 |               238,342 |             264,825 |

表中单次只替换本体倍率，保留该次出手的目标和增益。111 轴双手有韧性，91 轴双手已被击破，两次本体均未击破。录像支持在首次击空前已存在差异。差异的来源和起始时点还不能确定，暂按整个二阶段作对照。[连续推演回归用例](../tests/limit-search.test.ts)还检查了修改前后一阶段事件完全相同、二阶段本体实际削韧和 66 轴转场。

- 第一阶段召出两只共享生命的普通手，进入藏人环节时切换为独立生命的紧握手。紧握手单独记录状态，解救后普通手恢复先前的韧性、鳞甲和未到期的狐狸老师、菇菇等易伤。[本体被动](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Gluttony_00_Ability.json#L224-L293)在本体获准行动或退出击破时解除召唤物的控制与击破。已击破的手恢复韧性，未击破的手保留残韧。消灭正确的手可救出被藏角色，获得 20 笑点和两回合 20% 全属性抗性穿透。消灭空手的反击是首领攻击的 3 倍，救援超时则对被抓角色造成首领攻击 9 倍的量子伤害。阿哈的自动解救优先选已揭晓正确答案的手，其余情况在未知手中抽取。 [召唤与救援动作](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Gluttony_00_Ability.json) [敌方技能数值](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MonsterSkillConfig.json)
- 二阶段首次击空后按当阶段满额尝试回血并启动饕噬。星神负债等已占用的生命不可恢复。通常损失的有效伤害额外压低同等生命上限，欢愉伤害额外压低三倍，清扫时间象限的普攻也使用三倍。占用合计达到 77% 后可彻底击空该阶段。轮盘造成的每 1 点有效伤害额外占用 1 点上限，欢愉伤害额外占用 3 点，此外队员的有效伤害还可产生星神的欢愉负债。若红血快被打空而占用不足，留给欢愉伤害收尾可以提高最终占用。未达阈值再次击空会恢复当前可回复生命，贪欢时刻立即行动并重启计时。面具按[事件 20043](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/BattleEventConfig.json)的基础速度 100 叠加关卡等级修正，普通约 75.76 AV，绝境约 66.67 AV。该事件解除敌方控制和击破。 [转段与压制动作](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Gluttony_00_Ability.json) [4.8 技能结束时序修正](https://hsr.hoyoverse.com/zh-cn/news/168353)
- 首领轮盘第 1 枪必定成功，后续每枪炸膛率增加 33 个百分点，命中伤害及炸膛自损按第 1、2、3、4 枪分别乘 1、2、4、8，炸膛自损基数为自身最大生命的 1%，至少保留 1 点生命，并给我方 20 笑点。我方首轮只标记交枪对象，后续标记全队。每枪造成首领最大生命 2.5% 的伤害或使被标记者流失各自最大生命 25%，两者都按枪数逐次翻倍。每点笑点使炸膛率少 0.5 个百分点，最多扣减 40 个百分点。正式服自动战斗在本枪有炸膛率且任一被标记者当前生命不足以承受炸膛时放弃，预判忽略护盾。实际炸膛先抵扣护盾，再扣生命，并清空常规能量。王棋的第 3 枪及以后在该自动规则下总会停枪。极限凹分可单独指明首轮开到第几枪。受击对象、命中和炸膛照常抽取。普通王棋实录中，敌方先打中真珠三次，第 4 枪炸膛。我方四枪累计造成 37.5% 最大生命的伤害，按 25,851,235 计算为 9,694,213.125。连同首领自损 8% 与负债占用 10%，对枪后剩余 44.5%。[轮盘技能脚本](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Gluttony_00_Ability.json) [轮盘自动判定](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAI/ComplexSkillAIGlobalGroup/BattleEvent/Avatar_BattleEvent20042_ComplexSkillAI.json) [敌方变体配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MonsterConfig.json)
- 三阶段初始疯狂值 50，入场同点归我方欢笑领先。之后只在严格反超时切换，反超方提前 50% 行动。欢笑领先提供 100% 暴击率，攻击后为队友恢复 2 个百分点的可回复生命上限。疯狂领先提高首领量子伤害，并按整招扣掉 3 个百分点的可回复生命上限。每点笑点对首领提高 0.2% 独立伤害。魔术秀每次我方技能结算充能 8%，满充能后造成目标各自最大生命 4% 的八段量子支援伤害，基础削韧为 5，并发放 66 笑点。 [首领技能参数绑定](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigCharacter/Monster/Monster_W5_Gluttony_02_Config.json) [魔术秀技能数据 6005101](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/BattleEventSkillConfig.json)
- 三阶段先按普通攻击、一蓄、强化普攻、二蓄、大招推进，之后在二蓄与大招间循环。累计损失 35% 最大生命时清零计数并插入当前对应的一蓄、二蓄或大招。插入技能会解除击破与控制，等待该插入动作结算期间的生命损失不带入下一次计数。二蓄时被击破会取消待发的大招并退回二蓄。大招令常规能量减少其上限的 10%。 [三阶段 AI](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAI/Monster_W5_Gluttony_01_AI.json) [三阶段技能及监听](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Gluttony_01_Ability.json)

轮盘采用自动决策。首领开枪仍由敌方多段攻击入口合并结算，逐枪濒死、忆灵目标与反击插队的相对时序需要实录校准。魔术秀默认在充满后进入独立事件队列。极限凹分的三阶段换底本路线会在首次自然阿哈时刻与狐狸追击全部结束后检查一次。若支援已充满，就在绯英大招前使用这一次机会。下次充满时等欢愉主完成第二次自然出手再插入，最多等到下一次自然阿哈时刻。

### 普通王棋三阶段录像对照

以下数字来自同一场玩家实录，使用倒计时。录像能约束结算结果，无法单凭这一条路线区分所有等效的增伤和提前来源。神颅专属对照项默认关闭，仅在普通王棋显示。通用的逐段判定与[欢愉计伤默认值](planarcadia.md#录像伤害与点数精度)独立生效。本节列出的近似伤害沿用各次校准时的面板与选项。

- 入场 49 笑点、50 疯狂。欢愉主战技后 52 比 50，我方全队提前 50%。同点入场按我方领先，严格反超才拉条，所以单看加 3 反超的条件，起手 48 或 49 都能成功。其他技能和笑点累计仍按实际值计算。
- 该录像的首次群攻后疯狂变为 90，星神联动收尾时首领行动条已经为 0。绯英大招后首领蓄力，疯狂升至 140。旧对照「首次群攻时疯狂反超」曾把这次提前单独设为 100%。补录 18 轴后，改用「临时笑点与反超」对照，两项同时勾选时以后者为准。首次群攻使首领提前 50%，真珠大招给欢愉主的临时笑点把 52 提到 112，战技后到 115。收回 54，61 又低于 90，首领再次提前 50%。两项都关闭时，样本要到 37 轴才蓄力。[三阶段技能和反超处理](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Gluttony_01_Ability.json)
- 「二阶段转入三阶段」只继承神颅身上欢愉角色与装备的标记及其剩余回合，不继承双手标记和饕噬。三阶段未击破倍率另有独立选项。样本 306788598 中，两个对照都开启时绯英入场大招为 4,212,050，单独关掉标记继承为 3,616,234，单独恢复 0.9 为 3,790,845。录像为 4,212,993。
- 「欢愉主与绯英 · 战技计伤时机」按战技出手时的笑点计算王棋增伤，欢愉主附伤也读取当时最高的好活。是否将真珠的临时笑点用于领先判定由「临时笑点与反超」单独控制。66 轴两次战技合计分别约 97,610 与 107,060，录像为 97,650 与 107,060。
- 「三阶段阿哈时刻后的 40 笑点判定」允许时刻补点和战场增点计入总量，同时把星神奖励检查留到角色下次获得笑点。录像中支援结算前星神为 7/8，绯英自然回合入场后为 8/8，星神开大后绯英战技让愿力到 1/8。关闭此项时支援结算前就已为 8/8。
- 61 轴自然时刻读到 79，演出与补点后为 86。两次狐狸追击后魔术秀打出 2,430,016 并加 66，152 比 140 时全队提前。绯英与欢愉主同时归零时按提前前的行动值排序。绯英大招 A 先于两发一魂欢愉技，入场后星神开大，再用战技、大招 B 击破，欢愉主战技后为 165。样本在 34 轴轮到星神，首领剩 56.42%，累计损失约 33.58 个百分点。
- 34 轴星神指定绯英，追加攻击约 285,508。33 轴真珠强化普攻约 144,875，能量 177.108/180。18 轴先结算击破裂伤，韧性已恢复至 320/320，动画中的白条长度不能用来倒推削韧值。
- 「三阶段本体的物理击破与裂伤」把首次复韧前的物理击破首段按 1 计算，物理击破与其裂伤都不乘笑点增伤。录像 61 轴大招 B 含击破 3,089,599，18 轴跳字 48,001。沿用常规处理得到 3,098,338 和 63,842，开启对照得到 3,089,141 和 48,001.42。另一个直伤与附伤对照只在首次复韧前跳过 0.9。若复韧后继续跳过，16 轴绯英大招约 4,137,926，恢复 0.9 后约 3,724,133，录像 3,724,436。录像没有验证其它元素的击破与持续伤害。
- [神颅领先判定](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Gluttony_01_Ability.json#L8528-L8778)在我方反超时排入全队提前，疯狂反超时可取消尚未执行的提前。按实录推断，底本额外回合收回临时笑点后才执行排队的提前。阿哈时刻中发生的反超，等时刻结算时已排入的追击执行后再拉条。具体排队时点仍属对照假设。
- 18 轴裂伤后首领剩 55.63%。群攻让疯狂 140 → 180，真珠满能。真珠给欢愉主，笑点 165 → 225 → 228 → 174，我方提前被撤销，首领第二次提前。样本中狐狸追击后还剩 55.06%，绯英欢愉技后剩 54.04%，此时累计损失跨过 35%。模拟先在疯狂下插入二蓄，疯狂 180 → 230，再结算下一次裂伤和首领群攻，疯狂到 250。录像直接确认 16 轴为 174 比 250，中间的 180、230 和触发段均为推演。
- 16 轴欢愉主自然回合战技回满 160，笑点 177。第二次魔术秀加 66 到 243，绯英插大。10 轴自然时刻开场加 10 到 253，反超 250。欢愉主参演再加 3，时刻结束补 4 到 260。时刻合计约 2,497,149，录像 2,501,954。两发狐狸各约 286,941，录像各 286,960。此时首领剩 38.65%，录像显示 38%。
- 10 轴两次狐狸追击结束后，绯英终结技插在两发一魂欢愉技前，随后进入绯英自然回合，用战技再开大。第二次大招开打前有 45 韧性，首段削 20，其余每段削 5。按整招结束时的状态计算会得到 3,644,311。目前默认按每段削韧后的状态计算，前五次附伤保留 0.9，第六次开始按 1，得到 3,477,526。录像为 3,477,743。这一击的第六段主伤仍有未击破减伤，第六次附伤已解除。仅将本次附伤改回整招结束读取时，命中、削韧和回能不变。补全面板小数后的同一录像配置，真珠 15% 对照得到 3,477,743.907，真珠满级天赋 30% 得到 3,477,510.486。
- 6 轴星神战技指定绯英，追加攻击后，欢愉主大招给星神。欢愉主先打约 3,202,750，首领插入「为死而生的啼哭」，恢复至 320 韧性，疯狂从 250 升至 350。星神接着打约 738,900，愿力从 7 到 8。此时用第三次魔术秀，笑点从 278 到 344。星神终结技约 2,004,938，随后狐狸追击约 305,644，绯英欢愉技约 986,836。若让支援等到追击链后再放，同一样本星神终结技仅约 1,848,154。支援充满的时点仍有疑问，模型在星神战技结算后即满，录像在首领插队时才看到充满。
- 4 轴真珠自然回合入场，狐狸 17%，绯英能量约 234.38。真珠战技后狐狸 21%，绯英约 243.34，终结技击杀。样本战报末招只记录剩余生命约 2,476,473。另行核算 10 段主伤与 10 段附伤，整招约 3,416,050，录像为 3,415,560。溢出部分不计入正式伤害。
- 样本 306788598 和 2390530719 分别在第二轮中三枪和两枪，均在 296.686 AV 结束。战前星神速度只显示 176。以 176.30 推演，星神在 294.952 AV 入场，倒计时显示 6。沿用先前的 176.20 则为 295.119 AV，显示 5，仍可在倒计时 4 击杀。速度小数和绯英的击破特攻仍为假设，样本经过筛选，不能由此估计成功率。
- 未完全吻合的部分包括首次群攻的分人伤害、后续我方生命、最低生命队友的额外治疗落点、真珠强化普攻、部分行动条整数和欢愉主好活。[求解器回归](../tests/limit-search.test.ts)验证同一编号从开场连续推演的时序、资源和击破，未指定攻击目标的随机结果或回填录像伤害。

## 历史关卡面板样本

[历史样本](../src/engine/kingReference.json)逐期列出第 1 至 11 期普通王棋最后一波首领的正式等级、阶段生命、初始速度、攻击基准、初始韧性和效果抵抗。0.28.0 及以前用这些记录计算普通王棋平均面板。0.29.0 起，普通和绝境分别按[当期实关反向校准](target-calibration.md)，历史样本继续用于核对正式关卡。按已存档的各期普通战斗、队列精英组和等级组还原初始属性，速度与韧性额外计入变体的固定增减，三阶段生命应用该变体的技能覆写。第三期神主日开场三层韧性各 70，样本记总值 210。样本保留血条与面板，历史骑士关、裁决象限、阶段动作和召唤队列由对应正式关卡实现决定。 [历史赛期档案](https://www.hsrarchive.cc/endgame/aa/) [第 3 期韧性对照](https://www.hsrarchive.cc/endgame/aa/3/?encounter=304%3Anormal) [第 7 期初始速度和韧性对照](https://www.hsrarchive.cc/endgame/aa/7/?encounter=704%3Anormal)
