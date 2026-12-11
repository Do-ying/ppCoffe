# ppCoffe · 前端实现文档

> **本文档描述的是「代码里真实存在的东西」**，不是规划。
> 规划与现状的差异集中在第 11 章「差异台账」与第 12 章「已知缺口」，其余章节均可直接作为开发依据。
>
> 配套文档：
> | 文档 | 定位 |
> |---|---|
> | `docs/00-产品与页面规划.md` | 需求与规划（调研、领域模型、页面清单、阶段规划） |
> | [前端技术方案](architecture.md) | 选型方案与工程架构（已按落地实况纠偏） |
> | [接口契约](../../docs/02-接口契约.md) | 后端契约（已补前端已实现端点映射） |
> | `docs/03-前端实现文档.md` | **本文档**：代码实况、模块规格、页面规格、缺口 |

---

## 1. 工程概览

### 1.1 技术栈（实测，非规划）

| 层 | 实际选型 | 说明 |
|---|---|---|
| 框架 | **Taro 4.3.3 + React 18 + TypeScript 5** | `package.json` 锁定版本 |
| 编译器 | Vite（Taro 内置） | `config/index.ts` |
| 样式 | **Sass + CSS Variables Design Token** | 无 Tailwind、无第三方 UI 库 |
| 图表 | **自研 Canvas 2D 渲染层（零依赖）** | 3 个组件，未引入 F2 / ECharts |
| 状态（客户端） | **Zustand 5** | `useBrewDraft`（冲煮草稿）、`useTheme`（主题） |
| 状态（服务端） | **TanStack Query 5** | ✅ **11 个页面全部用 `useQuery`** 取服务端数据（home / bean×3 / brew×3 / curve / equipment×2 / roast）；`enabled` 门控仅出现在详情页 |
| 请求 | **自研 `httpClient` + Transport 抽象** | 无 axios；`Taro.request` 封装 |
| 类型 | **手写 `domain/types.ts`** | 未接 `openapi-typescript`（后端 OpenAPI 未就绪） |
| Mock | **自研内存 DB（`src/mock/db.ts`）** | 无 MSW；与真实传输层同签名 |
| 校验 | **手写区间校验 `validateParams`** | 无 Zod |
| 测试 | **自研 `scripts/selftest.ts`** | esbuild 打包 + `node:assert`，20 项断言；无 Vitest / Playwright |
| 端 | 微信小程序 + H5（同一套代码） | 双产物目录 `dist/` 与 `dist-h5/` |

> **为什么偏离 `docs/01` 的推荐**：`docs/01` 推荐 F2 + Zod + MSW + openapi-typescript + Vitest。
> 实际落地时以「后端未就绪 + 主包 2MB 限制 + 曲线需高度定制」三条现实约束为准，
> 选择了更轻的自研路线。详见 `docs/01` §4.1 的「落地实况」一列。

### 1.2 代码规模

| 模块 | 行数 |
|---|---|
| `src/domain/`（types / methods / flavor / curve / diagnosis） | 1 972 |
| `src/pages/`（14 页 TSX，SCSS 与 config 另计） | 2 638 |
| `src/components/chart/`（3 个图表组件） | 577 |
| `src/services/` + `src/mock/` | 855 |
| `src/store/` + `src/platform/` | 650 |
| `src/styles/`（tokens / themes / colors / parts） | 398 |
| `scripts/selftest.ts` | 245 |

### 1.3 命令

```bash
npm run dev:weapp     # 小程序 watch（产物 dist/）
npm run dev:h5        # H5 watch（产物 dist-h5/，端口 10086）
npm run build:weapp
npm run build:h5
npm run typecheck     # tsc --noEmit
npm run selftest      # domain 层断言（20 项）
```

> **⚠️ parity 脚本未接入 npm scripts**：`scripts/dump-parity.ts` 与 `scripts/dump-metadata.ts` 负责从前端
> `domain/` 导出基准 fixture（供后端 `backend/tests/test_domain_parity.py` 对拍），
> 但 `package.json` 中**没有对应的 `npm run` 入口**（脚本头注释写的 `npm run dump:parity` 并不存在）。
> 需要时手动执行，见 `scripts/dump-parity.ts` 头部说明。

环境变量（`.env.development` / `.env.production`）：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `TARO_APP_API_MODE` | `mock` | `mock` = 本地内存库；`real` = 真实后端 |
| `TARO_APP_API_BASE_URL` | `http://127.0.0.1:8000/api/v1` | 仅 `real` 模式生效 |

---

## 2. 分层架构

### 2.1 依赖方向（铁律）

```
pages/  ──►  services/  ──►  domain/
   │            │              ▲
   │            └──► mock/ ─────┘（mock 复用 domain 纯函数）
   ├──►  components/chart/
   ├──►  store/
   └──►  platform/
```

**三条不可越界的规则**：

1. `domain/` 是**纯函数层** —— 不 import Taro、不 import React、不碰 UI。可被 `scripts/selftest.ts` 直接在 Node 里跑。
2. `services/` 只做 HTTP —— 一端点一函数，页面不得直接调 `client`。
3. `pages/` 只做编排 —— 不写算法。

> 后端用 Python 重写算法时，`domain/` 的每个函数都可逐条对照验收。
> **✅ 这一步已经完成并被机器验证** —— 见 [接口契约](../../docs/02-接口契约.md) §6.1。

### 2.2 目录实况

```
src/
├── app.tsx / app.config.ts       # 入口 + 路由（17 页）+ 3 Tab
├── app.scss                      # 全局样式（引入 tokens / themes / parts）
├── index.html                    # H5 模板
├── domain/                       # ★ 纯领域层
│   ├── types.ts                  # 全部领域类型
│   ├── methods.ts                # 11 种方式元数据
│   ├── flavor.ts                 # SCA 风味轮 + 六轴
│   ├── rest.ts                   # ★ 养豆阶段口径（与后端镜像）
│   ├── markdown.ts               # ★ 冲煮备注 Markdown 解析（自研）
│   ├── curve/
│   │   ├── interpolate.ts        # 单调三次样条
│   │   ├── generate.ts           # 冲煮曲线三种来源
│   │   └── roast.ts              # RoR / DTR / 阶段 / .alog
│   └── diagnosis/index.ts        # ★ 风味偏差诊断引擎
├── services/
│   ├── http.ts                   # HttpClient + Transport 抽象
│   ├── index.ts                  # 语义化 API
│   └── uploads.ts                # 图片上传（mock 直传 / real 预签名）
├── mock/
│   └── db.ts                     # 内存 Mock DB + Mock Transport
├── store/
│   ├── useBrewDraft.ts           # 冲煮草稿（含 roastBatchId）
│   └── useTheme.ts               # 主题
├── platform/
│   ├── chartContext.ts           # Canvas 上下文跨端适配
│   └── image.ts                  # 选图适配
├── components/
│   ├── chart/                    # CurveChart / RoastCurveChart / FlavorRadar
│   ├── icon/                     # ★ 9 个纯 CSS 线性图标
│   └── markdown/                 # ★ Markdown 渲染组件
├── styles/                       # tokens.scss / themes.scss / colors.ts / parts.scss
├── assets/tabbar/                # TabBar 图标（8 个 PNG，被 app.config.ts 引用）
└── pages/                        # 17 个页面
```

---

## 3. 领域层规格

### 3.1 `domain/types.ts` —— 类型总纲

| 类型 | 说明 |
|---|---|
| `MethodCategory` | `percolation`（重力渗透）/ `immersion`（浸泡）/ `pressure`（压力）/ `cold`（冷萃） |
| `CurveStage` | `preinfusion` / `bloom` / `extraction` / `drawdown` |
| `CurveSource` | `plan` / `keypoint` / `device` / `import` / `live` |
| `TempStage` | `hot` / `warm` / `cool`（品饮温度段） |
| `FlavorDepth` | `quick` / `standard` / `cupping`（记录深度三档） |
| `ParamSpec` | 单参数规格：`required` / `default` / `range` / `unit` / `hint` |
| `FlavorAxes` | 六轴 0–10：`acidity` `sweetness` `body` `flavor` `aftertaste` `balance` |
| `BrewMethod` | 方式元数据：`params` + `flavorBaseline` + `flavorCategories` + `defaultSteps` + `grindHint` + `summary` |
| `BrewParams` / `BrewStep` | 冲煮参数 / 分段注水计划 |
| `BrewCurve` / `CurvePoint` / `CurveStageSpan` | 曲线 / 点 `{t, w, flow, stage}` / 阶段区间 |
| `FlavorProfile` | `axes` + `descriptors` + `defects` + `tempStage` + `overall` + `note` |
| `BrewRecord` | 冲煮记录（含 `curve` / `flavor` / `images` / `review` / `equipmentIds`） |
| `Bean` | 豆批次（含 `origin` / `process` / `roastLevel` / `agtron` / `roastDate` / `kind` / `purchaseCostCents` / `usedGreenGrams` / `costPerGram` / `restStage`）；`remainingGrams` 为 `number \| undefined`（生豆未投豆时 `undefined`，见 §3.9） |
| `BeanKind` | 豆子类型：`purchased_roasted`（成品豆）/ `green`（生豆）/ `null`（旧数据待确认） |
| `RestStage` / `RestStageInfo` | 养豆阶段 `resting` / `peak` / `fading` / `unknown` 及其展示信息 |
| `RestEvent` / `RestEventType` | 养豆事件 / 事件类型 `opened` / `sealed` / `divided` / `note` |
| `RoastBatch` / `RoastEvent` / `RoastCurvePoint` | 烘焙批次 / 事件 / `{t, bt, et, ror}` |
| `RoastCurve` | 烘焙曲线对象 `{ source, points, events }` —— 与后端 `RoastCurve.to_dict()` 同构 |
| `RoastBatchPayload` | 提交批次用的载荷，`curve` 是**点数组**（与读取形态不同） |
| `Equipment` | 器具（`type` / `name` / `brand` / `model` / `notes`） |
| `BrewImage` / `Recipe` | 图片 / 配方（`Recipe` **已定义但无任何使用**） |

