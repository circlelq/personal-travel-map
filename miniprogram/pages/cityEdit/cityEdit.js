import {
  normalizeCity,
  previewUrl,
  originalUrl,
  coverNameUrl,
  fallbackCoverUrl,
} from '../../utils/city';
import { updatePhotos } from '../../utils/admin';
import { fetchCityById } from '../../utils/db';

Page({
  data: {
    loading: true,
    error: '',
    cityId: '',
    cityName: '',
    cover: '',
    photos: [],
    saving: false,
    dirty: false,
  },

  // 进入页面时的数据快照，用来判断有没有改动过
  _snapshot: '',

  onLoad: function (options) {
    const cityId = options.city_id;
    if (!cityId) {
      this.setData({
        loading: false,
        error: '缺少城市参数',
      });
      return;
    }

    this.setData({
      cityId: cityId,
    });
    this.loadCity(cityId);
  },

  onUnload() {
    wx.disableAlertBeforeUnload();
  },

  async loadCity(cityId) {
    let city;
    try {
      const list = await fetchCityById(cityId);
      city = normalizeCity(list[0]);
    } catch (err) {
      console.error(err);
      this.setData({
        loading: false,
        error: '加载失败，请稍后再试',
      });
      return;
    }

    if (!city) {
      this.setData({
        loading: false,
        error: '没有找到该城市',
      });
      return;
    }

    const photos = city.photos.map((item, index) => ({
      key: 'photo-' + index,
      file: item.file,
      preview: previewUrl(city.name, item.file),
      original: originalUrl(city.name, item.file),
      // 名称为空时详情页没有说明文字，用文件名当输入框占位提示，
      // 让人知道这张图对应 COS 上的哪一个文件
      title: item.title,
      date: item.date,
      spot: item.spot,
      // 库里已有的照片不能改文件名：它必须和 COS 上的对象一一对应
      isNew: false,
    }));

    this.setData({
      loading: false,
      cityId: city._id,
      cityName: city.name,
      cover: coverNameUrl(city.name, false),
      photos: photos,
      previewUrls: photos.map(item => item.original),
    });
    wx.setNavigationBarTitle({
      title: '编辑 · ' + city.name,
    });

    this._snapshot = serialize(photos);
  },

  // 这里只是往 photos 里加一条「待上传」的记录，图片本身仍然要按命名传到 COS：
  // 预览图/{城市}/{文件名}.jpg 与 原图/{城市}/{文件名}.jpg。
  // 只做登记不做上传，是因为桶在腾讯云侧，小程序端直传需要额外发临时密钥，
  // 而加一条信息的场景用电脑传图更省事
  onAddPhoto() {
    const photos = this.data.photos || [];
    const item = {
      key: 'new-' + Date.now() + '-' + photos.length,
      file: '',
      preview: '',
      original: '',
      title: '',
      date: '',
      spot: '',
      isNew: true,
    };

    this.setData({
      photos: photos.concat([item]),
    }, () => {
      this.syncDirty();
      // 新行加在列表末尾，滚到底让人直接看到刚加的那一条
      wx.pageScrollTo({
        scrollTop: 99999,
        duration: 250,
      });
    });
  },

  // 只有新加的行能填文件名。斜杠会被去掉：文件名是一层结构，
  // 带分隔符拼出来的 URL 会指向不存在的目录
  onFileInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const photo = this.data.photos[index];
    if (!photo || !photo.isNew) return;

    const value = e.detail.value.replace(/[/\\]/g, '').trim();

    this.setData({
      ['photos[' + index + '].file']: value,
    }, () => {
      this.syncDirty();
    });
  },

  // 只移除还没写进库的新行。库里已有的照片不给删：
  // 删掉的是一条记录，COS 上的图还在，容易留下对不上的孤儿文件
  onRemovePhoto(e) {
    const index = Number(e.currentTarget.dataset.index);
    const photos = this.data.photos;
    if (!photos[index] || !photos[index].isNew) return;

    const rest = photos.filter((_, i) => i !== index);

    this.setData({
      photos: rest,
      previewUrls: rest.map(item => item.original).filter(Boolean),
    }, () => {
      this.syncDirty();
    });
  },

  // 景点只改当前这一行，不往后带：没填的行就保持空，省得手一抖把一串
  // 不相干的照片归到同一个景点里
  onSpotInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data.photos[index]) return;

    this.setData({
      ['photos[' + index + '].spot']: e.detail.value,
    }, () => {
      this.syncDirty();
    });
  },

  onTitleInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const photo = this.data.photos[index];
    if (!photo) return;

    this.setData({
      ['photos[' + index + '].title']: e.detail.value,
    }, () => {
      this.syncDirty();
    });
  },

  onDateChange(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data.photos[index]) return;

    this.setData({
      ['photos[' + index + '].date']: e.detail.value,
    }, () => {
      this.syncDirty();
    });
  },

  onClearDate(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!this.data.photos[index]) return;

    this.setData({
      ['photos[' + index + '].date']: '',
    }, () => {
      this.syncDirty();
    });
  },

  previewPhoto(e) {
    const index = Number(e.currentTarget.dataset.index);
    const photo = this.data.photos[index];
    // 新加的照片还没上传，没有可预览的地址
    if (!photo || !photo.original) return;

    wx.previewImage({
      current: photo.original,
      urls: this.data.previewUrls.length ? this.data.previewUrls : [photo.original],
    });
  },

  onCoverError() {
    if (!this.data.cityName) return;

    const fallback = fallbackCoverUrl({ name: this.data.cityName, photos: [] });
    if (fallback === this.data.cover) return;

    this.setData({
      cover: fallback,
    });
  },

  // 改动过就让「保存」亮起来，并给左滑返回加一道确认，避免白改
  syncDirty() {
    const dirty = serialize(this.data.photos) !== this._snapshot;
    if (dirty === this.data.dirty) return;

    this.setData({
      dirty: dirty,
    });

    if (dirty) {
      wx.enableAlertBeforeUnload({
        message: '修改还没保存，确定要离开吗？',
      });
    } else {
      wx.disableAlertBeforeUnload();
    }
  },

  onCancel() {
    if (this.data.dirty) {
      wx.showModal({
        title: '放弃修改',
        content: '修改还没保存，确定要离开吗？',
        confirmColor: '#557e56',
        success: res => {
          if (res.confirm) wx.navigateBack();
        }
      });
      return;
    }
    wx.navigateBack();
  },

  onSave() {
    if (this.data.saving || !this.data.dirty) return;

    // 新加但没填文件名的行直接丢掉，不写进库
    const photos = this.data.photos.filter(item => !item.isNew || item.file.trim());

    const problem = findProblem(photos);
    if (problem) {
      wx.showModal({
        title: '还不能保存',
        content: problem,
        showCancel: false,
        confirmColor: '#557e56',
      });
      return;
    }

    this.setData({
      saving: true,
    });

    this.updatePhotos(this.data.cityId, photos).then(() => {
      // 保存成功后新行变成库里的行：文件名锁住，缩略图地址也补出来
      const saved = photos.map((item, index) => ({
        ...item,
        key: 'photo-' + index,
        preview: previewUrl(this.data.cityName, item.file),
        original: originalUrl(this.data.cityName, item.file),
        isNew: false,
      }));

      this.setData({
        photos: saved,
        previewUrls: saved.map(item => item.original),
        saving: false,
        dirty: false,
      });
      this._snapshot = serialize(saved);
      // 自己返回时不需要再弹「放弃修改」
      wx.disableAlertBeforeUnload();

      wx.showToast({
        title: '已保存',
        icon: 'success',
        duration: 800,
      });
      setTimeout(() => {
        wx.navigateBack();
      }, 700);
    }).catch(err => {
      console.error(err);
      this.setData({
        saving: false,
      });
      showSaveError(err);
    });
  },

  // 写操作走云函数而不是直连数据库：city 集合对客户端是只读的，
  // 「谁能编辑」由云函数里的管理员名单决定，客户端说了不算
  updatePhotos(cityId, list) {
    const photos = (list || []).map(item => {
      const photo = {
        file: item.file,
      };
      if (item.spot) photo.spot = item.spot;
      if (item.title) photo.title = item.title;
      if (item.date) photo.date = item.date;
      return photo;
    });

    return updatePhotos(cityId, photos).then(body => {
      if (body.success) return body;

      const err = new Error(body.message || '保存失败');
      err.code = body.code || '';
      err.userId = body.userId || '';
      throw err;
    });
  },
})

