# ppCoffe · 前端技术方案

> 目标：交互流畅、框架简约、可维护、前后端分离、后端语言不限（当前后端由其他方式实现，通过接口通讯）。

> **📌 本文状态：已落地并纠偏（2026-11-23）**
> 本文是**选型方案与工程架构**；实际落地与本文推荐有若干偏离，偏离项在第 4 章各表的「落地实况」列标注。
> **代码实况、页面规格、模块职责与缺口清单见 [`03-前端实现文档.md`](implementation.md)。**

---

## 1. 选型约束

从需求反推出的硬约束：

| # | 约束 | 来源 |
|---|---|---|
| C1 | 必须能出**微信小程序** | 用户明确提到「app/小程序」 |
| C2 | 曲线绘制是**高频重交互**（实时打点、多线叠加、长按读数） | 冲煮曲线 + 烘焙曲线双需求 |
| C3 | 小程序**主包 2MB** 限制 | 平台硬性 |
| C4 | 需要**离线可用**（冲煮时无网也要能记） | 使用场景 |
| C5 | 后端可能是 **Python**（项目在 PythonProject 目录下） | 项目路径 |
| C6 | 框架要**简约**，不要过度抽象 | 用户明确要求 |
| C7 | 可能同时要 **H5**（分享、网页访问、扫码验收） | 分发便利性 |

---

## 2. 候选方案对比

### 方案 A：Taro 4 + React 18 + TypeScript（跨端）

| 维度 | 评价 |
|---|---|
| 覆盖端 | 微信小程序 ✅ / H5 ✅ / 支付宝 / 抖音小程序 ✅ / RN（可选）✅ |
| 交互性能 | React 渲染在小程序有 `setData` 开销，需规避；但 Canvas 绘制不受影响 |
| 曲线能力 | `@antv/f2` 5.x 原生支持 React，Canvas/SVG 双渲染，**支持自定义 annotation**（阶段染色、事件 marker）✅ |
| 包体积 | 需按需引入 + 分包；Taro 4 运行时比原生大 |
| 生态/人才 | React + TS 人才最多，后端 Python 团队也最熟；OpenAPI codegen 支持最完善 ✅ |
| 痛点 | 小程序端 React 状态更新频繁会卡；需用 store 直接订阅而非 props 透传 |

### 方案 B：uni-app (Vue3) + TypeScript + uCharts

| 维度 | 评价 |
|---|---|
| 覆盖端 | 微信小程序 ✅ / H5 ✅ / App ✅（uni-app x 编译到原生，性能更好） |
| 交互性能 | Vue3 响应式在 uni-app 编译下表现稳定，小程序端优于 React ✅ |
| 曲线能力 | **uCharts 是国内跨端图表生态最成熟方案**，Canvas 渲染、体积小、自定义标记能力强 ✅✅ |
| 包体积 | 同体积控制良好 ✅，分包支持成熟 |
| 生态/人才 | Vue + TS 人才多；Pinia 状态管理成熟 ✅ |
| 痛点 | 图表定制上限略低于 F2/ECharts；App 端有历史包袱（需选 uni-app x） |

### 方案 C：微信小程序原生 + Skyline + TypeScript

| 维度 | 评价 |
|---|---|
| 覆盖端 | 仅微信小程序 ❌（H5 需另写一套） |
| 交互性能 | **天花板**，Skyline 原生渲染 + Canvas 2D ✅✅ |
| 曲线能力 | 全部自研（Canvas 2D 手绘曲线），工作量最大 |
| 包体积 | 最小 ✅✅ |
| 痛点 | 工程化弱、无组件生态、只服务微信、图表自研成本高 |

### 方案 D：纯 Web（React + Vite + PWA + Capacitor）

