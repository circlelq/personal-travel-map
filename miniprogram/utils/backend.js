// 后端配置：小程序端统一走支付宝小程序云
//
// 读写都 POST 到 cityApi 云函数的 HTTP 访问服务路由
// （源码见 alipay-cloud/functions/cityApi/）。支付宝云的 NoSQL 不支持端上直连，
// 所以分页、搜索正则、参数校验全在云函数里。
//
// 微信云开发那套已彻底移除：不需要 wx.cloud.init、不需要云函数目录、
// 不需要环境 ID，`wx.cloud` 在小程序代码里不再出现。
//
// 换环境时确认三件事：
//   1. ALIPAY_API_URL：控制台 → 环境管理 → 访问服务 → 默认域名 + 路由路径
//   2. EDIT_TOKEN：与 cityApi 云函数的 EDIT_TOKEN 环境变量一致
//   3. 微信公众平台 → 开发 → 开发设置 → 服务器域名 → request 合法域名
//      加网关域名（只填域名，不带路径/端口）

export const ALIPAY_API_URL = 'https://env-00jy72osv4i5.dev-hz.cloudbasefunction.cn/city-api';
export const EDIT_TOKEN = 'dfaefqewfsa';

// 统一的云函数调用。HTTP 访问服务只收 POST；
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
