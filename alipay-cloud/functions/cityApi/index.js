// 支付宝小程序云 · 云函数 cityApi
//
// 微信小程序 / H5 不能直连支付宝云的 NoSQL，所有读写都得过云函数，
// 所以把原先散在 utils/db.js 的查询和 updateCityPhotos 的校验合并到这里。
// 一个函数按 action 分发，省掉一堆函数和路由。
//
// 部署：支付宝云控制台 → 云函数 → 新建 cityApi → 上传本目录；
//       再到「环境管理 → 访问服务」开启 HTTP 访问并给 /city-api 配一条路由。
//
// 事件入参兼容三种形态：HTTP 网关把 body 包成字符串 / 对象，
// 控制台直接测试时 event 就是业务对象本身。

const cloud = require('@alipay/faas-server-sdk');
const crypto = require('crypto');
const https = require('https');

const db = cloud.database();
const _ = db.command;
const CITY = 'city';

// 云函数端单次上限比小程序端宽，但依旧分页保护
const PAGE_SIZE = 100;
const MAX_PAGES = 50;

const WECHAT_APPID = process.env.WECHAT_APPID || '';
const WECHAT_APPSECRET = process.env.WECHAT_APPSECRET || '';
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const ADMIN_OPENIDS = new Set((process.env.ADMIN_OPENIDS || '')
  .split(',')
  .map(item => item.trim())
  .filter(Boolean));
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const MAX_PHOTOS = 200;
const MAX_FILE_LEN = 120;
const MAX_TITLE_LEN = 30;
const MAX_SPOT_LEN = 20;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

exports.main = async (event = {}, context = {}) => {
  const req = parseEvent(event);

  try {
    switch (String(req.action || '')) {
      case 'list':
        return ok({ items: await listAll() });

      case 'detail':
        return ok({ items: await byId(req.id) });

      case 'byName':
        return ok({ items: await byName(req.name) });

      case 'search':
        return ok({ items: await search(req.keyword) });

      case 'login':
        return await login(req);

      case 'update':
        return await update(req);

      default:
        return fail('BAD_REQUEST', '未知 action');
    }
  } catch (err) {
    console.error('cityApi 失败', err);
    return fail('DB_ERROR', String((err && err.message) || err).slice(0, 200));
  }
};

// ---------------------------------------------------------------------------
// 读
// ---------------------------------------------------------------------------

