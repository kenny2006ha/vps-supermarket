"use strict";
// Vercel Serverless Function: GET /api/deals
// 以 data.json 为基线（价格/配置不自动改），只对有 buyUrl 的套餐抓商家页面
// 按剩余台数或关键词判断库存。结果在边缘缓存 30 分钟，过期后由下一次访问触发刷新。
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
    const text = (await res.text()).slice(0, 512 * 1024);
    return { ok: true, status: res.status, text };
  } catch (e) {
    return { ok: false, status: 0, text: "", error: String(e && e.name ? e.name : e) };
  } finally {
    clearTimeout(timer);
  }
}

// 只保留页面上看得见的文字：脚本里常带 "out of stock" 之类的语言包，会造成误判
function visibleText(html) {
  return html
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

// 剩余台数：页面上只出现一个明确数值时才采用，多个不同数值说明分不清是哪款
function parseQty(text) {
  const found = new Set();
  for (const re of [/(?<![\d.,])(\d{1,6}) available\b/g, /库存\s*[:：]\s*(\d{1,6})(?![\d.,])/g]) {
    for (const m of text.matchAll(re)) found.add(Number(m[1]));
  }
  return found.size === 1 ? [...found][0] : null;
}

// stock 为 "in" / "out" / null（判断不了）
function judgeStock(html) {
  const text = visibleText(html);
  const qty = parseQty(text);
  if (qty !== null) return { stock: qty > 0 ? "in" : "out", qty };
  const hasOut = OUT_WORDS.some((w) => text.includes(w));
  const hasIn = IN_WORDS.some((w) => text.includes(w));
  if (hasOut && !hasIn) return { stock: "out", qty: null };
  if (hasIn && !hasOut) return { stock: "in", qty: null };
  return { stock: null, qty: null };
}

async function buildDeals() {
  const checkedAt = new Date().toISOString();
  // 只核查单品页：首页、活动列表页上有多款商品，分不清状态属于哪一款
  const urls = [...new Set(baseline.deals.filter((d) => d.singleProduct).map((d) => d.buyUrl))];
  const pages = new Map();
  await Promise.all(
    urls.map(async (u) => {
      const page = await fetchPage(u);
      pages.set(u, { ...page, verdict: page.ok ? judgeStock(page.text) : { stock: null, qty: null } });
    })
  );

  const deals = baseline.deals.map((d) => {
    const page = d.singleProduct ? pages.get(d.buyUrl) : null;
    if (!page || !page.verdict.stock) return { ...d, stockCheckedAt: null, stockSource: "baseline" };
    const { stock, qty } = page.verdict;
    const state = stock === "in" ? "有货" : "缺货";
    return {
      ...d,
      stock,
      qty,
      restocked: d.stock === "out" && stock === "in",
      stockLabel: qty === null ? `${state}（自动核查）` : `${state}，剩 ${qty} 台（自动核查）`,
      stockCheckedAt: checkedAt,
      stockSource: "auto",
    };
  });

  return {
    deals,
    generatedNote:
      "价格为基线核查快照（见每款核查日期），不自动改价；单品页的库存每 30 分钟左右自动核查一次（有访问时刷新），标“自动核查”的为抓取结果，其余沿用基线。下单前请到商家页面复核。",
    stockCheckedAt: checkedAt,
  };
}

module.exports = async (req, res) => {
  try {
    const data = await buildDeals();
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=1800, stale-while-revalidate=600"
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
module.exports.parseQty = parseQty;