// 只比较会被保存的字段，视图层的预览图地址之类不参与。
// 新加但没填文件名的行不算改动——保存时它们会被丢掉
function serialize(photos) {
  return JSON.stringify((photos || [])
    .filter(item => !item.isNew || (item.file || '').trim())
    .map(item => ({
      file: item.file || '',
      spot: item.spot || '',
      title: item.title || '',
      date: item.date || '',
    })));
}

// 存进库之前挡一道：文件名决定了图片在 COS 上的地址，错了就是详情页裂图
function findProblem(photos) {
  const seen = Object.create(null);

  for (let i = 0; i < photos.length; i++) {
    const file = (photos[i].file || '').trim();
    const where = '第 ' + (i + 1) + ' 张照片';

    if (!file) return where + '还没填文件名';
    if (/\.(jpg|jpeg|png)$/i.test(file)) return where + '的文件名不要带扩展名，图片固定是 .jpg';
    if (file.length > 120) return where + '的文件名太长了';
    if (seen[file]) return where + '的文件名和前面重复了';

    seen[file] = true;
  }

  return '';
}

// 云函数返回的错误码比原始报错更能说明问题，按码分别给能照做的提示
function showSaveError(err) {
  const code = err && err.code;

  if (code === 'FORBIDDEN') {
    wx.showModal({
      title: '没有编辑权限',
      content: (err && err.message) || '当前微信账号不在管理员白名单中。',
      showCancel: false,
      confirmColor: '#557e56',
    });
    return;
  }

  if (code === 'AUTH_CONFIG' || code === 'AUTH_ERROR' || code === 'AUTH_EXPIRED') {
    wx.showModal({
      title: '管理员身份验证失败',
      content: (err && err.message) || '请重新进入小程序后再试。',
      showCancel: false,
      confirmColor: '#557e56',
    });
    return;
  }

  if (code === 'BAD_REQUEST' || code === 'NOT_FOUND') {
    wx.showModal({
      title: '保存失败',
      content: (err && err.message) || '数据没有通过服务端校验',
      showCancel: false,
      confirmColor: '#557e56',
    });
    return;
  }

  wx.showToast({
    title: '保存失败，请稍后再试',
    icon: 'none',
  });
}
