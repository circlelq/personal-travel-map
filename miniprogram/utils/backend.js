// 后端切换开关
//
// 目前支持两套：
//   'wechat' —— 微信云开发，小程序端直读 city 集合，写走 updateCityPhotos 云函数
//   'alipay' —— 支付宝小程序云，小程序端不能直连 NoSQL，读写统一 POST 到
//               cityApi 云函数的 HTTP 访问服务路由
//
// 切到 alipay 前必须把下面三个值补齐，否则请求会失败：
//   1. ALIPAY_API_URL：控制台 → 环境管理 → 访问服务 → HTTP 访问域名 + 路由路径
//   2. EDIT_TOKEN：和 cityApi 云函数的 EDIT_TOKEN 环境变量一致（写操作用）
//   3. 微信公众平台 → 开发 → 开发设置 → 服务器域名，把上面那个域名加进
//      request 合法域名（域名需已备案，开发者工具里可先勾「不校验合法域名」）
//
// 注意：这个开关只管小程序端。网页版 web/assets/config.js 有独立开关，
// 目前仍指微信云开发，所以小程序编辑的内容不会同步到网页版。

export const BACKEND = 'alipay';

export const ALIPAY_API_URL = 'https://env-00jy72osv4i5.dev-hz.cloudbasefunction.cn/city-api';
export const EDIT_TOKEN = 'dfaefqewfsa';

export function isAlipay() {
  return BACKEND === 'alipay';
}

// 统一的云函数调用。支付宝云的 HTTP 访问服务只收 POST，
// 网关可能把云函数的返回值包在 result / body / data 里，逐层拆开
export function alipayCall(action, params = {}) {
  if (!ALIPAY_API_URL) {
    return Promise.reject(new Error('还没配置 ALIPAY_API_URL'));
  }

  const payload = Object.assign({ action }, params);
  if (payload.token === undefined) payload.token = EDIT_TOKEN;

  return new Promise((resolve, reject) => {
    wx.request({
      url: ALIPAY_API_URL,
      method: 'POST',
      header: { 'content-type': 'application/json' },
      data: payload,
      timeout: 15000,
      success: res => {
        if (res.statusCode >= 400) {
          reject(new Error('网关返回 ' + res.statusCode));
          return;
        }
        resolve(unwrap(res.data));
      },
      fail: err => {
        reject(new Error((err && err.errMsg) || '请求失败'));
      },
    });
  });
}

function unwrap(value) {
  let body = value;

  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (err) { return {}; }
  }

  // 最多剥三层，避免网关套娃把业务字段藏起来
  for (let i = 0; i < 3; i++) {
    if (!body || typeof body !== 'object') break;
    if ('success' in body) break;
    if (body.result && typeof body.result === 'object') { body = body.result; continue; }
    if (body.data && typeof body.data === 'object') { body = body.data; continue; }
    if (body.body && typeof body.body === 'object') { body = body.body; continue; }
    break;
  }

  return body && typeof body === 'object' ? body : {};
}
