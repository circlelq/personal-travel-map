export function downloadMarkerIcon(url) {
  return new Promise(resolve => {
    wx.downloadFile({
      url,
      timeout: 15000,
      success: res => {
        if (res.statusCode === 200 && res.tempFilePath) {
          resolve(res.tempFilePath);
          return;
        }
        console.error('地图头像下载失败', res.statusCode, url);
        resolve(url);
      },
      fail: err => {
        console.error('地图头像下载失败，请检查 downloadFile 合法域名和 COS 防盗链', err);
        resolve(url);
      },
    });
  });
}
