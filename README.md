<div align="center">
  <img src="docs/images/teamlab.svg" alt="HSR TeamLab · 星轨推演室" width="100%" />
  <p><strong>星穹铁道全仿真战斗引擎 · 逐回合决策，逐段结算，按样本回放</strong></p>
  <p>
    <a href="#本地运行"><strong>本地运行</strong></a>　·　
    <a href="src/engine/rotation.ts">战斗引擎</a>　·　
    <a href="docs/as-3023.md">本期攻略</a>　·　
    <a href="docs/leaderboard.md">排行榜</a>　·　
    <a href="docs/pool-teams.md">队伍对比</a>　·　
    <a href="docs/speed.md">配速助手</a>　·　
    <a href="docs/guide.md">文档导航</a>　·　
    <a href="ROADMAP.md">后续计划</a>　·　
    <a href="CONTRIBUTING.md">参与改进</a>
  </p>
  <p>
    <a href="docs/history.md"><img alt="版本 0.30.0" src="https://img.shields.io/badge/version-0.30.0-167b70?style=flat-square" /></a>
    <a href="https://nodejs.org/"><img alt="Node.js 22.13+" src="https://img.shields.io/badge/Node.js-22.13%2B-397e50?style=flat-square" /></a>
    <a href="docs/test-output.txt"><img alt="历史回归测试记录" src="https://img.shields.io/badge/tests-regression%20log-167b70?style=flat-square" /></a>
    <a href="LICENSE"><img alt="原创代码 MIT" src="https://img.shields.io/badge/code-MIT-315c83?style=flat-square" /></a>
  </p>
</div>

**星轨推演室**是《崩坏：星穹铁道》的非官方战斗模拟器。核心是一个**事件驱动的全仿真战斗引擎**。角色、召唤物和敌人按当前状态争夺下一次行动。每段攻击都可能改变韧性、能量和增益，触发插队、追击、击杀或换波。引擎把这些变化带进下一次决策，一直算到战斗结束。

*An unofficial Honkai: Star Rail simulator with an event-driven battle engine. Replay each hit, trace action order and compare teams, builds and upgrades in your browser.*

## 本期攻略 · 末日幻影「兵锋仙客」

**爻光和阿哈该留给哪一队？** 这期高配快照里，三个节点的第一名都用到了爻光和阿哈。把两人留给星启的银狼队，上半用遐蝶，下半用艾莲，三队就能凑齐十二人。

[![末日幻影难度四的三队分配与终焉公理。低配、中配、高配、顶配的最高通关总分依次为 10,262、11,184、11,803、11,976。点击查看十二人名单与单关分数](docs/images/as-3023-guide.png)](docs/as-3023.md)

**想冲分还是想少重试？** 高配下半固定艾莲、耀嘉音和知更鸟·晴歌。第四位带花火，三关最高合计 **11,830** 分，**8/24** 组全过。带丹恒·腾荒，最高只少 **27** 分，**24/24** 组全过。两队各用入选配装，攻略里还单独对比了艾莲的攻击绳和充能绳。

本例保留 0.28.0 的赛期快照，每档选定三队后，另跑 24 组自动战斗模拟，按同一编号合计。低配有 12 组达到三星，其中 4 组达到棱彩。后续追加样本时，榜单成绩可能变化。

