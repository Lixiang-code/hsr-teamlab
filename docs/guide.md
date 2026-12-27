# 星轨推演室 · 文档导航

[返回项目首页](../README.md)　·　[赛期索引](challenge-index.md)　·　[角色机制](coverage.md)　·　[验证范围与已知偏差](validation.md)

文档中的关卡、角色和配队示例使用本地地址 `http://127.0.0.1:8897`。请先按[本地运行](../README.md#本地运行)安装依赖，再执行 `npm run build` 和 `npm start`。

## 你想比较什么？

| 想解决的问题 | 从这里开始 | 先看哪个结果 |
| --- | --- | --- |
| 本期能用什么队，能不能 0T？ | [本期攻略](season-board.md) | 分别看上下半、星启和王棋节点，先选一队后自动排除重名队友 |
| 为什么白厄变身后出手数变了？ | [白厄倒计时复核](phainon-audit.md) | 对比同号样本中的插队和末击 |
| 哪些队伍和角色适合我的投入档位？ | [队伍榜与角色榜](leaderboard.md) | 看代表队的派生和角色的独立强队数 |
| 有喜欢的角色，先试哪几队？ | [推荐阵容](lineups.md) · [四档评分](team-bench.md) | 按养成档位和目标玩法筛选，再核对首轮行动 |
| 六人里选哪四个上场？ | [队伍对比](pool-teams.md) | 固定必选角色，查看每位替补换下谁最合适 |
| 还能投入一金或两金，补给谁？ | [加金推荐](gold.md) | 比较原装、免费换装、只加金和加金后换装 |
| 如果补星魂或光锥会改变首发呢？ | [联合选人和加金](joint.md) | 比较零金、一金、两金各自的最优四人，以及固定原阵容的代价 |
| 多几条速度能换来一次行动吗？ | [配速助手](speed.md) · [双人配速](pair.md) | 在相同时间窗里看实际行动次数、出手顺序与队伍伤害 |
| 该穿速度鞋、充能绳还是换套装？ | [同定位配装分支](attribute-plans.md) · [遗器期望](relic-expectation.md) | 固定队友和光锥，比较第一次关键技能和下一轮回转 |
| 不同关卡怎么分队？ | [取舍求解与多队分配](laboratory.md) | 查看角色互斥后的合计成绩与各星级达成率 |
| 改好的配置换队后还能找回吗？ | [手动修改与备份](manual-switch.md) | 查看哪些字段能跟随角色迁移，哪些只能随原方案备份 |

**第一次做对照**，建议从角色页选队，调整实际星魂、光锥和遗器，设为基准。选定同一关卡后只改一个变量，例如把长夜月的生命鞋换成速度鞋。对比两份战报里的首次召唤、自爆和遐蝶召龙时点，再看总伤差距。

## 调整单个角色

在队员下方切换方案和整体档位。星魂区列出当前已启用的各阶效果，点击光锥下方的叠影数字可同时更换光锥和等级。已点亮的等级连续显示。

- **只想换遗器** 可以单独改遗器档位，也可以直接在躯干、脚部、位面球和连结绳的下拉菜单里更换主属性。点每行右侧的列表图标查看单件词条。默认统计六件主副属性，勾选后只看副属性。
- **看面板差异** 面板按当前方案和档位突出 2 至 4 项，最高分带青色色条。优先突出达到最高分六成且不低于 5 分的词条，同时考虑推荐的速度鞋、充能绳和治疗衣。其余相关属性加粗，低优先级属性用灰色。遗器统计中，固定攻击和攻击百分比等独立判断。箭头显示本次改动带来的增减，约 2.5 秒后消失。
- **连续比较** 已制表的组合直接读取期望值。自选组合需要重新分配预算时，页面会显示计算提示。可以继续换主属性或取消，计算只应用最后一次选择。换人会取消尚未完成的计算。

## 读懂成绩

- **前 300 AV** 统计整场累计行动值小于 300 的伤害，恰好 300 AV 已超出窗口。正式关卡提前清场会停止记伤。比较速通表现时，同时看通关率、平均通关用时和全员存活率。[评分靶与速通靶](team-bench.md) · [无生存位配队 1.x–2.x](rush-early.md) · [3.x–4.x](rush-late.md)
- **限时对照**共用一次预算，取相同样本编号。联合求解会自动完成所有配置的首两场，候选较多时可能超过设定秒数。样本较少或名次接近时，缩小候选范围，换种子复核。[时间预算](time-budget.md) · [批量统计与按需回放](browser-battles.md)
- **固定靶**适合核对直伤。要判断受击回能、击杀再动或首领转阶段，请切到实战场景。[伤害期望](damage-expectation.md) · [多目标](multiple.md) · [多波次](waves.md) · [击破](break.md)

## 查关卡与角色

[赛期索引](challenge-index.md)区分可推演节点与仅供查阅的往期资料。异相仲裁的骑士、普通王棋与绝境入口见[各期阵容和血量](challenge-king.md)。另可查阅[虚构叙事](challenge-pf.md)、[末日幻影](challenge-as.md)和[王棋生命收支](king-reconciliation.md)。

角色按首次上线版本编排。表中链接记录对应阶段的实现和取舍，旧文中的覆盖数量与默认参数可能已更新。查单个角色时，先看[逐角色机制与偏差](coverage.md)，再核对[普通星魂](eidolons.md)和[奇缘星魂](ex-rank.md)。

| 版本 | 角色与分段 | 配装 | 敌人与关卡 | 自动操作 |
| --- | --- | --- | --- | --- |
| 1.x | [直伤参数](profiles.md) · [伤害分段](weights.md) | [遗器](relic-plans1.md) · [光锥](cone-plans1.md) | [敌人](enemies.md) · [首领](bosses.md) · [混沌](moc.md) | [自动逻辑调研](research-auto.md) |
| 2.x | [角色](penacony.md) · [分段](segments2.md) | [遗器](relic-plans23.md) · [光锥](cone-plans23.md) | [敌人](enemies2.md) · [混沌](moc-2.x.md) | [策略与选敌](auto2.md) |
| 3.x | [角色与忆灵](amphoreus.md) · [分段](segments3.md) | [遗器](relic-plans23.md) · [光锥](cone-plans23.md) | [敌人](enemies3.md) · [混沌](moc-3.x.md) | [角色与忆灵](auto3.md) |
| 4.x | [角色与欢愉](planarcadia.md) · [分段](segments4.md) | [遗器](relic-plans4.md) · [光锥](cone-plans4.md) | [敌人](enemies4.md) · [混沌](moc-4.x.md) | [策略与选敌](auto4.md) |

## 复现与校准

在仓库根目录按[首页](../README.md)安装依赖后，挑一个小场景复算。以下命令使用[混沌回忆双队输入](../examples/hall.json)，可与[已保存结果](../examples/hall-result.json)逐项对照。

```sh
npm run --silent simulate -- examples/hall.json
```

- **查计算依据**，从[固定对照复核](study-review.md)找到案例和筛选条件，核对[角色副词条评分 1.x](role-review1.md)、[2.x–3.x](role-review23.md)、[4.x](role-review4.md)。
- **查实战差异**，从[录像校准索引](field.md)进入[饮月与素裳](field-luna.md)、[双王自动](field-saber.md)或[伤害乘区](field-weakness.md)。按[实战比对格式](compare.md)记录首次分歧。公开片段只验证对应事件，整体还原率仍待独立整场样本验证。

## 开发入口

| 想改动的内容 | 先读 | 代码入口 |
| --- | --- | --- |
| 角色、装备与图标数据 | [数据目录和重建流程](../scripts/catalog/README.md) · [图标来源](icons.md) | [数据脚本](../scripts/catalog/) · [图标脚本](../scripts/icons.py) |
| 技能触发与行动时序 | [回合边界](turns.md) · [秘技](techniques.md) · [生存判定](survival.md) | [战斗循环](../src/engine/rotation.ts) · [敌方状态](../src/engine/encounter.ts) |
| 配队、加金和遗器期望 | [联合求解](joint.md) · [配装分支](attribute-plans.md) | [联合求解器](../src/engine/joint.ts) · [候选规则](../src/engine/goldRules.ts) · [期望表生成](../scripts/relic-table.ts) |
| 页面、批量推演与回归 | [浏览器推演](browser-battles.md) · [验证方法](validation.md) | [Web 客户端](../src/ui/) · [命令行](../src/cli.ts) · [测试用例](../tests/) |
