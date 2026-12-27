# 图标目录与核对方法

自行部署时可选用本地图标，供玩家查找角色、装备和面板属性。浏览器只从本站获取静态文件，查看图标无须访问第三方站点或调用推演接口。按游戏 4.8 的[角色与装备索引](../src/engine/catalog.json)核对，共 459 张，19,793,710 字节。其中 96 张原始圆头像合计 805,756 字节。

| 用途 | 本地路径 | 数量 | 原始尺寸 |
| --- | --- | ---: | --- |
| 角色方形头像 | `/icons/character/{id}.png` | 96 | 256 × 256，艾莲与耀嘉音为 160 × 160 |
| 角色圆头像 | `/icons/face/{id}.webp` | 96 | 128 × 128 |
| 光锥 | `/icons/cone/{id}.png` | 174 | 128 × 128，其中 23066 与 23067 使用透明 `.webp` |
| 隧洞与位面套装 | `/icons/set/{id}.png` | 64 | 128 × 128 |
| 战斗属性 | `/icons/element/{id}.png` | 7 | 256 × 256 |
| 命途 | `/icons/path/{id}.png` | 9 | 512 × 512 |
| 面板属性 | `/icons/stat/{key}.png` | 13 | 128 × 128 |

开拓者的五种命途沿用项目中 8001、8003、8005、8007、8009 五个形态编号。两个三月七及其他同名形态分别按各自编号取图。命途使用中文索引中的键，例为存护 `Knight`、巡猎 `Rogue`。元素使用 `Physical`、`Fire`、`Ice`、`Thunder`、`Wind`、`Quantum`、`Imaginary`。面板属性包括生命、攻击、防御、速度、双暴、击破特攻、治疗量、能量、充能效率、效果命中、效果抵抗和欢愉度。

## 头像显示

从 0.23.0 起，[头像组件](../src/ui/Symbols.tsx)在小于 100 像素时优先使用彩色圆图。瓦尔特、卡芙卡、银狼、希儿、刃、镜流、藿藿、花火、黑天鹅、流萤的原始 WebP 接近灰度，改用同一形态的彩色 PNG，由圆形容器裁切。当前 96 个小头像实际选用 86 张 WebP 和 10 张 PNG，合计 1,913,886 字节。秘技栏保留头像颜色，用右下角的「✓」和「−」表示启用和关闭。

## 来源

- [Mar-7th / StarRailRes 4.7 的图标目录](https://github.com/Mar-7th/StarRailRes/tree/03907e798b46f9eb109a1f882055cdf49ce3d374/icon)与[中文索引](https://github.com/Mar-7th/StarRailRes/tree/03907e798b46f9eb109a1f882055cdf49ce3d374/index_min/cn)提供 94 张角色方图、172 张光锥和所有套装、元素、命途与面板图标。上游项目附有 [AGPL 3.0 文本](../scripts/icons-licenses/StarRailRes.txt)。
- 4.8 新增角色的两张方图取自哔哩哔哩崩坏星穹铁道 BWIKI 的[艾莲](https://wiki.biligame.com/sr/艾莲)与[耀嘉音](https://wiki.biligame.com/sr/耀嘉音)词条，按[正式服更新说明](https://hsr.hoyoverse.com/zh-cn/news/168353)及角色编号核对。
- [Fribbels / HSR Optimizer 原始图标目录](https://github.com/fribbels/hsr-optimizer/tree/d777202f0eaf414736e0886db18d78117f374c77/public/assets/icon)提供 96 张圆头像，以及「雨天请勿排班」和「闪亮如她」的两张透明光锥图。上游项目附有 [MIT 文本](../scripts/icons-licenses/Fribbels.txt)。

图像按源文件原样存放。游戏名称、角色、装备图像与标志归相应权利人所有。本工具独立制作，与游戏发行方无隶属关系。所列项目许可证用于保留上游说明，游戏美术的使用仍须遵守对应权利人的规则。

## 开源版本

GitHub 仓库不包含 `public/icons/`。未提供图标时，Vite 自动使用元素色缩写与 Lucide 图标，浏览器不会为缺失文件逐个发请求。计算、配装与战报不依赖图像。若有权使用对应资源，可按下列索引准备本地图标。只把有权使用的文件放进静态资源目录，重新启动开发服务器或重新构建即可。请勿将游戏图像作为贡献提交。

## 复核与补取

从源码目录执行以下命令。检查比对本地条目、尺寸、文件头与摘要。补取仅下载缺失文件，按固定版本或原图直链取回，核验通过后才写入。已存在但不匹配的文件会报错，不自动覆盖。

```sh
python3 scripts/icons.py --check
python3 scripts/icons.py --sources
python3 scripts/icons.py --fetch
```

[图标脚本](../scripts/icons.py)按本地索引列出每一张图的来源。[文件摘要清单](../scripts/icons.sha256)保存逐图内容校验值。后续扩展角色和装备时，须核对相应编号、形态和图像后再更新清单。当前 459 张图均通过 Chromium 解码检查，未发现相同内容的重复图。
