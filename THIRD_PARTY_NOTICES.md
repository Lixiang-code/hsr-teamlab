# 第三方资料与许可说明

HSR TeamLab（星轨推演室）是玩家独立开发的非官方数值分析工具，与《崩坏：星穹铁道》的开发方、发行方及下列资料提供者没有隶属或代言关系。

仓库的 [MIT 许可证](LICENSE) 适用于作者有权许可的原创代码。游戏名称、商标、角色、图像、技能原文及其他第三方内容的权利归相应权利人。第三方资料的使用范围依各自条款确定。来源链接、文件校验值和社区项目的代码许可证均不代表游戏素材已获得再分发许可。

## 角色、装备与关卡数据

| 资料 | 使用方式与出处 |
| --- | --- |
| 角色、光锥、遗器、行迹和星魂 | 依据 [Mar-7th / StarRailRes 中文索引](https://github.com/Mar-7th/StarRailRes/tree/03907e798b46f9eb109a1f882055cdf49ce3d374/index_min/cn) 的固定版本整理编号、名称、基础数值和技能参数。上游仓库附 [AGPL-3.0 文本](scripts/icons-licenses/StarRailRes.txt)。字段、版本差异和重建方法见[数值索引说明](scripts/catalog/README.md)、[行迹核对](docs/traces.md)和[星魂与等级](docs/eidolons.md)。 |
| 版本与技能效果 | 参考[游戏更新说明](https://hsr.hoyoverse.com/zh-cn/news/168353)、[哔哩哔哩 BWIKI](https://wiki.biligame.com/sr/版本新增内容)、[星穹智库](https://sr.appfeng.com/)等公开资料。星魂效果摘要及模型限制分别说明，具体实装范围见[验证记录](docs/validation.md)。 |
| 敌人和挑战关卡 | 参考 [HSR Archive](https://www.hsrarchive.cc/)、[星铁档案馆](https://myhsr.wiki/) 及 [DimbreathBot / TurnBasedGameData 固定版本](https://github.com/DimbreathBot/TurnBasedGameData/tree/dde48a7383175f4f12782d145f57c3054d3a5c93) 的关卡和敌人配置。未在该数据仓库核实到统一的再许可条款。各期来源与推演边界见[赛期索引](docs/challenge-index.md)、[异相仲裁](docs/challenge-king.md)、[虚构叙事](docs/challenge-pf.md)和[末日幻影](docs/challenge-as.md)。 |

## 公式、配装与实战参考

- 行动值与速度参考 [KQM 速度研究](https://hsr.keqingmains.com/misc/speed-guide/)，伤害乘区参考 [Prydwen 伤害公式](https://www.prydwen.gg/star-rail/guides/damage-formula)和[列车智库](https://starrail.huijiwiki.com/wiki/伤害计算公式)。本项目的计算假设和待验证项见[配速与直伤](docs/research-mechanics.md)。
- 遗器掉落权重参考 [OneBST / GGanalysis 的星铁参数](https://github.com/OneBST/GGanalysis/blob/main/GGanalysis/games/honkai_star_rail/relic_data.py)（[上游 MIT 许可](https://github.com/OneBST/GGanalysis/blob/main/LICENSE)），词条价值讨论参考 [Fribbels / HSR Optimizer](https://github.com/fribbels/hsr-optimizer/blob/main/docs/guides/en/stat-score.md)。本项目的预算、定向合成与重掷模型见[遗器期望](docs/relic-expectation.md)，同一角色的不同打法见[配装分支](docs/attribute-plans.md)。
- 公开录像由各自的创作者发布。推演室记录可辨认的面板、时间点、伤害与行动顺序，作者和原片入口见[实战校验](docs/field.md)、[饮月对照](docs/field-luna.md)与[双王对照](docs/field-saber.md)。模拟结果与自动决策属于项目估算，不能据此确认游戏内部实现。

## 图像与界面图标

「我的 BOX」的[录入教学图](public/box-guide/)取自玩家提供的游戏截图，仅保留相关操作区域。文档中的 BOX 截图使用合成库存展示应用操作。截图中涉及的游戏画面、图标与角色美术归各自权利人所有，不在本项目 MIT 许可范围内。

README 和文档的配队图及界面截图使用了本地角色头像，用于说明阵容与操作。相关美术归各自权利人所有，不纳入本项目的 MIT 许可。公开源码不随附 `public/icons/` 中的游戏原图。以下是可选本地素材的来源记录，详见[图标目录](docs/icons.md)、[逐项来源脚本](scripts/icons.py)和[摘要清单](scripts/icons.sha256)。

| 用途 | 资料位置 |
| --- | --- |
| 角色方图、光锥、套装、元素、命途、面板属性 | [StarRailRes 图标目录](https://github.com/Mar-7th/StarRailRes/tree/03907e798b46f9eb109a1f882055cdf49ce3d374/icon) |
| 角色圆头像、两张光锥图 | [Fribbels 图标目录](https://github.com/fribbels/hsr-optimizer/tree/d777202f0eaf414736e0886db18d78117f374c77/public/assets/icon) · [上游 MIT 许可文本](scripts/icons-licenses/Fribbels.txt) |
| 艾莲、耀嘉音方图 | BWIKI 的[艾莲](https://wiki.biligame.com/sr/艾莲)和[耀嘉音](https://wiki.biligame.com/sr/耀嘉音)词条 |

使用游戏图像或包含游戏素材的截图前，请核对适用地区的条款和授权范围。中国大陆简体中文版请查阅[游戏使用许可及服务协议](https://sr.mihoyo.com/terms/user)。[国际版同人创作指南](https://hsr.hoyoverse.com/en-us/news/111203?type=news)注明其适用范围不包括中国大陆发行的简体中文版及日本发行的日文版。

## 软件依赖

[依赖清单](package.json)和[版本锁定文件](package-lock.json)记录使用的软件包。下方保留前端主要运行依赖及 Vite 核心的许可证原文。开发工具与间接依赖的完整许可见对应版本软件包中的 LICENSE 或 NOTICE。分发包含这些组件的构建产物时，请一并保留相应声明。

<details>
<summary>React、React DOM、Scheduler · MIT</summary>

```text
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

</details>

<details>
<summary>Lucide React 与 Feather · ISC / MIT</summary>

```text
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2026 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2026.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The MIT License (MIT) (for portions derived from Feather)

Copyright (c) 2013-2026 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

</details>

<details>
<summary>Zod · MIT</summary>

```text
MIT License

Copyright (c) 2025 Colin McDonnell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

</details>

<details>
<summary>Vite 核心 · MIT</summary>

```text
MIT License

Copyright (c) 2019-present, VoidZero Inc. and Vite contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

</details>