async function listAll() {
  const all = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = rowsOf(await db.collection(CITY)
      .orderBy('_id', 'asc')
      .skip(page * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .get());
    all.push.apply(all, rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

async function byId(id) {
  if (!id) return [];
  const core = idCore(id);

  // 1) 常规路径：doc().get()。命中还要核一次核心 id，防止网关把别的记录塞回来
  try {
    const hit = rowsOf(await db.collection(CITY).doc(String(id)).get())
      .filter(row => idCore(row && row._id) === core);
    if (hit.length) return hit.slice(0, 1);
  } catch (err) {
    // _id 被平台转成 ObjectId 时 doc() 查不到，继续往下走
  }

  // 2) 按字段查，同样按核心 id 比对，避免「查 A 却拿 B 当命中」把写入落到错的记录
  try {
    const hit = rowsOf(await db.collection(CITY).where({ _id: String(id) }).limit(1).get())
      .filter(row => idCore(row && row._id) === core);
    if (hit.length) return hit.slice(0, 1);
  } catch (err) {
    // 换最后一种
  }

  // 3) 兜底：记录数只有个位数，全表按核心 id 找一次，彻底绕开 _id 的类型差异。
  //    支付宝云导入会把 24 位十六进制 _id 转成 ObjectId，SDK 读回来是
  //    "map[$oid:xxx]" 这种字符串，前两种按字面值查都可能落空
  try {
    const hit = (await listAll()).filter(row => idCore(row && row._id) === core);
    return hit.slice(0, 1);
  } catch (err) {
    console.error('byId 失败', err);
    return [];
  }
}

async function byName(name) {
  if (!name) return [];
  return rowsOf(await db.collection(CITY).where({ name: String(name) }).limit(1).get());
}

// 关键词规则与 miniprogram/utils/city.js 的 buildCityQueries 保持一致：
// 纯拉丁字母按拼音/别名前缀，中文按「拆字模糊顺序匹配」
async function search(keyword) {
  const kw = String(keyword || '').trim();
  if (!kw) return [];

  const candidates = [];

  if (/^[a-zA-Z]+$/.test(kw)) {
    const prefix = db.RegExp({ regexp: '^' + kw, options: 'i' });
    candidates.push(_.or([{ pinyin: prefix }, { alias: prefix }]));
    candidates.push({ pinyin: db.RegExp({ regexp: '^' + kw, options: 'i' }) });
  } else {
    const pattern = '(.*)(' + kw.split('').join(')(.*)(') + ')(.*)';
    candidates.push({ name: db.RegExp({ regexp: pattern, options: 'i' }) });
    candidates.push({ name: db.RegExp({ regexp: pattern, options: '' }) });
  }

  for (const where of candidates) {
    try {
      const rows = rowsOf(await db.collection(CITY).where(where).limit(PAGE_SIZE).get());
      if (rows.length) return rows;
    } catch (err) {
      // 某种正则写法不被接受就换下一组
      console.error('搜索条件不可用，尝试下一种', err);
    }
  }

  return [];
}

// ---------------------------------------------------------------------------
// 登录与写
// ---------------------------------------------------------------------------

async function login(req) {
  if (!loginConfigured()) {
    return fail('AUTH_CONFIG', '云函数未完整配置微信登录');
  }
  if (!req.code || typeof req.code !== 'string' || req.code.length > 128) {
    return fail('BAD_REQUEST', '微信登录 code 不合法');
  }

  let openid;
  try {
    openid = await exchangeWechatCode(req.code);
  } catch (err) {
    console.error('微信 code 换 openid 失败', err);
    return fail('AUTH_ERROR', '微信登录失败，请稍后重试');
  }

  const isAdmin = ADMIN_OPENIDS.has(openid);
  return ok({
    isAdmin,
    openid,
    session: isAdmin ? createSession(openid) : '',
  });
}

function loginConfigured() {
  return Boolean(WECHAT_APPID && WECHAT_APPSECRET && SESSION_SECRET.length >= 32);
}

function authConfigured() {
  return loginConfigured() && ADMIN_OPENIDS.size > 0;
}

function exchangeWechatCode(code) {
  const query = new URLSearchParams({
    appid: WECHAT_APPID,
    secret: WECHAT_APPSECRET,
    js_code: code,
    grant_type: 'authorization_code',
  });

  return new Promise((resolve, reject) => {
    const request = https.get('https://api.weixin.qq.com/sns/jscode2session?' + query, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        body += chunk;
        if (body.length > 8192) request.destroy(new Error('微信登录响应过大'));
      });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error('微信登录接口返回 HTTP ' + res.statusCode));
          return;
        }
        try {
          const data = JSON.parse(body);
          if (!data.openid || data.errcode) {
            reject(new Error('微信登录接口拒绝 code：' + (data.errmsg || data.errcode || '未知错误')));
            return;
          }
          resolve(String(data.openid));
        } catch (err) {
          reject(new Error('微信登录接口返回了无效 JSON'));
        }
      });
    });
    request.setTimeout(10000, () => request.destroy(new Error('微信登录接口超时')));
    request.on('error', reject);
  });
}

function createSession(openid) {
  const payload = Buffer.from(JSON.stringify({
    openid,
    expiresAt: Date.now() + SESSION_TTL_MS,
  })).toString('base64url');
  return payload + '.' + signSession(payload);
}

function verifySession(session) {
  if (typeof session !== 'string' || session.length > 2048) return null;
  const parts = session.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const actual = Buffer.from(parts[1]);
  const expected = Buffer.from(signSession(parts[0]));
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!data || typeof data.openid !== 'string' || typeof data.expiresAt !== 'number') return null;
    if (data.expiresAt <= Date.now() || !ADMIN_OPENIDS.has(data.openid)) return null;
    return data;
  } catch (err) {
    return null;
  }
}

function signSession(payload) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}

