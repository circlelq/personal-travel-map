// 管理员身份由 cityApi 通过微信 code 换 openid 后判定。
// AppSecret 和管理员白名单只存在云函数环境变量中，前端不保存共享写入密钥。

import { alipayCall } from './backend';

const SESSION_KEY = 'cityAdminSession';
let adminSession = '';
let loginPromise = null;

// 每次进入首页都重新确认身份；非管理员不会得到写入凭证
export function checkAdmin() {
  if (!loginPromise) {
    loginPromise = loginAdmin().then(body => {
      loginPromise = null;
      return body;
    }, err => {
      loginPromise = null;
      throw err;
    });
  }
  return loginPromise;
}

async function loginAdmin() {
  const code = await wechatLogin();
  const body = await alipayCall('login', { code });
  if (!body.success) throw responseError(body, '管理员登录失败');

  console.info('当前微信 openid:', body.openid, '管理员:', !!body.isAdmin);
  if (body.isAdmin && body.session) {
    saveSession(body.session);
  } else {
    clearSession();
  }

  return {
    ...body,
    isAdmin: Boolean(body.isAdmin && body.session),
  };
}

// 保存时复用首页取得的凭证；过期则重新登录并重试一次
export async function updatePhotos(cityId, photos) {
  let session = adminSession || wx.getStorageSync(SESSION_KEY) || '';
  if (!session) {
    const body = await checkAdmin();
    if (!body.isAdmin) return forbidden();
    session = adminSession;
  }

  let body = await alipayCall('update', { cityId, photos, session });
  if (body.code !== 'AUTH_EXPIRED') return body;

  clearSession();
  const auth = await checkAdmin();
  if (!auth.isAdmin) return forbidden();
  body = await alipayCall('update', { cityId, photos, session: adminSession });
  return body;
}

function wechatLogin() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: res => {
        if (res.code) resolve(res.code);
        else reject(new Error(res.errMsg || '微信登录没有返回 code'));
      },
      fail: err => reject(new Error((err && err.errMsg) || '微信登录失败')),
    });
  });
}

function saveSession(session) {
  adminSession = session;
  wx.setStorageSync(SESSION_KEY, session);
}

function clearSession() {
  adminSession = '';
  wx.removeStorageSync(SESSION_KEY);
}

function forbidden() {
  return { success: false, code: 'FORBIDDEN', message: '当前微信账号不在管理员白名单中' };
}

function responseError(body, fallback) {
  const err = new Error((body && body.message) || fallback);
  err.code = (body && body.code) || '';
  return err;
}
