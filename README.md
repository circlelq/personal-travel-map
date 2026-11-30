# personal-travel-map

记录自己去过的城市：在地图上点亮足迹，配上照片和游记链接。

<img src="%E5%B0%8F%E7%A8%8B%E5%BA%8F%E4%BA%8C%E7%BB%B4%E7%A0%81.jpg" alt="小程序二维码" width="220" />

## 页面

| 页面 | 说明 |
| --- | --- |
| 城市 | 两列瀑布流，卡片高度随封面比例变化，点击进入详情 |
| 地图 | 足迹打点聚合，点击标记浮出城市卡片，支持比例尺、指南针与回到定位 |
| 搜索 | 中文按城市名模糊匹配，拼音 / 别名按前缀匹配，结果以封面卡片呈现 |
| 城市详情 | 照片按景点分组、组内两列网格铺开，外加图注、B 站 / 小红书跳转、位置地图 |
| 照片编辑 | 长按首页卡片进入，逐张修改照片的景点、名称与日期 |
| 关于 | 联系方式、版本与开源仓库入口 |

## 技术栈

- 原生小程序，基础库 3.10.2
- **后端**：支付宝小程序云，读写统一走 `cityApi` 云函数的 HTTP 访问服务
  （源码 `alipay-cloud/functions/cityApi/`）。微信云开发环境已停用，代码里不再有 `wx.cloud`
- **网页版**：纯静态，读随站点部署的 `web/cities.json` 快照，**不连任何后端**；
  快照由 `scripts/export-cities.mjs` 从支付宝云导出，所以与小程序**不实时同步**
- 腾讯云 COS 存放图片（广州，桶 `city-1257850266`），**与云开发环境是独立产品**，
  环境停用后图片照常可用（防盗链白名单需含网页域名）

## 目录结构

```
miniprogram/
├── app.js             全局逻辑与版本更新检查（不再初始化 wx.cloud）
├── app.json           页面注册与 tabBar
├── app.wxss           全局设计变量
├── utils/
│   ├── backend.js     支付宝云网关地址与 wx.request 封装
│   ├── db.js          数据访问层：按 action 调 cityApi
│   ├── admin.js       微信登录、管理员会话与照片写入
│   └── city.js        文档归一化、COS 图片地址与照片分组
└── pages/
    ├── index/         城市列表
    ├── map/           足迹地图
    ├── search/        搜索
    ├── cityDetail/    城市详情
    ├── cityEdit/      照片编辑（景点、名称与日期）
    └── about/         关于
template.json          新增城市的字段模板
scripts/
├── export-cities.mjs      从 cityApi 导出网页静态快照 web/cities.json
├── emas-to-cloudbase.js   历史：EMAS 数据转成 JSON Lines
└── migrate-city.js        旧格式数据迁移到新格式
web/                       纯静态网页版，读 cities.json，详见 web/README.md
alipay-cloud/
└── functions/cityApi/     支付宝云云函数：city 集合的统一读写入口
changeLog.md               版本记录
```

## 数据模型

`city` 集合里的一条记录长什么样，见仓库根目录的 `template.json`：

| 字段 | 说明 |
| --- | --- |
| `name` | 城市名 |
| `pinyin` | 拼音，用于搜索，如 `shenzhen` |
| `alias` | 别名数组，如 `["sz"]`，可留空 |
| `country` / `region` | 国家与地区，用于统计 |
| `visits` | 到访日期数组，最近的排在最前，如 `["2023-02-25", "2021-09-05"]` |
| `locations` | `[{lat, lng, name}]`，可放多个到访地点 |
| `photos` | `[{file, spot, title, date}]`，`spot` / `title` / `date` 都可省略 |
| `links` | `bili`、`xhs{id, xsecToken}`，都没有时留空对象 |

图片放在 COS 的三个前缀下，城市名与照片名都需要 URL 编码：

