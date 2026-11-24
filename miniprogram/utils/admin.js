// 管理员相关：编辑权限一律由 cityApi 云函数比对 EDIT_TOKEN 判定，
// 客户端只负责展示结果。微信云开发时代的 OPENID 白名单 / callFunction 已移除。

import { alipayCall } from './backend';

// 只查询当前用户能不能编辑，不写库
export function checkAdmin() {
  return alipayCall('check').then(body => ({
    ...body,
    isAdmin: Boolean(body && body.isAdmin),
  }));
}

// 提交照片改动，云函数会再校验一遍 token 和参数
export function updatePhotos(cityId, photos) {
  return alipayCall('update', { cityId, photos });
}