| 维度 | 评价 |
|---|---|
| 覆盖端 | Web/PWA ✅ / iOS·Android App（Capacitor）✅ / 微信小程序 ❌ |
| 交互性能 | 最好，浏览器原生 ✅✅ |
| 曲线能力 | ECharts / Recharts / D3 全部可用，定制最自由 ✅✅ |
| 痛点 | 微信生态（分享卡片、扫码、登录、订阅消息）全部拿不到，与「小程序」诉求冲突 |

---

## 3. 推荐

### 🥇 首选：**方案 A — Taro 4 + React 18 + TypeScript**

**理由**：
1. **一石多鸟**：小程序与 H5 一次开发。H5 用于「分享链接 + 手机扫码验收 + 搜索引擎收录」，小程序用于主战场
2. **曲线是本产品的心脏**，React + F2 的自定义标注能力最强（阶段染色、事件 marker、多线叠加、Brush 刷选）
3. **后端大概率是 Python**：OpenAPI → TS 类型自动生成链路最顺（`openapi-typescript`），契约不会漂移
4. **React + TS 招聘与协作成本最低**，也最匹配本次已安装的 frontend-design / frontend-dev 两个 skill 的产出形态
5. 跨端抽象只需一个 `platform` adapter 层，业务代码零平台分支

### 🥈 备选：**方案 B — uni-app + uCharts**

**如果**：团队以 Vue 为主、或明确要同时出 App（用 uni-app x）、或更看重小程序包体积与渲染稳定性。
**代价**：曲线深度定制时 uCharts 的能力边界比 F2 略窄；React 生态里的曲线交互库（如 visx、d3-shape）用不上。

### 🥉 兜底：**方案 C — 原生小程序**

**如果**：确定只做微信小程序且要求极致流畅，并且愿意自研 Canvas 曲线渲染层。
**代价**：H5 完全落空（分享/验收都要另想办法），图表自研约占 P2 阶段 40% 工时。

---

## 4. 推荐方案的工程架构

### 4.1 技术选型清单

> 「落地实况」列记录的是**代码里真实使用的东西**（2026-11-23 核对）。
> 偏离原因统一为三条现实约束：后端未就绪（拿不到 OpenAPI）、小程序主包 2MB 限制、曲线需高度定制。

| 层 | 方案推荐 | 落地实况 | 偏离说明 |
|---|---|---|---|
| 框架 | Taro 4.x | ✅ **Taro 4.3.3** | — |
| 语言 | TypeScript 5.x | ✅ **TS 5.4+ strict** | — |
| 构建 | Vite（Taro 内置） | ✅ **Vite 4** | — |
| UI | 自建轻量组件层 | ⚠️ **仅 `components/chart/` 3 个图表组件**；表单控件目前是页面内直接写 `<View>`，未抽 `components/form` | 页面私有样式暂不抽组件，避免过早抽象 |
| 状态（服务端） | TanStack Query | ⚠️ **已安装，仅详情页用于 `getBrew` 的 `enabled` 门控** | 其余列表页走 `useState` + `useEffect` |
| 状态（客户端） | Zustand | ✅ **Zustand 5**：`useBrewDraft`、`useTheme` | — |
| 请求 | `fetch` + 封装的 `httpClient` | ⚠️ **自研 `httpClient` + Transport 抽象**，底层用 `Taro.request` 而非 `fetch` | 需同时满足小程序与 H5 |
| 类型 | `openapi-typescript` 从后端 OpenAPI 生成 | ❌ **手写 `src/domain/types.ts`** | 后端 OpenAPI 尚未产出 |
| 图表 | `@antv/f2`（主）+ 自研 Canvas 补充层 | ⚠️ **完全自研 Canvas 2D（零依赖），未引入 F2** | F2 定制阶段色带/事件标记/多线叠加的收益不抵其体积与接入成本；曲线只是折线 + 圆角 + 文字，自绘可控 |
| 校验 | Zod | ❌ **手写 `validateParams`（区间校验）** | 仅需参数区间校验，不需要通用 schema |
| Mock | MSW 或「本地 JSON + 内存 DB」双模 | ⚠️ **自研内存 DB**（`src/mock/db.ts`），未用 MSW | 需要真实的增删改查与筛选行为，MSW 反而绕一层 |
| 本地存储 | 小程序：`Taro.setStorage`；大数据：IndexedDB | ⚠️ **仅 `Taro.setStorageSync`**（token、主题）；**IndexedDB 未接入** | 当前曲线数据量可控；大数据量场景需补 |
| 样式 | CSS Variables + CSS Modules（Tailwind 可选） | ✅ **CSS Variables + Sass**；**未用 CSS Modules，未用 Tailwind** | 页面样式以 `.scss` 与 `styles/parts.scss` 片段为主 |
| 测试 | Vitest + Playwright | ⚠️ **自研 `scripts/selftest.ts`**（esbuild + `node:assert`，20 项断言）；**未引入 Vitest / Playwright** | 零依赖快速自检；E2E 待补 |

