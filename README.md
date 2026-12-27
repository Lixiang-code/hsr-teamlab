<div align="center">
  <img src="docs/images/teamlab.svg" alt="HSR TeamLab · 星轨推演室" width="100%" />
  <p><strong>六个角色，四个位置，再补两金。最后上场的应该是谁？</strong></p>
  <p>
    <a href="#本地运行"><strong>本地运行</strong></a>　·　
    <a href="docs/pool-teams.md">队伍对比</a>　·　
    <a href="docs/speed.md">配速助手</a>　·　
    <a href="docs/guide.md">文档导航</a>　·　
    <a href="CONTRIBUTING.md">参与改进</a>
  </p>
  <p>
    <a href="docs/history.md"><img alt="版本 0.27.0" src="https://img.shields.io/badge/version-0.27.0-167b70?style=flat-square" /></a>
    <a href="https://nodejs.org/"><img alt="Node.js 22.13+" src="https://img.shields.io/badge/Node.js-22.13%2B-397e50?style=flat-square" /></a>
    <a href="docs/test-output.txt"><img alt="1315 项程序测试通过" src="https://img.shields.io/badge/tests-1315%20passed-167b70?style=flat-square" /></a>
    <a href="LICENSE"><img alt="原创代码 MIT" src="https://img.shields.io/badge/code-MIT-315c83?style=flat-square" /></a>
  </p>
</div>

**星轨推演室**是《崩坏：星穹铁道》的非官方战斗模拟器。把你手上的角色、光锥和遗器放进同一关卡，比较队伍在前 300 行动值里的输出、通关用时与生存表现。想知道差距从哪来，可以按样本编号回放到某一段伤害、某一次拉条或某个效果到期的回合。

*An unofficial Honkai: Star Rail battle simulator for comparing teams, speed tuning, equipment and upgrade paths. Simulations run locally in your browser.*

## 选人和加金，一起算

假设下面六名角色**全部从 E1 起步**，每人装备一张叠影 1 的光锥。额外预算为两金，一金可以补一阶可选五星角色的星魂，或拿一张可选的五星光锥。把一金和两金的结果分开看，就能知道两个预算下的最佳人选是否相同。

![全 E1 候选池，包含银狼 LV.999、爻光、星神★阿哈、真珠、欢愉开拓者和花火](docs/images/setup-e1.png)

六选四共有 **15 支队伍**。这个例子为每队保留零金基准，另有 120 种一金和 534 种两金分配。每支队都能竞争各档首名，即使某个角色需要到二魂才能发挥，零金时落后也不会让他提前出局。

![全 E1 起步的联合求解报告。首金给银狼 LV.999，第二金给真珠，二者分别从 E1 升至 E2](docs/images/solver-e1.png)

**初筛之后再复核。** 图中每个配置只跑了两场。我们固定各档入选方案，用另外 128 个相同编号的样本分别复算。三档最终都是银狼 LV.999、爻光、星神★阿哈、真珠，差别在星魂投入。

| 新增投入 | 本批入选方案 | 初筛 300 AV 均伤 | 另取 128 场复核 |
| --- | --- | ---: | ---: |
| 零金 | 保留全队 E1 | 82,042,847 | 84,171,774 |
| 一金 | 银狼 LV.999 升到 E2 | 146,562,817 | 150,403,085 |
| 两金 | 银狼 LV.999、真珠各升到 E2 | 240,142,057 | 240,933,327 |

这是**王棋评分靶**下的模拟示例，使用高配遗器、官方自动拟合和种子 2026。评分靶保留末波最后一个目标来测输出。复核只重跑入选的几组配置，无法证明它们在所有关卡都最优。[完整输入](examples/joint-e1.json) · [复核统计](docs/joint-e1-results.json) · [联合求解规则](docs/joint.md)

## 从一个具体问题开始

