# 末日幻影

收录三期、26 个可独立推演的节点。三期均有常规难度 1 至 4，每档两节点。4.7、4.8 两期另有难度 4 星启节点三。前两个星启节点沿用常规场景和敌方数据，星级按模式分别计分。

| 正式服赛期 | 开放时间 | 可选节点 |
| --- | --- | --- |
| [4.8 兵锋仙客](https://hsr.hoyoverse.com/zh-cn/news/168353) | 2026 年 12 月 28 日至 2027 年 2 月 8 日 | 8 个常规，另有星启第三队 |
| [4.7 领航冥茫](https://www.hoyolab.com/article/47394097?lang=zh-tw) | 2026 年 11 月 16 日至 12 月 28 日 | 8 个常规，另有星启第三队 |
| [2.3 冽风骑士](https://www.bilibili.com/opus/944520263964295169) | 2024 年 6 月 17 日至 8 月 5 日 | 8 个常规 |

[末日幻影赛期索引](https://www.hsrarchive.cc/endgame/as/) · [玩法内说明](https://myhsr.wiki/endgame/boss)

## 场景和评分

每节点限时 2,000 行动值。首领的两个阶段各值 1,000 分，按当段生命消耗比例给分。首领倒下时另加剩余行动值，最高 4,000 分。独立召唤物不直接给分。共享生命部件的伤害既已扣在首领血池上，只算一次。分数按整数向下取整，客户端显示取整未找到独立实机记录。

三期常规难度 1 至 4 均用同组挑战目标，双节点星级线为 4,000、5,200 和 6,600 分。星启三节点依次为 6,000、7,800 和 9,900 分，棱彩星为 10,200 分。这里保留单节点未通关时的生命分，可以与其他节点加总。模式是否完成另看各首领是否均被击败。

[计分与守备](https://kaption.one/news/honkai-star-rail-endgame-modes-compared/) · [正式服星级目标表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ChallengeBossTargetConfig.json) · [星启与常规目标](https://wiki.biligame.com/sr/幻影一览)

## 最高难度的开场配置

| 赛季节点 | 开场单位 | 各段生命 | 速度 | 韧性 | 弱点 |
| --- | --- | --- | ---: | ---: | --- |
| 兵锋仙客一 | 兵戈扰攘的常胜军 401401304 | 18,478,092 / 18,478,092 | 158.40 | 480 | 火、冰、雷、量子 |
| 兵锋仙客二 | 弗有垂暮的不老仙 202401604 | 14,782,473 / 14,782,473 | 158.40 | 240 × 3 | 物理、火、冰、量子，第二阶段转移 |
| 兵锋仙客星启三 | 万众瞩目的超偶像 501401404 | 42,587,601 / 42,587,601 | 158.40 | 440 | 物理、火、量子、虚数，开场锁韧 |
| 领航冥茫一 | 含辛茹苦的列车长 501402404 | 19,357,998 / 23,229,598 | 176.88 | 480 | 物理、火、量子、虚数 |
| 领航冥茫二 | 枯茎朽骨的引路人 401403604 | 29,696,933 / 29,696,933 | 190.08 | 800 | 开场为空，随破臂追加 |
| 领航冥茫星启三 | 芒寒色正的银骑士 302401304 | 13,198,637 / 13,198,637 | 138.60 | 300 | 物理、火、冰、虚数 |
| 冽风骑士一 | 无望冽风的幻灭者 100401404 | 1,374,858 / 1,374,858 | 171.60 | 开场战斗修正后 250 | 火、雷、风、量子，召唤后移转 |
| 冽风骑士一 | 杰帕德 100402604 | 659,932 | 165.00 | 200 | 雷、量子、虚数 |
| 冽风骑士二 | 芒寒色正的银骑士 302401304 | 1,374,858 / 1,374,858 | 138.60 | 300 | 物理、火、冰、虚数 |

每个节点只有一波开场单位。首领进入第二阶段保留同一计时器，另有召唤物按阶段行为进入。列车长两条血量不同，赛季网页可见表格仅显示首条，页面结构化数据保留两条。两期的银骑士使用同一个实例编号，但分别在各自场景套用精英组，生命不同。共用血池的哀悯长臂有各自速度、弱点和韧性，和引路人共享每段生命。

[兵锋仙客四档和星启](https://www.hsrarchive.cc/endgame/as/3023/) · [领航冥茫四档和星启](https://www.hsrarchive.cc/endgame/as/3022/) · [冽风骑士四档](https://www.hsrarchive.cc/endgame/as/3001/) · [关卡波次和实例表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/StageConfig.json)

## 机制覆盖

| 机制 | 处理范围 |
| --- | --- |
| 坚防守备 | 初始伤害乘 0.50，击破期间守备易伤乘 2，银骑士的众星拱卫另算。转阶段恢复守备。冽风骑士复韧重新获得守备，领航冥茫本阶段首次破韧设首领行动值为 150。兵锋仙客补到至少 150，若已更晚行动则保留。历史期延后的精确计量待核。 |
| 兵锋仙客末法余烬 | 普攻易伤 25%，欢愉易伤 15%。按首领实际击破事件解除控制，全队角色及可行动的忆灵行动提前 100%。同一次击破只发放一次。复韧后再击破也触发的判定来自脚本，待实机核对。详见[本期专属规则](#兵锋仙客的关卡规则)。 |
| 领航冥茫末法余烬 | 战技易伤 25%，欢愉易伤 15%。首次击破阶段守备时解除我方控制并激活终结技。 |
| 阿哈帮大忙了 | 领航冥茫节点一难度 3、4 的破晓队成员和兵锋仙客星启第三节点的超偶像等敌人带贪饕污染，按各期公告在开战时给全队三级助阵。全队攻击 +300、防御 +240、生命上限 +600、速度 +12、暴击伤害 +30%。 |
| 冽风骑士末法余烬 | 击破伤害易伤 15%，超击破额外易伤 25%。首次击破阶段守备时恢复战技点并激活终结技。 |
| 列车长与破晓战队 | 第一阶段召赤焰、灰烬，第二阶段召四人。开启力场时成员和列车长获得对应属性免伤，列车长获得弱点保护。单次攻击充能 1 点，含欢愉伤害充能 2 点。难度 1、2 门槛为 8，难度 3、4 为 16，难度 4 力场另有 75% 减伤。力场被打破时对应成员损失 30% 生命上限，保底 1 点，2 回合承伤提高 30%、对应属性抗性降低 60%。能行动且没有力场的队友可以协同重启。 |
| 引路人 | 双臂共享各阶段生命，按自身韧性独立击破。开场本体无弱点，单臂击破使本体和对侧暂获该臂固有弱点，复韧后收回；不影响独立植入。难度 4 每个实际弱点抵消 5 个百分点的初始 20% 减伤，超出后转为易伤。角色过量受伤保留 1 点生命，并累计负载生命，治疗先偿还负载。负载期间伤害降 90%、弱点击破效率降 50 个百分点，连续到第三次自身自然回合时触发致命结算。梦泡耗尽直接扣首领 15% 生命上限并触发击破。 |
| 银骑士 | 枪尖姿态召四件枪尖，齐备时本体韧性保护；授勋姿态暂时不可选中，由雕塑以退场换桂冠；盾牌姿态按反向站位施加可净化的嘲讽，并同步盾牌的单一弱点。难度 4 每件在场雕塑给敌方全体 5% 减伤、3% 增伤。击杀灵魂释放雕塑提高全队增伤，盾牌阵亡另为全队叠加各自生命上限 10% 的护盾，持续 2 回合。各姿态转入按公开录像的行动顺序拟合。 |
| 无望冽风的幻灭者 | 杰帕德同波开战，使用共享护盾并在护盾存在时保护队友韧性。击破杰帕德或打空盾池会解除护盾，扣除其生命。首阶段两支冰锋分别借用两项弱点，第二阶段四支寒冬之槊各借一项。召唤物阵亡归还弱点并直接削首领韧性。首领复用同一计时器进入虚妄之母阶段，使用正式速度和韧性修正。冰锋标记角色后，首领单攻可以追加攻击未击破冰锋的标记者。 |
| 终焉公理 | 三期共 20 条不同的公理均可用。默认无公理，各节点只显示正式配置对应的三条。破碎乐土按施放前的实战速度计算加速。持续腐化与末日追击分别累计对应类别实际伤害，首领守备击破后结算三段固定物理附加伤害。 |

列车长的首轮和换阶段召唤按数据队列实现。赤焰、灰烬、苍翼在难度 3 为 2 级污染、难度 4 为 3 级，首领和曙光无污染。破晓队员被我方击败后，合金保姆获得额外强化普攻，可消耗抗菌层数。保姆两类直接伤害、多人连携动画对应的独立行动和敌方精确阵型仍待校准。引路人的忆灵负载、状态伤害与部分插入动作时点以及银骑士的完整回收增伤仍待逐项复核。

[坚防守备游戏内教程](https://hsr.gachabase.net/tutorials/battle/8158/steadfast-safeguard/beta/4.5.53/16399740?lang=en) · [列车长机制](https://wiki.biligame.com/sr/含辛茹苦的列车长) · [列车长正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Pam_00_Ability_IF.json) · [力场正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Ranger_00_Ability_IF.json) · [引路人机制](https://wiki.biligame.com/sr/枯茎朽骨的引路人) · [领航冥茫各节点的公理](https://www.hsrarchive.cc/endgame/as/3022/)

[引路人正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W4_Pollux_00_Ability_IF.json) · [冽风骑士上半实战](https://ol.3dmgame.com/gl/273013_2.html) · [冽风骑士下半实战](https://ol.3dmgame.com/gl/273013_3.html) · [可可利亚正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W1_CocoliaP1_00_IF_02_Ability.json) · [银骑士正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W2_Argenti_00_Ability_IFEX.json) · [终焉公理正式参数和施放条件](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEvent/StrongChallengeEX_Talent_Ability.json)

三级助阵对应活动档位表的 3034013，正式增益条目的参数顺序为攻击、防御、最大生命、速度和暴伤。应用于战场有效属性，保存的装备面板保留装配值。

[4.7 版本公告的贪饕侵蚀说明](https://www.hoyolab.com/article/47394097?lang=zh-tw) · [活动增益档位](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ActivityVoracityInvasionBuf.json) · [正式增益参数](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MazeBuff.json)

## 兵锋仙客的关卡规则

常规与星启的前两个终局节点分别是 420594、420604，星启第三节点是 420614。前两个节点也可在低难度单独比较。点击关卡选择终焉公理，留空可以测不带增益的对照。三节点的[公理清单](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ChallengeBossGroupExtra.json)和[星启第三场配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ChallengeBossMazeTierce.json)分别核对。

| 节点 | 可选公理及生效条件 |
| --- | --- |
| 常胜军 | **以柔克刚**让欢愉伤害获得 15% 全属性抗性穿透，破坏战甲或百炼战甲另得 3 笑点。**气涌如山**在施放终结技后给本人 50% 战技暴伤，持续 2 回合。**前尘影事**要求场上至少有 3 个忆灵，满足时全队增伤 60%。 |
| 不老仙 | **膏腴之地**给全队 30% 战技与终结技增伤，编队首位再加 30%。**牵丝攀藤**每击杀一名敌人叠加 5% 全场击破易伤，最多 25%，新敌人也继承。**博弈战场**给全队普攻增伤 50%，击杀者行动提前 10%。 |
| 超偶像 | **喜上眉梢**使敌人欢愉易伤增加 30%，队内有欢愉角色时全队弱点击破效率增加 50%。**才藻富赡**降低敌方风、雷抗性各 40%。**披坚执锐**给全队物理伤害提高 50%，敌人物理抗性降低 20%。 |

每个阶段单独累计经过的行动值。按[场地脚本](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEvent/StrongChallengeEX_Environment_Ability.json)的全局行动延迟和[变体技能参数](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MonsterSkillConfig.json)折算，阶段内经过 400 AV 后敌方全体易伤增加 10%，此后每 200 AV 增加 10%，上限 40%，新召唤物继承。首次触发的计时起点仍需实机复核。通用末日假想敌继续使用冽风骑士和领航冥茫原来的 5 个最高难度样本。

### 常胜军

- 按[首领行为表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAI/Monster_W4_Nikadory_00_AI_IF.json)和[天谴之矛与战甲脚本](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W4_Nikadory_00_Ability_IF.json)处理。天谴之矛随首领行动，后台召唤 4 名被征服者，共享首领本体计分。首领居中，被征服者左右各两名。
- 各角色开场 1 层荣耀，每消耗 1 战技点加 1 层，每层增加 2% 暴伤。按攻击者荣耀扣目标战甲，一次多段攻击只结算一次。击破战甲回 1 战技点，二阶段另给攻击者 1 层荣耀。战技点上限按本场配置改为 999。
- 实机核对中，死龙连续六喷和主动收尾在两阶段都合计扣一次甲。另测得姬子·启行的一整套大招也只扣一次甲。实际扣量取攻击者的荣耀层数。命中以敌方实例取并集，即使最后一次弹射漏掉首领，之前的群攻仍计入。姬子的助战单独结算。参见[死龙的连续施技](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Servant/Servant_CastoriceServant_00_Ability.json#L8373-L8416)、[姬子·启行的终结技和助战](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Avatar/Avatar_HimekoNova_00_Ability.json)和[扣甲回归](../tests/as-attack-boundary.test.ts)。
- 实际击破时立即清空剩余战甲并给一次破甲奖励，同招后续段解除战甲减伤。第一阶段有实机确认。第二阶段普通攻击受锁韧限制，若关卡机制令本体韧性归零，按[百炼战甲的击破事件](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W4_Nikadory_00_Ability_IF.json#L11283-L11647)处理，尚缺提前击破的实机样本。
- 首领开局 12 层战甲，蓄力时改为 25 层。第二阶段难度 1、2 有 49 层百炼战甲，难度 3、4 有 99 层，未破甲时锁韧。首领破甲时损失 3% 生命，两个阶段分别削韧 80、320。被征服者阵亡使首领损失 2% 生命和 40 韧性，矛自行回收不给击杀奖励。
- 二阶段根据未破甲的被征服者人数决定强化攻击数量。矛雨首发选定目标后排除上一段目标，单人时连续命中。矛的吸收与首领动作用同一时点结算，控制打断、反击与回收的先后仍待校准。

### 不老仙

- 按[召唤与转移脚本](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W2_Xuanlu_00_Ability_IF.json)和[鹿群攻略](https://www.taptap.cn/moment/843432828359149966)处理。首领有 3 层韧性，每层 240。普通召唤物被消灭时扣本体 0.8% 生命和 20 韧性，得力干将则扣 8% 和 160。死亡与补位在整次攻击结束时结算，多段弹射不会提前命中新单位。
- 第一阶段两名器元士在首领两侧，外侧为肃风之杪和魔阴身士卒。第二阶段两名得力干将分持火、物理和冰、量子弱点，每人在场时首领减伤 45%。干将被消灭后弱点回到首领及存活的另一名干将，外加植入独立保留。
- 处理肃风减伤、缃叶拉条、繁花治疗与击杀枝梢后的滋养。嘉实技能累计 3 次后首领行动归零，发动斑龙触。天女在场时，噬命按受击前后实际生命比例差继续压低可回复上限，最多降低 99%。补位与复起同一时点的顺序、多重仙光的覆盖以及特殊免死后的噬命仍待核。

### 超偶像

- 按[主副战场脚本](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Vtuber_00_Ability.json)和[末日变体](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Vtuber_00_Ability_IF.json)处理。主场两个输出端与首领共用血池，首领开场、转阶段和开播时锁韧。连麦时副场单独结算，欢愉技只能攻击副场。第一阶段副场为 3 本攻击性阅读物，第二阶段为直播小助手和两名摇滚狂徒。
- 连麦期间首领每次进入自身回合都重置人气。第一阶段人气极限为 4、第二阶段为 5。任一输出端达到极限后副场每名敌人损失自身生命上限的 15%，我方获得 5 笑点。同一端到达极限后，重置前不会重复发放。清空副场时首领失去 10% 生命和 200 韧性，同时返还 2 战技点，触发按 20 笑点结算的额外阿哈时刻。
- [污染配置](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/StageInvasionConfig.json)用于首领和第二阶段一名摇滚狂徒，首领最后一条基础生命耗尽后继续处理贪饕压制。[倒计时事件 20039](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/BattleEventConfig.json)按基础速度 40 乘本关等级倍率 1.32，约 189.4 AV。该时长、自动选人按攻击最高者的拟合、跨场联动、污染换条期间未通关的生命分仍待实机校准。

## 数据与复算

[早期两期快照](../src/engine/challengeASData.json)与[兵锋仙客增量快照](../src/engine/challengeAS3023Data.json)保留正式服场景编号、实例编号、模板编号和独立生命条。引擎通过七位行为模板派发技能，再应用赛期专属属性与状态。查召唤物和抗性时也可按正式七位模板或九位实例查找。攻击、效果抵抗与档案页未列全的二阶段寒冬之槊、被征服者和副场单位面板从关卡分组、实例、模板及等级表计算。其余生命、速度、韧性和污染与档案页面结构化数据复核。

在项目目录执行以下命令可以核对快照和规则。[关卡快照复核脚本](../scripts/challenge-as-data.py) · [正式入口独立验收](../tests/as-live.test.ts) · [兵锋仙客回归](../tests/as-3023.test.ts)

```sh
python3 scripts/challenge-as-data.py --check
node --import tsx --test tests/challenge-as.test.ts tests/as-live.test.ts tests/as-3023.test.ts
```