### 3.2 `domain/methods.ts` —— 11 种方式元数据

内置：手冲 V60 / Kalita / Origami、Chemex、法压壶、虹吸壶、摩卡壶、意式浓缩、爱乐压、气压壶 FP-1、冷萃。

| 导出 | 说明 |
|---|---|
| `BREW_METHODS` | 方式数组（由内部 `RAW_METHODS` 归一化而来） |
| `METHOD_MAP` | `id → BrewMethod` 索引 |
| `findMethod(idOrAlias)` | 按 id 或别名查找（别名如「手冲」「意式」「浓缩」） |
| `getFlavorBaseline(methodId)` | 取方式的六轴目标基线 |
| `calcRatio({doseGrams, waterGrams})` | 粉液比 = 水量 ÷ 粉量，保留 2 位小数 |
| `validateParams(methodId, params)` | 逐参数按 `ParamSpec.range` 判定，返回越界项 `{field, label, value, range, severity}`；偏离区间跨度 > 25% 记 `error`，否则记 `warn`。跳过无 `range` 与 `derived` 的参数（如 `ratio`） |

每种方式携带：`params`（各参数区间与默认值）、`flavorBaseline`（六轴目标）、`flavorCategories`（推荐的词库子类）、`defaultSteps`（默认注水计划）、`grindHint`（研磨提示）、`summary`（一句话说明）、`tdsRange` / `extractionRange`（参考值）。

### 3.3 `domain/flavor.ts` —— SCA 风味轮

| 导出 | 说明 |
|---|---|
| `FLAVOR_CATEGORIES` | 9 大类 → 子类 → 描述词（`FlavorCategory` / `FlavorSubcategory`） |
| `FLAVOR_DEFECTS` | 缺陷清单（纸板味、霉味等） |
| `TEMP_STAGE_LABELS` | 温度段文案（热 / 温 / 凉） |
| `DESCRIPTOR_INDEX` | `id → {label, category}` 反查表 |
| `descriptorsForCategories(categories)` | 按大类 id 拉出描述词子集（**方式联动词库的核心**） |
| `neutralFlavor()` | 六轴全 5 的中性画像 |
| `axesDelta(actual, baseline)` | 逐轴差值 |
| `matchScore(actual, baseline)` | 吻合度 0–100：`100 − (六轴绝对差之和 / 6) × 20`，钳制在 0–100。与基线完全一致 = 100，每轴平均差 5 分即为 0 |

### 3.4 `domain/curve/interpolate.ts` —— 单调三次样条

Fritsch–Carlson 单调三次插值。

- **为什么不用普通三次样条**：普通样条在数据点之间会过冲，冲煮曲线「重量只增不减」的物理约束会被破坏，出现负流速。单调版本在斜率变号处把切线置 0，杜绝过冲。
- `monotoneCubicInterp(x0,y0,x1,y1,m0,m1,samples)`：区间内采样。
- `smoothCurve(points, interval = 1)`：整体插值，按 `interval` 秒采样。点少于 2 个时原样返回。

### 3.5 `domain/curve/generate.ts` —— 冲煮曲线

三种来源统一为 `CurveSource`：

| 模式 | 函数 | 生成规则 |
|---|---|---|
| `plan` | `generatePlanCurve(steps, totalSeconds)` | 注水计划 → 关键点 → 单调样条平滑 → 差分求流速 → 阶段着色 |
| `keypoint` | `generateKeypointCurve(keypoints, stages?)` | 用户打的关键点（时刻+累计重量）→ 排序 → 平滑 → 补阶段 |
| `device` | `cleanDeviceCurve(raw)` | 原始序列 → 剔除累计重量倒退噪点 → 流速窗口放宽到 5 |

关键实现口径：

- **注水动作时长**：`POUR_DURATION = 8` 秒。首段（`atSecond === 0`）视为一次快速注水动作，用 8 秒表现这段重量上升，而非瞬间跳变。
- **瞬时流速** `computeFlow(points, window = 3)`：`flow = Δw / Δt`，负值截为 0，再用窗口滑动平均抹掉称重抖动。
- **阶段推导** `deriveStages(steps, totalSeconds)`：由相邻注水步骤的时间点切段，最后一段延伸到 `totalSeconds`。
- **阶段判定** `stageAt(stages, t)`：遍历区间，**返回第一个包含 `t` 的区间**；都不命中时回退到最后一个区间的阶段。
- **统计** `curveStats(curve)`：`duration` / `finalWeight` / `avgFlow` / `peakFlow`。

### 3.6 `domain/curve/roast.ts` —— 烘焙曲线

| 导出 | 口径 |
|---|---|
| `computeRoR(points, windowSeconds = 30)` | `RoR = dBT/dt × 60`（℃/min）。**取窗口内最早的可用点做差分**（后向窗口，非中心差分），再叠 3 点加权平滑 `(prev + 2v + next) / 4` 去尖刺 |
| `computeDTR(events, totalSeconds)` | `(drop.atSecond − firstCrack.atSecond) / totalSeconds × 100`（发展比） |
| `computeWeightLoss(green, out)` | `(1 − out / green) × 100` |
| `computePhaseRatio(events, totalSeconds)` | 脱水 / 梅纳 / 发展三段时长占比（%） |
| `computeRoastMetrics(batch)` | 一次算全上述指标 |
| `checkRorShape(points, events)` | RoR 形态健康检查（crash 骤降 / flick 尖刺 / 一爆前热量不足） |
| `roastPhaseAt(t, events)` | 按事件判定所处烘焙阶段 |
| `generateRoastCurve(events, ...)` | 由事件合成理论 BT/ET/RoR 曲线 |
| `roastCurveStats(points)` | 峰值豆温、峰值 RoR 等统计 |
| `parseArtisanAlog(text)` | 解析 Artisan `.alog`，返回 `{points, events, warnings}`，缺事件时给出 warning |

> ⚠️ `checkRorShape` / `parseArtisanAlog` / `computeRoR`（直接调用）目前**没有页面调用**，见第 12 章。

### 3.7 `domain/diagnosis/index.ts` —— ★ 风味偏差诊断

纯函数，输入「方式 + 风味画像」，输出诊断。这是产品的差异化核心。

**偏差计算** `computeDeviations(actual, baseline)`：逐轴算差值，**只保留 |Δ| ≥ 2 的轴**，按偏差绝对值降序。

**判定** `diagnose(method, flavor)`，按顺序判定：

| 判定 | 条件 | 文案 |
|---|---|---|
| `flat` | 六轴**全部** ≤ 基线 − 2 | 风味平淡 |
| `uneven` | 酸 ≥ +2 **且** 甜 ≥ +2 **且** 平衡 ≤ − 2 | 萃取不均 |
| `under_extracted` | `1.2×Δ酸 − Δ甜 − 0.5×Δ平衡 ≥ 2` | 萃取不足 |
| `over_extracted` | `0.8×Δ醇厚 − Δ平衡 − 0.8×Δ余韵 ≥ 2` | 萃取过度 |
| `ok` | 以上都不满足 | 表现正常 |

**处方** `buildPrescriptions(verdict, method, flavor)`：按判定产出带优先级的处方列表（`priority` 按产出顺序自增）。

| 判定 | 处方序列（按优先级） |
|---|---|
| 欠萃 | 研磨调细（1–2 格）→ 增加粉量（粉水比上调 0.5）→ 提高水温（+2℃）→ 延长萃取时间（+10s）→〔仅重力渗透〕加强搅拌与注水 →〔仅意式〕考虑换豆或加深烘焙 |
| 过萃 | 研磨调粗（1–2 格）→ 缩短萃取时间（−10s）→ 降低水温（−2℃）→ 减缓注水 |
| 不均 | 改善搅拌均匀度 → 检查熟豆新鲜度与细粉 → 适当增加粉量（+1g） |
| 平淡 | 提高粉水比（收紧 1）→ 提高水温（+2℃） |
| 正常 | 保持当前配方 → 下一杯只改一个变量（建议从研磨度开始） |

**缺陷触发的补充处方**（在上述序列之后追加）：

| 触发条件 | 追加处方 |
|---|---|
| 缺陷含 `burnt`（焦糊）或 `smoky`（烟熏） | 检查烘焙曲线 |
| 缺陷含 `papery`（纸板味）或 `woody`（木质） | 检查豆子新鲜度 |

> ⚠️ **代码缺陷**：`FLAVOR_DEFECTS`（风味页缺陷 chips 的数据源）只含 `papery` / `moldy` / `phenolic` /
> `fermented_boozy` / `rubbery` / `grassy` / `quakery` 七项，**不含 `burnt` / `smoky` / `woody`** ——
> 这三个 id 只存在于风味轮描述词里。因此「检查烘焙曲线」这条处方**在真实 UI 链路中不可达**，
> 只有 `papery` 一条能触发「检查豆子新鲜度」。修复方向见 §12 P1-6。

### 3.8 领域层自检覆盖

`scripts/selftest.ts` 的 20 项断言分布：

| 组 | 断言数 | 覆盖 |
|---|---|---|
| 冲煮方式元数据 | 4 | 11 种方式字段完整、id 唯一、粉液比落在区间、越界能检出 |
| 曲线生成 | 5 | plan 曲线单调且终点等于目标水量、阶段区间覆盖时间轴、流速结束为 0 且峰值在注水段、keypoint 首尾对齐、空输入不崩 |
| 风味诊断 | 7 | 吻合度=100、偏差方向、欠萃/过萃/平淡判定、正常给保持建议、缺陷触发烘焙检查 |
| 烘焙曲线 | 4 | DTR=32、阶段占比、失重率=15、RoR 线性升温≈10、`.alog` 解析出 3 个点且给出 warning |

