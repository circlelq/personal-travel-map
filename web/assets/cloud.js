// 数据访问层：页面只调用 fetchAllCities / fetchCityById
//
// 网页版已静态化：数据来自随站点一起部署的 web/cities.json 快照，
// 不连任何后端、不需要 SDK、不需要匿名登录与跨域配置。
// 快照由 scripts/export-cities.mjs 从支付宝云 cityApi 的 list 导出；
// 每次在小程序里编辑完数据，重跑该脚本并重新部署 web/ 才会同步。

import { CITIES_URL } from './config.js';
import { normalizeCity } from './city.js';

// 首页和详情页共用一次读取；失败时清掉缓存，允许刷新重试
let snapshotPromise = null;

function loadSnapshot() {
  if (snapshotPromise) return snapshotPromise;

  snapshotPromise = (async () => {
    const res = await fetch(CITIES_URL, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error('读取 cities.json 失败：HTTP ' + res.status);
    }

    const data = await res.json();
    const rows = data && Array.isArray(data.cities) ? data.cities : null;
    if (!rows) {
      throw new Error('cities.json 格式不对：缺 cities 数组');
    }

    return rows.map(normalizeCity).filter(Boolean);
  })().catch(err => {
    snapshotPromise = null;
    throw err;
  });

  return snapshotPromise;
}

// ---------------------------------------------------------------------------
// 对外 API（签名与原来的云版本保持一致，home.js / detail.js 不用改）
// ---------------------------------------------------------------------------

export async function fetchAllCities() {
  // 给一份副本：首页会就地 sort，别污染缓存里的顺序
  return (await loadSnapshot()).slice();
}

export async function fetchCityById(id) {
  const cities = await loadSnapshot();
  const key = coreId(id);
  return cities.find(city => coreId(city._id) === key) || null;
}

// 老链接里的 id 可能还是支付宝云那种 map[$oid:xxx] 形态，
// 快照里已归一成纯 24 位字符串，两边都抽核心值比对即可命中
function coreId(value) {
  if (value && typeof value === 'object' && value.$oid) {
    return String(value.$oid).toLowerCase();
  }
  const s = String(value == null ? '' : value);
  const m = s.match(/[0-9a-f]{24}/i);
  return (m ? m[0] : s).toLowerCase();
}

// 把读快照的报错翻成人话
export function describeError(err) {
  const message = String((err && err.message) || err || '');

  if (/Failed to fetch|NetworkError|network|Load failed/i.test(message)) {
    return '读不到 cities.json：确认它和 index.html 在同一层目录，并通过 http 打开（ES Module 不能用 file:// 双击打开）';
  }
  if (/cities\.json|HTTP 404|格式不对/i.test(message)) {
    return '快照缺失或格式不对：重新运行 node scripts/export-cities.mjs 生成 web/cities.json，再部署 web/';
  }

  return message || '未知错误';
}
