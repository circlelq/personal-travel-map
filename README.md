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
- **小程序端**：支付宝小程序云，读写统一走 `cityApi` 云函数的 HTTP 访问服务；
  微信云开发那套（`wx.cloud` 直读 + `updateCityPhotos` 云函数）作为回退备用，见[切换后端](#切换后端到支付宝小程序云)
- **网页版**：仍是微信云开发（`wx.cloud` 那套在 Web SDK 下的等价实现）
- 腾讯云 COS 存放图片（广州，桶 `city-1257850266`），两套后端共用同一份图

## 目录结构

```
miniprogram/
├── app.js             wx.cloud 初始化与全局逻辑
├── app.json           页面注册与 tabBar
├── app.wxss           全局设计变量
├── cloudfunctions/
│   └── updateCityPhotos/  云函数：照片写入与管理员鉴权
├── utils/
│   ├── backend.js     后端切换开关与支付宝云 HTTP 调用封装
│   ├── db.js          数据访问层：分页拉全量与查询条件构造（按后端分发）
│   ├── admin.js       编辑权限与照片写入（按后端分发）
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
├── emas-to-cloudbase.js   EMAS 数据转成云开发能导入的 JSON Lines
└── migrate-city.js        旧格式数据迁移到新格式
web/                       网页版，仍读微信云开发的 city 集合（与小程序已不同源），详见 web/README.md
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

编辑只对管理员开放，判定在云函数里做，不在客户端：

- `city` 集合的权限是「所有用户可读，仅创建者可写」，客户端直连只读，写一律经云函数
- 写操作走云函数 `cloudfunctions/updateCityPhotos`，它用 `cloud.getWXContext().OPENID`
  取出调用者身份，比对云函数内的 `ADMIN_USER_IDS` 白名单后才写库。
  云函数里的数据库操作走管理端权限，不受集合权限规则限制。
- 首页会先问一次云函数「我是不是管理员」，不是就完全不显示编辑入口。

拿到自己 openid 的办法：小程序启动后控制台会打印一行 `云开发身份 xxx isAdmin: false`，
那串 `xxx` 就是要填进 `ADMIN_USER_IDS` 的值。同一小程序下 openid 固定，换手机不用重配。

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
2. 把 `app.js` 里的 `CLOUD_ENV` 换成自己的云开发环境 ID
3. 右键 `cloudfunctions` 目录 → 「选择想要上传的目标环境」，绑定同一个环境
4. 右键 `cloudfunctions/updateCityPhotos` → 「上传并部署：云端安装依赖」

前端已无 npm 依赖，不需要再执行「构建 npm」。

## 数据导入

云开发控制台导入功能有两个硬性要求，缺一个就会被拒：

1. 文件后缀必须是 `.json` 或 `.csv`（`.jsonl` 不行）
2. 内容是 **JSON Lines**：每行一个独立对象，不是 JSON 数组

另外，导入会先把文件传到云存储，所以环境里至少要有一个 Bucket，
否则会报 `No available bucket. Please create a bucket in Storage.`。

从 EMAS 迁过来的数据先用脚本摊平 `{$oid}` / `{$date}`（云开发要求 `_id` 是纯字符串，
嵌套对象会导致详情页路径变成 `[object Object]`）：

```bash
node scripts/emas-to-cloudbase.js <EMAS导出文件> -c city -o cloudbase-import
```

如果控制台始终导不进去，可以临时写一个云函数，把数据内联在函数里调用 `add()` 直接写库。
云函数走管理端权限，不经过云存储，也不受导入格式限制，用完删掉即可。

## 网页版

除了小程序，仓库里还有一份**纯静态网页**（`web/`），用 `@cloudbase/js-sdk` 直连
**微信云开发**的 `city` 集合。小程序端已切到支付宝小程序云（见[切换后端](#切换后端到支付宝小程序云)），
所以**两边的数据现在不同步**：网页版停留在 2026-11-24 迁移前的那份快照，
小程序里新编辑的照片只在支付宝云里。

| 页面 | 说明 |
| --- | --- |
| `web/index.html` | 全部城市，按最近到访排序的瀑布流 |
| `web/city.html?id=城市ID` | 城市详情：封面、概览、按景点分组的照片、全屏看图 |

它不是在浏览器里跑小程序，网页版本身也没有独立服务进程：页面用 `@cloudbase/js-sdk` 直接连微信云开发数据库，
照片分组的逻辑从 `miniprogram/utils/city.js` 整个搬到了 `web/assets/city.js`
（**两边必须同源**，改逻辑时记得同步，否则小程序和网页会渲染出不一样的结果）。
图片继续走 COS，没做任何迁移。

网页端**只读**，写操作仍然只能通过小程序走，`EDIT_TOKEN` 通道已预留。

上线前要在云开发控制台做两件事，缺一件页面就读不到数据：

1. **身份认证 → 登录方式 → 打开「匿名登录」**：网页没有账号体系，用匿名身份换一个临时凭证读库
2. **环境配置 → 安全来源 → Web 安全域名**：把访问域名加进白名单，本地调试加 `localhost:4173`

本地预览（ES Module 不能用 `file://` 打开，必须走 http）：

```bash
cd web
python3 -m http.server 4173
# 打开 http://localhost:4173
```

部署到 CloudBase 静态网站托管：在文件管理里上传 `web/` **目录里面的内容**
（`index.html`、`city.html`、`assets/`），不要把 `web` 这个文件夹本身传上去，
否则站点根目录会多一层，页面引用的 `/assets/*` 全部 404。索引文件保持默认的 `index.html`。
更多细节见 [web/README.md](web/README.md)。

> 默认给的 `*.tcloudbaseapp.com` 域名只适合自己看：浏览器首次访问会先弹一个「开发测试」风险提示页，
> 点「确定访问」后才进页面；官方文档也明确写了生产环境用默认域名可能因流量触发风控被关停。
> 要长期对外，得绑定**已备案的自定义域名**。

## 切换后端到支付宝小程序云

代码里有两套后端，**当前状态（2026-11-24）**：

| 端 | 文件 | `BACKEND` | 读的是 |
|---|---|---|---|
| 小程序 | `miniprogram/utils/backend.js` | `'alipay'` | 支付宝小程序云 `cityApi` 云函数 |
| 网页版 | `web/assets/config.js` | `'wechat'` | 微信云开发 `city` 集合 |

也就是说**两边的数据已经不再同步**：小程序里编辑的照片写进支付宝云，网页版仍读微信云那份旧数据。网页版暂不迁移，所以 `cloudbase.iife.js` 还得留着。要把网页版也切过去，改 `web/assets/config.js` 的两个值即可。

微信云开发时小程序端直读 `city` 集合；**支付宝小程序云的 NoSQL 不支持端上直连**，
读和写统一 POST 到云函数 `cityApi`（`alipay-cloud/functions/cityApi/`），按 `action`
分发 `list / detail / byName / search / check / update`。原先散在 `utils/db.js` 的
分页查询和 `updateCityPhotos` 的参数校验都搬到了这个云函数里；搜索的正则规则与
`utils/city.js` 的 `buildCityQueries` 保持一致，改一边要同步另一边。
页面代码不用感知后端，`normalizeCity` 和照片分组逻辑两边完全没动。

### 数据

`cloudbase-import/alipay-city.json` 是从微信云数据库实时导出的最新快照（JSON Lines，
5 座城市、含后来编辑的 `spot`）。这是**本地产物，不进仓库**——目录含 `_id` 与
`xsecToken`，被 `.gitignore` 有意排除。控制台 → 数据库 → `city` 集合 → 导入，选 **Insert**。

文件保留了原 `_id`（24 位字符串），详情页链接不会失效。若导入报主键类型冲突，
把每行的 `_id` 删掉让平台重新生成即可——列表会返回新 id，功能不受影响。
旧的 `cloudbase-import/city.1.json` 是迁移初期的快照，**没有 `spot` 字段**，别用它。

**注意 `_id` 会被改形态**：支付宝云导入时把 24 位十六进制字符串自动转成了 ObjectId，
控制台「测试」里看到的是 `map[$oid:67724cd33d029c4584001322]` 这样的字符串，
不再是导入文件里的纯 24 位。`cityApi` 的 `byId` 用 `idCore()` 抽出 24 位核心值比对，
两种形态互相查都能命中，**不需要为此重新导入数据**；前端链接直接用列表返回的 `_id` 即可。

### 部署状态与复现步骤

**已完成**：数据导入（5 座城市）、`cityApi` 云函数部署与发布、`EDIT_TOKEN` 环境变量、
访问服务 HTTP 路由。网关实测值：

```text
ALIPAY_API_URL = https://env-00jy72osv4i5.dev-hz.cloudbasefunction.cn/city-api
EDIT_TOKEN     = dfaefqewfsa        （云函数环境变量，前端同值）
```

网关已用 POST 逐个验证：`list` 返回 5 座城市、`detail`/`byName` 各 1 条、
`search` 拼音别名 `bj` → 北京、`check` 正确 token → `isAdmin: true` 错误 → `false`、
`update` 用假 id → `NOT_FOUND`、错误 token → `FORBIDDEN`（写路径没有碰到真实数据）。

**尚缺**：微信公众平台 → 开发设置 → `request 合法域名` 添加网关域名
`https://env-00jy72osv4i5.dev-hz.cloudbasefunction.cn`（只填域名，不带 `/city-api`、不带端口）。
这一步**待实测**：域名是 `cloudbasefunction.cn` 的子域，主域属支付宝云、已 ICP 备案
（uniCloud 官方文档明确写「使用 uniCloud 后开发者不再需要自己购买、备案域名，直接把云厂商域名填进小程序后台即可」，
并把 `{spaceId}.api-hz.cloudbasefunction.cn` 列为标准 `request 合法域名`）。
备案按主域算、子域通用，且实测该域名 TLS 证书由 DigiCert 签发、SAN 覆盖、`SSL certificate verify ok`，
所以大概率保存即通过，**不需要自己备案**。若后台仍拒绝，见下文「不备案的备选路径」。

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
2. **函数配置 → 环境变量** → 加 `EDIT_TOKEN`，值自己起一个长随机串
3. **测试页签先验证**：入参填 `{"action":"list"}` 点测试，返回 5 座城市即说明
   云函数与刚导入的 `city` 集合已连通。再测一次详情，把 `list` 里第一条的 `_id`
   原样填进去：`{"action":"detail","id":"map[$oid:67724cd33d029c4584001322]"}`，
   返回 1 条才算详情页能点开。**先做这一步**，别急着配网关，
   否则后面出问题分不清是数据库、函数还是网关的锅。
4. **环境管理 → 访问服务** → 打开 HTTP 访问 → 新建路由，路径如 `/city-api`，函数选 `cityApi`
   （官方文档：HTTP 访问服务目前只支持 POST，路由的「鉴权」功能还在维护中）
5. 复制「默认域名 + 触发路径」，得到 `ALIPAY_API_URL`（本次即上面那个值）
6. **微信公众平台 → 开发 → 开发设置 → 服务器域名**：把网关域名加进 `request 合法域名`
   —— 本次**待实测**，主域已备案，通常可直接保存；填域名即可，不要带路径或端口
7. （网页版不迁移，以下两步本次不需要）安全配置 → 云函数安全配置 → 安全来源加网页域名；
   COS 防盗链白名单加新站点域名。哪天把网页版也切过去，这两步必须补上，否则 H5 被跨域拦、图片全裂

### 安全边界

`EDIT_TOKEN` 写在前端代码里，能被反编译拿到；访问服务的鉴权又还在维护中。
所以这**不是强鉴权**，只是把随手乱写挡在外面。对公开只读的个人相册够用，
别拿这套存敏感数据。要强鉴权得等访问服务的鉴权能力，或把写操作留在有身份的通道。

### 回退

把 `miniprogram/utils/backend.js` 的 `BACKEND` 改回 `'wechat'` 即可，数据不用动，
也不需要重新部署云函数。注意回退后小程序读的是微信云那份旧数据，
迁移后在支付宝云里做的编辑不会带过去。

### 两个不同的限制，别混在一起

**① 能不能请求**（备案 / 白名单）：`cloudbasefunction.cn` 主域已备案，子域通常可直接加进
`request 合法域名`，见上面第 6 步。这关大概率不需要自己备案。

**② 能不能长期稳定对外**：支付宝云自己把访问服务的默认域名标注为
「仅能支持测试使用，请勿用于线上生产」——这是平台政策风险（流量风控、域名可能回收），
跟备案无关。自己一个人看没问题；要长期公开分享，最终仍需绑自定义域名（那才要 ICP 备案）。

### 不备案的备选路径

按代价从小到大：

1. **开发者工具 / 体验版调试**：勾选「不校验合法域名」，或手机体验版打开调试模式。
   只解决调试与个人自用，正式版和分享给别人都不行。
2. **微信云函数做中转**（不备案且正式版可用的唯一稳妥解）：小程序端改回
   `wx.cloud.callFunction` —— 这是微信内部通道，**不受合法域名约束**；云函数里用
   `https.request` 转发到支付宝云网关 —— 服务端发请求没有小程序域名白名单这回事，
   微信云函数默认可访问公网。现成的 `updateCityPhotos` 可改造成 `cityProxy`。
   代价：保留微信云开发环境（网页版本来也在用）、多一跳、`backend.js` 要改。
3. **换用支付宝云官方 callFunction 通道**：官方文档明确列出
   `{spaceId}.api-hz.cloudbasefunction.cn` 可填进合法域名。若 `dev-hz` 被拒而 `api-hz` 能加，
   可换通道，但要引 `@alipay/faas-web-sdk` 并配 secretId/secretKey，改造量比 2 大。

**明确不行**：`web-view`（业务域名要求更严，个人主体也不开放）、`connectSocket`
（socket 合法域名同样要备案）、改 DNS / 用 IP / URL 里带路径（域名是平台发的，控制不了）。

## 更新日志

见 [changeLog.md](changeLog.md)。

## 许可证

[MIT](LICENSE)