### 3.9 `domain/rest.ts` —— 养豆阶段口径（★ 与后端镜像）

豆仓分类实施后新增，与后端 `backend/app/domain/rest.py` **逐条对齐**（同一套阈值，跨端口径一致）。

| 导出 | 说明 |
|---|---|
| `REST_STAGE_THRESHOLDS` | 阶段阈值：`resting` 0–6 天、`peak` 7–21 天、`fading` 22 天起、`unknown` 日期未知 |
| `restStageOf(roastDate)` | 按烘焙日期算阶段，返回 `RestStageInfo { stage, label, days, hint }` |
| `restStageLabel(stage)` | 阶段中文标签 |

> 阶段以「该豆**最近一炉**的烘焙日期」为基准。豆子详情直接用后端下发的 `restStage`，本模块用于本地兜底与 Mock 模式。

### 3.10 `domain/markdown.ts` —— 冲煮备注 Markdown 解析（★ 自研）

不引入第三方 Markdown 库：单遍分词 + 状态机，输出结构化节点数组交给组件渲染。

| 导出 | 说明 |
|---|---|
| `parseMarkdown(src)` | 解析为 `MdNode[]`（段落 / 标题 / 列表 / 代码块 / 引用 / 分隔线） |
| `MdNode` | 节点类型 `{ type, text?, level?, items?, lang? }` |

要点：

- **HTML 转义按文字显示** —— `<script>` 之类不会被当作标签解析，也不会被当作标签执行
- 单遍分词，行内标记（`**粗体**` / `` `代码` `` / `*斜体*`）以子节点形式挂在文本节点内
- 列表支持 `-` / `*` / `1.` 三种前缀，嵌套以缩进识别
- 自检脚本 `scripts/test-markdown.ts` 共 **22 项断言**（空输入 / null / 纯空白 / 段落合并 / 列表 / 标题 / 代码块 / 转义等边界）

---

## 4. 数据与状态层

### 4.1 传输层抽象 `services/http.ts`

```ts
interface Transport { request<T>(options: RequestOptions): Promise<T> }
```

- `mockTransport`（在 `src/mock/db.ts`）与 `realTransport`（在 `http.ts`）**签名完全一致**，由 `TARO_APP_API_MODE` 在 `services/index.ts` 里二选一。
- `realTransport` 行为：
  - `BASE_URL` = `TARO_APP_API_BASE_URL` 或 `http://127.0.0.1:8000/api/v1`
  - 自动拼 query（跳过 `undefined`/`null`/`''`）
  - 自动带 `Authorization: Bearer <token>`，token 存 `Taro.setStorageSync('ppcoffe.token')`
  - 解析统一包络 `{ok, data, error, meta}`，非 2xx 或 `ok === false` 抛 `ApiRequestError`（携带 `code` / `details` / `field`）
  - 默认超时 15 秒
- `HttpClient` 对外只有 4 个方法：`get` / `post` / `patch` / `del`。

### 4.2 语义化 API 与页面使用状态

`services/index.ts` 暴露 `api` 对象，共 26 个端点。**页面实际只用到其中一部分**：

| 端点 | 方法 | 页面引用 | 备注 |
|---|---|---|---|
| `methods` | GET `/methods` | ❌ | 页面走本地 `BREW_METHODS` 常量表 |
| `flavorWheel` | GET `/flavor-wheel` | ❌ | 页面走本地 `FLAVOR_CATEGORIES` |
| `listBeans` | GET `/beans` | ✅ 8 处 | |
| `getBean` | GET `/beans/{id}` | ❌ | 详情页改用全量拉取后本地过滤 |
| `createBean` | POST `/beans` | ✅ | |
| `updateBean` | PATCH `/beans/{id}` | ✅ | |
| `beanBrews` | GET `/beans/{id}/brews` | ❌ | 同上，改本地过滤 |
| `beanRoasts` | GET `/beans/{id}/roasts` | ❌ | 同上 |
| `listBrews` | GET `/brews` | ✅ 5 处 | 支持 `method` / `beanId` / `from` / `to` |
| `getBrew` | GET `/brews/{id}` | ✅ | 仅详情页，`enabled: !!id` |
| `createBrew` | POST `/brews` | ❌ | **⚠️ 冲煮记录无法落库** |
| `updateBrew` | PATCH `/brews/{id}` | ❌ | 同上 |
| `deleteBrew` | DELETE `/brews/{id}` | ❌ | 同上 |
| `deriveCurve` | POST `/brews/derive-curve` | ❌ | 本地 `generatePlanCurve` 已覆盖 |
| `getDiagnosis` | GET `/brews/{id}/diagnosis` | ❌ | 本地 `diagnose()` 已覆盖，且离线可用 |
| `listRoasts` | GET `/roasts` | ✅ 3 处 | |
| `getRoast` | GET `/roasts/{id}` | ❌ | |
| `createRoast` | POST `/roasts` | ✅ | |
| `listEquipment` | GET `/equipment` | ✅ 5 处 | |
| `createEquipment` | POST `/equipment` | ✅ | |
| `updateEquipment` | PATCH `/equipment/{id}` | ✅ | |
| `deleteEquipment` | DELETE `/equipment/{id}` | ✅ | |
| `presignUpload` | POST `/uploads/presign` | ⚙️ 间接 | 经 `services/uploads.ts` 的 `uploadBrewImage` |
| `createUpload` | POST `/uploads` | ⚙️ 间接 | 同上（mock 模式走这条） |
| `deleteUpload` | DELETE `/uploads` | ❌ | 已删除的图片不会清对象 |
| `statsSummary` | GET `/stats/summary` | ✅ | 首页 |

> **⚠️ 关键缺口**：`createBrew` / `updateBrew` / `deleteBrew` **零引用** —— 冲煮主链路走完（方式 → 参数 → 风味 → 详情）但**没有保存动作**，记录落在草稿里不入库。见第 12 章 P0-1。

### 4.3 Mock 层 `mock/db.ts`

- 内存数组 + fixtures：3 支豆、若干冲煮记录（由 `generatePlanCurve` 现场合成曲线）、烘焙批次、器具。
- `mockTransport` 按 URL 前缀 + method 分发，**列表接口按 query 真实过滤**（`/brews?method=...`）。
- Mock 的派生曲线与诊断直接调用 `domain/` 纯函数（`generatePlanCurve` / `generateRoastCurve`），保证与真实模式算法一致。

### 4.4 客户端状态 `store/`

**`useBrewDraft`** —— 冲煮草稿，跨「方式 → 参数 → 风味 → 详情」四页共享：

| 字段 | 说明 |
|---|---|
| `methodId` / `params` / `steps` | 当前方式、参数（`ratio` 每次 `setParam` 自动重算）、注水计划 |
| `axes` / `descriptors` / `defects` / `tempStage` | 风味六轴、描述词、缺陷、温度段 |
| `note` / `review` | 短风味备注 / 长评鉴内容 |
| `equipmentIds` / `images` | 关联器具 / 附图 |
| `beanId` / `depth` | 绑定豆子 / 记录深度档位 |

动作：`setMethod`（**切换方式会重置参数为该方式默认值并带出 `defaultSteps`**）、`setParam`、`setSteps`、`setAxis`、`toggleDescriptor`、`toggleDefect`、`setTempStage`、`setNote`、`setReview`、`toggleEquipment`、`addImage`、`removeImage`、`setBeanId`、`setDepth`、`reset`。
另有 `draftCurve(draft)` 便捷函数（内部调 `generatePlanCurve`）与 `STAGE_COLORS` 阶段色板。

**`useTheme`** —— 主题：

- `mode`：`dark` / `light` / `auto`（默认 dark），持久化到 `Taro.setStorageSync('ppcoffe.theme')`。
- `useResolvedTheme()` 返回 `{ theme, themeClass }`，`themeClass` 形如 `theme-dark`。
- `applyTheme` 落地方式：**H5** → `<html data-theme>`；**小程序** → 页面根节点 class + `setBackgroundColor` + `setTabBarStyle`（原生 TabBar 不吃 CSS 变量，必须单独同步配色）。
- `auto` 模式订阅系统主题：小程序 `Taro.onThemeChange`，H5 `matchMedia('(prefers-color-scheme: dark)')`。

---

## 5. 跨端适配层

### 5.1 `platform/chartContext.ts` —— Canvas 上下文

统一接口 `ChartContext`（`setStrokeStyle` / `beginPath` / `moveTo` / `lineTo` / `stroke` / `arc` / `fillText` / `fillRect` / `setLineDash` 等），两套实现：

| 端 | 实现 |
|---|---|
| 小程序 | `TaroChartContext` —— 包装 Taro/微信旧版 `CanvasContext`；`setFontSize` 直接写 `font` 属性（微信原生支持，避开 H5 端该方法的坑） |
| H5 | 原生 `CanvasRenderingContext2D` 直接取用 |

**背景**：Taro H5 的 `Canvas` 组件把 `canvas-id` 挂在包装元素 `<taro-canvas-core>` 上，内层 `<canvas>` 没有该属性，`Taro.createCanvasContext()` 在 H5 端按 `canvas[canvas-id]` 查询会找不到节点（**静默失效，画布全白**）。`process.env.TARO_ENV` 会被构建期常量替换，H5 分支在小程序包里被完全剔除。

### 5.2 `platform/image.ts` —— 选图

`pickImages(count)` / `readImageAsDataUri(path)` / `guessExtension(path)`，抹平两端选图 API 差异，返回 `PickedImage { path, size }`。`readImageAsDataUri` 供 mock 模式把图片转成 data URI 直传。

### 5.3 跨端踩坑备忘（写图表组件前必读）

