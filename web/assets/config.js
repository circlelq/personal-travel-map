// 网页版配置
//
// 本版是纯静态的：所有城市数据来自随站点一起部署的 web/cities.json 快照，
// 快照由 scripts/export-cities.mjs 从支付宝云 cityApi 导出。
// 不再有环境 ID、匿名登录、Web 安全域名、CORS 这些后端概念——
// 腾讯云开发环境停掉后，网页照常能打开。
//
// 图片仍在腾讯云 COS 桶 city-1257850266，那是独立产品，不受云开发环境影响。

// 相对本模块（assets/）定位，部署到子目录也不会指错
export const CITIES_URL = new URL('../cities.json', import.meta.url).href;
