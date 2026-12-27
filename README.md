# VPS 超市（静态站）

仿库存监控站的功能布局自研：左侧厂商列表（套餐数/有货数）、顶部补货播报、右侧产品库存表格、搜索、只看有货、按线路等级筛选、按年化价格排序。未复制任何第三方站点的代码、数据或文案。

## 文件
- `index.html` 页面结构
- `style.css` 样式
- `app.js` 筛选/排序/渲染逻辑（原生 JS，无框架依赖）
- `data.json` 18 款套餐数据（价格与库存为标注日期的核查快照，查不到的库存标“待核实”）

## 部署到 Vercel
1. 把本目录推到 GitHub 仓库，或在 Vercel 控制台 Import 该目录。
2. Framework Preset 选 **Other**，Root Directory 指向本目录，无需 Build Command，Output Directory 留空（根目录即静态文件）。
3. 部署后在 Vercel 项目 Settings → Domains 绑定自己的子域名，并按提示在 Cloudflare 加 CNAME。

## 更新数据
- 库存：`api/deals.js`（Vercel Serverless Function）在 Vercel 内核查标了 `singleProduct: true` 的单品页（优先读剩余台数，否则按关键词判断库存，价格不自动改），结果边缘缓存 30 分钟；`vercel.json` 的 Cron 每天 UTC 01:42（约北京时间 09:42）请求 `/api/deals` 预热。前端先读 `/api/deals`，失败回退 `data.json`。
- 价格/配置：改 `data.json` 后重新部署；同步改对应条目的 `checkedDate`。
- 限制：当前多数 `buyUrl` 是商家首页而非具体产品页，首页通常没有库存关键词，自动判断不了时会沿用基线库存并标注核查时间。要让自动核查真正生效，需把 `buyUrl` 换成具体产品/购物车页链接。