| 用途 | 路径 |
| --- | --- |
| 头像 / 地图标记 | `头像/{城市名}.png` |
| 城市封面（首页与详情页共用） | `预览图/{城市名}/{城市名}.jpg` |
| 照片 | `预览图/{城市名}/{照片名}.jpg`、`原图/{城市名}/{照片名}.jpg` |

新增一座城市：按 `template.json` 填好字段，把对应图片传到 COS，再把记录写进 `city` 集合。
城市同名封面缺失时，首页会自动回落到该城市的第一张照片。

### 照片分组

详情页的照片按 `spot`（景点名）分组，组内是两列网格，全部铺开不用横向滑。规则在
`utils/city.js` 的 `groupPhotos` 里：

- 只认 `spot` 字段，不靠 `title` 或文件名猜
- 组的顺序 = 该景点第一次出现的顺序；没填 `spot` 的统一归入末尾一组，
  只有存在其他分组时才给它显示「其他照片」的标题
- 没填 `spot` 的照片彼此没有关联，**每张都占满整行**按原图比例显示（裁了就看不全）
- 填了 `spot` 的组走两列网格：半格统一裁成正方块保证对齐，
  组内最后一张落单时同样占满整行，不留下半格空位
- 点任意一张进全屏预览，左右滑的顺序就是页面上的顺序，同一景点不会被滑散

老数据一个 `spot` 都没有也能直接跑，整座城市的照片作为一个无标题组铺开；想分组了再逐城补。

### 在小程序里编辑照片

长按首页任意城市卡片即可进入编辑页，逐张修改照片的 `spot`（景点）、`title`（名称）与
`date`（日期），保存后写回 `city` 集合。这几项留空时详情页就不显示。

每行景点各自独立填写，**不会自动带到其他行**——没填的行保持为空，归入「其他照片」。

列表底部的「添加照片」用于新增一条记录：填上文件名（不带 `.jpg`），再按需补景点、名称、日期，
保存即写进 `city.photos`。**它只登记信息，不上传图片**——图仍要自己按上面的规范传到 COS 的
`预览图/{城市名}/` 与 `原图/{城市名}/`，两边文件名一致，否则详情页是裂图。
新加的行可以「移除」，没填文件名的行保存时会被直接丢掉。

`file` 只有新加的行能填。库里已有的照片不给改也不给删：它对应 COS 上的一个对象，
改了名字或删了记录都会留下对不上的孤儿文件——要删就先在 COS 上删图，再来改库。

### 编辑权限

写操作统一走 `cityApi` 云函数。客户端通过 `wx.login()` 取得一次性 `code`，
云函数用服务端的微信 AppSecret 换取真实 `openid`，再核对 `ADMIN_OPENIDS` 白名单。
管理员会拿到有效期 2 小时的 HMAC 签名会话；`update` 每次都重新验证签名、有效期和白名单，
过期后客户端自动重新登录并重试一次。非管理员拿不到会话，查询接口保持公开。

微信 AppSecret、`SESSION_SECRET` 和管理员名单只配置在云函数环境变量中，前端没有共享写入密钥。
`openid` 是账号标识，不是密码；首次配置时可从开发者工具控制台查看当前账号的 `openid`。

### 从旧格式迁移

早期版本用的是另一套字段（`markers` 对象、`photo` 二维数组、`officialAccount`，且 `pinyin` 里存的
是日期）。`miniprogram/utils/city.js` 的 `normalizeCity` 同时认新旧两种格式，所以**可以先更新代码、
后迁移数据**，中途不会中断。

迁移步骤：

1. 在控制台导出 `city` 集合，得到 `.json` 文件
2. 编辑 `scripts/migrate-city.js` 顶部的 `VISITS`，补上各城市的真实到访日期
3. `node scripts/migrate-city.js <导出文件> city.new.ndjson`
4. 在控制台清空 `city` 集合，再导入生成的 `.ndjson`