**未引入的依赖清单**：`@antv/f2`、`zod`、`msw`、`openapi-typescript`、`dexie`、`vitest`、`@playwright/test`。

### 4.2 目录结构

> **已按实际代码纠正。** 原方案中的 `components/form`、`components/layout`、`hooks/`、`utils/`、`domain/methods/`、`domain/flavor/`、`domain/roast/` 均未建立 —— 实际 `components/` 只有 `chart/`，`domain/` 扁平化，没有 `hooks/` 与 `utils/` 目录。

```
ppCoffe/
├── src/
│   ├── app.config.ts            # 路由（14 页）+ 分包/TabBar 配置
│   ├── app.tsx
│   ├── pages/                   # 页面（按 00-产品与页面规划 的编号命名）
│   │   ├── home/                # A
│   │   ├── brew/                # B（list / method / params / flavor / detail）
│   │   ├── bean/                # C（list / detail / edit）
│   │   ├── roast/               # D（edit —— 事件打点）
│   │   ├── curve/               # E（index —— 冲煮/烘焙双 tab）
│   │   ├── equipment/           # 器具（list / edit）
│   │   └── settings/            # F
│   ├── components/
│   │   └── chart/               # ★ 仅图表：CurveChart / RoastCurveChart / FlavorRadar
│   ├── domain/                  # ★ 纯领域层，无 UI 无平台依赖
│   │   ├── types.ts             #   全部领域类型
│   │   ├── methods.ts           #   冲煮方式元数据 + 参数区间 + 风味基线
│   │   ├── flavor.ts            #   风味轮词库 + 六轴定义
│   │   ├── curve/
│   │   │   ├── interpolate.ts   #   单调三次样条（Fritsch-Carlson）
│   │   │   ├── generate.ts      #   plan / keypoint / device 三种曲线生成
│   │   │   └── roast.ts         #   RoR / DTR / 阶段占比 / .alog 解析
│   │   └── diagnosis/index.ts   #   ★ 风味偏差诊断规则引擎
│   ├── services/                # API 调用层（一个端点一个函数）
│   │   ├── http.ts              #   HttpClient + Transport 抽象
│   │   ├── index.ts             #   语义化 API（26 个端点）
│   │   └── uploads.ts           #   图片上传（mock 直传 / real 预签名）
│   ├── store/                   # Zustand slices
│   │   ├── useBrewDraft.ts      #   冲煮草稿
│   │   └── useTheme.ts          #   主题
│   ├── platform/                # ★ 跨端适配层
│   │   ├── chartContext.ts      #   Canvas 上下文（H5 原生 / 小程序 Taro）
│   │   └── image.ts             #   选图
│   ├── styles/                  # tokens.scss / themes.scss / colors.ts / parts.scss
│   ├── mock/
│   │   └── db.ts                #   Mock 数据与内存 DB + Mock Transport
│   └── assets/tabbar/           # TabBar 图标
├── docs/
│   ├── 00-产品与页面规划.md
│   ├── 01-前端技术方案.md        # 本文
│   ├── 02-接口契约.md
│   └── 03-前端实现文档.md        # ★ 代码实况与模块规格
├── scripts/
│   ├── selftest.ts              #   领域层自检（20 项断言）
│   └── gen-tabbar-icons.py
├── config/                      # Taro 配置
└── package.json
```

