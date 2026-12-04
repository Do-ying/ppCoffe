/**
 * 云服务配置
 *
 * 这些值来自 `workbuddy_cloud_service` 激活时返回的 `publicConfig`，
 * 是唯一允许出现在前端代码里的云服务凭据：
 *   - endpoint        本应用的发布域（数据面基址），必须原样传入 SDK
 *   - oauthRelayBaseUrl  OAuth 中转地址，Web 端登录相关能力依赖它
 *   - publishableKey  标识「哪个应用」，本身不带权限，服务端按 Origin 精确校验
 *
 * ⚠️ 不要改成 location.origin 或环境变量推导 —— endpoint 必须是发布域，
 *    换域会让服务端的 Origin 校验不通过。重新发布后如域名变化，同步更新这里。
 */
export const CLOUD_CONFIG = {
  endpoint: 'https://ppcoffe.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_hD6dRXcK3IPNrGPcDxl1bJ_DLjjZWAAS1bUgm2ncEyZKAnSCXxp6gq2'
}
