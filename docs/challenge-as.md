# 末日幻影

收录 4.7「领航冥茫」和 2.3「冽风骑士」。两期均有常规难度 1 至 4，每档两节点。领航冥茫另有难度 4 星启节点三，合计 17 个可独立推演的节点。前两个星启节点与常规的场景和敌方数据相同，星级按模式分别计分。正式服排期为 2026 年 11 月 16 日至 12 月 28 日和 2024 年 6 月 17 日至 8 月 5 日。下一期「兵锋仙客」尚未开放，暂未加入。

[4.7 正式公告](https://www.hoyolab.com/article/47394097?lang=zh-tw) · [2.3 正式公告](https://www.bilibili.com/opus/944520263964295169) · [末日幻影赛期索引](https://www.hsrarchive.cc/endgame/as/) · [玩法内说明](https://myhsr.wiki/endgame/boss)

## 场景和评分

每节点限时 2,000 行动值。首领的两个阶段各值 1,000 分，按当段生命消耗比例给分。首领倒下时另加剩余行动值，最高 4,000 分。独立召唤物不直接给分。共享生命部件的伤害既已扣在首领血池上，只算一次。分数按整数向下取整，客户端显示取整未找到独立实机记录。

两期常规难度 1 至 4 均用同组挑战目标，双节点星级线为 4,000、5,200 和 6,600 分。星启三节点依次为 6,000、7,800 和 9,900 分，棱彩星为 10,200 分。这里保留单节点未通关时的生命分，可以与其他节点加总。模式是否完成另看各首领是否均被击败。

[计分与守备](https://kaption.one/news/honkai-star-rail-endgame-modes-compared/) · [正式服星级目标表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ChallengeBossTargetConfig.json) · [星启与常规目标](https://wiki.biligame.com/sr/幻影一览)

## 最高难度的开场配置

| 赛季节点 | 开场单位 | 各段生命 | 速度 | 韧性 | 弱点 |
| --- | --- | --- | ---: | ---: | --- |
| 领航冥茫一 | 含辛茹苦的列车长 501402404 | 19,357,998 / 23,229,598 | 176.88 | 480 | 物理、火、量子、虚数 |
| 领航冥茫二 | 枯茎朽骨的引路人 401403604 | 29,696,933 / 29,696,933 | 190.08 | 800 | 开场为空，随破臂追加 |
| 领航冥茫星启三 | 芒寒色正的银骑士 302401304 | 13,198,637 / 13,198,637 | 138.60 | 300 | 物理、火、冰、虚数 |
| 冽风骑士一 | 无望冽风的幻灭者 100401404 | 1,374,858 / 1,374,858 | 171.60 | 开场战斗修正后 250 | 火、雷、风、量子，召唤后移转 |
| 冽风骑士一 | 杰帕德 100402604 | 659,932 | 165.00 | 200 | 雷、量子、虚数 |
| 冽风骑士二 | 芒寒色正的银骑士 302401304 | 1,374,858 / 1,374,858 | 138.60 | 300 | 物理、火、冰、虚数 |

每个节点只有一波开场单位。首领进入第二阶段保留同一计时器，另有召唤物按阶段行为进入。列车长两条血量不同，赛季网页可见表格仅显示首条，页面结构化数据保留两条。两期的银骑士使用同一个实例编号，但分别在各自场景套用精英组，生命不同。共用血池的哀悯长臂有各自速度、弱点和韧性，和引路人共享每段生命。

[领航冥茫四档和星启](https://www.hsrarchive.cc/endgame/as/3022/) · [冽风骑士四档](https://www.hsrarchive.cc/endgame/as/3001/) · [关卡波次和实例表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/StageConfig.json)

## 机制覆盖

| 机制 | 处理范围 |
| --- | --- |
| 坚防守备 | 初始伤害乘 0.50，击破期间守备易伤乘 2，银骑士的众星拱卫另算。转阶段恢复守备。冽风骑士复韧重新获得守备，领航冥茫本阶段首次破韧设首领行动值为 150。历史期延后的精确计量待核。 |
| 领航冥茫末法余烬 | 战技易伤 25%，欢愉易伤 15%。首次击破阶段守备时解除我方控制并激活终结技。 |
| 阿哈帮大忙了 | 领航冥茫节点一难度 3、4 的破晓队成员带贪饕污染，按 4.7 官方规则在开战时给全队三级助阵。全队攻击 +300、防御 +240、生命上限 +600、速度 +12、暴击伤害 +30%。 |
| 冽风骑士末法余烬 | 击破伤害易伤 15%，超击破额外易伤 25%。首次击破阶段守备时恢复战技点并激活终结技。 |
| 列车长与破晓战队 | 第一阶段召赤焰、灰烬，第二阶段召四人。开启力场时成员和列车长获得对应属性免伤，列车长获得弱点保护。单次攻击充能 1 点，含欢愉伤害充能 2 点。难度 1、2 门槛为 8，难度 3、4 为 16，难度 4 力场另有 75% 减伤。力场被打破时对应成员损失 30% 生命上限，保底 1 点，2 回合承伤提高 30%、对应属性抗性降低 60%。能行动且没有力场的队友可以协同重启。 |
| 引路人 | 双臂共享各阶段生命，按自身韧性独立击破。开场本体无弱点，单臂击破使本体和对侧暂获该臂固有弱点，复韧后收回；不影响独立植入。难度 4 每个实际弱点抵消 5 个百分点的初始 20% 减伤，超出后转为易伤。角色过量受伤保留 1 点生命，并累计负载生命，治疗先偿还负载。负载期间伤害降 90%、弱点击破效率降 50 个百分点，连续到第三次自身自然回合时触发致命结算。梦泡耗尽直接扣首领 15% 生命上限并触发击破。 |
| 银骑士 | 枪尖姿态召四件枪尖，齐备时本体韧性保护；授勋姿态暂时不可选中，由雕塑以退场换桂冠；盾牌姿态按反向站位施加可净化的嘲讽，并同步盾牌的单一弱点。难度 4 每件在场雕塑给敌方全体 5% 减伤、3% 增伤。击杀灵魂释放雕塑提高全队增伤，盾牌阵亡另为全队叠加各自生命上限 10% 的护盾，持续 2 回合。各姿态转入按公开录像的行动顺序拟合。 |
| 无望冽风的幻灭者 | 杰帕德同波开战，使用共享护盾并在护盾存在时保护队友韧性。击破杰帕德或打空盾池会解除护盾，扣除其生命。首阶段两支冰锋分别借用两项弱点，第二阶段四支寒冬之槊各借一项。召唤物阵亡归还弱点并直接削首领韧性。首领复用同一计时器进入虚妄之母阶段，使用正式速度和韧性修正。冰锋标记角色后，首领单攻可以追加攻击未击破冰锋的标记者。 |
| 终焉公理 | 两期共 14 条公理均可用。默认无公理，各节点只显示正式配置对应的三条。破碎乐土按施放前的实战速度计算加速。持续腐化与末日追击分别累计对应类别实际伤害，首领守备击破后结算三段固定物理附加伤害。 |

列车长的首轮和换阶段召唤按数据队列实现。赤焰、灰烬、苍翼在难度 3 为 2 级污染、难度 4 为 3 级，首领和曙光无污染。破晓队员被我方击败后，合金保姆获得额外强化普攻，可消耗抗菌层数。保姆两类直接伤害、多人连携动画对应的独立行动和敌方精确阵型仍待校准。引路人的忆灵负载、状态伤害与部分插入动作时点以及银骑士的完整回收增伤仍待逐项复核。

[坚防守备游戏内教程](https://hsr.gachabase.net/tutorials/battle/8158/steadfast-safeguard/beta/4.5.53/16399740?lang=en) · [列车长机制](https://wiki.biligame.com/sr/含辛茹苦的列车长) · [列车长正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Pam_00_Ability_IF.json) · [力场正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W5_Ranger_00_Ability_IF.json) · [引路人机制](https://wiki.biligame.com/sr/枯茎朽骨的引路人) · [领航冥茫各节点的公理](https://www.hsrarchive.cc/endgame/as/3022/)

[引路人正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W4_Pollux_00_Ability_IF.json) · [冽风骑士上半实战](https://ol.3dmgame.com/gl/273013_2.html) · [冽风骑士下半实战](https://ol.3dmgame.com/gl/273013_3.html) · [可可利亚正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W1_CocoliaP1_00_IF_02_Ability.json) · [银骑士正式能力表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/Monster/Monster_W2_Argenti_00_Ability_IFEX.json) · [终焉公理正式参数和施放条件](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEvent/StrongChallengeEX_Talent_Ability.json)

三级助阵对应活动档位表的 3034013，正式增益条目的参数顺序为攻击、防御、最大生命、速度和暴伤。应用于战场有效属性，保存的装备面板保留装配值。

[4.7 版本公告的贪饕侵蚀说明](https://www.hoyolab.com/article/47394097?lang=zh-tw) · [活动增益档位](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ActivityVoracityInvasionBuf.json) · [正式增益参数](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MazeBuff.json)

## 数据与复算

[快照](../src/engine/challengeASData.json)保留正式服场景编号、实例编号、模板编号和独立生命条。引擎通过七位行为模板派发技能，再应用赛期专属属性与状态。查召唤物和抗性时也可按正式七位模板或九位实例查找。攻击、效果抵抗与档案页未列出的二阶段寒冬之槊面板从关卡分组、实例、模板及等级表计算。其余生命、速度、韧性和污染与档案页面结构化数据复核。

在项目目录执行以下命令可以核对快照和规则。[关卡快照复核脚本](../scripts/challenge-as-data.py) · [正式入口独立验收](../tests/as-live.test.ts)

```sh
python3 scripts/challenge-as-data.py --check
node --import tsx --test tests/challenge-as.test.ts tests/as-live.test.ts
```
