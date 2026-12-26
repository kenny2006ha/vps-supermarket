"use strict";
// Vercel Serverless Function: GET /api/deals
// 以 data.json 为基线（价格/配置不自动改），只对有 buyUrl 的套餐抓商家页面
// 用关键词判断库存。结果在边缘缓存 1 天，vercel.json 里的 Cron 每天预热一次。
const baseline = require("../data.json");

const OUT_WORDS = ["out of stock", "sold out", "缺货", "售罄", "暂时缺货", "已售完"];
const IN_WORDS = ["in stock", "add to cart", "order now", "deploy now", "立即购买", "加入购物车", "立即订购"];
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function fetchPage(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
    });
    if (!res.ok) return { ok: false, status: res.status, text: "" };
    const text = (await res.text()).slice(0, 512 * 1024).toLowerCase();
    return { ok: true, status: res.status, text };
  } catch (e) {
    return { ok: false, status: 0, text: "", error: String(e && e.name ? e.name : e) };
  } finally {
    clearTimeout(timer);
  }
}

// 返回 "in" / "out" / null（判断不了）
function judgeStock(text) {
  const hasOut = OUT_WORDS.some((w) => text.includes(w));
  const hasIn = IN_WORDS.some((w) => text.includes(w));
  if (hasOut && !hasIn) return "out";
  if (hasIn && !hasOut) return "in";
  return null; // 都有或都没有：页面太泛，不下结论
}

async function buildDeals() {
  const checkedAt = new Date().toISOString();
  const urls = [...new Set(baseline.deals.map((d) => d.buyUrl).filter(Boolean))];
  const pages = new Map();
  await Promise.all(
    urls.map(async (u) => {
      const page = await fetchPage(u);
      pages.set(u, { ...page, verdict: page.ok ? judgeStock(page.text) : null });
    })
  );

  const deals = baseline.deals.map((d) => {
    if (!d.buyUrl) return { ...d, stockCheckedAt: null, stockSource: "baseline" };
    const page = pages.get(d.buyUrl);
    if (page && page.verdict) {
      return {
        ...d,
        stock: page.verdict,
        stockLabel:
          page.verdict === "in" ? "有货（自动核查）" : "缺货（自动核查）",
        stockCheckedAt: checkedAt,
        stockSource: "auto",
      };
    }
    return { ...d, stockCheckedAt: checkedAt, stockSource: "baseline" };
  });

  return {
    deals,
    generatedNote:
      "价格为基线核查快照（见每款核查日期），不自动改价；库存每天在 Vercel 内自动核查一次，标“自动核查”的为当日抓取判断，其余沿用基线。下单前请到商家页面复核。",
    stockCheckedAt: checkedAt,
  };
}

module.exports = async (req, res) => {
  try {
    const data = await buildDeals();
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=86400, stale-while-revalidate=3600"
    );
    res.status(200).json(data);
  } catch (e) {
    res.setHeader("Cache-Control", "public, s-maxage=300");
    res.status(200).json({ ...baseline, stockCheckedAt: null, error: String(e) });
  }
};

// 供本地测试直接调用核心逻辑
module.exports.buildDeals = buildDeals;
module.exports.judgeStock = judgeStock;
module.exports.fetchPage = fetchPage;