| 坑 | 现象 | 处理 |
|---|---|---|
| `canvas-id` 挂错节点 | H5 端画布全白且无报错 | 见 §5.1 |
| `setFontSize` 依赖已设置字体族 | 抛 `Cannot read properties of undefined (reading 'split')` | 封装层统一处理字体 |
| Canvas 每次渲染重设 `canvas.width/height` | 父组件重渲染后画布被清空变白 | **每次渲染后都重绘**，且取不到上下文时按帧重试（≤30 次） |
| `useReady` 在子组件中不触发 | 图表组件不渲染 | 不用 `useReady`，改挂载后自行重试 |

### 5.4 H5 端样式：自定义元素与 sass 的两个坑 ★

Taro H5 会把 `<View>` / `<Text>` / `<Input>` 编译成**自定义元素**
`taro-view-core` / `taro-text-core` / `taro-input-core`，而不是小程序里的
`view` / `text` / `input` 标签。由此产生两个反复踩到的坑：

**坑 1 · 选择器匹配不到**
写 `view, text { ... }` 在 H5 端匹配不到任何元素（小程序端正常）。
跨端样式要同时写 `taro-view-core, taro-text-core, ...`。

**坑 2 · sass 会改写元素名选择器 ★**
scss 里写：

```scss
taro-input-core > input { /* ... */ }
```

编译后变成：

```css
taro-input-core > taro-input-core { /* ... */ }   /* ❌ 匹配不到 */
```

sass 把 `input` 当成了自定义元素前缀。**必须用类名选择器**：

```scss
taro-input-core > .weui-input { /* ... */ }
```

### 5.5 H5 表单错位与内容贴顶的根因 ★

**现象**：H5 端表单里标签与输入框上下错行、placeholder 跑到标签上一行；
页面内容贴到屏幕最上方，被 iOS 状态栏压住。

**根因 1 · Input 内外两层高度不一致**

Taro H5 的 Input 结构是：

```html
<taro-input-core class="form__input"><input class="weui-input"></taro-input-core>
```

外层由 Taro 基础样式控制（`height: 1.4rem; overflow: hidden`），
内层 `.weui-input` 又有自己的 `height: 1.47059em` 且默认顶部对齐。
两者不一致 → 内部控件没有填满外层 → 上下错位。

修法：让内层填满外层并继承字体（`src/app.scss`）：

```scss
taro-input-core > .weui-input,
taro-textarea-core > .weui-textarea {
  display: block;
  width: 100%;
  height: 100%;
  line-height: inherit;
  font-family: inherit;
  font-size: inherit;
  color: inherit;
  background: transparent;
  border: none;
  outline: none;
}
```

**根因 2 · 导航栏与页面标题重复 + 页面容器绝对定位**

Taro H5 的页面容器 `.taro_page` 是 `position: absolute; top: 0`，
而 Taro 自带的窄导航栏是 `position: sticky`。本项目每个页面都有自己的
大标题（`.page__title`），那条窄导航栏是多余的 —— 显示它会出现
「窄条标题 + 大标题」重复，且内容被顶到状态栏下。

修法（`src/app.scss` + `src/app.tsx` 的运行时补丁双保险）：

```scss
.taro-navigation-bar-hide,
.taro-navigation-bar-show {
  display: none !important;
}

.taro_page .page {
  padding-top: calc(env(safe-area-inset-top) + 12px);
}
```

**根因 3 · 页眉里的 eyebrow 与大标题挤在一行** ★

`.page__header` 里是并列的两个 `<Text>`（H5 端是 inline-block 的自定义元素），
不显式换行就会并排 —— 表现为「ROAST LOG」和「烘焙记录」贴在一起。

```scss
.page__header .eyebrow,
.page__header .page__title {
  display: block;
}
```

> 这条在**所有页面**都成立（14 个页面用的是同一套 `page__header` 结构），
> 只是首页因为 eyebrow 和 title 包在各自的 `<View>` 里而幸免。

> ⚠️ **补丁位置很关键**：Taro 在**构建期**把自己的基础样式注入到
> `index.html` 的 `<head>` 末尾（排在打包出的 `<link>` 之后）。
> 所以静态 CSS 里的同名规则未必压得住 —— 实测「运行时再注入一份」
> 反而会被构建期注入的压过。
> **结论：修复必须写在会被打包进 `<link>` 的样式里**（`src/app.scss`）；
> `src/app.tsx` 里的运行时注入只作兜底。

### 5.6 验证手段：无头浏览器截图

这类布局问题靠读代码看不出来，必须看渲染结果。项目里可用的验证方式：

```bash
# 构建 → 本地起服务 → 无头 Chrome 截图
TARO_APP_OUTPUT_ROOT=tmp/verify npx taro build --type h5
cd tmp/verify && python3 -m http.server 8899 &
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless --disable-gpu --no-sandbox --window-size=390,844 \
  --virtual-time-budget=9000 --screenshot=/tmp/out.png \
  "http://127.0.0.1:8899/#/pages/bean/edit/index"
```

> 用 `--virtual-time-budget` 让 JS 跑完再截图，否则会拍到空页。
> 测真实后端数据时把 `TARO_APP_API_BASE_URL` 指向可达的地址。
> 想脱离后端单独验证渲染，用 mock 模式（默认）：`TARO_APP_API_MODE=mock`。

### 5.7 曲线数据：读与写的形态不同 ★

冲煮与烘焙的曲线，后端都存成**独立的关联表**（`brew_curves` / `roast_curves`），
读取时内联成一个**对象**。前端类型必须区分「读」与「写」两种形态：

| 用途 | 类型 | 形态 |
|---|---|---|
| **读**（`GET /roasts` 的响应） | `RoastCurve` | `{ source, points: RoastCurvePoint[], events }` |
| **写**（`POST /roasts` 的请求体） | `RoastCurvePayload` | `RoastCurvePoint[]`（点数组） |

冲煮侧只有读形态（`BrewCurve { source, points, stages }`），
所以烘焙早期沿用了「curve 就是点数组」的直觉，写成了 `curve?: RoastCurvePoint[]`，
**结果图表收到一个对象当数组用，烘焙曲线区一片空白**。

> 后端 `RoastCreateSchema.curve` 是点数组，`RoastCurve.to_dict()` 是对象 ——
> 这不是后端的问题，是前端类型声明没跟上。
> 修复后 `RoastBatch.curve` 用 `RoastCurve`，提交用 `RoastBatchPayload`。

**判断口诀**：响应里的 `curve` 是对象，要取 `.points`；
请求体里的 `curve` 是数组，直接传。

---

## 6. 组件层

`src/components/chart/` 共 3 个组件，全部是 **Canvas 自绘，零图表依赖**。

### 6.1 `CurveChart` —— 冲煮曲线

```ts
interface CurveChartProps {
  points: CurvePoint[]
  stages?: CurveStageSpan[]      // 阶段色带
  height?: number                 // 默认 240
  showFlow?: boolean              // 叠加瞬时流速次轴
  overlays?: { label: string; points: CurvePoint[]; color?: string }[]  // 对比曲线
}
```

绘制顺序：阶段色带（8% 透明度）→ 网格与 Y 轴刻度（`{v}g`）→ X 轴时间刻度（`{t}s`）→ 对比曲线（先画，压在主曲线下，透明度 0.75）→ 流速次轴（**与主曲线同底**，量程只占绘图区**下半 50%** 高度，`v=0` 在底边、`v=max` 在中线）→ 主曲线（2px）→ 终点圆点。

### 6.2 `RoastCurveChart` —— 烘焙曲线（BT / ET / RoR 三通道）

```ts
interface RoastCurveChartProps {
  points: RoastCurvePoint[]    // { t, bt, et, ror }
  events: RoastEvent[]         // 事件标记（投豆 / 回温点 / 脱水结束 / 一爆 / 下豆）
  height?: number              // 默认 280
  overlays?: { label: string; points: RoastCurvePoint[]; color?: string }[]
}
```

三通道分工：**BT 豆温**为主曲线（信号色，粗）、**ET 环境温**为次曲线（琥珀色，细）、**RoR 升温率**走副轴（危险色，细）。另叠加脱水 / 梅纳 / 发展三段阶段色带与事件标记。

### 6.3 `FlavorRadar` —— 风味雷达（★ 差异化核心图形）

```ts
interface FlavorRadarProps {
  actual: FlavorAxes     // 本次实测
  baseline: FlavorAxes   // 该方式的目标基线
  size?: number          // 默认 280
}
```

同时画两条轮廓：**基线为虚线**、**实测为实心填充（14% 透明度）**，叠加差值即风味偏差。4 圈网格 + 6 条轴线 + 顶点色点 + 轴标签（`size/2 − 44` 为半径）。

### 6.4 图表配色 `styles/colors.ts`

Canvas 读不到 CSS 变量，因此**单独维护一份与 `themes.scss` 对应的调色板**（`chartPalette(theme)`），字段：`line` / `lineStrong` / `text` / `textDim` / `textMute` / `signal` / `amber` / `danger` / `ok` / `stage{}`（四个阶段色）/ `axis[]`（6 轴色）。

### 6.5 `Markdown` —— 冲煮备注渲染（★ 计划书第四节）

```tsx
<Markdown source={flavor.note} />
```

- 解析走 `domain/markdown.ts`（见 §3.10），组件把 `MdNode[]` 渲染成 **Taro View / Text 组件树**（不是 `dangerouslySetInnerHTML`），跨端一致
- 节点：段落 / 标题（h1–h3）/ 无序与有序列表 / 代码块 / 引用 / 分隔线；行内标记走 Text 嵌套
- 使用场景：`brew/flavor` 输入框**实时预览**、`brew/detail` 渲染 `flavor.note` 与 `review`
- 详情页对 `note` 做**旧字段回落**（`note` 为空时读历史 `notes`），避免旧记录显示空白

### 6.6 `Icon` —— 跨端线性图标（★ 计划书第六节）