async function update(req) {
  if (!authConfigured()) {
    return fail('AUTH_CONFIG', '云函数未完整配置微信登录和管理员白名单');
  }
  if (!verifySession(req.session)) {
    return fail(req.session ? 'AUTH_EXPIRED' : 'FORBIDDEN', '登录已过期或没有编辑权限');
  }

  const invalid = validate(req);
  if (invalid) return fail('BAD_REQUEST', invalid);

  const photos = req.photos.map(item => {
    const photo = { file: item.file };
    const spot = typeof item.spot === 'string' ? item.spot.trim() : '';
    if (spot) photo.spot = spot;
    if (item.title) photo.title = item.title;
    if (item.date) photo.date = item.date;
    return photo;
  });

  const cityId = String(req.cityId);

  // 先确认记录存在：doc().update() 对不存在的文档不会抛错，只返回 updated:0
  const exists = await byId(cityId);
  if (!exists.length) {
    return fail('NOT_FOUND', '没有命中任何记录，请检查 cityId');
  }

  const res = await db.collection(CITY).doc(cityId).update({ data: { photos } });
  // SDK 1.1.x 的 UpdateDocumentResult 是 { count }，不是微信云开发的 { stats: { updated } }；
  // 三种形态都认，避免升级 SDK 后把成功写入误报成失败
  const updated = res && (
    res.count != null ? res.count
      : (res.updated != null ? res.updated : (res.stats && res.stats.updated))
  );
  if (updated === 0) {
    return fail('DB_ERROR', '写入失败：没有命中任何记录');
  }

  return ok({ success: true });
}

function validate(req) {
  if (!req.cityId || typeof req.cityId !== 'string') return 'cityId 不合法';
  if (!Array.isArray(req.photos) || !req.photos.length) return 'photos 不能为空';
  if (req.photos.length > MAX_PHOTOS) return '照片数量超出上限';

  for (const item of req.photos) {
    if (!item || typeof item.file !== 'string' || !item.file.trim()) return '每张照片都必须有 file';
    if (item.file.length > MAX_FILE_LEN) return 'file 过长';
    // 与小程序编辑页的 findProblem 保持一致：图片固定按 .jpg 拼地址，
    // 文件名带扩展名会拼出 xxx.jpg.jpg，详情页必然裂图
    if (/\.(jpg|jpeg|png)$/i.test(item.file)) return 'file 不要带扩展名';
    if (item.spot != null && item.spot !== '' &&
        (typeof item.spot !== 'string' || item.spot.trim().length > MAX_SPOT_LEN)) {
      return 'spot 不合法';
    }
    if (item.title != null && (typeof item.title !== 'string' || item.title.length > MAX_TITLE_LEN)) {
      return 'title 不合法';
    }
    if (item.date != null && item.date !== '' &&
        (typeof item.date !== 'string' || !DATE_RE.test(item.date))) {
      return 'date 必须是 YYYY-MM-DD';
    }
  }

  return '';
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

// 各版本 SDK 的 get() 返回形态不统一：
//   Collection.get() → 数组（SDK 1.1.x 的签名就是 Promise<Array<T>>）
//   Query.get()      → 也可能是 { data: [...] }
//   Document.get()   → 直接给文档对象或 null（Promise<T | null>），不是数组
function rowsOf(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.data)) return res.data;
  if (res && res.data && typeof res.data === 'object') return [res.data];
  if (res && typeof res === 'object') return [res];
  return [];
}

// 把几种 _id 形态归一到同一把钥匙：
//   "67724cd33d029c4584001322"            导入文件里的纯字符串
//   "map[$oid:67724cd33d029c4584001322]" 支付宝云把主键转成 ObjectId 后 SDK 给回的形态
//   { $oid: "67724..." }                  扩展 JSON 对象形态
// 未来若改用非十六进制的自定义 id，就退化成整串小写比较
function idCore(value) {
  if (value == null) return '';
  if (typeof value === 'object') {
    return value.$oid ? String(value.$oid).toLowerCase() : '';
  }
  const s = String(value);
  const m = s.match(/[0-9a-f]{24}/i);
  return (m ? m[0] : s).toLowerCase();
}

function parseEvent(event) {
  if (!event) return {};
  if (typeof event.body === 'string') {
    try { return JSON.parse(event.body) || {}; } catch (err) { return {}; }
  }
  if (event.body && typeof event.body === 'object') return event.body;
  return event;
}

function ok(data) {
  return { success: true, ...data };
}

function fail(code, message) {
  return { success: false, code, message };
}
