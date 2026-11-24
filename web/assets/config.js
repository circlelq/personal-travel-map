// 云开发环境配置
//
// BACKEND 决定数据从哪来：
//   'wechat' —— 微信云开发，浏览器用 cloudbase js-sdk 匿名登录后直读 city 集合
//   'alipay' —— 支付宝小程序云，浏览器不能直连 NoSQL，统一 POST 到 cityApi 云函数
//
// 切到 alipay 时要填 ALIPAY_API_URL（支付宝云控制台 → 环境管理 → 访问服务 →
// HTTP 访问域名 + 路由路径，例 https://xxx.cloudbase.alipay.com/city-api），
// 并在「安全配置 → 云函数安全配置 → 安全来源」把网页所在域名加进去，否则跨域会被拦。

export const BACKEND = 'wechat';

export const ALIPAY_API_URL = '';

// ---- 微信云开发 ----
// env 填环境 ID（不是环境名称）。它不是密钥：
// 所有读写都受集合的安全规则约束，公开在前端代码里也没关系。
// 本地预览前记得做两件事（详见 README）：
//   1. 云开发控制台 → 登录授权 → 打开「匿名登录」
//   2. 安全配置 → Web 安全域名 → 加上 localhost:4173（本地）和你的线上域名
export const CLOUDBASE_ENV = 'cloud1-d3g2jsmt2f7b64682';

// 与小程序共用的集合名，一般不用改
export const COLLECTION = 'city';

// 每次分页取多少条。Web 端单次上限是 100，小程序端是 20
export const PAGE_SIZE = 100;
