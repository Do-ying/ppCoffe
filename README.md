# ppCoffe

ppCoffe 是一款个人咖啡记录 App。用它管理咖啡豆和器具，跟随方案冲煮，记录每杯的风味。自己烘豆时，也可以把生豆库存、烘焙炉次和后续冲煮接在同一份豆子档案里。

[下载 v1.0.0 移动端测试包](https://github.com/Do-ying/ppCoffe/releases/tag/v1.0.0) · [平台与数据保存说明](docs/08-版本与使用方式.md)

## 功能预览

### 豆仓与养豆

![ppCoffe 豆仓库存、豆子资料库和赏味期详情](docs/design/readme/beans.webp)

- **豆仓**支持生豆和成品豆、封面照片、堆叠与展开视图、剩余克数和每克采购成本。
- **豆子资料**可搜索产地、庄园和树种，支持关联选择与手动输入。也可配置 OpenAI 兼容图文模型，拍照识别豆卡，勾选确认后填入表单。
- **养豆**支持全局赏味期和单豆设置。展开卡片可查看实际日期、当前状态，并直接用这支豆子冲煮。

### 从冲煮计划到风味

![ppCoffe 选择冲煮方案、分段计时与绕圈注水示意、六轴风味评分](docs/design/readme/brew.webp)

- **冲煮**支持手冲、法压壶、虹吸壶、摩卡壶、意式浓缩、爱乐压、气压壶和冷萃。手冲按滤杯选方案，可复制或编辑自己的方案。
- **计时**按阶段显示动作、时间和目标水量，手冲提供注水路径示意。冲煮可关联器具，磨豆机可记录刻度基准。
- **评鉴**可补录日期、保存照片和 Markdown 备注，并以六轴评分和基线对比记录风味。保存记录后扣减对应的成品豆或炉次熟豆库存。

### 记录与曲线

![ppCoffe 快速记录、冲煮曲线和烘焙曲线](docs/design/readme/analysis.webp)

- **记录**支持设置常用冲煮方式、按方式筛选和查看历史。可从豆子档案回看每次冲煮和曲线。
- **烘焙**支持为同一批生豆登记多个炉次。各炉次保存独立烘焙度、投豆量、出豆量和事件，展示 BT、ET、RoR 曲线及 DTR、失重和阶段占比。

截图来自当前 App 界面，使用示例数据。

## 数据保存方式

**iPhone、Android 和网页本地版各有独立的数据空间。** 移动端把日常记录保存在设备内，使用豆仓、器具、冲煮和烘焙记录无需自建服务器。

| 使用方式 | 记录和照片存在哪里 |
| --- | --- |
| iPhone / Android | 记录写入 App 沙盒内的 SQLite，照片保存在同一沙盒的文件目录。 |
| Safari / 浏览器本地版 | 记录和照片保存在当前浏览器与站点的 IndexedDB。「设置 → 本机数据」可导出或恢复含照片的 JSON 备份。 |
| 自建服务端版 | 记录写入实例配置的数据库，照片存入服务端文件目录或配置的 S3 兼容存储。 |

各端的数据独立保存，换设备或更换网页域名、协议、端口时不会自动同步。清除网页数据前，请先导出本地备份。使用豆卡识别时，只有你选中的豆卡照片会发送至你配置的接口。[备份与不同版本的使用说明](docs/08-版本与使用方式.md)

## 项目结构

```text
src/
├── pages/          首页和豆仓、器具、冲煮、烘焙、曲线和设置
├── components/     图表、选择控件、养豆卡片等共享组件
├── domain/         冲煮方案、库存、风味诊断与曲线算法
├── services/       SQLite 适配、IndexedDB、远程 API 和豆卡识别
└── platform/       原生桥接、图片选择与跨端适配
ios/                iPhone Capacitor 工程和原生存储
android/            Android Capacitor 工程和原生存储
backend/            可选 Flask API、数据库模型、部署配置和测试
scripts/            构建和自检脚本
docs/               使用说明和设计资料
```

## 构建

先安装 Node.js 和 npm，再在仓库根目录执行 `npm ci`。

| 目标 | 命令 |
| --- | --- |
| 本地预览 | `TARO_APP_API_MODE=mock npm run dev:h5` |
| 网页本地版 | `npm run build:h5:browser`，将产物 `dist-h5-browser/` 托管在 `/pocket/` |
| iPhone / Android | `npm run build:ios:web`，再运行 `npx cap sync ios` 或 `npx cap sync android`，通过 Xcode 或 Android Studio 构建 |
| 微信小程序 | `npm run build:weapp`，用微信开发者工具加载 `dist/` |
| 自检 | `npm run typecheck` 与 `npm run selftest` |

[前端开发与原生构建](src/README.md) · [后端开发与自建部署](backend/README.md)

## 当前进度

- **1.0.0** 已具备豆仓、器具、分段冲煮、风味记录、烘焙批次与曲线分析、本地存储和网页备份。
- **待完善** 蓝牙秤实时采集、Artisan 文件导入界面、跨设备同步。