第 2 步不能省：旧数据里 `pinyin` 存的是占位值 `2024-12-25`，脚本无从判断哪个日期是真的。

## 本地运行

1. 微信开发者工具导入 `miniprogram` 目录
2. 确认 `utils/backend.js` 里的 `ALIPAY_API_URL` 指向已部署的 `cityApi`
3. 微信公众平台 → 开发 → 开发设置 → 服务器域名 → `request 合法域名` 加网关域名
   （开发者工具里可先勾「不校验合法域名」）
4. 同页的 `downloadFile 合法域名` 加 `https://city-1257850266.cos.ap-guangzhou.myqcloud.com`，
   首页地图和详情页地图会先把 COS 头像下载成临时文件再作为 marker 图标，真机必须配置这一项。

前端零 npm 依赖，不需要「构建 npm」，也不需要部署微信云函数。

## 数据

城市记录存放在支付宝小程序云的 `city` 集合（当前 5 座城市 / 23 张照片）。
字段模板见根目录 `template.json`。历史导入快照 `cloudbase-import/alipay-city.json`
是 JSON Lines，控制台 → 数据库 → `city` 集合 → 导入时选 **Insert**；
目录含 `_id` 与 `xsecToken`，被 `.gitignore` 有意排除，不进仓库。

**网页版不读数据库**：`web/cities.json` 是另一份静态副本，由
`node scripts/export-cities.mjs` 从 `cityApi` 的 `list` 导出。每次在小程序里编辑完数据，
重跑该脚本并重新部署 `web/` 才会同步。详见 [web/README.md](web/README.md)。

> 历史工具：`scripts/emas-to-cloudbase.js`（EMAS 导出转 JSON Lines，摊平 `$oid`/`$date`）
> 与 `scripts/migrate-city.js`（旧格式迁移）现在只在整理老备份时用得上。

## 网页版

`web/` 是一份**纯静态**网页，两个页面：

| 页面 | 说明 |
| --- | --- |
| `web/index.html` | 全部城市，按最近到访排序的瀑布流 |
| `web/city.html?id=城市ID` | 城市详情：封面、概览、按景点分组的照片、全屏看图 |

数据来自随站点一起部署的 `web/cities.json`，不连任何后端、不需要 SDK、匿名登录、
Web 安全域名，也不存在 CORS 问题。照片分组逻辑从 `miniprogram/utils/city.js` 搬到
`web/assets/city.js`（**两边必须同源**，改逻辑要同步）；图片仍走 COS。

**与小程序不实时同步**：小程序改了数据，网页要重跑 `node scripts/export-cities.mjs`
再部署一次才会更新。这是静态化换来的代价，好处是腾讯云云开发环境停用后网页照常能开，
也不用续费、配跨域、维护云函数。

本地预览（ES Module / `fetch` 不能用 `file://`，必须走 http）：

```bash
cd web
python3 -m http.server 4173
# 打开 http://localhost:4173
```

**部署**：原 `*.tcloudbaseapp.com` 静态托管属于云开发环境，会随环境一起停用，
必须换托管。推荐用保留的 COS 桶开静态网站，或 Gitee Pages / 任意静态托管，
把 `web/` **目录里面的内容**（含 `cities.json`）传上去，不要把 `web` 文件夹本身传上去。
换域名后把新域名加进 COS 防盗链白名单，否则图片全部 403。完整步骤见
[web/README.md](web/README.md)。

顺序建议：先在新托管上实测出 5 座城市，再停用云开发环境，中间留个回退。

## 支付宝云后端

支付宝云的 NoSQL 不支持端上直连，小程序读写统一 POST 到云函数
`cityApi`（`alipay-cloud/functions/cityApi/`），按 `action` 分发
`list / detail / byName / search / login / update`。分页查询、搜索正则、
登录鉴权和参数校验都在云函数里；搜索规则与 `miniprogram/utils/city.js` 的
`buildCityQueries` 保持同源，改一边要同步另一边。
页面代码不用感知后端，`normalizeCity` 和照片分组逻辑两端共用同一套。

