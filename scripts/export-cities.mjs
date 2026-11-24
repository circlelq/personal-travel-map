// 把支付宝云 cityApi 的最新数据导出成网页版的静态快照 web/cities.json
//
// 网页版已改为纯静态（不连任何后端）。每次在小程序里编辑照片、新增城市之后，
// 跑一次这个脚本，再重新部署 web/，网页才会跟上：
//
//   node scripts/export-cities.mjs
//   node scripts/export-cities.mjs https://其它网关地址/city-api   # 网关换了就传参
//
// 只用 Node 内置模块（Node 18+ 自带 fetch），不需要 npm install。

import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DEFAULT_API = 'https://env-00jy72osv4i5.dev-hz.cloudbasefunction.cn/city-api';
const API_URL = process.argv[2] || DEFAULT_API;
const OUT_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../web/cities.json',
);

// 网页只渲染这些字段。links 里的 xhs.xsecToken 属于访问凭据，
// 而且网页版目前不展示外链，所以整个 links 都不写进公开仓库的快照。
const FIELDS = ['name', 'pinyin', 'alias', 'country', 'region', 'visits', 'locations', 'photos'];

const res = await fetch(API_URL, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ action: 'list' }),
});

if (!res.ok) throw new Error('网关返回 HTTP ' + res.status);

const body = unwrap(await res.json());
if (!body || body.success !== true || !Array.isArray(body.items)) {
  throw new Error('返回结构异常，期望 { success: true, items: [...] }');
}

const cities = body.items.map(row => {
  const out = { _id: coreId(row && row._id) };
  FIELDS.forEach(key => {
    if (row[key] !== undefined) out[key] = row[key];
  });
  return out;
});

// 快照坏了宁可失败，也别静默产出一个空网页
cities.forEach((city, index) => {
  if (!city._id || !city.name || !Array.isArray(city.photos)) {
    throw new Error(`第 ${index + 1} 条记录缺 _id / name / photos，已中止`);
  }
});
if (!cities.length) throw new Error('列表为空，已中止（避免用空数据覆盖旧快照）');

const snapshot = {
  generatedAt: new Date().toISOString(),
  source: 'cityApi / list',
  count: cities.length,
  cities,
};

await writeFile(OUT_FILE, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');

const photoCount = cities.reduce((sum, city) => sum + city.photos.length, 0);
console.log(`已写入 ${path.relative(process.cwd(), OUT_FILE)}`);
console.log(`  ${cities.length} 座城市 / ${photoCount} 张照片 / ${new Date(snapshot.generatedAt).toLocaleString('zh-CN')}`);
console.log('  下一步：部署 web/ 到静态托管（见 web/README.md）');

// 网关可能把云函数返回值包在 result / body / data 里，逐层拆开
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

// 支付宝云把 24 位十六进制 _id 转成 ObjectId 后，SDK 读回来是
// "map[$oid:67724cd...]"；统一抽成纯 24 位字符串，网页链接更干净、匹配也更简单
function coreId(value) {
  if (value && typeof value === 'object' && value.$oid) {
    return String(value.$oid).toLowerCase();
  }
  const s = String(value == null ? '' : value);
  const m = s.match(/[0-9a-f]{24}/i);
  return (m ? m[0] : s).toLowerCase();
}
