# C++ 直伤计算实验

这个实验估计把已有直伤公式单独移入 C++ 的收益和调用开销。程序使用项目现有的 [TypeScript 直伤公式](../../src/engine/math.ts)和[同序的 C++ 实现](direct.cc)。两者按行读取相同的 10 个双精度输入，写入同样大小的数组。所有输入预先排好，避开收集战场状态的成本。逐行验证结果完全相同。

机器运行 Node.js 22.21.1、GCC 11.5，使用 Node-API。每组 8,192 个输入，重复 128 次，共 1,048,576 次计算。一次预热，七轮交替顺序，列中位用时。[逐轮记录](times.json)

| 方案 | 用时 |
| --- | ---: |
| V8 直接计算 | 9.724 毫秒 |
| 每段调用 C++ 一次 | 143.321 毫秒 |
| 每 8,192 段调用 C++ 一次 | 8.931 毫秒 |

逐段调用包含参数检查、类型化数组读取和跨语言调用。批处理时可以摊薄这部分开销。实际战斗的下一击可能取决于上一击是否破韧、击杀、刷新负面效果、改变技能选择。这样的输入不能提前装成连续数组。本实验只评估独立的乘区计算，不估算整套引擎移植后的速度。

## 在本机复核

在项目根目录用支持 C++17 的编译器与本机 Node-API 头文件执行。将环境变量 NODE_HEADERS 指向含 node_api.h 的目录。二进制只用于这次实验。

```bash
out=$(mktemp -d)
g++ -std=c++17 -O3 -fno-fast-math -ffp-contract=off -shared -fPIC -I"$NODE_HEADERS" docs/native-probe/direct.cc -o "$out/direct.node"
node --import tsx docs/native-probe/run.mjs "$out/direct.node"
```