**分层铁律**：`domain/` 是纯函数层（可单测、无 import Taro），`services/` 只做 HTTP，`pages/` 只做编排。曲线算法、风味诊断、RoR 计算全部落在 `domain/`，这样后端用 Python 重写一遍时，前端逻辑可以逐条对照验收。
**当前执行情况**：该铁律已严格遵守 —— `domain/` 下无任何 Taro / React import，可被 `scripts/selftest.ts` 直接在 Node 中运行。

> **✅ 铁律已被验证可行**：后端已在 `backend/app/domain/` 完成同套算法的 Python 移植（1 368 行），
> 并通过 `backend/tests/test_domain_parity.py`（314 行）对拍前端导出的基准 fixture，
> 覆盖三种冲煮曲线、流速、烘焙指标、RoR 与形态异常、`.alog` 解析、风味诊断。
> **含义**：两侧算法口径一致已被机器验证过，而不是靠人肉核对。

### 4.3 关键设计

**① 曲线渲染：自研 Canvas 2D（落地实况，未引入 F2）**

> **原方案**：F2 为主 + Canvas 补充层。**实际落地为完全自研 Canvas**，F2 未引入。
> 原因：曲线所需能力（阶段色带、事件标记、多线叠加）高度定制，F2 的定制收益不抵其体积与接入成本；
> 且曲线本质是「折线 + 圆角 + 文字」，Canvas 2D 自绘完全够用，同时天然规避小程序包体积问题。

```tsx
// 实际组件签名（src/components/chart/CurveChart.tsx）
<CurveChart
  points={[{ t, w, flow, stage }]}                    // 曲线点
  stages={[{ from, to, label, stage }]}                // 阶段色带（闷蒸/萃取/滴滤）
  height={240}
  showFlow={true}                                     // 叠加瞬时流速次轴
  overlays={[{ label, points, color }]}                // 对比曲线
/>
```

- 阶段染色：8% 透明度色块，按 `CurveStageSpan` 区间填充。
- 对比曲线：`overlays` 先画（透明度 0.75），压在主曲线下方。
- **跨端上下文**：`platform/chartContext.ts` 统一封装 —— H5 端取原生 `CanvasRenderingContext2D`，小程序端用 Taro 旧版 `CanvasContext`，绘图代码零分支。
- **重绘时机**：每次渲染后都重绘（取不到上下文时按帧重试 ≤30 次）。原因：Taro H5 的 Canvas 每次渲染会重设 `canvas.width/height` 从而清空画布；且 `useReady` 在子组件中不触发，不能依赖。
- ⚠️ **未实现**：长按读数 tooltip、双指缩放、滑动切换 overlay —— 曲线目前是纯展示，无交互读数。

**② 实时计时器（❌ 未实现）**

> 原方案的 `useTimer` / `useKeepAwake` / `useBluetoothScale` 三个 hook **均未建立**（`hooks/` 目录不存在）。
> 当前曲线只能来自 `plan`（注水计划生成的理论曲线）；`keypoint` 与 `device` 两种来源的算法已实现
> （`generateKeypointCurve` / `cleanDeviceCurve`），但**没有页面调用**。

**③ 风味偏差诊断（✅ 已实现于 `domain/diagnosis/`）**