```tsx
<Icon name="cup" size={28} />
```

提供 9 个图标：`cup` / `radar` / `bean` / `record` / `tool` / `flame` / `grinder` / `bag` / `image`。

**实现约束（踩坑记录）**：

- 不用 SVG（小程序端不支持内联 SVG），不用 png（无法跟随主题色）
- 用**真实子元素**画线条，**不用 `::before` / `::after`** —— 自定义元素（`taro-view-core`）上的伪元素在 H5 端不绘制
- 尺寸走 CSS 类 `.ico--xs/sm/md/lg`（scss 里用 rem 换算 rpx），**不能写行内 `rpx`** —— Taro H5 行内样式不做 rpx→rem 转换，会被丢弃导致元素塌成 0×0

---

## 7. 页面层规格

**17 个已实现页面**（`src/app.config.ts` 的 `pages` 数组，顺序即注册顺序）：

### 7.1 路由表

| # | 页面 | 路由 | 说明 |
|---|---|---|---|
| 1 | 首页总览 | `/pages/home/index` | TabBar「首页」 |
| 2 | 冲煮记录列表 | `/pages/brew/list/index` | TabBar「记录」 |
| 3 | 豆仓列表 | `/pages/bean/list/index` | TabBar「豆仓」 |
| 4 | 选豆 / 选炉 | `/pages/brew/bean/index` | ★ 生豆必须先选炉次 |
| 5 | 选择冲煮方式 | `/pages/brew/method/index` | |
| 6 | 冲煮参数录入 | `/pages/brew/params/index` | |
| 7 | 风味记录 | `/pages/brew/flavor/index` | 含 Markdown 备注 |
| 8 | 冲煮详情 | `/pages/brew/detail/index` | |
| 9 | 豆子详情 | `/pages/bean/detail/index` | 含库存 / 成本 / 养豆 |
| 10 | 新建/编辑豆子 | `/pages/bean/edit/index` | 含类型选择与封面 |
| 11 | 养豆事件 | `/pages/bean/rest/index` | ★ 生豆专属 |
| 12 | 烘焙批次列表 | `/pages/roast/list/index` | 豆子筛选 + 批次指标 |
| 13 | 添加烘焙批次 | `/pages/roast/edit/index` | |
| 14 | 器具列表 | `/pages/equipment/list/index` | |
| 15 | 新建/编辑器具 | `/pages/equipment/edit/index` | |
| 16 | 曲线分析 | `/pages/curve/index/index` | 冲煮/烘焙双 tab |
| 17 | 设置 | `/pages/settings/index` | 主题 + 版本 |

> 3 个 Tab：**首页 · 记录 · 豆仓**。曲线不独立成 Tab，归属到「豆仓 → 豆子详情 → 曲线」。

### 7.2 逐页规格

#### ① 首页 `/pages/home/index`

- **区块**：页眉（`BREW & ROAST LAB` + 标题 + 设置入口）→ 三张统计卡（本周冲煮次数 / 平均风味分 / 豆仓支数）→ 快速记录（取 `BREW_METHODS` 前 8 种，副标题为粉液比目标或研磨提示前 4 字）→ 工具入口（器具 / 豆仓 / **烘焙**，烘焙 → `roast/list`）→ 养豆状态（仅当有养豆提醒）→ 最近记录（前 5 条：豆名 / 方式 / 粉量·水量 / 时长 / 风味分 / 粉水比）。
- **api**：`statsSummary`、`listBeans`、`listBrews`。
- **交互**：设置 → `settings`；快捷格 → `brew/method?method=<id>`；「全部方式」→ `brew/method`；器具 → `equipment/list`；豆仓 → `switchTab`；记录行 → `brew/detail?id=`。
- **★ 图标（计划书第六节）**：工具入口与统计卡使用 `Icon` 组件（见 §6.6），9 个纯 CSS 线性图标，颜色取主题次要色，深浅主题自动跟随。
- **★ 圆角**：卡片圆角统一到 `--r-lg`（20rpx）；窄屏下工具入口卡片**换行**而不是挤压。
- **注意**：`summary.today` 与 `summary.activeSession` 接口已返回但**页面未渲染**（断点续做未接）。

#### ② 冲煮列表 `/pages/brew/list/index`

- **区块**：计数 → 方式筛选 chips（横向 ScrollView，「全部」+ 记录中出现过的方式）→ 记录行列表 → 空态。
- **api**：`listBrews`、`listBeans`。
- **交互**：chips 切换**本地过滤**（不重新请求）；行 → `brew/detail?id=`。
- **缺口**：规划 B1 的「按豆子 / 日期 / 风味分筛选与搜索」未实现。

#### ③ 选方式 `/pages/brew/method/index`

- **区块**：按 `category` 分 4 组（重力渗透 / 浸泡 / 压力 / 冷萃），每张方式卡片显示：名称 + 参数签名（`1:粉液比区间` · 温度范围 · 时长范围）→ 一句话 `summary` → **六轴迷你基线条**（DOM 条形，非 Canvas）→ 研磨提示。
- **api**：无（全本地常量表）。
- **交互**：query `method=<id>` 命中的卡片加高亮；点击 → `setMethod(id)` → `brew/params`。
- **联动**：切方式时 store 重置参数为该方式默认值并带出 `defaultSteps`。

#### ④ 选豆 / 选炉 `/pages/brew/bean/index` ★ 计划书新增

- **作用**：把「先选豆、再选炉」提到冲煮主链路的**第一步**。此前从豆子详情点「+冲煮」直接进 `brew/method`，新建记录不会绑定豆子。
- **区块**：选豆列表（名称 + 类型标签 + 烘焙商·国家）→ **若选中的是生豆**，展开「选择烘焙炉次」列表（批次号 · 烘焙度 · 投豆→出豆 · 日期，**只列已完成且属于该豆的炉次**）。
- **api**：`listBeans`、`listRoasts`。
- **交互**：选中成品豆 → 直接进 `brew/method`；选中生豆 → 必须再选一炉才放行；query `beanId=<id>` 命中时预选该豆。
- **★ 校验**：生豆未选炉次时不允许进入下一步 —— 后端 `POST /brews` 同样会拒（422，`field=roastBatchId`），前端先拦一道。

#### ⑤ 参数录入 `/pages/brew/params/index`

- **区块**：方式头（category / 名称 / summary）→ 粉液比实测框 + 建议区间 → 越界提示条 → 冲煮参数（遍历 `method.params` 排除 `ratio`，逐字段滑杆 + 区间 + hint + 越界文案）→ 器具（磨豆机 chips + 冲煮器具 chips）→ 研磨度（刻度输入 + 所选磨豆机的 `notes` 基准）→ 底部「下一步 · 记录风味」。
- **api**：`listEquipment`。
- **domain**：`METHOD_MAP`、`calcRatio`、`validateParams`。
- **校验**：`ratio = waterGrams / doseGrams`，`setParam` 内部自动重算；`validateParams` 偏离区间跨度 > 25% 记 `error`，否则 `warn`；研磨刻度无区间，仅文本提示。

#### ⑥ 风味记录 `/pages/brew/flavor/index`

- **区块**：深度档位 segmented（quick / standard / cupping）→ 雷达图（基线 vs 实测 + 图例）→ 六轴滑杆（每轴显示基线值，低于基线变色）→ 品饮温度段 chips → 风味描述 chips → 缺陷标记 chips → 风味备注（**Markdown 输入 + 实时预览**）→ 评鉴内容（长文本）→ 图片备注（选图上传 / 删除）→ **诊断区**（判定文案 + 吻合度 + 偏差描述 + 编号处方列表）→ 底部「**保存冲煮记录**」。
- **api**：`createBrew` / `updateBrew`（**保存按钮**）；图片经 `uploadBrewImage` → `services/uploads.ts`（mock 走 `api.createUpload`，real 走 `api.presignUpload` + 直传）。
- **domain**：`METHOD_MAP`、`FLAVOR_CATEGORIES`、`FLAVOR_DEFECTS`、`TEMP_STAGE_LABELS`、`descriptorsForCategories`、`diagnose`、`describeDeviation`、`parseMarkdown`。
- **联动**：**standard 档**词库随 `method.flavorCategories` 过滤；**cupping 档展示全部词库**；quick 档隐藏温度段与词库；cupping 档才显示缺陷标记；诊断随六轴实时重算。
- **注意**：`overall` 为六轴均值，页内计算，不写入 draft。
- **★ 保存链路**：这是此前**从未调用 `createBrew` 的主链路断点**，本轮补齐 —— 保存时带上 `beanId` 与 `roastBatchId`（生豆必填），成功后 `navigateBack` 到详情页。

#### ⑦ 冲煮详情 `/pages/brew/detail/index`

- **形态**：带 `id` 显示已保存记录；**不带 `id` 显示当前草稿**（`brew/flavor` 的按钮不带 id）。
- **区块**：头部 → 参数面板（粉量 / 注水量 / 粉水比 / 总时长 / 水温 / 研磨 / 器具名）→ 评鉴内容 → 图片备注 → 冲煮曲线（`CurveChart` + 阶段图例 + 时长/终重）→ 风味对照（`FlavorRadar` + 判定 + 吻合度 + 前 3 条处方）。
- **api**：`getBrew(id)`（`enabled: !!id`）、`listBeans`、`listEquipment`。
- **★ Markdown**：`flavor.note` 与 `review` 均用 `Markdown` 组件渲染；`note` 为空时**回落**读旧字段 `notes`。
- **★ 校验**：详情加载后校验 `roastBatchId` —— 生豆记录必须关联炉次，缺失则提示而不是静默显示。

#### ⑧ 豆仓列表 `/pages/bean/list/index`

