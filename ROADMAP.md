# 星轨推演室 · 后续方向

[项目首页](README.md) · [已发布功能](docs/history.md) · [参与讨论](https://github.com/Lixiang-code/hsr-teamlab/issues)

这里记录待讨论的方向和已经落地的提案。欢迎在对应的 Issue 里补充使用场景、反例和建议。

## 我的角色能怎么打？

[提案 #1 · 个人 BOX 与整套推荐](https://github.com/Lixiang-code/hsr-teamlab/issues/1)

「本期攻略」已经能给出四档分队并避开[单份光锥](docs/cone-allocation.md)冲突。角色推荐也支持[按持有星魂找队](docs/guide.md#登记星魂查看推荐队伍)。下一步希望玩家只录入一次自己的角色和装备，每期打开攻略就能看到自己能用的阵容。

可以先录入角色、星魂、光锥、叠影和持有份数。缺少逐件遗器数据时，用[遗器期望](docs/relic-expectation.md)估算并标明来源。分队时优先解决角色和装备冲突。以后再把[加金比较](docs/joint.md)接进来，看看新增一金或两金会怎样改变选人。

## 0.30.0 已实现

**已修复 [#8 后台探索漏复查](https://github.com/Lixiang-code/hsr-teamlab/issues/8)**　[暂缓的阵容按批补查](docs/board-maintenance.md#暂缓阵容如何复查)，沿用已选配装与增益。单关提名可以跨日续算，已完成的组合不重复推演。

以下五项已按首版范围结案。最后一列列出后续验证方向。

| 提案 | 已实现的内容 | 仍值得验证 |
| --- | --- | --- |
| [#7 单份光锥](https://github.com/Lixiang-code/hsr-teamlab/issues/7) | [队内分配、多队互斥、同档备选和实测](docs/cone-allocation.md) | 扩展更多中配阵容的对照 |
| [#5 N 选 4](https://github.com/Lixiang-code/hsr-teamlab/issues/5) | [定向六选四、关键分支与隐藏强队回测](docs/scouting.md) | 让更多漏掉的组合进入真实复测 |
| [#6 乐观预估](https://github.com/Lixiang-code/hsr-teamlab/issues/6) | [试探互斥主属性、随机事件与欠血](docs/optimistic.md) | 扩大留出验证，避免把试算当成上界 |
| [#4 后台阵容推演](https://github.com/Lixiang-code/hsr-teamlab/issues/4) | [轮询、断点、四档复核和发布](docs/board-maintenance.md) | 持续评估新队的独立分队价值 |
| [#2 退役和复测](https://github.com/Lixiang-code/hsr-teamlab/issues/2) | [连续两期玩法退役、四玩法综合退役、低档联动与复查](docs/board-maintenance.md#赛期结算和回归) | 跨期跟踪误退和实际节约的计算量 |

## 愿意重开 30 次，能凹到目标分吗？

[提案 #3 · 极端凹分求解器](https://github.com/Lixiang-code/hsr-teamlab/issues/3)

从目标分数或轮次倒推每波需要打出的伤害，筛选配装、配速与出手顺序。先在完整战斗里找出一条可行路线，再逐项放宽对暴击、弹射和受击的要求，最后恢复真实概率，用新样本复核。

希望玩家拿到一份可以照着打的流程，写清首发站位、秘技、选敌、终结技插入时机，以及哪些结果必须凹、哪些可以补救、最早何时值得重开。结合单次成功率和失败局耗时，估计在有限重试次数或时间内达标的机会。

LLM 可以尝试帮助挑选候选和安排搜索顺序。是否能节省计算、会不会漏掉关键路线，仍需和纯规则搜索对照验证。

## 版本更新时持续做什么？

- **新角色与装备**　核对技能分段、星魂时序、光锥与遗器联动，用常见阵容验证配装和自动操作。
- **新挑战**　跟进混沌回忆、虚构叙事、末日幻影和异相仲裁的敌人、增益与计分规则，更新[本期攻略](docs/season-board.md)。
- **实战校准**　用可复现的面板和战斗记录检查伤害、行动顺序与选人决策，持续公开[已知偏差](docs/validation.md)。
