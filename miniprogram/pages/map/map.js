// map.js
import { normalizeCity, avatarUrl } from '../../utils/city';
import { fetchAllCities } from '../../utils/db';
import { downloadMarkerIcon } from '../../utils/map';

Page({
  data: {
    markers: [],
    cityCount: 0,
    selected: null,
    showCard: false,
    latitude: 34.089061,
    longitude: 111.708984,
    scale: 4,
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function (options) {
    this.loadMarkers();
  },

  async loadMarkers() {
    try {
      const list = await fetchAllCities();
      const allCity = list.map(normalizeCity).filter(Boolean);
      // 地图在部分真机上加载网络 iconPath 不稳定，先下载成临时文件。
      // 每座城市只下载一次，多坐标点共用同一个头像。
      const iconPaths = await Promise.all(allCity.map(city => downloadMarkerIcon(avatarUrl(city.name))));
      const markers = [];
      let number = 0;

      allCity.forEach((city, cityIndex) => {
        const avatar = avatarUrl(city.name);

        city.locations.forEach(point => {
          markers.push({
            id: number,
            city_id: city._id,
            latitude: point.lat,
            longitude: point.lng,
            iconPath: iconPaths[cityIndex],
            width: 50,
            height: 50,
            joinCluster: true,
            // 点击才显示气泡，常显会在城市密集处糊成一片
            callout: {
              content: city.name,
              color: '#2C2C2A',
              fontSize: 12,
              bgColor: '#FFFFFF',
              padding: 8,
              borderRadius: 8,
              borderWidth: 0,
              display: 'BYCLICK',
              textAlign: 'center',
            },
            // 卡片直接取用，省掉一次查库
            name: city.name,
            avatar: avatar,
          });
          number++;
        });
      });

      // 一次性 setData，避免每个 marker 触发一次视图层通信
      this.setData({
        markers: markers,
        cityCount: allCity.length,
      }, () => {
        this.resetViewport();
      });
    } catch (err) {
      console.error('加载地图数据失败', err);
    }
  },

  // 点击标记：不直接跳走，先浮出底部卡片
  markertap(event) {
    const markerId = event.detail && event.detail.markerId;
    const marker = this.data.markers.find(item => item.id === Number(markerId));
    if (!marker) return; // 点到聚合簇时拿不到单个 marker，忽略

    this._lastMarkerTap = Date.now();
    this.setData({
      selected: marker,
      showCard: true,
    });

    // 把选中的点移到视野中央，避免被底部卡片挡住
    const mapCtx = wx.createMapContext('map', this);
    mapCtx.moveToLocation({
      latitude: marker.latitude,
      longitude: marker.longitude,
      fail: () => {},
    });
  },

  // 点地图空白处收起卡片；markertap 可能连带触发，用时间戳过滤
  tapMap() {
    if (Date.now() - (this._lastMarkerTap || 0) < 400) return;
    if (this.data.showCard) {
      this.setData({
        showCard: false
      });
    }
  },

  goDetail() {
    const selected = this.data.selected;
    if (!selected) return;

    wx.navigateTo({
      url: '/pages/cityDetail/cityDetail?city_id=' + selected.city_id,
    });
  },

  // 点击回位：收起卡片并把全部足迹纳入视野
  clickBack() {
    this.setData({
      showCard: false
    });
    this.resetViewport();
  },

  // 回到自己的位置
  clickLocation() {
    const mapCtx = wx.createMapContext('map', this);
    mapCtx.moveToLocation({
      fail: () => {
        wx.showToast({
          title: '定位不可用',
          icon: 'none',
        });
      },
    });
  },

  // 把所有 marker 纳入视野并开启点聚合
  resetViewport() {
    if (!this.data.markers.length) return;

    const mapCtx = wx.createMapContext('map', this);
    mapCtx.includePoints({
      padding: [80, 60, 120, 60],
      points: this.data.markers,
      success: () => {
        mapCtx.initMarkerCluster({
          gridSize: 14,
          fail: err => {
            console.log('initMarkerCluster fail', err);
          }
        });
      },
      fail: err => {
        console.log('includePoints fail', err);
      }
    });
  },

  //转发功能
  onShareAppMessage: function () {
    return {
      title: 'circle 的旅行地图',
      path: '/pages/map/map',
    }
  },

  // 转发到朋友圈
  onShareTimeline: function () {
    return {
      title: 'circle 的旅行地图',
      path: '/pages/map/map',
    }
  }
})
