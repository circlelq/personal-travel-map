// 数据访问层：页面只调用 fetchAllCities / fetchCityById
//
// 支持两套后端，由 config.js 的 BACKEND 决定：
//   wechat —— cloudbase js-sdk 匿名登录直读（SDK 是随页面部署的本地 IIFE）
//   alipay —— fetch POST 到支付宝云 cityApi 云函数的 HTTP 访问服务路由

import {
  BACKEND,
  ALIPAY_API_URL,
  CLOUDBASE_ENV,
  COLLECTION,
  PAGE_SIZE,
} from './config.js';
import { normalizeCity } from './city.js';

let appPromise = null;

// 匿名登录只需要做一次，多个页面模块共用同一个 promise
function getApp() {
  if (appPromise) return appPromise;

  appPromise = (async () => {
    const app = window.cloudbase.init({ env: CLOUDBASE_ENV });
    const auth = app.auth({ persistence: 'local' });

    const state = await auth.getLoginState();
    if (!state) {
      // 两个版本的 API 都兼容一下：老版是 anonymousAuthProvider().signIn()
      if (typeof auth.signInAnonymously === 'function') {
        await auth.signInAnonymously();
      } else {
        await auth.anonymousAuthProvider().signIn();
      }
    }

    return app;
  })();

  return appPromise;
}

async function collection() {
  const app = await getApp();
  return app.database().collection(COLLECTION);
}

// ---------------------------------------------------------------------------
// 支付宝云：HTTP 访问服务
// ---------------------------------------------------------------------------

async function callApi(action, params = {}) {
  if (!ALIPAY_API_URL) {
    throw new Error('还没配置 ALIPAY_API_URL');
  }

  const res = await fetch(ALIPAY_API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(Object.assign({ action }, params)),
  });

  if (!res.ok) {
    throw new Error('网关返回 ' + res.status);
  }

  return unwrap(await res.json());
}

// 网关可能把云函数的返回值包在 result / body / data 里，逐层拆开
function unwrap(value) {
  let body = value;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (err) { return {}; }
  }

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

// ---------------------------------------------------------------------------
// 对外 API
// ---------------------------------------------------------------------------

export async function fetchAllCities() {
  if (BACKEND === 'alipay') {
    const res = await callApi('list');
    return ((res && res.items) || []).map(normalizeCity).filter(Boolean);
  }

  const db = await collection();
  const all = [];

  // Web 端单次最多读 100 条，城市多了要翻页。固定按 _id 排序，
  // 否则底层返回顺序不稳定，翻页时会重复或漏记录
  for (let page = 0; page < 50; page++) {
    const res = await db
      .orderBy('_id', 'asc')
      .skip(page * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .get();

    const rows = (res && res.data) || [];
    rows.forEach(item => all.push(normalizeCity(item)));
    if (rows.length < PAGE_SIZE) break;
  }

  return all.filter(Boolean);
}

export async function fetchCityById(id) {
  if (BACKEND === 'alipay') {
    const res = await callApi('detail', { id });
    return normalizeCity((res && res.items && res.items[0]) || null);
  }

  const db = await collection();
  const res = await db.doc(id).get();
  // Web SDK 的 doc().get() 返回 { data: [文档] }（数组包一层），
  // 和小程序 SDK 直接返回对象不一样，这里统一拆开
  const raw = res && Array.isArray(res.data) ? res.data[0] : res && res.data;
  return normalizeCity(raw);
}

// 把 SDK 的报错翻成人话
export function describeError(err) {
  const message = String((err && err.message) || err || '');

  if (/ALIPAY_API_URL/.test(message)) {
    return '还没填支付宝云的访问服务地址：web/assets/config.js → ALIPAY_API_URL';
  }
  if (/CORS|cors|Failed to fetch|Network Error|network|网关返回/i.test(message)) {
    return '连不上支付宝云网关：检查访问服务是否开启、网页域名是否加进「云函数安全配置 → 安全来源」';
  }
  if (/anonymous|匿名/i.test(message)) {
    return '匿名登录没开：云开发控制台 → 登录授权 → 打开「匿名登录」';
  }
  if (/domain|域名|origin/i.test(message)) {
    return '当前域名不在白名单里：云开发控制台 → 安全配置 → Web 安全域名';
  }
  if (/permission|权限|PERMISSION_DENIED/i.test(message)) {
    return '集合不允许读：检查 city 集合的权限是不是「所有用户可读」';
  }

  return message || '未知错误';
}
