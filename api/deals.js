"use strict";
// Vercel Serverless Function: GET /api/deals
// 读取商家分类页，逐款解析价格和剩余台数；读不到的套餐沿用 data.json 基线。
// 结果在边缘缓存 30 分钟，过期后由下一次访问触发刷新。
const baseline = require("../data.json");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SOURCES = [
  { merchant: "DediOne", parser: "lagom", url: "https://dedione.com/store/special-vps-plans" },
  { merchant: "DediOne", parser: "lagom", url: "https://dedione.com/store/los-angeles-kvm-vps-cn2gia" },
  { merchant: "DediOne", parser: "lagom", url: "https://dedione.com/store/los-angeles-kvm-vps-cmin2-cuii" },
  { merchant: "GreenCloud", parser: "six", url: "https://greencloudvps.com/billing/store/budget-kvm-sale" },
  { merchant: "ZgoCloud", parser: "zgo", url: "https://clients.zgovps.com/index.php?/cart/los-angeles-amd-intel-vps/" },
  { merchant: "QQG.NET", parser: "mfcloud", url: "https://www.qqg.net/console/v1/product?page=1&limit=200" },
];

const CYCLES = { monthly: ["month", 12], quarterly: ["quarter", 4], "semi-annually": ["half", 2], annually: ["year", 1] };

const clean = (s) =>
  String(s || "").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const pick = (s, re) => { const m = s.match(re); return m ? clean(m[1]) : ""; };

// 按套餐起始标记切块，保证数量和价格只归属自己那一款
function blocks(html, startRe) {
  const starts = [...html.matchAll(startRe)].map((m) => m.index);
  return starts.map((s, i) => html.slice(s, starts[i + 1] === undefined ? s + 8000 : starts[i + 1]));
}

function item(name, priceText, cycleText, qtyText, href, pageUrl, extra) {
  const price = priceText.match(/\$\s*([\d,]+(?:\.\d+)?)/);
  const cycle = CYCLES[cycleText.toLowerCase()];
  if (!name || !price || !cycle) return null;
  const q = qtyText.match(/^(\d+)\s*(?:available|可用)/i);
  const qty = q ? Number(q[1]) : null;
  const priceUsd = Number(price[1].replace(/,/g, ""));
  return {
    name, priceUsd, billing: cycle[0],
    annualEquivUsd: Math.round(priceUsd * cycle[1] * 100) / 100,
    qty, stock: qty === 0 ? "out" : "in",
    url: href ? new URL(href, pageUrl).href : pageUrl,
    cpu: "", ram: "", disk: "", traffic: "", bandwidth: "", ...extra,
  };
}

const CN_CYCLES = { 月: "monthly", 季: "quarterly", 半年: "semi-annually", 年: "annually" };

const PARSERS = {
  // QQG.NET（魔方财务）：下单页由脚本渲染，改读它自己调用的公开商品接口
  mfcloud(body, url) {
    let list;
    try { list = JSON.parse(body).data.list; } catch (e) { return []; }
    if (!Array.isArray(list)) return [];
    return list.filter((p) => p.module === "mf_cloud").map((p) => {
      const name = clean(p.name);
      const group = clean(p.product_group_name_second);
      const spec = name.match(/(\d+)C(\d+)G/i);
      const it = item(name, `$${p.price}`, CN_CYCLES[p.cycle] || "", "", `/cart/goods.htm?id=${Number(p.id)}`, url, {
        cpu: spec ? `${spec[1]} 核` : "", ram: spec ? `${spec[2]} GB` : "",
        location: (group.match(/香港|洛杉矶/) || [""])[0], group,
      });
      if (!it) return null;
      // stock_control 为 0 表示商家没有启用库存限制，此时 qty 不代表剩余台数
      if (Number(p.stock_control) === 1) {
        it.qty = Number(p.qty);
        it.stock = it.qty > 0 ? "in" : "out";
      } else {
        it.unlimited = true;
      }
      return it;
    }).filter(Boolean);
  },
  // DediOne 使用的 WHMCS Lagom 主题
  lagom(html, url) {
    return blocks(html, /<div class="package[^"]*" id="product\d+"/g).map((b) => {
      const href = pick(b, /href="([^"]+)"[^>]*id="product\d+-order-button"/);
      if (!href) return null; // 没有订购按钮就不下结论
      return item(
        pick(b, /class="package-title">([\s\S]*?)<\/h3>/),
        pick(b, /class="price-amount">([\s\S]*?)<\/div>/),
        pick(b, /class="price-cycle[^"]*">([\s\S]*?)<\/div>/),
        pick(b, /class="package-qty">([\s\S]*?)<\/div>/),
        href, url,
        {
          cpu: pick(b, /<b>([^<]*CPU)<\/b>/), ram: pick(b, /<b>([^<]*)<\/b>\s*RAM/),
          disk: pick(b, /<b>([^<]*)<\/b>\s*SSD/), traffic: pick(b, /<b>([^<]*)<\/b>\s*Monthly Transfer/),
          bandwidth: pick(b, /<b>([^<]*)<\/b>\s*Port Speed/),
        }
      );
    }).filter(Boolean);
  },
  // GreenCloud 使用的 WHMCS 默认主题
  six(html, url) {
    return blocks(html, /<div class="product clearfix" id="product\d+"/g).map((b) => {
      const href = pick(b, /href="([^"]+)"[^>]*id="product\d+-order-button"/);
      if (!href) return null;
      const feature = (label) =>
        pick(b, new RegExp('class="feature-value">([^<]*)</span>\\s*' + label));
      return item(
        pick(b, /id="product\d+-name">([\s\S]*?)<\/span>/),
        pick(b, /class="price">([\s\S]*?)<\/span>/),
        pick(b, /class="price">[\s\S]*?<\/span>\s*(?:<br\s*\/?>\s*)?(Monthly|Quarterly|Semi-Annually|Annually)/),
        pick(b, /class="qty">([\s\S]*?)<\/span>/),
        href, url,
        { cpu: feature("CPU"), ram: feature("RAM"), disk: feature("Hard drive"), location: feature("Location") }
      );
    }).filter(Boolean);
  },
  // ZgoCloud（HostBill）：按钮上直接写 Out of stock
  zgo(html, url) {
    return blocks(html, /<form name="" action="" method="post"/g).map((b) => {
      const form = b.split("</form>")[0];
      const option = form.match(/<option value="a"[^>]*>\s*(\$[^<]*?)\s+Annually/);
      const button = form.match(/<button type="submit"[^>]*>([\s\S]*?)<\/button>/);
      if (!option || !button) return null;
      const it = item(pick(form, /<strong[^>]*>([\s\S]*?)<\/strong>/), option[1], "annually", "", null, url, {
        cpu: pick(form, /<li>\s*([^<]*?Cores?)\b/), ram: pick(form, /<li>\s*([^<]*?)\s*DDR\d RAM/),
        disk: pick(form, /<li>\s*([^<]*?SSD)\s*<\/li>/),
      });
      if (it && /out of stock/i.test(button[1])) { it.stock = "out"; it.qty = null; }
      return it;
    }).filter(Boolean);
  },
};

