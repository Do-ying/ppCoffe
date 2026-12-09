# 前端开发

前端使用 Taro、React、TypeScript、Vite、Sass、Zustand 和 TanStack Query。页面使用同一套领域逻辑，配套 Capacitor 原生壳和多种数据传输方式。

## 开发和检查

从仓库根目录运行这些命令。

```bash
npm ci
TARO_APP_API_MODE=mock npm run dev:h5
npm run typecheck
npm run selftest
```

| 模式 | 数据来源 | 使用场景 |
| --- | --- | --- |
| `mock` | 内置示例和内存记录 | 离线开发、功能预览，刷新后重新载入示例 |
| `browser` | IndexedDB | 本地网页版，使用 `npm run build:h5:browser` |
| `local` | 原生 SQLite 和沙盒文件 | iPhone / Android，使用 `npm run build:ios:web` |
| `real` | 自建的 Flask API | 联调或自建服务端版 |
| `cloud` | 已配置的 WorkBuddy 云实例 | 已有云项目的开发环境 |

真实后端启动后，可执行 `TARO_APP_API_MODE=real TARO_APP_API_BASE_URL=http://127.0.0.1:8000/api/v1 npm run dev:h5` 联调。查看[后端开发](../backend/README.md)和[接口契约](../docs/02-接口契约.md)。

使用 `cloud` 模式时，在构建环境中提供自己的 `TARO_APP_CLOUD_ENDPOINT` 和 `TARO_APP_CLOUD_PUBLISHABLE_KEY`。如云项目使用自定义 OAuth 中转地址，也可以设置 `TARO_APP_CLOUD_OAUTH_RELAY_BASE_URL`。

## 构建原生工程

从仓库根目录执行 `npm run build:ios:web`。脚本生成两端共用的 Capacitor 网页资源。

- **iPhone** 安装 Xcode 和 CocoaPods，执行 `npx cap sync ios`，用 Xcode 打开 `ios/App/App.xcworkspace`。项目要求 iOS 15 或更新版本。GitHub Release 的测试 IPA 可由 Sideloadly 签名安装。
- **Android** 安装 JDK 和 Android SDK，执行 `npx cap sync android`，用 Android Studio 打开 `android/`。命令行测试包可用 `cd android && ./gradlew assembleDebug` 构建。Windows 使用 `gradlew.bat`。

## 设计与实现

- [前端技术方案](docs/architecture.md)
- [前端实现文档](docs/implementation.md)
- [平台与数据保存](../docs/08-版本与使用方式.md)
