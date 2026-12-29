# HSR TeamLab · 开发指引

先读 [贡献指南](CONTRIBUTING.md) 和与当前机制有关的[验证记录](docs/validation.md)。工作目标是让玩家在相同条件下比较方案，并能从战报追到差异发生的第一处。

## 修改入口

| 要改的内容 | 从这里读起 |
| --- | --- |
| 输入、面板与旧存档 | [model.ts](src/engine/model.ts)、[manualChanges.ts](src/ui/manualChanges.ts) |
| 行动、插队与分段 | [turns.ts](src/engine/turns.ts)、[rotation.ts](src/engine/rotation.ts)、[hits.ts](src/engine/hits.ts) |
| 波次、首领与选关 | [encounter.ts](src/engine/encounter.ts)、[bossField.ts](src/engine/bossField.ts)、[stages.ts](src/engine/stages.ts) |
| 队伍、加金与联合比较 | [poolTeams.ts](src/engine/poolTeams.ts)、[goldCandidates.ts](src/engine/goldCandidates.ts)、[joint.ts](src/engine/joint.ts) |

## 战斗语义

- 从当前事件直接推进到下一个行动点。两个点之间没有可供插入终结技的时机。保留开战、即将结束、复活和换波的事件边界。
- 普通回合型效果在进入行动时登记，离开时扣回合。本次行动中新增或刷新的效果按各自规则计时。结清插入的终结技和追击后再离开，行动值相同的下一名自然行动者也要单独进入。
- 分段伤害按受击者逐段结算。检查首段增减益、中途击破、后段削虚韧与同招重复命中的触发上限。计算保留原始精度，前 300 AV 统计区间为 `[0, 300)`。
- 新增机制时标明版本和来源。把缺少实测的假设写进对应说明，必要时沿用 [assumptions.ts](src/engine/assumptions.ts) 提供可切换的判定。不要用一次推演结果证明模拟器本身正确。

## 装配与计算

- 默认定位在 `rolePlans*.ts`，同定位变体在 `attributePlans*.ts`。用 [relicPlanData.ts](src/engine/relicPlanData.ts) 的 `planCatalog` 制表，保留既有键名和默认顺序。[relicPlans.ts](src/engine/relicPlans.ts) 仅开放期望表完整的分支。改动后按[重建说明](CONTRIBUTING.md#更新预计算数据)处理。
- 显式点击后才启动重计算。普通战斗走 [battleWorker.ts](src/ui/battleWorker.ts)，比较走 [studyWorker.ts](src/ui/studyWorker.ts)。编辑、切页或取消后，旧结果不得回写。批量只留统计量，回放按样本编号生成。
- [联合求解](docs/joint.md)保留全部合法四人队与投入终点。按角色形态绑定投入，按同一批编号比较，只接收完整的样本轮次。首两场自动覆盖所有配置，进度和暂时领先结果一起更新，每秒最多三次。

## 赛期与排行榜

- [后台维护](docs/board-maintenance.md)区分真实战斗、候选探索和乐观试算。正式排名和整套选队只用真实配装与正式规则。乐观榜用同配装单场独立展示，不允许鞋绳叠加或欠血。修改[分金](docs/team-budget.md)或[乐观预估](docs/optimistic.md)时检查缓存和待复查标记。动过角色、关卡、档位、装备或库存规则时，检查对应的初筛和复核是否失效。
- 赛期结算仅在独立真实赛期结束时运行。维护名册时保留历史和备选，禁止将隐藏评测、压力测试或拆分样本写作赛期记录。

[本期攻略](docs/season-board.md)使用真实终局关卡。赛期轮换先核实新增敌人、场地、公理和节点，再调整 `seasonTargets`。通用靶按[当期节点](docs/target-calibration.md)更新。重新拟合并核对留出队，随重算成绩和配装索引一起发布。计时看单场最佳通关，混沌按实耗轮数优先，计分关看最高分。通关率只作参考。角色最佳队相同应并列。

适用配装由 `teamOutfits` 定义，候选顺序与已发布的配装索引相互对应。按[贡献指南](CONTRIBUTING.md#更新预计算数据)重算并校验，禁止手改胜出索引或单独提交新分支和旧成绩。开源说明、脚本和示例只使用本地地址，不要包含个人域名或部署配置。

## 验证与交付

按影响范围选用定向测试和 `npm run typecheck`，报告已执行的检查和未验证项。若当前设备不能跑重载，保留可复现命令或使用获准的隔离环境。不要把密钥、个人战报、主机配置或构建产物带入提交。部署、推送与更改云资源须在用户授权范围内进行。