async function fetchPage(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
    });
    return res.ok ? (await res.text()).slice(0, 1024 * 1024) : "";
  } catch (e) {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

// 线路只按套餐名里明写的标识判断，认不出就标待核实
function route(name, group) {
  if (group) {
    if (/CN2/i.test(group)) return ["cn2gia", group];
    if (/9929/.test(group)) return ["premium", group];
    if (/直连/.test(group)) return ["direct", group];
    if (/BGP/i.test(group)) return ["ordinary", group];
    return ["unknown", group];
  }
  if (/CMIN2/i.test(name)) return ["premium", "CMIN2（按套餐名）"];
  if (/CN2/i.test(name)) return ["cn2gia", "CN2（按套餐名）"];
  if (/INTL/i.test(name)) return ["ordinary", "国际线路（按套餐名）"];
  return ["unknown", "线路待核实"];
}

const stockLabel = (it) =>
  it.unlimited ? "可订购，商家未设库存上限（自动核查）" : (it.stock === "in" ? "有货" : "缺货") + (it.qty === null ? "" : `，剩 ${it.qty} 台`) + "（自动核查）";

async function buildDeals() {
  const checkedAt = new Date().toISOString();
  const results = await Promise.all(
    SOURCES.map(async (src) => {
      const items = PARSERS[src.parser](await fetchPage(src.url), src.url);
      return items.map((it) => ({ ...it, merchant: src.merchant }));
    })
  );
  const found = results.flat();
  const failed = SOURCES.filter((_, i) => !results[i].length).map((s) => s.merchant);
  const used = new Set();

  const deals = baseline.deals.map((d) => {
    const it = found.find(
      (f) => !used.has(f) && f.merchant === d.merchant &&
        (f.url === d.buyUrl || (d.sourceName && f.name === d.sourceName))
    );
    if (!it) return { ...d, stockCheckedAt: null, stockSource: "baseline" };
    used.add(it);
    return {
      ...d,
      priceUsd: it.priceUsd, billing: it.billing, annualEquivUsd: it.annualEquivUsd,
      stock: it.stock, qty: it.qty, stockLabel: stockLabel(it),
      restocked: d.stock === "out" && it.stock === "in",
      checkedDate: checkedAt.slice(0, 10), stockCheckedAt: checkedAt, stockSource: "auto",
    };
  });

  let id = Math.max(...baseline.deals.map((d) => d.id));
  for (const it of found) {
    if (used.has(it)) continue;
    const [routeTier, routeLabel] = route(it.name, it.group);
    deals.push({
      id: ++id, merchant: it.merchant, planName: it.name,
      priceUsd: it.priceUsd, billing: it.billing, annualEquivUsd: it.annualEquivUsd,
      cpu: it.cpu || "CPU 待核实", ram: it.ram || "内存待核实", disk: it.disk || "硬盘待核实",
      traffic: it.traffic || "待核实", bandwidth: it.bandwidth || "待核实",
      location: it.location || "机房待核实", region: "", routeTier, routeLabel,
      dedicatedIpv4: null, renewalLabel: "待核实", badge: null,
      buyUrl: it.url, sourceUrl: null,
      stock: it.stock, qty: it.qty, stockLabel: stockLabel(it),
      checkedDate: checkedAt.slice(0, 10), stockCheckedAt: checkedAt, stockSource: "auto",
    });
  }

  return {
    deals,
    generatedNote:
      "标“自动核查”的套餐，价格和库存每 30 分钟左右读取一次（有访问时刷新），其余为基线快照。下单前请到商家页面复核。" +
      (failed.length ? ` 本次未读到：${[...new Set(failed)].join("、")}。` : ""),
    stockCheckedAt: checkedAt,
  };
}

module.exports = async (req, res) => {
  try {
    const data = await buildDeals();
    res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=600");
    res.status(200).json(data);
  } catch (e) {
    res.setHeader("Cache-Control", "public, s-maxage=300");
    res.status(200).json({ ...baseline, stockCheckedAt: null, error: String(e) });
  }
};

module.exports.buildDeals = buildDeals;
module.exports.PARSERS = PARSERS;
module.exports.SOURCES = SOURCES;