**网页版不经过这个网关**：它读 `web/cities.json` 静态快照（见上），
所以不存在跨域 / 安全来源配置。

### 数据

城市记录放在支付宝云 `city` 集合（5 座城市 / 23 张照片）。历史导入快照
`cloudbase-import/alipay-city.json` 是 JSON Lines，控制台导入选 **Insert**；
目录含 `_id` 与 `xsecToken`，被 `.gitignore` 排除。旧的 `city.1.json`
没有 `spot` 字段，已过时。

**`_id` 形态**：支付宝云把 24 位十六进制主键转成了 ObjectId，SDK 读回来是
`map[$oid:67724cd33d029c4584001322]`，不再是导入文件里的纯 24 位。
`cityApi` 的 `byId` 用 `idCore()` 抽核心值比对，两种形态互查都能命中，
不必重新导入；小程序链接直接用列表返回的 `_id`。网页快照则由
`scripts/export-cities.mjs` 统一归一成纯 24 位字符串，链接更干净。

### 部署状态与复现步骤

现有数据、HTTP 路由和微信 `request` 合法域名可以沿用，网关地址不变：

```text
ALIPAY_API_URL = https://env-00jy72osv4i5.dev-hz.cloudbasefunction.cn/city-api
```

鉴权已改为微信 `openid` 白名单。源码部署并按下文配置环境变量后，`login` 返回当前账号是否管理员，
`update` 对缺少、伪造或过期会话返回 `FORBIDDEN` / `AUTH_EXPIRED`，不会再接受旧的 `EDIT_TOKEN`。

**`request 合法域名` 已验证通过，不需要自己备案**：在微信公众平台 → 开发设置 → 服务器域名
添加 `https://env-00jy72osv4i5.dev-hz.cloudbasefunction.cn`（只填域名，不带 `/city-api`、不带端口），
保存成功。依据：域名是 `cloudbasefunction.cn` 的子域，主域属支付宝云、已 ICP 备案
（uniCloud 官方文档明确写「使用 uniCloud 后开发者不再需要自己购买、备案域名，直接把云厂商域名填进小程序后台即可」），
备案按主域算、子域通用；该域名 TLS 证书由 DigiCert 签发、SAN 覆盖、`SSL certificate verify ok`。

> 腾讯云云开发环境已停用，小程序端不再依赖它：代码里已无 `wx.cloud`，
> 只剩 `wx.request` 走支付宝云网关。1.6.3 只删了死代码，功能不变，
> 需要时重新上传一次体验版即可。

以下为复现步骤：

1. **函数服务 → 函数列表 → 新建函数**：名称 `cityApi`，运行环境选 Node.js 18 或 20
   （SDK 要求 Node >= 16）。代码页签选「本地上传」，上传仓库里的
   `alipay-cloud/cityApi.zip`——包根目录直接是 `index.js` + `package.json` + `node_modules`
   （内含 `@alipay/faas-server-sdk@1.1.33`，约 3.6 MB，不依赖云端安装依赖），
   上传后点「发布」。若选「在线编辑」，把 `alipay-cloud/functions/cityApi/` 下两个文件的内容粘进去。
   打包产物被 `.gitignore` 排除；改过源码后重新生成：
   ```bash
   cd alipay-cloud/functions/cityApi && npm i
   zip -r ../../cityApi.zip index.js package.json node_modules
   ```
