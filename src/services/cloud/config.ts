/** WorkBuddy 云项目的公开客户端配置由使用者在构建时提供。 */
export const CLOUD_CONFIG = {
  endpoint: process.env.TARO_APP_CLOUD_ENDPOINT ?? '',
  oauthRelayBaseUrl: process.env.TARO_APP_CLOUD_OAUTH_RELAY_BASE_URL ?? 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: process.env.TARO_APP_CLOUD_PUBLISHABLE_KEY ?? ''
}