- **区块**：计数 → 豆子卡片（**封面缩略图** + 名称 + **类型标签**（成品豆 / 生豆 / 待确认类型）+ 养豆天数 / 烘焙商·国家·产区 / 烘焙度·处理法·标签 / 烘焙日期 / 剩余克重 / 养豆状态色 / `N 冲煮 · N 烘焙`）→ 空态 → 「添加豆子」。
- **api**：`listBeans`、`listBrews`、`listRoasts`（全量拉取后本地过滤）。
- **★ 养豆状态**：改用**后端下发的 `restStage`**（`domain/rest.ts` 仅作本地兜底），不再前端自行算天数口径 —— 前后端两套口径并存的问题已消除。
- **★ 封面**：`imageUrl` 由后端按 `sourceFileKey` 实时生成（预签名 GET 有 7 天时效，列表不缓存旧链）。

#### ⑨ 豆子详情 `/pages/bean/detail/index`

- **区块**：头部（**封面大图**，点击放大预览）→ **类型标签**（成品豆 / 生豆 / 待确认类型）→ 档案面板（处理法·烘焙度 / 烘焙日期 + 天数 / 养豆状态 / 剩余克重 / 海拔 / 品种 / 备注）→ **库存与成本面板**（购入克重 / 已用克重 / 剩余克重 / 购入豆款 / **每克成本**）→ **养豆事件区块**（事件列表 + 「记录养豆事件」→ `bean/rest`）→ **曲线入口**（冲煮曲线 N 条 / 烘焙曲线 N 条 + 「查看全部」）→ 冲煮记录列表 → 烘焙批次列表（批次号 / 烘豆机 / 失重 / DTR / 时长，区块头有「查看全部」→ `roast/list` 与「+ 烘焙」）→ 底部「编辑豆子信息」→ **「删除这支豆子」**（危险色描边，与编辑按钮分区）。
- **api**：`listBeans`、`listBrews`、`listRoasts`（**未用** `beanBrews` / `beanRoasts`）、`deleteBean`、`listRestEvents`。
- **交互**：曲线 → `curve/index?beanId=`；`+烘焙` → `roast/edit?beanId=`；烘焙行 → `curve/index?beanId=&roastId=`；养豆事件 → `bean/rest?beanId=`；`+冲煮` → `brew/bean?beanId=`。
- **★ 每克成本**：来自后端 `costPerGram`（保留 4 位小数）。生豆投豆后**成本不变** —— 成本按购入克重摊，不是按剩余克重摊。
- **★ 库存待确认**：生豆尚未投豆时 `remainingGrams` 为 `undefined` 且 `stockPending === true`，页面显示「待投豆」而不是 0 克。
- **删除流程**：`showModal` 二次确认 → 内容按实际关联数量提示
  （「…及其 3 条冲煮记录、1 个烘焙批次都会被删除，且无法恢复。」）→
  `deleteBean` → 失效 `beans` / `brews` / `roasts` 缓存 → toast「已删除」→ `navigateBack`。
  后端会**级联删除**该豆下的冲煮与烘焙记录，所以确认文案必须说清影响范围。

#### ⑩ 新建/编辑豆子 `/pages/bean/edit/index`

- **区块**：**类型选择 chips**（成品豆 / 生豆）→ 基本信息（名称 / 烘焙商）→ 产地（国家 / 产区 / 庄园 / 海拔 / 品种）→ 处理法 chips + 烘焙度 chips → **购入信息**（购入克重 / **实付豆款**）→ **封面**（选图上传 / 缩略图 / 移除）→ 烘焙信息（日期 / 重量 / 备注）。
- **api**：`listBeans`（回填）、`createBean`、`updateBean`、`uploadBeanCover` / `deleteUpload`。
- **★ 按类型显隐**：选**生豆**时隐藏「豆子级烘焙度 / 烘焙日期」—— 生豆的烘焙度与日期属于**炉次**，不是豆子级属性。
- **★ 类型锁定**：豆子已有烘焙或冲煮记录时，后端拒绝改 `kind`（409）；编辑态下类型 chips 置灰。
- 成品豆的初始余量默认取购入量，之后按已保存冲煮的粉量扣减。编辑豆子时可以盘点余量。生豆在烘焙时扣除投豆量，冲煮计入对应炉次的熟豆用量。
- **交互**：保存 → toast「已保存」→ 600ms 后 `navigateBack`。

#### ⑪ 养豆事件 `/pages/bean/rest/index` ★ 计划书新增

- **作用**：记录生豆烘焙后到开袋使用之间的状态流转（封袋 / 开袋 / 分装 / 备注），是「养豆天数」的业务依据。
- **区块**：**养豆阶段横幅**（当前阶段 + 已养天数 + 下阶段提示）→ 事件列表（类型图标 + 事件类型 + 发生日期 + 备注）→ **新增事件表单**（事件类型 chips + 发生日期 + 备注）→ 底部「保存事件」。
- **api**：`listRestEvents`、`createRestEvent`、`updateRestEvent`、`deleteRestEvent`、`listRoasts`。
- **★ 炉次**：生豆必须选定**所属炉次**（`roastBatchId`），从该豆的已完成炉次里选；**成品豆不需要炉次**，页面不显示该字段。
- **★ 校验**：生豆漏选炉次 → 422（`生豆的养豆事件需指定烘焙炉次`），前端先拦一道。

#### ⑫ 烘焙批次列表 `/pages/roast/list/index`

- **区块**：页眉（`ROAST LOG` + 「烘焙记录」+ 共 N 个批次）→ 横向筛选条（全部 / 有烘焙记录的豆子）→ 批次列表（豆子名 / 批次号 · 烘豆机 / 失重% · DTR% · 时长 / 右侧评分或投豆→出豆量 + 日期）→ 底部「添加烘焙批次」。
- **api**：`listRoasts`、`listBeans`。
- **交互**：筛选条按豆子过滤；点批次 → `curve/index?beanId=&roastId=`（看该批次的 BT/ET/RoR 曲线）；「添加烘焙批次」→ `roast/edit`。
- **排序**：按 `roastDate` 倒序（最近的批次在前）。
- **缺口**：不能在此页编辑或删除批次（`roast/edit` 只支持新建）。

#### ⑬ 添加烘焙批次 `/pages/roast/edit/index`

- **区块**：所属豆子 chips（**只列生豆**）→ 批次信息（批次号默认 `YYYYMMDD-A` / 烘豆机 / 投豆量 / 出豆量 / **该炉烘焙度**）→ 事件打点（投豆温度 / 脱水结束 时间+温度 / 一爆 时间+温度 / 下豆温度 / 总时长）→ 底部「保存批次」。
- **api**：`listBeans`（只取 `kind === 'green'`）、`listEquipment`（取 `type === 'roaster'` 作烘豆机候选）、`createRoast`。
- **domain**：`computeRoastMetrics`（内部含失重率 / DTR / 阶段占比）、`generateRoastCurve`。
- **校验**：**未选豆 → toast「请选择豆子」并中断**；时间输入支持 `4:00` 或纯秒（`parseTime`）；脱水结束 / 一爆用 `/` 分隔时间与温度；温度输入为空或非法时回落 —— 投豆 200 / 脱水结束 155 / 一爆 200 / 下豆 215（表单预填值为 205 / 155 / 200 / 215）；`drop` 事件时间强制等于总时长；**回温点由曲线最低点自动推算，无独立输入项**。
- **★ 克数校验**：必须满足 `0 < 出豆量 ≤ 投豆量`，且该豆**累计投豆**不得超过购入克数 —— 违反返回 409（`生豆用量超出购入克数`）。后端对豆子加了行锁，避免并发投豆超用。
- **★ 烘焙度**：烘焙度是**炉次级**属性（`RoastBatch.roastLevel`），与豆子级的 `roastLevel` 相互独立；豆子级字段仅对成品豆有意义。
- **缺口**：无实时打点、无 `.alog` 导入 UI。

#### ⑭⑮ 器具列表 / 编辑 `/pages/equipment/list|edit/index`

- **列表**：按 `TYPE_ORDER`（grinder / dripper / brewer / espresso / scale / roaster / other）分组，行项显示名称、品牌·型号或类型名、备注。
- **编辑**：类型 chips（7 类）→ 名称 / 品牌 / 型号 / 备注（`type === 'grinder'` 时 label 改为「刻度基准」，placeholder 给粒径示例）→ 保存（编辑态额外有「删除器具」，`Taro.showModal` 二次确认）。
- **api**：`listEquipment`、`createEquipment`、`updateEquipment`、`deleteEquipment`。
- **校验**：**名称必填**。
- **设计意图**：磨豆机的刻度基准（如「#22 约 0.8mm」）是研磨度记录的前提 —— 刻度只在具体某台机器上有意义。

#### ⑯ 曲线分析 `/pages/curve/index/index`

> 合并了规划里的 E1（冲煮曲线分析）+ E2（烘焙曲线分析）+ D3（烘焙详情）+ D4（叠加对比）。

- **区块**：头部（豆名 + 烘焙商·国家）→ segmented（冲煮 / 烘焙）→ **冲煮 tab**（副标题 + 日期 chips + `CurveChart` h=260 + 阶段图例 + 曲线统计面板：总时长 / 最终重量 / 平均流速 / 峰值流速 / 采样点 + 「查看完整详情」）→ **烘焙 tab**（副标题 + 批次号 chips + `RoastCurveChart` h=280 + BT/ET/RoR 图例 + 指标面板：投豆→出豆 / 失重率 / 总时长 / DTR / 峰值豆温 / 峰值 RoR / 阶段占比 + 事件标记列表）。
- **api**：`listBrews`、`listBeans`、`listRoasts`。
- **domain**：`curveStats`、`roastCurveStats`、`ROAST_EVENT_LABELS`、`BREW_METHODS`。
- **联动**：overlay 自动取**同一支豆的上一杯 / 上一炉**（`#E9B44C`），无前序则不叠加；初始 tab 由 query `roastId` 决定。

#### ⑰ 设置 `/pages/settings/index`