2. **函数配置 → 环境变量** → 配置下面四项；首次不知道自己的 `openid` 时，
   `ADMIN_OPENIDS` 先留空，此时登录可用但写入全部关闭：
   - `WECHAT_APPID`：微信公众平台 → 开发管理 → 开发设置里的 AppID
   - `WECHAT_APPSECRET`：同页的 AppSecret，只放云函数，不要发给他人或提交到仓库
   - `SESSION_SECRET`：在本机运行 `openssl rand -hex 32` 生成，结果只放云函数
   - `ADMIN_OPENIDS`：管理员 `openid`，多个用英文逗号分隔；首次可暂空
   修改环境变量后重新发布函数。旧的 `EDIT_TOKEN` 不再使用，验证新登录后可删除。
3. **测试页签先验证**：入参填 `{"action":"list"}` 点测试，返回 5 座城市即说明
   云函数与刚导入的 `city` 集合已连通。再测一次详情，把 `list` 里第一条的 `_id`
   原样填进去：`{"action":"detail","id":"map[$oid:67724cd33d029c4584001322]"}`，
   返回 1 条才算详情页能点开。**先做这一步**，别急着配网关，
   否则后面出问题分不清是数据库、函数还是网关的锅。
4. **环境管理 → 访问服务** → 打开 HTTP 访问 → 新建路由，路径如 `/city-api`，函数选 `cityApi`
   （官方文档：HTTP 访问服务目前只支持 POST，路由的「鉴权」功能还在维护中）
5. 复制「默认域名 + 触发路径」，得到 `ALIPAY_API_URL`（本次即上面那个值）
6. **微信公众平台 → 开发 → 开发设置 → 服务器域名**：把网关域名加进 `request 合法域名`
   —— 已实测保存成功，主域已备案无需自己备案；填域名即可，不要带路径或端口
7. 同页把 `https://city-1257850266.cos.ap-guangzhou.myqcloud.com` 加进 `downloadFile 合法域名`，
   供首页地图和详情页地图下载城市头像；COS 防盗链白名单还需允许 `https://servicewechat.com`，不能只放网页版域名。

**首次取得并配置管理员 `openid`**：

1. 先部署新版云函数和前端，保持 `ADMIN_OPENIDS` 为空，在微信开发者工具中编译并进入首页。
2. 控制台会打印 `当前微信 openid: ... 管理员: false`。复制这个 `openid`；它不是密码。
3. 把它填入云函数的 `ADMIN_OPENIDS`，保存并重新发布函数，然后重新编译小程序。
4. 控制台显示 `管理员: true`，首页长按卡片进入编辑页，做一次真实保存验证。
5. 验证成功后删除旧 `EDIT_TOKEN` 环境变量，再上传新的体验版 / 正式版。
   部署新版云函数但尚未配置白名单期间，写入会暂时关闭，这是预期行为。

### 安全边界

查询接口仍然公开，照片编辑只允许 `ADMIN_OPENIDS` 中的微信账号。云函数直接调用
微信 `jscode2session`，不信任客户端提交的 `openid`；会话签名密钥和微信 AppSecret 均不下发前端。
会话有效期 2 小时，撤销管理员可立即从白名单删除对应 `openid`，后续写请求会被拒绝。

如果 AppSecret 或 `SESSION_SECRET` 泄露，应立即在微信后台 / 云函数中更换。更换
`SESSION_SECRET` 会使所有现有会话失效。云函数仍应保留参数校验和最小写入范围；
HTTPS 只保护传输过程，不能代替身份鉴权。

### 两个不同的限制，别混在一起

**① 能不能请求**（备案 / 白名单）：`cloudbasefunction.cn` 主域已备案，子域已实测可直接加进
`request 合法域名`，见上面第 6 步。**这关不需要自己备案，已验证通过。**

**② 能不能长期稳定对外**：支付宝云自己把访问服务的默认域名标注为
「仅能支持测试使用，请勿用于线上生产」——这是平台政策风险（流量风控、域名可能回收），
跟备案无关。自己一个人看没问题；要长期公开分享，最终仍需绑自定义域名（那才要 ICP 备案）。

## 更新日志

见 [changeLog.md](changeLog.md)。

## 许可证

[MIT](LICENSE)
