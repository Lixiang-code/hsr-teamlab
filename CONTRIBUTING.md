# 参与 HSR TeamLab

[分轮更新、进度与增量重算](docs/rolling-boards.md)

欢迎提供实战对照、纠正角色机制、补充配装分支或改进界面。一个能稳定复现的回合差异就很有用。

## 报告问题

尽量附上去除个人信息后的导出配置，注明游戏版本、关卡与增益、操作策略、随机种子和样本编号。描述预期与实际结果第一次分歧的位置。若是分段伤害，写明目标、段序、暴击与击破状态。若是配速，写明进入战斗前后速度和相邻行动。没有完整面板时，请列出缺失项。

实战资料可附公开来源与时间戳。请遮挡 UID、昵称和聊天记录，移除令牌、私有地址与账户信息。游戏图像及外部数据有各自的来源和使用范围，参见[图标说明](docs/icons.md)和[数据索引](scripts/catalog/README.md)。

## 本地开发与复现

使用 Node.js 22.13 或更新版本及 npm。在仓库根目录安装依赖并启动开发服务器。

```bash
npm ci
npm run dev
```

命令行可直接读取[双方案示例](examples/compare.json)，无需先启动网站。把示例路径换成导出的配置文件即可复算。

```bash
npm run --silent simulate -- examples/compare.json > comparison.json
node --import tsx --test tests/turns.test.ts
node --import tsx --test tests/pool-teams.test.ts tests/gold.test.ts tests/joint.test.ts
npm run typecheck
```

按改动范围选用测试。全套引擎测试用 `npm test`。验证生产页面时先执行 `npm run build` 和 `npm start`，再在另一终端运行 `npm run test:manual` 或 `npm run test:web`。这两项测试使用 Playwright Core，可用 `CHROME_PATH` 指向已安装的 Chromium，用 `TEST_URL` 指向测试站点，默认地址为 `http://127.0.0.1:8897`。

## 更新预计算数据

涉及多队配装、名册或选队试算时，请同时阅读[后台维护](docs/board-maintenance.md)和[初筛规则](docs/optimistic.md)。正式排名必须由正式规则生成。修改[分金](docs/team-budget.md)或[乐观榜](docs/optimistic.md)时，请检查原配编号兼容、预算与单份资源限制、试算缓存失效和正式榜隔离。发布候选前运行 `node --import tsx scripts/season-index.ts --check` 和 `npm run boards:check-discoveries -- --replay`，并核对探索队名册、退役范围、单份光锥和保命配装的重放结果。

分批迁移期间，仓库提交的是一份带进度的阶段快照，保留旧的已测候选和首批新增成绩。下表的全量生成命令会从头选择候选，逐文件比较不适用于带有待更新标记或乐观试算的快照。可用以下小范围检查验证预算、合并、搜索和乐观试算。

```bash
node --import tsx --test tests/team-budget.test.ts tests/scout-budget.test.ts tests/board-budget.test.ts tests/board-outlook.test.ts
node tests/rank-member-search-web.cjs
node tests/team-budget-web.cjs
node tests/optimistic-rank-web.cjs
node tests/season-optimistic-web.cjs
```

这些生成命令会执行较多计算，日常浏览和界面开发可以直接使用仓库中的快照。先改来源，再按影响范围重建并检查差异。

| 数据 | 生成 | 复核 |
| --- | --- | --- |
| [当期通用靶校准](docs/target-calibration.md) | `npm run targets:update` | `npm run targets:check` |
| [遗器期望](docs/relic-expectation.md) | `npm run relics:update` | `npm run relics:check` |
| [队伍评分](docs/lineups.md) | `npm run teams:update` | `npm run teams:check` |
| [本期攻略](docs/season-board.md) | `npm run season:update` | `npm run season:check` |
| [配装对照](docs/loadouts.md) | `npm run evidence:update` | `npm run evidence:check` |
| [个人 BOX 光锥评分](docs/box-cone-study.md) | `npm run cones:update` | `npm run cones:check` |

同定位新增方案时，在 [属性分支](docs/attribute-plans.md) 对应的版本文件中指定参照、变化和适用条件。重建遗器表后可用 `node --import tsx --test tests/role-audit.test.ts` 检查各档成品。若改动影响默认配装或战斗数值，再复核关联的评分和固定对照。固定对照的检查会用已保存的输入复算，更新则会根据当前方案重新生成。

先更新遗器，收录新的高难节点后校准通用靶，再更新队伍和本期榜。换靶时重建受影响的配装证据，更新版本并使用全新缓存。若只更新当前关卡，务必一并核对[校准参照](docs/target-calibration.md)。完整离线复算耗时较长。普通页面开发可使用现有数据。只验证快照互相匹配时，运行 `node --import tsx --test tests/season-rank.test.ts tests/leaderboard.test.ts`。启动本地服务后用 `npm run test:rank` 和 `npm run test:season` 核对交互。

### 分片复算

同次更新可以用两个或更多进程分担工作。下面以两个进程为例。使用仓库外的新工作目录。原始计数、队伍、档位、关卡与配装一致时才能复用结果。变更模拟逻辑后要换空目录。

```bash
export TEAM_CACHE="$(mktemp -d)"
export SEASON_CACHE="$(mktemp -d)"
PARTS=2 PART=0 node --import tsx scripts/team-scores.ts & first=$!
PARTS=2 PART=1 node --import tsx scripts/team-scores.ts & second=$!
wait "$first" && wait "$second" && TEAM_REQUIRE_CACHE=1 npm run teams:update

PARTS=2 PART=0 node --import tsx scripts/season-scores.ts & first=$!
PARTS=2 PART=1 node --import tsx scripts/season-scores.ts & second=$!
wait "$first" && wait "$second" && SEASON_REQUIRE_CACHE=1 npm run season:update
```

若只替换已验证的新节点，可用 `SEASON_NODES` 指定以逗号分隔的节点编号。确认其余节点与本次版本和阵容完全一致后再生成索引。队伍成绩、逐套对照、配装索引、本期节点成绩及其索引要一起提交。

## 提交变更

在合并请求里简述玩家会看到的变化、复现方法、资料依据和实际验证结果。请区分实机观察、规则推断与模拟输出，并写明仍待确认的边界。提交前检查差异，排除临时报告、依赖目录、构建输出、部署凭据和无关的快照改动。