- **区块**：外观（深色 / 浅色 / 跟随系统，各带说明文案）→ 版本（读取项目版本）。
- **交互**：切换 → `setMode` → 持久化 → `applyTheme`（H5 改 `<html data-theme>`；小程序改根节点 class + `setBackgroundColor` + `setTabBarStyle`）。
- **缺口**：规划 F4（API 配置）与 F5（导入导出）无 UI，API 模式只能靠环境变量。

### 7.3 页面跳转关系

| 源 | 目标 | 方式 | query |
|---|---|---|---|
| home | settings | navigateTo | — |
| home | brew/method | navigateTo | `method=<id>` / 无 |
| home | equipment/list | navigateTo | — |
| home | bean/list · brew/list | switchTab | — |
| home | brew/detail | navigateTo | `id=<brewId>` |
| brew/method | brew/params | navigateTo | —（方式经 store 传递） |
| brew/bean | brew/method | navigateTo | —（豆与炉经 store 传递） |
| brew/params | equipment/list | navigateTo | — |
| brew/params | brew/flavor | navigateTo | — |
| brew/flavor | brew/detail | navigateTo | —（**无 id，草稿态**） |
| brew/list | brew/detail | navigateTo | `id=<brewId>` |
| bean/list | bean/detail | navigateTo | `id=<beanId>` |
| bean/list | bean/edit | navigateTo | — |
| bean/detail | curve/index | navigateTo | `beanId=` 或 `beanId=&roastId=` |
| bean/detail | brew/bean | navigateTo | `beanId=<beanId>` ★ |
| bean/detail | brew/detail | navigateTo | `id=<brewId>` |
| bean/detail | roast/edit | navigateTo | `beanId=<beanId>` |
| bean/detail | bean/rest | navigateTo | `beanId=<beanId>` ★ |
| bean/detail | bean/edit | navigateTo | `id=<beanId>` |
| bean/rest | bean/detail | navigateBack | — |
| curve/index | brew/detail | navigateTo | `id=<brewId>` |
| equipment/list | equipment/edit | navigateTo | `id=` / — |
| bean/edit · equipment/edit · roast/edit | 上一页 | navigateBack（保存后 600ms） | — |

**主链路实际形态**：
```
home → brew/method → brew/params → brew/flavor → brew/detail（无保存动作）
```
规划中的「实时计时器」（B4）与「曲线录入」（B5）两段在代码中不存在。

---

## 8. 设计系统

### 8.1 令牌分层

| 文件 | 内容 |
|---|---|
| `styles/tokens.scss` | 布局与排版：间距 `--sp-1..6`（8/16/24/32/48/64 rpx）、圆角 `--r-sm/md/lg`（4/10/20 rpx）、字号 `--fs-display..xs`（56/40/32/28/24/20 rpx）、字体栈（`--font-sans` 系统栈 / `--font-mono` 等宽，用于曲线读数） |
| `styles/themes.scss` | 颜色令牌（两套主题各 25 个变量） |
| `styles/colors.ts` | Canvas 专用调色板，与 `themes.scss` 一一对应 |
| `styles/parts.scss` | 可复用样式片段 |

### 8.2 两套主题

| | 深色（默认） | 浅色 |
|---|---|---|
| 背景 | `#0d0f0e` 炭墨 | `#f2f4f2` 冷灰白 |
| 表面 | `#151817` / `#1c201e` / `#242927` | `#ffffff` / `#ecefee` / `#e3e7e4` |
| 文字 | `#e8ede8` / `#9ba59e` / `#69726c` | `#171a18` / `#55605a` / `#838d87` |
| 信号色 | `#7fd1c1` 仪表荧光青 | `#0e8a78` 压暗信号青 |
| 琥珀 | `#e9b44c` | `#a8710a` |
| 危险 / 成功 | `#e0604e` / `#8fcb6b` | `#c0392b` / `#3f7f31` |

阶段色（深色 / 浅色两套）：

| 阶段 | 深色 | 浅色 |
|---|---|---|
| 预浸 preinfusion | `#6c9bd1` | `#3b6fa8` |
| 闷蒸 bloom | `#7fd1c1` | `#0e8a78` |
| 萃取 extraction | `#5fa8a0` | `#2a7f73` |
| 滴滤 drawdown | `#e9b44c` | `#a8710a` |

**设计取向**：仪表盘 / 示波器语言 —— 深炭墨底 + 单一信号青，刻意避开「米色底 + 陶土橙 + 圆角卡片」这套 AI 生成感配色。主题切换只换 CSS 变量值，不重渲染任何业务组件。

---

## 9. 质量门禁

| 类别 | 检查项 | 当前状态 |
|---|---|---|
| 类型 | `npm run typecheck` | ✅ 通过（`tsc --noEmit`；⚠️ tsconfig **未开 `strict`**，仅 `strictNullChecks: true` 且 `noImplicitAny: false`） |
| 算法 | `npm run selftest` | ✅ 20 项断言通过 |
| Markdown | `scripts/test-markdown.ts` | ✅ 22 项断言通过（esbuild 打包后 node 直跑） |
| 后端 | `backend/.venv/bin/python -m pytest tests/ -q` | ✅ 86 项通过 |
| 算法覆盖 | `domain/curve/` `domain/diagnosis/` `domain/curve/roast.ts` | ⚠️ 覆盖率未统计（无 Vitest），实际由 selftest 的 20 项断言覆盖关键口径 |
| 端到端 | Playwright | ❌ 未引入 |
| 性能 | 列表首屏 / 曲线 60fps / `setData` < 64KB / 主包 < 1.5MB | ❌ 未度量 |
| 无障碍 | 对比度 ≥ 4.5:1 / 点击区 ≥ 44×44 / `prefers-reduced-motion` | ❌ 未系统实现 |

其他工程约定：

- **husky + lint-staged + commitlint** 已配置（`commitlint.config.mjs`）。
- **ESLint**：`eslint-config-taro` + `eslint-plugin-react-hooks`。
- **Stylelint**：`stylelint-config-standard`。
- **`node_modules` 软链接出同步盘**（同步盘会抹掉执行位，导致 `.bin` 全部 Permission denied）。
- **双端产物目录分离**：小程序 `dist/`，H5 `dist-h5/`（`TARO_APP_OUTPUT_ROOT`）。

---

## 10. 接入真实后端

**后端已就绪** —— `backend/` 目录（Flask，`create_app` 工厂）已实现契约中的全部端点（10 个蓝图：auth / metadata / beans / brews / roasts / recipes / equipment / stats / uploads / data）。

1. 启动后端（`backend/`，Flask + SQLite/PG 由 `config.py` 决定）。
2. 改 `.env.development` / `.env.production`：
   ```bash
   TARO_APP_API_MODE=real
   TARO_APP_API_BASE_URL=http://127.0.0.1:<port>/api/v1
   ```
3. 重启构建。`src/services/http.ts` 的 `realTransport` 接管，**页面代码无需改动**。

> ⚠️ **前端侧仍有一处未打通**，与后端是否就绪无关：
> - **无登录流程** —— `http.ts` 已有 token 存取（`ppcoffe.token`），但**没有任何流程写入 token**。
>   后端 `POST /auth/wechat` 已存在，补上前端 `wx.login` → 换 token → `setToken()` 即可。
>
> ✅ **冲煮记录落库已打通（2026-11-25）** —— `brew/flavor` 新增「保存冲煮记录」按钮，
> 调 `api.createBrew` / `updateBrew`，并带上 `beanId` 与 `roastBatchId`（生豆必填）。

---

## 11. 与规划文档的差异台账

### 11.1 页面差异（规划 30 页 → 实现 17 页）

> 规划 30 页 = A 组 2 页（A1–A2）+ B 组 9 页（B1–B9）+ C 组 4 页（C1–C4）+ D 组 6 页（D1–D6）
> + E 组 4 页（E1–E4）+ F 组 5 页（F1–F5）。逐页对照另见 `docs/00` §5.1。

| 规划 | 规划路由 | 现状 |
|---|---|---|
| A2 | `/pages/home/stats` | ❌ 缺失（首页只渲染 week 级两项统计） |
| B4 | `/pages/brew/timer` | ❌ **缺失，主链路断点** |
| B5 | `/pages/brew/curve` | ❌ 缺失（`generateKeypointCurve` / `cleanDeviceCurve` 已实现但无页面调用） |
| B8 | `/pages/brew/compare` | ❌ 缺失（对比能力只在曲线页以 overlay 形式内建） |
| B9 | `/pages/brew/recipe` | ❌ 缺失（`Recipe` 类型已定义，无任何使用） |
| C4 | `/pages/bean/compare` | ❌ 缺失 |
| D1 | `/pages/roast/list` | ✅ 已实现（豆子筛选 + 批次指标） |
| D2 | `/pages/roast/record` | ❌ 缺失（`roast/edit` 是事后手工打点） |
| D3 / D4 | `/pages/roast/detail` `/roast/compare` | ⚠️ 合并进 `curve/index` 的烘焙 tab |
| D5 | `/pages/roast/import` | ❌ 缺失（`parseArtisanAlog` 已实现但无页面调用） |
| D6 | `/pages/roast/inventory` | ❌ 缺失 |
| E1 / E2 | `/pages/curve/brew` `/curve/roast` | ⚠️ 合并为 `/pages/curve/index`（双 tab） |
| E3 | `/pages/curve/trend` | ❌ 缺失 |
| E4 | `/pages/curve/share` | ❌ 缺失 |
| F1 | `/pages/settings/equipment` | ⚠️ 路径不同，实现在 `/pages/equipment/list` |
| F2 | `/pages/settings/grind` | ❌ 缺失（仅参数页一个刻度输入框 + 磨豆机 notes 提示） |
| F3 | `/pages/settings/targets` | ❌ 缺失 |
| F4 | `/pages/settings/api` | ❌ 缺失（API 模式仅靠环境变量，无 UI） |
| F5 | `/pages/settings/data` | ❌ 缺失 |

