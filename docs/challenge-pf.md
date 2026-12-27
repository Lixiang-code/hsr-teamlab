# 虚构叙事

收录三期最高层、七个战斗节点。全部为 85 级，双侧各四轮，模型窗口为 450 AV。各波按正式入场位和同波后备队列加载。清场后沿用累计行动值，后备敌人等一次行动的分段、退场和连锁伤害都结算完才补位。 [首期阵容](https://wiki.biligame.com/sr/叙事一览/游辞漫说) · [首期实战结构](https://www.gamersky.com/handbook/202401/1694728.shtml) · [正式轮次表镜像](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ChallengeStoryMazeExtra.json)

| 赛期 | 节点 | 每波开场 | 每波在表单位 | 主位敌人 |
| --- | --- | --- | --- | --- |
| 2001 游辞漫说 | 上半 | 5、5、5 | 13、14、25 | 银鬃尉官、序列扑满队列、杰帕德 |
| 2001 游辞漫说 | 下半 | 4、4、4 | 13、14、25 | 自动机兵·灰熊、序列扑满队列、史瓦罗 |
| 2002 羁鸟奇谭 | 上半 | 4、4、4 | 13、14、25 | 蚕食者之影、序列扑满队列、彦卿 |
| 2002 羁鸟奇谭 | 下半 | 5、5、5 | 13、14、25 | 资深员工·组长、序列扑满队列、银枝 |
| 2028 虚事成理 | 上半 | 5、5、5 | 29、41、41 | 虚构集合体、金人勾魂使、杰帕德 |
| 2028 虚事成理 | 下半 | 5、5、5 | 29、41、41 | 虚构集合体、月夜天马、可可利亚 |
| 2028 虚事成理 | 节点三（星启） | 5、5、5 | 29、41、41 | 虚构集合体、正阳狮鹫、极乐颠倒·邪愿莲华主 |

现代第一波的虚构集合体由积分状态表示，其余数字均为可出现的敌方单位，关卡达成当前波目标时会跳过未上场的后备。对加载全表的历史节点，每侧 52 个单位；2028 每侧保存 111 个可战斗记录。 [游辞漫说数值](https://www.hsrarchive.cc/endgame/pf/2001/) · [羁鸟奇谭数值](https://www.hsrarchive.cc/endgame/pf/2002/) · [虚事成理数值](https://www.hsrarchive.cc/endgame/pf/2028/) · [正式增援顺序镜像](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/StageInfiniteMonsterGroup.json)

## 积分与机制

击杀基础回能按常规的 50% 计。两期早期节点也按这一规则处理，历史版本差异待实测。 [虚构叙事玩法说明](https://myhsr.wiki/endgame/story)

**2001 和 2002** 使用相同的积分组 201。普通敌人、扑满、精英、首领的每 1% 最大生命损失分别记 3、5、25、50 分，击杀奖励依次 200、1500、1500、3000。累计生命分按已达到的最低血线，治疗后再次打到相同血线无新增积分。每波全清为 10,000、10,000、20,000 分。 [积分组及机制镜像](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEvent/FantasticStoryHard_Scoring_Ability.json) · [同期积分构成](https://wiki.biligame.com/sr/叙事一览/1.6-2.6)

**2001 游辞漫说** 的攻击型终结技逐个目标叠一层爆裂，最多六层。敌方自身回合初或退场时对本位及相邻在场目标引爆。每层基础伤害是战斗事件 90 基础生命乘 85 级生命倍率 188.2636，再乘 0.6，约 10,166.23。迸发每次上两层；激扬以 80% 概率在进场时上一层；崩裂在带爆裂的敌人被击杀后给全队终结技增伤 15%，最高 20 层。爆裂基础伤害使用原始脚本系数，实际帧序和逐层伤害尚待同版本录像验证。 [官方 1.6 更新](https://www.hoyolab.com/article/23866840) · [关卡机制表](https://www.hsrarchive.cc/endgame/pf/2001/) · [正式伤害系数镜像](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEvent/FantasticStoryHard_Ability_1.json)

**2002 羁鸟奇谭** 的恶语钝刀令敌方受到持续伤害增加 35%，持有持续伤负面的敌人造成伤害下降 35%，受一次攻击后提前 35% 行动。毁谤把原持续伤害未被剩余生命截断的 60% 扩到两侧，扩散不再递归，旁侧异抗待逐目标校验。谣诼每次攻击对命中目标叠一层关卡风化，最多五层、三回合，每层原始伤害系数取事件生命的 65%，结算进入风属性抗性、防御和持续伤害入口。诋訾在持续伤结算时按最低生命比例选择治疗对象，回复 10% 最大生命并提前 8%。 [赛期增益](https://www.hsrarchive.cc/endgame/pf/2002/) · [正式增益参数镜像](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MazeBuff.json)

**2028 虚事成理** 的三个节点均使用积分组 203。第一波击杀 20 个单位，每个计 400 分；后二波只给主位敌人扣血积分，每 0.25% 计 40 分。击杀周围杂兵通过命运相连扣主位最大生命的 3%，主位退场就结束当前波。单侧满分仍为 40,000。常规双侧合计 30,000 通关，40,000、50,000、60,000 对应一至三星；星启三侧合计 45,000 通关，60,000、75,000、90,000 对应一至三星，99,000 获得虹星。节点三血量更高、敌方个体不同，没有单独的单侧积分倍率。 [同版本命运相连实测](https://www.miyoushe.com/zzz/article/80249254) · [积分和回合对照](https://allthings.how/hsr-4-5-pure-fiction-how-starward-mode-scoring-works-in-domain-genesis-iv/) · [积分组镜像](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ScoringGroup.json)

**2028 战意与欢愉** 由普通击杀给 5 战意，敌人被击杀还给 1 笑点，常态每获得 1 笑点额外给 2 战意。100 战意触发持续 100 AV 的战意汹涌，敌方易伤 +50%，阿哈速度 +40，并立即开始一次固定 20 笑点、不消耗库存、欢愉技原伤害 50% 的额外时刻。汹涌期间普通击杀最多结转 30 战意。狂欢在汹涌期再给欢愉易伤 +30% 和阿哈速度 +20。狂想使普攻、战技额外给 1 笑点，谜狂使忆灵攻击额外给 2；各自常态按实际命中每名敌人再给 3 战意，汹涌增伤分别给全体与忆灵。 [本期战意和荒腔走板](https://www.hsrarchive.cc/endgame/pf/2028/) · [官方教程的战意与波次说明](https://hsr.gachabase.net/tutorials/battle/8305/pure-fiction/release?lang=chs) · [正式战意规则镜像](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEvent/FantasticStoryHard_Ability_6.json)

**战熄潮平** 使用中立战斗事件 30505。其触发脚本把 15 次及 3.5 倍直接传至技能 3050501，技能在每次循环内重新选取存活目标，并写入 350% 虚数欢愉倍率。参演优先级为 149，排在火花、绯英之后和砂金之前。模拟用关卡自己的基底结算，按固定 80 级欢愉基数、零个体欢愉度及零暴击计算；中立事件的有效等级和暴击面板尚缺实战数值对照。 [中立事件映射](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/BattleEventData.json) · [十五段技能脚本](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/Config/ConfigAbility/BattleEventAbility_ChallengePeakBattle.json) · [参演顺序表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/ElationSkill.json)

**特殊敌方个体** 含早期的两只序列扑满。扑满完成第二次准备行动后保护韧性，第三次施放逃跑技能时退场，保留之前扣血所得积分并放出同波补位空间。双期的指定杰帕德使用配表四招且无常规模板召援，灰熊和彦卿使用各自关卡的出手顺序，击破后的部分动作计数回退仍沿用近似。2028 的狸猫记者使用专用评级参数，未截顶的末击伤害达到最大生命 30% 给 5 笑点和 20% 欢愉度两回合，未达到给 3 笑点和 10% 欢愉度两回合，另计关卡本身的击杀笑点。 [扑满技能](https://myhsr.wiki/monster/8002050) · [狸猫技能](https://myhsr.wiki/monster/5012110) · [正式特殊个体覆盖参数](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/MonsterConfig.json)

**2028 星启节点污染**。原表仅给节点三的治安忠犬及喜剧学家配置三级污染。`[1,0]` 按同种敌人逐次进场循环解释，实际采用已有三级贪饕压制和阿哈帮大忙。邪愿莲华主可把总在场数量扩至九，正式增援始终只补该波开场的五个位置。 [本期星启敌人数上限](https://wiki.biligame.com/sr/叙事一览#当前第028期-虚事成理) · [正式污染名单及轮替表](https://github.com/DimbreathBot/TurnBasedGameData/blob/dde48a7383175f4f12782d145f57c3054d3a5c93/ExcelOutput/StageInvasionConfig.json)

## 复算口径

敌人记录只有关卡编号、波次、正式属性和状态所需元数据，角色与关卡图片、音频和原始配置文件并未随工程复制。HP 按普通难度等级倍率、波次精英组、个体生命倍率和波次生命倍率算出，攻击另乘波次攻击系数，速度和韧性沿用对应个体。部分高血量查表值与档案库可能相差数点生命，计算采用固定正式服快照的十进制数据并在最终环节取整。其余未明确区分的敌方变体使用现有敌方模型，专属召唤布位和动画帧序仍需实战核对。 [4.8 正式服数据快照镜像](https://github.com/DimbreathBot/TurnBasedGameData/tree/dde48a7383175f4f12782d145f57c3054d3a5c93) · [计算脚本](../scripts/rebuild-pf.py)

单主输出的 200% 回能上界压力用例以银枝为主攻，另三名治疗者的攻击设为 1。引擎七个节点均结算 40,000 分。早期四个节点分别完整消灭 52 个单位。现代首波在单次群体攻击跨过第 20 次击杀时可能实际有更多单位归零，首波仍封顶 8,000 分；第二、三波剩余单位因主位敌人退场而撤去，也不另给积分。该用例用于验证接线与积分收敛。 [模拟压力用例](../tests/challenge-pf.test.ts)

`python3 scripts/rebuild-pf.py --check` 使用固定版本的数值表重新提取并校验。已有上游 `ExcelOutput` 时可附 `--source-dir /path/to/ExcelOutput` 离线复核。`npx tsx --test tests/challenge-pf.test.ts` 验证阵容、位次、早期积分、爆裂、不同增益与现代三个节点的积分和战意。 [回归用例](../tests/challenge-pf.test.ts)