**[查看四档名单、公理与换人对照](docs/as-3023.md)**　·　[在四种玩法中自动分队](docs/season-board.md#整套推荐)　·　[逐组分数](docs/as-3023-results.json)　·　[复算脚本](scripts/check-as-3023.ts)

<details>
<summary><strong>展开「本期攻略」页面，看看下半第四人还能选谁</strong></summary>

选定上半和星启后，页面自动排除已占用的八人。依次搜索并选定艾莲、耀嘉音、知更鸟·晴歌，查看第四人选，点队名可以核对这条成绩使用的配装。截图中的「待更新」表示样本还在补充，上图的 24 组复核另行计算。

![本期攻略的高配节点二选队页面，展示花火、千冶·刃、丹恒·腾荒和藿藿四种搭配](docs/images/as-3023-page.png)

</details>

## 这一阶段能用它做什么？

最初我们用它比较两名角色的配速。现在，选好六名候选人和预算，就能一起比较**哪四人上场、穿哪套、下一金给谁**。当前收录 96 个角色形态、307 支常规榜队伍和 238 套基础配装。四种终局玩法都能按关卡选队。点开成绩就能核对星魂、光锥、面板和关卡增益，再带回自己的队伍试。

战报把通关、0T 和失败分开看。遇到意外结果，可以按样本回放，定位哪次击破、追击或换波改变了后续行动。还可以对照全程和前 300 AV 的伤害构成，查看普攻、战技、欢愉、忆灵等增益分别能覆盖多少伤害。[阶段记录](docs/history.md) · [已知偏差](docs/validation.md)

## 姬子·启行换防御鞋，伤害反而更高？

混沌回忆「漆黑残响」下半，中配姬子·启行、瓦尔特、知更鸟·晴歌和记忆开拓者。保留充能绳，只换鞋的主属性，按相同遗器预算重算副属性。两套使用相同的 36 组随机编号。

| 姬子装备 | 面板攻击 | 面板防御 | 前 300 AV 队伍均伤 | 通关 | 最快通关 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 攻击鞋 | 3,206.2 | 933.3 | 3,145.8 万 | 1/36 | 2T · 399.07 AV |
| 防御鞋 | 2,737.5 | 1,356.3 | 3,317.1 万 | 10/36 | 1T · 312.19 AV |

多撑一次攻击有机会让助战继续触发。换防御鞋后仍有 26 场没过。换用星期日的双拉队，原配的最快成绩反而领先 31.14 AV。[三套配置逐项对照](docs/scouting.md#三拐一换装实测) · [欠血试探与正式复核](docs/optimistic.md)

**同样 8 金，投给谁更值？** [低配 4 金、中配 8 金](docs/team-budget.md)按整队分配。本次中配快照里，银狼四欢愉在混沌上半选中银狼 LV.999 E2S1、爻光 E0、星神★阿哈 E1、真珠 E0。末日节点一改用银狼 E1S1、爻光 E2、阿哈和真珠 E0。升星魂或拿付费光锥的角色，遗器升一档。两项同时满足也只升一次。点选角色后可以按星魂筛选，再勾选「[乐观预估](docs/optimistic.md)」对照相同配装在有利判定下的表现。

**本期还能怎么打？** 「[本期发现](docs/season-board.md#本期发现)」会列出后台试出的新打法，告诉你比哪支队快、能让出谁。虚构上半的中配砂金·戏浪队，有一套同分提速 35.0 AV，另一套可以把星神★阿哈留给其他关。点进单关还能锁定这队，自动补齐其他节点。

**把 16 支强队从候选名单里藏起来，能找回几支？** 四种玩法分别给 500 场预算。13 支进入初筛，11 支在真实规则下重新达标，其中 8 支连站位也还原。空闲探索还找到了姬子·启行、巡猎三月七、知更鸟·晴歌和丹恒·腾荒的新组合。四档复核后，点开本期攻略选定姬子·启行和巡猎三月七即可查看。[隐藏评测与定向六选四](docs/scouting.md) · [单份光锥怎么分](docs/cone-allocation.md)

## 这一期的首领该有多少血？

把机制拿掉后，首领原来的生命和韧性可能已经不合适。0.29.0 用八类队伍跑当期实关，再用另一批队伍验证调过的通用靶。以末日幻影为例，检验队在实关平均面对 4.37 个目标。旧靶为 0.99 个，新靶为 3.77 个。首次击破的统计值从 171.6 AV 调整到 61.6 AV，实关为 59.1 AV。

[查看五种面板、检验结果和仍有的偏差](docs/target-calibration.md) · [重跑校准](scripts/calibrate.ts)

## 排行榜 · 伤害更高，能更快打完吗？

以下是 0.28.0 的历史对照。在高配混沌评分靶上搜索「四欢愉」。三队都带爻光、星神★阿哈和真珠，银狼 LV.999 队的前 300 AV 均伤最高。

[![高配混沌输出榜，搜索四欢愉并保留绝对排名。银狼 LV.999、绯英和火花分别排第 3、5、9 名](docs/images/rank-elation.png)](docs/leaderboard.md)

换到「漆黑残响」12 层上半，三队各跑六场，全部 0T。**绯英队最快 54.4 AV，银狼队最快 73.4 AV**。前者早了 19.0 AV。两个环境分别选装，打具体关卡时值得再看一次实关成绩。

[查看三队的上半战绩](docs/images/hall-elation.png) · [队伍榜、角色榜与派生规则](docs/leaderboard.md) · [评分靶设计](docs/team-bench.md)

## 同一张光锥，为什么第二动能早 16.3 AV？

停云装备叠影 5 的「舞！舞！舞！」，两次都在 **80 AV** 开大，都让全队行动提前 24%。只改她的初始能量，模拟出的第二次普通行动就变了。

| 单场输入 | 80 AV 的结算顺序 | 停云第二动 |
| --- | --- | ---: |
| [初始能量 97%](examples/dance-before.json) | 回合开始充满 → 终结技 → 战技 | 147.84 AV |
| [初始能量 80%](examples/dance-after.json) | 战技充满 → 终结技 | **131.56 AV** |

先开大时，停云这回合已经轮到出手，自己的剩余路程为零。先打战技时，下一回合的路程已经重置，光锥的提前就能作用到自己。两组里的姬子、白露和娜塔莎都在 80 AV 依次出手。这个例子能在战报里逐步复查。

<details>
<summary><strong>复现这两个回合</strong></summary>

按[本地运行](#本地运行)安装依赖，分别运行以下命令。查看输出中的 `report.first.events` 和 `report.first.timeline`。两组都用拟合自动、种子 2026、样本 0。

```bash
npm run --silent simulate -- examples/dance-before.json
npm run --silent simulate -- examples/dance-after.json
```

[行动调度](src/engine/turns.ts) · [战斗主循环](src/engine/rotation.ts) · [逐段结算](src/engine/hits.ts) · [敌人、击破与换波](src/engine/encounter.ts) · [时序回归测试](tests/turns.test.ts) · [停云示例验证](tests/enhanced-flow.test.ts)

</details>

全仿真描述的是模拟范围。自动决策依据公开资料和实战观察拟合，部分技能分段与触发顺序仍待验证。[查看已知偏差](docs/validation.md)

## 六个角色，四个位置，再补两金。最后上谁？

假设银狼 LV.999、爻光、星神★阿哈、真珠、欢愉开拓者和花火**全部从 E1 起步**，每人装备一张叠影 1 的光锥。额外预算为两金，一金可以补一阶可选五星角色的星魂，或拿一张可选的五星光锥。把一金和两金的结果分开看，就能知道两个预算下的最佳人选是否相同。

<details>
<summary><strong>展开全 E1 候选池和联合求解截图</strong></summary>

![全 E1 候选池，包含银狼 LV.999、爻光、星神★阿哈、真珠、欢愉开拓者和花火](docs/images/setup-e1.png)

六选四共有 **15 支队伍**。这个例子为每队保留零金基准，另有 120 种一金和 534 种两金分配。每支队都能竞争各档首名，即使某个角色需要到二魂才能发挥，零金时落后也不会让他提前出局。

![全 E1 起步的联合求解报告。首金给银狼 LV.999，第二金给真珠，二者分别从 E1 升至 E2](docs/images/solver-e1.png)

</details>

初筛时每个配置只跑两场。我们固定各档入选方案，用另外 128 个相同编号的样本分别复算。三档最终都是银狼 LV.999、爻光、星神★阿哈、真珠，差别在星魂投入。

| 新增投入 | 本批入选方案 | 初筛 300 AV 均伤 | 另取 128 场复核 |
| --- | --- | ---: | ---: |
| 零金 | 保留全队 E1 | 97,901,483 | 96,360,281 |
| 一金 | 银狼 LV.999 升到 E2 | 152,812,920 | 160,014,554 |
| 两金 | 银狼 LV.999、真珠各升到 E2 | 248,158,142 | 232,459,417 |

这是**王棋评分靶**下的模拟示例，使用高配遗器、官方自动拟合和种子 2026。评分靶保留末波最后一个目标来测输出。复核只重跑入选的几组配置，无法证明它们在所有关卡都最优。[完整输入](examples/joint-e1.json) · [复核统计](docs/joint-e1-results.json) · [联合求解规则](docs/joint.md)

## 从一个具体问题开始

| 你在做的决定 | 去哪里试 | 建议先看 |
| --- | --- | --- |
| 本期上半、下半和星启第三队怎么分？ | [本期攻略](docs/season-board.md) | 切换「冲分」或「稳定通关」，保留已选队伍再补齐其余节点 |
| 这个投入档位，哪些队伍和角色表现靠前？ | [四档排行榜](docs/leaderboard.md) | 展开同一代表队的派生，核对换人前后的成绩 |
| 六人里选谁，换掉谁？ | [队伍对比](docs/pool-teams.md) | 固定主 C，比较保留三人时的最佳替换 |
| 补星魂、抽光锥，还是先换装备？ | [加金助手](docs/gold.md) | 原装、零金换装、只加金、加金后换装四组结果 |
| 遐蝶要不要压速，长夜月要不要穿速度鞋？ | [同定位配装](docs/attribute-plans.md) | 死龙退场后，谁能先多动一次 |
| 主 C 带翁瓦克值不值？ | [配速助手](docs/speed.md) | 首动能否吃到增益，额外提前是否和队友拉条重合 |
| 三拐一能否在减员前打完？ | [无生存阵容](docs/rush-late.md) | 有限血量下的 0T 率、通关用时和全员存活率 |
| 想核对上一场发生了什么？ | [行动与插队](docs/validation.md) | 逐段伤害、击破、增益到期和敌方技能 |

比较时，各方案使用相同的随机种子和样本编号。浏览器在你点击运行后才启动工作线程，切换排名指标直接读取已有结果。默认预算为 2 秒，也可选 1 至 10 秒或固定千场。联合求解会自动完成所有配置的首两场，大名单可能超出预算。进度与暂时领先方案每秒最多更新三次。[时间预算](docs/time-budget.md)

## 榜单怎样更新？

[动态计算与发布](docs/rolling-boards.md)支持分轮计算、按角色或关卡增量更新和断点恢复。第一轮先覆盖各队，再逐步增加配装和样本。浏览器每三分钟检查更新。随包快照覆盖 303 支预设和 4 支正式探索队，包含原有 9,901 套配装与首批完成的分金方案。开启[空闲探索](docs/board-maintenance.md)后，先把通过真实规则复核的新队发布到适用的单关，再做四档全榜复核。同一角色的不同形态和单份光锥在整套推荐中分别检查占用。独立使用静态版时，更新需要重新生成或导入快照。

## 当前覆盖

| 内容 | 0.30.0 收录范围 |
| --- | --- |
| 角色和装备 | [96 个角色形态、174 张光锥、34 套隧洞遗器、30 套位面饰品](scripts/catalog/README.md) |
| [四档排行榜](docs/leaderboard.md) | 307 支队伍，分档比较实际用金、配装和乐观预估。搜索列出全部匹配阵容，可切换绝对排名。角色同名次按实装时间从新到旧展示 |
| 配装与比较 | 238 套配装，含 98 个同定位分支、27 组输出位翁瓦克对照。[遗器期望算法](docs/relic-expectation.md) |
| 异相仲裁 | [第 001 至 012 期](docs/challenge-king.md)，含 36 关骑士、12 关普通王棋、12 关绝境 |
| 其他挑战 | [混沌回忆 46 期，虚构叙事 7 个节点，末日幻影 26 个节点](docs/challenge-index.md)。其余历史赛期标明资料覆盖情况 |

自动战斗依据公开资料与实战观察拟合。精确度仍受技能分段、敌方变体、自动选人和部分效果时序影响。程序测试验证实现的一致性，不能代替游戏实测。发现偏差时，最有帮助的是提供**第一处不一致**的回合、输入面板和可复现配置。[模型局限](docs/validation.md) · [实战校验](docs/field.md) · [报告问题](https://github.com/Lixiang-code/hsr-teamlab/issues/new/choose)

## 本地运行

安装 Node.js 22.13 或更新版本及 npm。仓库带有可直接使用的数值快照，无须先重建设备表或评分。

```bash
git clone https://github.com/Lixiang-code/hsr-teamlab.git
cd hsr-teamlab
npm ci
npm run dev
```

打开终端打印的 Vite 地址。示例截图启用了本地角色头像。仓库默认使用角色缩写和通用图标，不附带游戏原图，也不会在启动时自动下载。[本地图标说明](docs/icons.md)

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

[后续计划](ROADMAP.md) · [文档导航](docs/guide.md) · [贡献指南](CONTRIBUTING.md) · [开发指引](AGENTS.md) · [版本记录](docs/history.md) · [测试记录](docs/test-output.txt)

项目原创代码采用 [MIT 许可证](LICENSE)。游戏名称、商标、素材和第三方数据各自适用相应条款，详见[第三方说明](THIRD_PARTY_NOTICES.md)。本项目与游戏开发方、发行方没有隶属关系。