### 11.2 技术选型差异

| `docs/01` 原推荐 | 实际 | 原因 |
|---|---|---|
| `@antv/f2` | 自研 Canvas 2D | 曲线需高度定制（阶段色带 + 事件标记 + 多线叠加）；避小程序包体积；后端未就绪时不想引入重依赖 |
| `openapi-typescript` | 手写 `domain/types.ts` | 后端 OpenAPI 尚未产出 |
| `Zod` | 手写 `validateParams` | 运行时校验需求有限 |
| `MSW` | 自研内存 DB | 需要真实的增删改查行为，MSW 反而绕 |
| `Dexie` / IndexedDB | 未接入 | 曲线数据量当前可控 |
| `Vitest` + `Playwright` | 自研 `selftest.ts` | 零依赖快速自检；E2E 未纳入 |

### 11.3 目录结构差异

`docs/01` §4.2 规划了 `components/form`、`components/layout`、`hooks/`、`utils/`、`domain/methods/`、`domain/flavor/`、`domain/roast/` —— **实际均不存在**。实际是：`components/` 有 `chart/`、`icon/`、`markdown/`；`domain/` 扁平化（`methods.ts` / `flavor.ts` 直接在 `domain/` 根）；烘焙算法合并进 `domain/curve/roast.ts`；**没有 `hooks/` 与 `utils/` 目录**。

---

## 12. 已知缺口与优先级

### P0 · 阻断主链路

| # | 缺口 | 影响 | 修复方向 |
|---|---|---|---|
| **P0-1** | ~~**冲煮记录无法落库**~~ —— `api.createBrew` / `updateBrew` 零引用，详情页无保存按钮 | ✅ **已修复（2026-11-25）**：`brew/flavor` 加「保存冲煮记录」，带 `beanId` + `roastBatchId` | — |
| **P0-2** | **主链路缺计时器与曲线录入**（B4 / B5） | 「怎么冲的」缺过程数据，只能靠 plan 理论曲线 | 至少补「关键点手输」模式，`generateKeypointCurve` / `cleanDeviceCurve` 已就绪 |
| **P0-3** | **real 模式无登录流程** | 切真实后端后鉴权请求不带 `Authorization` | 接入 `wx.login` → `POST /auth/wechat` → `setToken()`（`http.ts` 已有 token 存取；**后端 `POST /auth/wechat` 已就绪**） |

### P1 · 数据正确性

| # | 缺口 | 影响 |
|---|---|---|
| P1-1 | ~~**养豆状态双口径**~~ | ✅ **已修复**：豆仓列表与详情改用后端下发的 `restStage`，前端 `domain/rest.ts` 仅作本地兜底 |
| P1-2 | ~~**`bean/detail` 的「+冲煮」不带 `beanId`**~~ | ✅ **已修复**：新增 `brew/bean` 选豆页，豆子详情的「+冲煮」改为 `brew/bean?beanId=`，生豆强制选炉次 |
| P1-3 | **`bean/detail` 全量拉取后本地过滤**，未用 `beanBrews` / `beanRoasts` | 数据量增长后性能与一致性都受损 |
| P1-4 | 成品豆余量按已保存冲煮的粉量扣减 | 豆仓和豆子详情显示更新后的余量 |
| P1-5 | ~~**`deleteUpload` 未调用**~~ | ✅ **已修复**：豆子封面移除时调用 `deleteUpload` 清理对象存储中的文件 |
| P1-6 | **诊断的「检查烘焙曲线」处方不可达** —— 触发条件是缺陷 id ∈ {`burnt`,`smoky`}，但 `FLAVOR_DEFECTS`（缺陷 chips 的数据源）不含这两个 id | 焦糊 / 烟熏这类强信号无法触发烘焙排查建议；需把 `burnt` / `smoky` 补进 `FLAVOR_DEFECTS`（`woody` 同理） |
| P1-7 | **tsconfig 未开 `strict`**（`noImplicitAny: false`） | 隐式 any 不会被拦住，类型门禁强度低于文档预期 |
| P1-8 | **烘焙曲线曾完全不渲染** —— `RoastBatch.curve` 误声明成 `RoastCurvePoint[]`，而后端返回的是对象 `{ points, events }` | 图表拿到对象当数组用，烘焙曲线区一片空白；已修（拆出 `RoastCurve` / `RoastBatchPayload` 两种形态） |
| P1-9 | **旧豆子的 `kind` 为 `null`**（迁移不猜类型，保留待确认） | 旧记录在列表里显示「待确认类型」，且不能选炉次 / 记养豆事件；需用户逐条确认类型 |

### P2 · 能力补齐（按价值排序）

> 后端侧这些能力的端点**均已实现**，此表只缺前端入口。

| # | 缺口 | 已有基础 |
|---|---|---|
| P2-1 | 曲线页的 `keypoint` / `device` 模式 | `generateKeypointCurve`、`cleanDeviceCurve` 已实现 |
| P2-2 | `.alog` 导入 UI | `parseArtisanAlog` 已实现（含 warnings）；后端 `POST /roasts/import` 已就绪 |
| P2-3 | RoR 形态健康检查（crash / flick） | `checkRorShape` 已实现 |
| P2-4 | 冲煮对比页（B8） | 曲线页的 overlay 机制可复用；后端 `POST /brews/compare` 已就绪 |
| P2-5 | 统计卡页（A2）与趋势洞察（E3） | `statsSummary` 已返回部分数据；后端 `GET /stats/trends` 已就绪 |
| P2-6 | 导入导出（F5） | 后端 `GET /export` · `POST /import` 已就绪 |
| P2-7 | 配方管理（B9） | `Recipe` 类型已定义；后端 `/recipes` CRUD 已就绪 |
| P2-8 | API 配置页（F4） | `http.ts` 已支持环境变量切换；后端 `POST /auth/refresh` 已就绪 |

### P3 · 质量

- 引入 Vitest 覆盖 `domain/` 全部分支（当前 20 项断言只覆盖关键口径）。
- 引入 H5 端 Playwright E2E（至少覆盖「选方式 → 参数 → 风味 → 保存」）。
- 度量并门禁：主包体积、列表首屏、曲线渲染帧率、`setData` 体积。
- 补无障碍：对比度检查、点击区 ≥ 44×44、`prefers-reduced-motion` 降级。

---

## 13. 附录：常用命令与调试入口

```bash
npm run typecheck        # 类型门禁
npm run selftest         # 领域层 20 项断言
npm run dev:weapp        # 小程序 watch
npm run dev:h5           # H5 watch（http://localhost:10086）

# 微信开发者工具：打开项目根目录（产物在 dist/）
# H5 构建产物：dist-h5/（与小程序产物分离，避免互相覆盖）

# 前后端算法对拍（package.json 中暂无入口，需按 scripts/dump-parity.ts 头部说明手动执行）
#   → 导出前端 domain 基准到 backend/tests/fixtures/parity_expected.json
#   → 由 backend/tests/test_domain_parity.py 逐值比对
```

调试入口速查：

| 想看什么 | 去哪 |
|---|---|
| 方式元数据与参数区间 | `src/domain/methods.ts` |
| 风味轮词库 | `src/domain/flavor.ts` |
| 诊断规则与处方 | `src/domain/diagnosis/index.ts` |
| 曲线生成算法 | `src/domain/curve/generate.ts` |
| 烘焙指标算法 | `src/domain/curve/roast.ts` |
| 端点与包络 | `src/services/http.ts` + `src/services/index.ts` |
| Mock 数据与行为 | `src/mock/db.ts` |
| 主题与配色 | `src/styles/themes.scss` + `src/styles/colors.ts` |
| Canvas 跨端适配 | `src/platform/chartContext.ts` |


### 可编辑风味资料库

- 设置页与公共风味轮均可进入 `pages/settings/flavors/index`。编辑大类、子类、具体风味的名称和描述；每层可独立设置颜色，轮盘、卡片与标签共用同一颜色解析。完成编辑后点击底部「保存风味库」。
- `subcategories: []`、`descriptors: []` 表示该分支已经结束，当前分类可直接作为风味选择；不生成占位外环。至少保留一个大类。
- `useFlavorCatalog` 共享 `['flavor-wheel']` 查询。保存后轮盘、标签、AI 风味匹配和品鉴候选同步更新。修改保留稳定 ID，删除词库节点不会级联删除历史记录中保存的风味标签。
- `PATCH /flavor-wheel` 提交 `{ categories }`，与 GET 使用同一结构。原生 SQLite 保存词库快照，网页本地版在 IndexedDB 的独立 `flavorCategories` 对象仓库与快照中原子更新；备份包含自定义词库。Flask 写入 `flavor_categories` 表，并支持 JSON 备份恢复。兼容云服务模式的词库偏好仅保存在当前设备。


#### B 配色与豆卡混色

- `flavor-palette.json` 是 B 配色及名称匹配词典；前后端保持相同副本。`flavorColor.ts` 提供颜色推荐、父级继承、文字对比度和 OKLCH 混色，不依赖浏览器的 CSS 混色支持。
- `colorMode: fixed` 保存已确认的具体颜色，修改名称不重置；`colorMode: inherit` 跟随父级，不保存重复的子级颜色。新词按中英文名称匹配已知色，未匹配时在父级色系内给出稳定建议，用户可手动覆盖。
- 豆卡对每个已选风味等比例混色，按 ID 去重，选择顺序不影响结果；再按明暗主题生成可读的背景。没有风味的豆子保留原有默认配色。
- 原生本地库、网页 IndexedDB 和 Flask 词库升级旧默认颜色时保留分类结构及自定义颜色；固定颜色和继承关系随词库备份恢复。已选风味保存颜色快照，词库中存在时优先使用最新配置。