```ts
type Diagnosis = {
  matchScore: number            // 0-100，与方式风味基线的吻合度
  deviations: Deviation[]       // 哪一轴偏了、偏多少（仅保留 |Δ| ≥ 2）
  verdict: 'under_extracted' | 'over_extracted' | 'uneven' | 'flat' | 'ok'
  prescriptions: Prescription[] // 带优先级的处方（改什么）
}
```
纯函数，输入 `method + flavorProfile`，输出诊断。已接入风味页与详情页实时渲染；判定与处方规则见 `docs/03` §3.7。

**④ Mock 与真后端切换（✅ 已实现）**

```
httpClient → httpTransport
  ├── mockTransport   # src/mock/db.ts：内存 DB + 真实 CRUD/筛选行为
  └── realTransport   # src/services/http.ts：Taro.request → baseURL + Authorization
```
通过 `TARO_APP_API_MODE=mock|real` 环境变量或设置项切换。前端开发全程用 mock，后端就绪后只改环境变量。
**⚠️ 现状**：real 模式下 `Authorization` 头已有实现，但**尚无登录流程写入 token**，因此带鉴权的请求会缺失头部（见 `docs/03` §12 的 P0-3）。

**⑤ 包体积控制**

- 主包只放：首页、记录列表、豆仓列表、核心通用组件
- **分包**：`brew-curve`、`roast`、`settings` 各自分包（**尚未配置，当前 14 页全部在主包**）
- 图表库按需引入，字体文件不进包（走 CDN 或用系统字体栈）
- ✅ 实际收益：自研 Canvas 图表层**零依赖**，是当前包体积最小的关键决策

### 4.4 设计方向（frontend-design skill 介入点）

本项目视觉要避开「AI 味」和「咖啡 App 同质化」——现在市面上的咖啡 App 几乎都是米色背景 + 棕色 + 圆角卡片 + 一杯咖啡图。

**建议方向**：
- **仪器感**：把「曲线 + 数据 + 刻度」当成主体，视觉参考示波器/飞行仪表盘，而非生活方式 App
- **色板**：深炭黑底（`#141414` 系）+ 单一暖色强调（如烘焙橙 `#D97757` 属 frontend-design 点名的 AI 套路，需换），建议用 **青灰 + 琥珀** 双色，或 **纸张白 + 墨黑 + 单一荧光绿**（示波器语义）
- **字体**：数字与标签用等宽体（曲线读数需要等宽对齐），标题用有性格的 grotesque 或衬线；**不用 Inter**
- **结构**：信息密度高但有秩序；用发丝线与网格对齐，不用一排同款圆角卡片
- **动效**：只做一处记忆点（如曲线绘制的生长动画），其余克制

具体执行时用 `frontend-design` skill 的两段式工作法：先出 token 方案 + ASCII 线框 → 对照需求复审唯一性 → 再写代码。

**落地实况（✅ 已实现）**：

| 项 | 实际取值 |
|---|---|
| 仪器感 | ✅ 图表是主体：曲线 + 雷达 + 刻度 + 网格；页面区块用发丝线（`--line`）分隔 |
| 色板 | ✅ **深炭墨底 `#0d0f0e` + 仪表荧光青 `#7fd1c1` + 琥珀 `#e9b44c`**（**已弃用烘焙橙 `#D97757`**）；另提供浅色主题 `#f2f4f2` + `#0e8a78` |
| 主题 | ✅ **双主题 + 跟随系统**，全部落在 CSS 变量；Canvas 另维护一份对应调色板（`styles/colors.ts`） |
| 字体 | ✅ `--font-mono` 等宽栈用于数值读数，`--font-sans` 用系统栈（**未引 Inter，未引 webfont**） |
| 圆角 | ✅ 克制：`--r-sm/md/lg` = 4/10/20 rpx |
| 动效 | ❌ 尚未实现曲线生长动画 |

> **两处刻意决定**：
> 1. 浅色主题**不是深色的反相**，而是独立的「冷灰白纸感 + 压暗信号青」，保持同一套仪表语言。
> 2. Canvas 读不到 CSS 变量，因此 `styles/colors.ts` 必须与 `themes.scss` **手动保持同步** —— 改主题色时两处都要改。

