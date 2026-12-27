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
- 自动核查：`api/deals.js` 读取 `SOURCES` 里的商家分类页和接口（DediOne、GreenCloud、ZgoCloud、QQG.NET），解析价格和剩余台数，边缘缓存 30 分钟。分类页里的新套餐会自动出现。
- 价格/配置：改 `data.json` 后重新部署；同步改对应条目的 `checkedDate`。
- 限制：其他商家的页面读不到可靠的库存（需要验证、由脚本渲染或不公开），沿用 `data.json` 基线。
