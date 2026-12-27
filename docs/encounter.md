# 单波实战实验模型

本页描述旧版单波实验靶。多波与图鉴配置见[新版说明](waves.md)。默认使用单个精英。可切换为[同场多敌](multiple.md)，各自拥有生命、韧性和独立行动条。打开「单波实战」，点「敌方设置」可配置生命、韧性、弱点、防御前单次攻击数值和基础受击回能。敌方每次出手按仇恨选一人攻击。目标是观察行动和资源的相互影响，尚未接入实际关卡脚本。

可选配置均在 `config.encounter` 下。省略时保留原有单敌设定。

| 字段 | 作用 |
| --- | --- |
| enemies | 2 至 5 名同时在场的独立敌人，不能和多次连续补位一起设置。 |
| priority | 选敌策略取 auto、center、low、high、weak，默认为 auto。 |
| targets | 1 至 6 个同模板敌人，按次序补位。击杀后清除目标专属状态，下一位满血满韧，从 10000 路程开始。保留队伍资源和召唤物进度，不重新触发入场效果。 |
| techniques | 战前使用秘技的角色 ID。默认不使用。单次最多选一项先攻和一项领域，见[秘技计划](techniques.md)。 |
| elemental | 按伤害属性指定抗性，单位为百分点，未设置的属性沿用通用值。 |
| controlRes | 控制抵抗百分比，作用于已接入的控制判定。 |
| modifiers | enemyDef 为可移除的防御提升，slow 和 slowChance 为受击减速及其概率，单位为百分点。见[驱散与净化](cleanse.md)。 |

## 计分和复现

- 伤害按实际扣减生命计算。最后一击超过剩余生命的部分不计，最后一名目标死亡后停止。多目标补位时，击杀率与击杀 AV 对应全部目标清空。高击杀率时有效伤害会集中在同一上限，比较方案要看击杀率、全员存活率、击杀 AV。平均首次击破和平均击杀 AV 各自仅统计已发生的样本。
- 每场都有唯一的追击、持续伤害、击破和直伤贡献记录。击破造成的灼烧、裂伤、触电和风化后续跳伤列入持续伤害，冻结和纠缠附伤列入击破。停云赐福雷伤计入受福者直伤。有效治疗只统计实际回补的生命，护盾吸收单列。
- 智能策略用 12 个独立训练样本比较有限候选。击杀次数优先，其次看全员存活，再综合有效伤害与清场耗时。训练阶段允许选择自动拟合方案。实际报告再按设置的种子与样本数重跑。速度扫描每档用同一批 32 个样本做粗筛，再用批量对照复核。自动逻辑和治疗阈值仍为假设。
- 默认示例见 [encounter.json](../examples/encounter.json)。原有的无 `encounter` 配置继续使用固定单靶。固定靶不计算敌人攻击、动态击破或新版的追击和持续伤害分支。跨模型对照会取消。
- 使用 `npm run --silent simulate -- examples/encounter.json` 复算。回放中「回合与时点」显示每个事件的归属，CSV 支持导出生命、韧性、受击、治疗与击破量。

## 已接入的部分角色交互

| 类别 | 规则和公开参考 |
| --- | --- |
| 独立追击 | [景元](https://www.prydwen.gg/star-rail/characters/jing-yuan)的神君保留剩余路程，按段数调整速度，出手后回到三段。 |
| 受击反击 | [克拉拉](https://www.prydwen.gg/star-rail/characters/clara)的标记与强化反击，[三月七](https://www.prydwen.gg/star-rail/characters/march-7th)的受盾队友被击反击。 |
| 击破与生命阈值 | [姬子](https://hsr.keqingmains.com/misc/5s-at-a-glance/)按精英击破触发追击，[黑塔](https://www.prydwen.gg/star-rail/characters/herta)按半血触发。 |
| 负面效果 | [真理医生](https://www.prydwen.gg/star-rail/characters/dr-ratio)按已建模的减益数量判断战技追击，终结技标记允许队友触发。 |
| 持续伤害 | [卡芙卡](https://www.prydwen.gg/star-rail/characters/kafka)的强化后触电与追击引爆、[桑博](https://www.prydwen.gg/star-rail/characters/sampo)的风化叠层和持续伤害易伤、[桂乃芬](https://www.prydwen.gg/star-rail/characters/guinaifen)的灼烧和引爆，以及[卢卡](https://www.prydwen.gg/star-rail/characters/luka)的裂伤上限。 |
| 其他部分机制 | [希露瓦](https://www.prydwen.gg/star-rail/characters/serval)的触电延长、[虎克](https://www.prydwen.gg/star-rail/characters/hook)的灼烧和[艾丝妲](https://www.prydwen.gg/star-rail/characters/asta)的单体蓄能与普攻灼烧。 |

完整数据覆盖与机制覆盖须分别检查。当前按 80 级、E0 至 E6 和满行迹处理。图鉴敌人使用独立技能组，支持群攻及多波，详见[波次模型](waves.md)。首领和特殊关卡脚本尚未完整覆盖。已录入分段削韧的动作按段重判破韧状态，其余多段攻击仍按末段总扣，参见[分段说明](break.md)。普通击破附带状态单独做命中判定，第二跳的部分乘区取快照。追击、装备叠层、治疗和技能触发仍有角色专属缺口。

另见 [时序说明](turns.md)、[击破数值](break.md)、[存活与治疗](survival.md)、[验证模板](compare.md)。

[一万次单波样例结果](../examples/encounter-result.json)使用相同的示例配置，仅把样本数从 1000 改为 10000。结果保留了首条样本的完整回合记录。