### 4.5 质量门禁

**当前实际执行的门禁**（2026-11-23 核对，均已通过）：

| 类别 | 检查项 | 命令 | 状态 |
|---|---|---|---|
| 类型 | TypeScript strict 无错 | `npm run typecheck` | ✅ |
| 算法 | 领域层 20 项断言（方式元数据 / 曲线生成 / 诊断 / 烘焙指标） | `npm run selftest` | ✅ |
| 提交 | commitlint + lint-staged + husky | `git commit` | ✅ |

**目标门禁（尚未落地）**：

| 类别 | 检查项 | 状态 |
|---|---|---|
| 性能 | 列表首屏 < 1.5s；曲线渲染 60fps；`setData` 单次 < 64KB；主包 < 1.5MB | ❌ 未度量 |
| 交互 | 长按读数、双指缩放、滑动切换；离线全流程可用 | ❌ 长按读数等交互未实现 |
| 无障碍 | 对比度 ≥ 4.5:1；点击区域 ≥ 44×44；`prefers-reduced-motion` 降级 | ❌ 未系统实现 |
| 一致性 | 六轴滑块与风味轮用同一套 Design Token | ✅ 令牌已统一 |
| 算法覆盖率 | `domain/curve`、`domain/diagnosis`、`domain/roast` 覆盖率 ≥ 80% | ⚠️ 未统计覆盖率（无 Vitest），实际由 20 项断言覆盖关键口径 |

> 覆盖率口径变更说明：原方案用 Vitest + 覆盖率统计；实际改为**手写断言脚本**（esbuild 打包 + `node:assert`，零依赖）。断言直接跑在真实 `domain/` 代码上，覆盖的是算法口径而非行覆盖率。

---

## 5. 决策点

需要拍板的三件事（会影响 P0 脚手架）：

1. **技术栈**：A（Taro+React） / B（uni-app+Vue） / C（原生小程序） / D（纯 Web）
2. **首发端**：小程序优先？还是小程序 + H5 同时？
3. **曲线数据首发形态**：先做「参数生成 + 关键点手输」，还是首发就上蓝牙秤实时采集？

推荐：**A + 小程序&H5 双端 + 先做 plan 生成与关键点手输（蓝牙作为 P3 增强）**

---

## 6. 决策落地状态（2026-11-23）

| # | 决策点 | 结论 | 落地情况 |
|---|---|---|---|
| 1 | 技术栈 | **A（Taro 4 + React 18 + TS）** | ✅ 已落地。但图表层未用 F2，改为自研 Canvas；测试未用 Vitest/Playwright，改为手写断言脚本 |
| 2 | 首发端 | **小程序 + H5 双端** | ✅ 已落地，双产物目录 `dist/` 与 `dist-h5/` 分离 |
| 3 | 曲线数据首发形态 | **先做 plan 生成** | ⚠️ **只落地了 `plan`**。`keypoint` 与 `device` 的算法已实现（`generateKeypointCurve` / `cleanDeviceCurve`）但无页面入口；蓝牙秤未接入 |

**尚未拍板的新增决策点**：

| # | 问题 | 说明 |
|---|---|---|
| 4 | 分包策略 | 14 个页面当前全在主包，是否在 P3 前启用分包（`brew-curve` / `roast` / `settings`） |
| 5 | 曲线数据落库位置 | 曲线点数可达数百/条，是否引入 IndexedDB（当前仅 `plan` 理论曲线，随记录一起存 JSON） |
| 6 | 诊断口径归属 | 前端本地算（现状，离线可用、即时反馈）还是以服务端为准（契约中 `GET /brews/{id}/diagnosis` 已定义但页面未用） |

> 当前最紧要的不是这三个新决策点，而是 **`docs/03` §12 的 P0-1：冲煮记录无法落库** —— 主链路走完但没有保存动作。
