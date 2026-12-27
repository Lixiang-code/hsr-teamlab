# 参与 HSR TeamLab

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

这些命令会执行较多计算，日常浏览和界面开发可以直接使用仓库中的快照。先改来源，再按影响范围重建并检查差异。

| 数据 | 生成 | 复核 |
| --- | --- | --- |
| [遗器期望](docs/relic-expectation.md) | `npm run relics:update` | `npm run relics:check` |
| [队伍评分](docs/lineups.md) | `npm run teams:update` | `npm run teams:check` |
| [配装对照](docs/loadouts.md) | `npm run evidence:update` | `npm run evidence:check` |

同定位新增方案时，在 [属性分支](docs/attribute-plans.md) 对应的版本文件中指定参照、变化和适用条件。重建遗器表后可用 `node --import tsx --test tests/role-audit.test.ts` 检查各档成品。若改动影响默认配装或战斗数值，再复核关联的评分和固定对照。固定对照的检查会用已保存的输入复算，更新则会根据当前方案重新生成。

## 提交变更

在合并请求里简述玩家会看到的变化、复现方法、资料依据和实际验证结果。请区分实机观察、规则推断与模拟输出，并写明仍待确认的边界。提交前检查差异，排除临时报告、依赖目录、构建输出、部署凭据和无关的快照改动。