| 你在做的决定 | 去哪里试 | 建议先看 |
| --- | --- | --- |
| 六人里选谁，换掉谁？ | [队伍对比](docs/pool-teams.md) | 固定主 C，比较保留三人时的最佳替换 |
| 补星魂、抽光锥，还是先换装备？ | [阵容加金](docs/gold.md) | 原装、零金换装、只加金、加金后换装四组结果 |
| 遐蝶要不要压速，长夜月要不要穿速度鞋？ | [同定位配装](docs/attribute-plans.md) | 死龙退场后，谁能先多动一次 |
| 主 C 带翁瓦克值不值？ | [配速助手](docs/speed.md) | 首动能否吃到增益，额外提前是否和队友拉条重合 |
| 三拐一能否在减员前打完？ | [无生存阵容](docs/rush-late.md) | 有限血量下的 0T 率、通关用时和全员存活率 |
| 想核对上一场发生了什么？ | [行动与插队](docs/validation.md) | 逐段伤害、击破、增益到期和敌方技能 |

比较时，各方案使用相同的随机种子和样本编号。浏览器在你点击运行后才启动工作线程，切换排名指标直接读取已有结果。默认预算为 2 秒，也可选 1 至 10 秒或固定千场。联合求解会自动完成所有配置的首两场，大名单可能超出预算。进度与暂时领先方案每秒最多更新三次。[时间预算](docs/time-budget.md)

## 当前覆盖

| 内容 | 0.27.0 收录范围 |
| --- | --- |
| 角色和装备 | [96 个角色形态、174 张光锥、34 套隧洞遗器、30 套位面饰品](scripts/catalog/README.md) |
| 配装与比较 | 238 套配装，含 98 个同定位分支、27 组输出位翁瓦克对照。[遗器期望算法](docs/relic-expectation.md) |
| 异相仲裁 | [第 001 至 012 期](docs/challenge-king.md)，含 36 关骑士、12 关普通王棋、12 关绝境 |
| 其他挑战 | [混沌回忆 46 期，虚构叙事 7 个节点，末日幻影 17 个节点](docs/challenge-index.md)。其余历史赛期标明资料覆盖情况 |

自动战斗依据公开资料与实战观察拟合。精确度仍受技能分段、敌方变体、自动选人和部分效果时序影响。程序测试验证实现的一致性，不能代替游戏实测。发现偏差时，最有帮助的是提供**第一处不一致**的回合、输入面板和可复现配置。[模型局限](docs/validation.md) · [实战校验](docs/field.md) · [报告问题](https://github.com/Lixiang-code/hsr-teamlab/issues/new/choose)

## 本地运行

安装 Node.js 22.13 或更新版本及 npm。仓库带有可直接使用的数值快照，无须先重建设备表或评分。

```bash
git clone https://github.com/Lixiang-code/hsr-teamlab.git
cd hsr-teamlab
npm ci
npm run dev
```

打开终端打印的 Vite 地址。开源版默认使用角色缩写和通用图标，示例截图来自这个版本。游戏原图不随仓库分发，也不会在启动时自动下载。[本地图标说明](docs/icons.md)

<details>
<summary><strong>命令行、复现实验与生产构建</strong></summary>

```bash
# 直接比较两套配置
npm run --silent simulate -- examples/compare.json > comparison.json

# 复现全 E1 示例及入选方案复核，计算量较大
node --import tsx scripts/check-joint-example.ts

# 类型检查与联合求解的专项测试
npm run typecheck
node --import tsx --test tests/pool-teams.test.ts tests/gold.test.ts tests/joint.test.ts

# 生产构建与本地服务
npm run build
npm start
```

文档中的交互示例指向本地服务 `http://127.0.0.1:8897`。使用开发模式时，将链接中的地址和端口替换为终端打印的 Vite 地址，保留问号及后面的参数。更多命令见[贡献指南](CONTRIBUTING.md)。

</details>

## 参与开发

[文档导航](docs/guide.md) · [贡献指南](CONTRIBUTING.md) · [开发指引](AGENTS.md) · [版本记录](docs/history.md) · [测试记录](docs/test-output.txt)

项目原创代码采用 [MIT 许可证](LICENSE)。游戏名称、商标、素材和第三方数据各自适用相应条款，详见[第三方说明](THIRD_PARTY_NOTICES.md)。本项目与游戏开发方、发行方没有隶属关系。
