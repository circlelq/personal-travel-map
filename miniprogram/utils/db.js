// 数据访问层：所有对 city 集合的读写都走支付宝小程序云的 cityApi 云函数
//
// 单独留这一层，是为了让页面代码不用感知后端：
//   - 支付宝云的 NoSQL 不支持端上直连，分页查询、搜索正则、查询条件构造
//     都在云函数里（alipay-cloud/functions/cityApi/），端上只发 action
//   - 原先「微信云开发端上直读」的分支已随云开发环境一起移除
//
// 搜索规则与 utils/city.js 的 buildCityQueries 保持同源（那份纯函数留作参考），
// 改规则时要同步改云函数里的 search()。

import { alipayCall } from './backend';

// ---------------------------------------------------------------------------
// 对外 API
// ---------------------------------------------------------------------------

export async function fetchAllCities() {
  const res = await alipayCall('list');
  return (res && res.items) || [];
}

export async function fetchCityById(id) {
  const res = await alipayCall('detail', { id });
  return (res && res.items) || [];
}

export async function fetchCityByName(name) {
  const res = await alipayCall('byName', { name });
  return (res && res.items) || [];
}

export async function searchCities(keyword) {
  const res = await alipayCall('search', { keyword });
  return (res && res.items) || [];
}
