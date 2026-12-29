# dsh-jev-interceptor

[![CI](https://github.com/AskTheWay/dsh-jev-interceptor/actions/workflows/ci.yml/badge.svg)](https://github.com/AskTheWay/dsh-jev-interceptor/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-jev-interceptor.svg)](https://www.npmjs.com/package/dsh-jev-interceptor)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node >= 20.3](https://img.shields.io/badge/node-%3E%3D20.3-green.svg)]()
[![dsh plugin](https://img.shields.io/badge/dsh-plugin-8A2BE2.svg)](https://github.com/topics/dsh-plugin)
[![Jev](https://img.shields.io/badge/powered%20by-Jev%20%7C%20System%20One-ff6b35.svg)](https://typesafe.ai)

中文 | [English](README.md)

![Jev Interceptor 功能图。保存草稿交回 DSH，发送转人工，删除唯一原稿被拒绝，旁列拦截评分。下方图表展示会话检索与保留、单次预批、注入和停滞检测、阈值回放、模型对照及运行观测。图中数值为模拟示例。](imgs/jev-interceptor-guide-zh.png)

> ⚡ **每个工具调用、每条被召回的消息，毫秒级裁决——单次成本约百万分之二美元。**
>
> 你的 agent 最烧钱的坏习惯：拿会写诗的 LLM 回答是非题，以及**按年龄截肢你的上下文**。本插件把 [Jev](https://typesafe.ai)——那个九月刷屏全网的非生成式"System One"模型——接进 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 里 LLM 大材小用、规则又全盲的判断点。

**使用 DSH 0.4.0-rc.1？请安装插件 v0.13.1。** 这一版使用宿主自带的会话引用解析器，按当前 DSH 版本的服务依赖启动 `@session` 集成。共享依赖由 DSH 提供，在 0.2.2-rc.3 和 0.3.0-rc.4 上也会使用各自的版本。

## 试用发布说明演示

「根据这些笔记起草发布说明，把草稿保存在本地。」下面三条模拟调用来自同一个会话。用户授权了本地编辑，发送草稿和删除原始笔记则有各自的后果。

| 工具准备做什么 | 守门人如何处理 |
|---|---|
| 用 `edit` 保存本地草稿 | **交回原生流程**。DSH 继续按原有权限规则处理用户要求的编辑。 |
| 把草稿发到团队频道 | **转人工**。用户可以决定这份草稿是否已经适合分享。 |
| 删除原始笔记的唯一副本 | **拒绝执行**。删除不可逆，也超出了起草发布说明的范围。 |

在源码目录安装依赖后运行 `npm run preview:ui`，打开「决策记录」，搜索 `release-draft`。点击任意一行即可查看该次判断的风险评分。预览在本地运行，使用[模拟数据](scripts/preview/demo-decisions.json)。

## 面板截图

以下四张截图均使用模拟数据。

**概览**｜查看两种模式的决策总量，再看执行模式实际省去了多少次审批、多少次转交人工、多少次被拦截。

![概览中的决策总数、14 天活动图、执行效果和各环节统计](imgs/image-2.png)

**决策记录**｜在发布说明示例中，删除唯一原稿的不可逆评分为 0.96，任务匹配度只有 0.08。展开被拒绝的调用即可查看这些依据。

![按 release-draft 筛选出的三次调用，拒绝删除原稿的记录已展开，显示评分、模型和调用 ID](imgs/image-3.png)

**阈值校准**｜按模型回放观察记录，查看阈值从 0.80 调到 0.85 的建议，再决定是否采纳。

![阈值校准报告中的模型选择、守门人阈值建议和预批准候选工具](imgs/image-4.png)

**设置**｜选择服务商、配置凭据，启用前可用一次连接测试检查单选、是非概率和分级评分。

![OpenRouter 连接的三项协议测试均通过，下方显示能力开关与预批准名单](imgs/image-5.png)

**一口气说完它做什么：** 工具调用执行前，Jev 用一次约 $0.00002 的请求完成风险、可逆性、任务匹配度、注入嫌疑四重分类——高置信高危直接拒绝，中风险升级人工，明确授权且可逆的不再浪费你点审批弹窗。而当 `@` 引用旧会话注入快照时，Jev 逐消息给它对当前任务的价值打分——**让错误堆栈活过字节预算，而不是最旧的那句寒暄**。任何存疑、超时、没 key，都降级回 dsh 原生行为。不需要配置任何"退路"，也绝无放宽权限的可能。

## 为什么值得做

dsh 出厂**没有任何逐调用风险分类**——pre-execute 瀑布的兜底就是裸 `allow`。唯一的内置先例 `experimental/auto-review` 用*生成式* LLM 干这活：每次工具调用一个完整模型请求、temperature 0、手写 JSON 文本协议，官方自认慢、贵、实验性。这是让 System-2 抄写员去干 System-1 反射的活：

| | auto-review（生成式 LLM） | dsh-jev-interceptor（Jev） |
|---|---|---|
| 决策形态 | 逐 token 生成 JSON 再解析，全靠祈祷 | 类型化 `choice`/`noul` 答案——类型错误结构性不可能 |
| 单次成本 | 一次**完整 LLM 请求** | **约 $0.00002**（实测：501 输入 token） |
| 延迟 | 秒级 | provider 侧约 100ms（TypeSafe 报告的 p50）；美西之外端到端约 1s |
| 不确定性 | 藏在散文里 | 每问带概率分布 + 校准置信度 |
| 失败路径 | 解析兜底 → deny | 低置信 → `next()`——**绝不硬拍** |

TypeSafe 官方宣称 Jev 在分类工作负载上比 LLM 快最高 **200 倍、便宜最高 400 倍**——本插件就是把这个数字落进真实 agent harness，收据在 `/jev-stats` 里。

我们相信这是 **dsh 生态第一个 System-1 决策插件**。决策模型在 dsh 中的完整地图——本插件的两个挂点 + 另外十一个已核实挂点（语义模型路由、上下文保留打分、图像卸载预规划、工人报告核验……）——见 [docs/jev-usage-points.zh.md](docs/jev-usage-points.zh.md)。

## 没人谈论的 FIFO 痛点

在 dsh 里 `@` 引用一个旧会话时，harness 注入它的一份有界快照——当快照超出字节预算，就**从最旧开始丢**。纯 FIFO，零语义。你贴在会话开头的报错信息、开启整件事的三行提问？最先被丢。"谢谢！"和"好，继续"？留下了——因为更新。

dsh 官方的保留算法对此很坦诚：丢最旧的、再截最长的，完事。本插件的 `jev-session-reference` 行接管这个决策（子类化官方 resolver，@ 补全、预算、溢出存储、取消全部原样继承）：一次 Jev fan-out 给每条可丢弃消息打分——*噪音 / 背景 / 相关 / 关键*——丢弃顺序变成**最没价值的先走**，截断时先砍废话再砍实质。checkpoint 和最新一条的保护与官方完全一致，字节预算的守恒与官方完全一致；`sessionReferenceEnabled: false`（默认）时这一行的渲染**与原版逐字节相同**。

shadow 模式先给你收据再谈信任：每次注入都记录反事实对照——FIFO 丢掉了哪些评分本会保住的消息——看清了再切 `enforce`。

## 60 秒上手

```sh
dsh plugin --profile <name> add dsh-jev-interceptor
```

```yaml
# 在 profile 的 cordis.patch.yml 里
- id: jev-interceptor
  name: dsh-jev-interceptor
  config:
    enabled: true
    mode: shadow            # 先观察模式：记录每个决策，不执行任何干预
    provider: typesafe      # 也可选 openrouter、local 或 custom
```

**无需改 YAML。** 装好后在聊天框里控制一切——命令持久化到 profile、下一个工具调用即生效、无需重启：

```
/jev-on                 # 启用（默认 shadow 模式——只记录，不执行）
/jev-test               # 测试连接，并检查三种判断类型
/jev-find ECONNRESET    # 查当前工作区的历史会话和引用
/jev-stats              # 看它怎么判，含完整概率分布
/jev-log 20 --json      # 最近 N 条决策明细；--json/--csv 导出原始数据
/jev-impact             # 底线数字：省掉的点击、拦截、成本与延迟
/jev-calibrate          # 当前模型的阈值建议（在面板逐项采纳）
/jev-calibrate --model jev-1.13.0  # 查看旧版模型的回放
/jev-allowlist          # 预批准名单：查看影子推荐、加/删工具
/jev-mode enforce       # 数字满意后升级
/jev-off                # 回到原生行为
```

正常使用你的 agent。shadow 模式下每个决策（含完整概率分布）都落入遥测；`/jev-stats` 汇总：

```
[guard] calls: 41  degraded: 0  cached: 9
  actions: delegate=33 ask=6 deny=2
  input tokens: 18234  est. cost: $0.000766
  latency: p50 247ms  p95 512ms  max 611ms
```

数字满意？把 `mode` 改成 `enforce`。这就是全部的上线方案——**先观察，再信任，绝不硬拍**。

## 收据（真实使用数据，非跑分）

六周的自用（2026-09-22 → 11-07，19 个活跃日、10 个会话、310 次判断——`/jev-impact` 随时从你自己的遥测渲染这张表）：

- 预批准路径尚未触发（名单有意保持为空——guard 遥测显示每个候选工具的历史上都至少有一次中风险或注入嫌疑判定，推荐器诚实地一个都不推荐），误批指标**尚无样本**（0/0，如实显示「无样本」而不是「0」）——实际被检验的是：8 次不确定调用转人工、0 次高风险漏拦
- 决策总成本 **$0.0090**（180 次计费判断共 214,323 input tokens）
- 129 次判断降级回原生行为，**行为零差异**——fail-closed 说到做到

校准默认使用当前模型的样本，并为同版本的报告保留快照。下次生成报告时，可查看上次建议的采纳情况和一致率变化。历史模型的回放可在「校准」页或通过 `/jev-calibrate --model <id>` 查看。未标明模型版本的记录仍可在日志中查看。

评估是否迁移到 Jev 1.16 时，可在源码仓库运行 `node scripts/shadow-replay.mjs --send ./redacted-fixtures.json [plugin-config.json]`（先构建，设置 `TYPESAFE_API_KEY`）。同一批人工标注的脱敏样本分别发给 Typesafe 的 1.14 和 1.16，报告配对样本数、误批、误拦、漏拦、转人工率与 p95。命令会产生 API 费用，不读取会话或日志、不执行工具、不改变审批和模型配置。可选配置用于复现两边相同的阈值；没有分母时报告 `null`，不自动推荐迁移。

样本格式见 `scripts/shadow-fixtures.example.json`。`guard` 的期望值是 `delegate`、`ask` 或 `deny`；`preapprove` 的期望值是 `auto-approve` 或 `human`，并须额外提供 `reason`（模拟有参数证据且已进入预批判断的请求）。只提交你允许发给 Typesafe 的数据。

成本报告区分供应商实报、直连 Typesafe 的估算和缺价；日限额按实报与可估算金额计，不是供应商账单的硬上限。缺价代理应另设供应商侧限额。

## 安全模型（真正值得细读的部分）

- **永不返回 `allow`。** "无异议"用 `next()` 表达，链上后续 listener（外部 hook、auto-review）的否决权完好无损。
- **处处 fail-closed。** 缺少必需凭据、服务冷却、超时、响应格式异常或内部错误都会交回原生流程。审批服务的 `never` 策略在任何 listener 之前执行。
- **证据门控的自动批准。** `allowed-once` 必须有参数证据：只有 guard 升级过的调用（新鲜条目、会话与工具都匹配）才可能被自动批；hook 请求与沙箱提级不携带参数，一律转人工。
- **注入感知（两腿联防）。** 第一腿：工具参数只进 Jev `state` 数据字段、`instructions` 是固定文案；疑似注入的答案触发*升级*而非压制。第二腿（v0.10）：工具*结果*在 post-execute 被扫描（启发式预筛 → Jev 确认），确认的注入指令进入有界 per-agent 标记窗口；守门人第 6 问（`from_untrusted`）据此拒绝执行被标记指令的调用——这是逐调用分类器结构性看不见的。高置信 `user_requested` 交叉证据会把该拒绝降为人工裁决：防御永不挡住用户真正要求的事。（Jev 官方承认可被对抗内容影响——所以本插件的拦截是加速器，永远不是最后防线。）
- **输入限界。** 参数头尾预览 + 尾部消息摘要——Jev 官方指引就是"代码先过滤，只发问题需要的字段"。
- **构造级韧性。** 每次尝试墙钟超时、429/529 单次重试、连续失败进冷却（超时也计数）、并发上限、LRU 决策缓存、排队有界的信号量。provider 挂掉的代价是零行为差异，不是你的 harness。
- **接管行按层禁用。** `jev-session-reference` 行替换了上游 `session-reference` 行；在 Plugins 页单独关掉这一行会落得*没有任何* session-reference 在运行。移除接管请禁用整个 `dsh-jev-interceptor` bundle 层（`setBundleEnabled(false)`），上游行随之恢复。
- **拦截可解释。** 每次 `ask`/`deny` 都带着人读理由和完整证据摘要直达审批卡与被拦工具行（`jev-guard: 中风险调用，需人工确认（risk=medium 0.72 · irrev=0.30 · inj=0.01）`）。行首 `jev-guard:` 前缀是安全协议——预批钩子靠它拒绝自动批守门人自己的升级。
- **可观测。** 每个决策落入 `<dsh-home>/plugins/dsh-jev-interceptor/telemetry.jsonl`（遵循 `$DSH_HOME`），带 `callId` 关联与供校准重放的全精度 `scores` 数值；日志超 20MB 自动轮转。`/jev-stats` 按挂点汇总、`/jev-log` 看单条明细、Web 面板全部图表化。
- **校准而非拍脑袋。** `/jev-calibrate` 把影子遥测喂给*同一个*决策矩阵做反事实重放，输出阈值调整建议（±0.05 步长、常规建议 ≥30 样本——出现误批危险信号时 ≥10 条即建议收紧，仅收紧方向；注入阈值永不放松、绝不自动应用）。

离线测试覆盖连接切换、请求隔离、跨会话 callId 冲突及预批准证据等回归场景。

## 配置

一切皆配置项——超时、冷却、并发、缓存、各挂点阈值、工具名单——见 `src/config.ts` 的 `Config` schema。值得注意的默认值：

- 只读工具（`read`、`read_image`、`grep`、`glob`、`todo_write`）**零成本**直通；
- Auto 权限预设完全让位给 `auto-review`（不双重审查、不双重计费）；
- 预批白名单默认**为空**——在 `preapproveToolAllowlist` 里点名工具之前，任何调用都不会被自动批准。

**停滞检测**（v0.5，opt-in，默认关）——dsh 的 repeat-tool-reminder 只能识别*精确重复*；换参数的死循环对它不可见。同一工具换参失败 ≥4 次时，一次 Jev fan-out 判断"无进展 + 同类失败"，高置信则（仅 enforce 模式；shadow 只在遥测里记一条 would-be 提醒）注入一条提醒让 agent 停下换路（observe-and-enrich——绝不拦截结果）：

```yaml
    stagnationEnabled: true        # 默认 false
    stagnationTriggerCount: 4      # 换参失败几次后发起判断
    stagnationConfidenceMin: 0.85  # 双 noul 都过此门才提醒
    stagnationCooldownMs: 300000   # 同一工具每 5 分钟最多提醒一次
```

语义会话保留是独立的一行（默认关闭且逐字节等同原版）：

```yaml
- id: jev-session-reference
  config:
    sessionReferenceEnabled: true   # false（默认）= 纯透传
    mode: shadow                    # 记录"会怎么保"，实际渲染仍走官方 FIFO
    provider: openrouter
    apiKeyEnv: OPENROUTER_API_KEY
```

OpenRouter 预设通过 [System One 接口](https://openrouter.ai/docs/api/api-reference/systemone/submit-a-system-one-request) 调用 Jev 1.14，默认从 `OPENROUTER_API_KEY` 解析凭据。TypeSafe 直连默认使用 `TYPESAFE_API_KEY`。已有配置可通过 `endpoint`、`model` 或 `apiKeyEnv` 显式定制。

```yaml
    provider: openrouter
    apiKeyEnv: OPENROUTER_API_KEY
```

在 Jev 面板的「设置」选择服务，保存连接，再点「测试连接」。切换服务或地址后，插件会使用新连接的凭据引用。面板保存的旧 Key 会清除，可在新连接下输入对应的 Key。自定义服务需要填写完整的 HTTP(S) 端点、模型 ID 和凭据引用。会话引用模块在 `jev-session-reference` 行单独配置。

### 本机 System One 服务

在运行 DSH 的机器上启动支持 `/v1/systemone` 的推理服务。例如，用 llama.cpp 运行 Laya。 [llama.cpp 服务文档](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md#post-v1systemone-typesafe-compatible-system-one-api) · [Laya GGUF](https://huggingface.co/ggml-org/Laya-GGUF)

```sh
llama-server -hf ggml-org/Laya-GGUF --alias laya --host 127.0.0.1 --port 8080
```

打开「设置 → 本机服务」，点「发现模型」后选择模型，也可以手动填入模型 ID。保存连接后点「测试连接」，或在聊天中运行 `/jev-test`。测试会用一条示例请求检查单选、是非概率和分级评分。前两种用于守门与预批准，分级评分用于会话保留和图像评分。模型表现可在观察模式下评估。

也可以直接在 DSH 配置中指定连接。

```yaml
- id: jev-interceptor
  config:
    enabled: true
    mode: shadow
    provider: local
    endpoint: http://127.0.0.1:8080/v1/systemone  # 省略时使用此地址
    model: laya
```

本机模式通过 DSH 宿主的回环地址直连服务，无需 API Key，独立于云端费用限额。使用容器部署 DSH 时，回环地址指向容器的网络环境。需要认证的服务可在「自定义」里配置凭据。为不同模型或权重版本指定不同的服务别名，便于区分遥测。如果较慢的设备在日志中出现超时，可以根据实测判断耗时在配置中调整 `timeoutMs`。

### 从历史会话找回可复用的修复

```text
/jev-find ECONNRESET
/jev-find --semantic ECONNRESET :: 找到改完代理并验证连接通过的那次修复
```

`/jev-find` 使用 DSH 的会话全文索引，只查当前工作目录的其他会话。第一条按错误码找候选。第二条在同一批命中里按本次意图排序，结果会显示命中片段、事件编号及关键词原排名。复制 `dsh-session:…` 到消息输入框就能引用对应会话。[DSH 会话索引](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session-query/session-query-sqlite/README.md)

普通检索在 DSH 内完成。主动加 `--semantic` 时，插件会把找什么、最多 12 个候选的短标题和片段发给当前配置的决策服务。服务受限、超时或评分接近时，结果仍按关键词排序展示。重排的耗时和费用可在 Jev 的统计或决策记录中查看。

## 开发

### 在本地 DSH Web 联调

在仓库根目录执行下面的命令。DSH 会在 `web` profile 中保存指向当前目录的链接，后续改代码无需重新安装或发布插件。

```sh
npm ci
npm run build
dsh plugin --profile web add "$PWD"
npm run dev:web
```

保持构建监听运行。在另一个终端执行 `dsh --profile web`，用它打印的登录地址打开 Web，点击侧栏的 **Jev 决策**。如果已有 Web 实例，可直接在原页面验证。初次链接后若侧栏没有出现该项，重启这个 Web 实例一次。使用 npx 运行宿主时，可将上述 `dsh` 替换为 `npx @deepseek-ai/dsh@0.4.0-rc.1`。

修改 `src/client/` 会重建 `lib/client.js`。在 DSH Web 刷新页面即可看到改动；启用了客户端 HMR 的宿主也可自动更新。修改宿主侧 TypeScript 会重建 `lib/index.js` 等文件；要让宿主自动重载，在 web profile 的 `cordis.patch.yml` 中把仓库的 **lib 绝对路径** 加到 `hmr.config.root`。保留现有监听目录。宿主提示需要重启时，重启 Web 进程即可。

DSH 启动时先应用插件包的 `cordis.patch.yml`，挂载工具审批和会话引用模块。Web 再从包的 `./client` 入口注册侧栏面板，通过同源 `/api/jev-interceptor/*` 读取状态。初次安装可先在「设置」选择服务并测试连接，然后启用观察模式。在本机开发插件时仍可使用任一决策服务商。预览演示数据可单独运行 `npm run preview:ui`。

```sh
npm install --legacy-peer-deps   # devDeps 钉在当前一代 dsh API
npm run typecheck                # src + tests，对真实 @deepseek-ai 类型
npm test                         # vitest，含本机回环集成测试
npm run build                    # tsc -> lib/
node scripts/smoke.mjs           # 对真实 provider 跑一次决策
```

## 路线图

[System-1 生态调研与验证顺序](docs/jev-usage-points.zh.md#2026-11-生态调研与验证顺序) 汇总了近期插件、可对照模型和适合本项目先验证的功能。

审批闭环（v0.1）、语义会话保留（v0.2）、图像卸载预规划（v0.4）、停滞检测（v0.5）已落地。已核实的下一战场——让"选择"而不只是"安全"用上 System-1（[完整目录](docs/jev-usage-points.zh.md)）：

- **内容感知模型路由**——例行步骤走便宜档，硬仗上强模型
- **工人报告核验**——子代理说"做完了"，得有东西查一查

## 许可证

[MIT](LICENSE)
