"use strict";
const state = { deals: [], vendor: "", query: "", vendorQuery: "", onlyInStock: false, route: "", sort: "default" };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tierName = { cn2gia: "CN2 GIA", premium: "优化线", direct: "三网直连", ordinary: "普通线", nat: "NAT", unknown: "待核实" };

function priceText(d) {
  const unit = { month: "/月", quarter: "/季", half: "/半年" }[d.billing] || "/年";
  return "$" + d.priceUsd + unit;
}

function renderVendors() {
  const map = new Map();
  for (const d of state.deals) {
    const v = map.get(d.merchant) || { total: 0, inStock: 0 };
    v.total += 1;
    if (d.stock === "in") v.inStock += 1;
    map.set(d.merchant, v);
  }
  const allIn = state.deals.filter((d) => d.stock === "in").length;
  let html = `<button class="vendor ${state.vendor === "" ? "active" : ""}" data-vendor=""><span>全部厂商</span><span class="counts">${state.deals.length} / ${allIn} 有货</span></button>`;
  for (const [name, v] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "zh"))) {
    if (state.vendorQuery && !name.toLowerCase().includes(state.vendorQuery)) continue;
    html += `<button class="vendor ${state.vendor === name ? "active" : ""}" data-vendor="${esc(name)}"><span>${esc(name)}</span><span class="counts">${v.total} / ${v.inStock} 有货</span></button>`;
  }
  $("vendorList").innerHTML = html;
  for (const btn of document.querySelectorAll(".vendor")) {
    btn.addEventListener("click", () => { state.vendor = btn.dataset.vendor; render(); });
  }
}

function filtered() {
  let list = state.deals.filter((d) => {
    if (state.vendor && d.merchant !== state.vendor) return false;
    if (state.onlyInStock && d.stock !== "in") return false;
    if (state.route && d.routeTier !== state.route) return false;
    if (state.query) {
      const hay = [d.merchant, d.planName, d.routeLabel, d.location, d.region, d.cpu, d.ram].join(" ").toLowerCase();
      if (!hay.includes(state.query)) return false;
    }
    return true;
  });
  if (state.sort === "annualAsc") list = [...list].sort((a, b) => a.annualEquivUsd - b.annualEquivUsd);
  if (state.sort === "annualDesc") list = [...list].sort((a, b) => b.annualEquivUsd - a.annualEquivUsd);
  return list;
}

function badgeHtml(d) {
  if (!d.badge) return "";
  const cls = d.badge === "不推荐" ? "badge bad" : d.badge === "补货" ? "badge restock" : "badge";
  return `<span class="${cls}">${esc(d.badge)}</span>`;
}

function renderTable() {
  const list = filtered();
  $("resultLine").textContent = `共 ${list.length} 款${state.vendor ? " · " + state.vendor : ""}${state.onlyInStock ? " · 只看有货" : ""}`;
  if (!list.length) { $("tbody").innerHTML = `<tr><td colspan="7">没有符合条件的套餐，换个筛选试试。</td></tr>`; return; }
  $("tbody").innerHTML = list.map((d) => `<tr>
    <td><div class="merchant">${esc(d.merchant)}${badgeHtml(d)}</div><div class="plan">${esc(d.planName)}</div>
      <div class="sub">${d.dedicatedIpv4 == null ? "IPv4 待核实" : d.dedicatedIpv4 ? "独立 IPv4" : "无独立 IPv4"} · 续费：${esc(d.renewalLabel)}</div></td>
    <td>${esc(d.cpu)} · ${esc(d.ram)} · ${esc(d.disk)}<div class="sub">流量 ${esc(d.traffic)} · 带宽 ${esc(d.bandwidth)}</div></td>
    <td><span class="route tier-${esc(d.routeTier)}">${esc(tierName[d.routeTier] || d.routeTier)}</span><div class="sub">${esc(d.routeLabel)}</div></td>
    <td>${esc(d.location)}<div class="sub">${esc(d.region)}</div></td>
    <td><span class="price">${priceText(d)}</span><div class="sub">年化约 $${d.annualEquivUsd}<br>核查 ${esc(d.checkedDate)}</div></td>
    <td><span class="${d.stock === "in" ? "stock-in" : "stock-unknown"}">${d.stock === "in" ? "● 有货" : d.stock === "out" ? "● 缺货" : "● 待核实"}</span><div class="sub">${esc(d.stockLabel)}${d.stockCheckedAt ? `<br>库存核查 ${esc(d.stockCheckedAt.slice(0, 10))}` : ""}</div></td>
    <td>${d.buyUrl ? `<a class="buy" href="${esc(d.buyUrl)}" target="_blank" rel="noopener noreferrer">购买</a>` : `<span class="buy disabled">链接待核实</span>`}
      ${d.sourceUrl ? `<div class="sub"><a href="${esc(d.sourceUrl)}" target="_blank" rel="noopener noreferrer">来源</a></div>` : ""}</td>
  </tr>`).join("");
}

function renderTicker() {
  const items = state.deals.filter((d) => d.stock === "in")
    .map((d) => `${d.restocked ? "【补货】" : ""}${d.merchant} ${d.planName} · ${priceText(d)} · ${d.stockLabel}（核查 ${(d.stockCheckedAt || d.checkedDate).slice(0, 10)}）`);
  const text = items.length ? items.join("　✦　") : "暂无已确认有货的套餐";
  $("ticker").textContent = text + "　✦　" + text;
}

function render() { renderVendors(); renderTable(); }

async function init() {
  try {
    let data;
    try {
      const res = await fetch("/api/deals");
      if (!res.ok) throw new Error("api " + res.status);
      data = await res.json();
      if (!data.deals || !data.deals.length) throw new Error("api empty");
    } catch (e) {
      const res = await fetch("data.json");
      if (!res.ok) throw new Error("data.json " + res.status);
      data = await res.json();
    }
    state.deals = data.deals || [];
    const inCount = state.deals.filter((d) => d.stock === "in").length;
    const vendors = new Set(state.deals.map((d) => d.merchant)).size;
    $("stats").innerHTML = `${vendors} 家厂商 · ${state.deals.length} 款套餐 · <b>${inCount} 款确认有货</b>`;
    $("footNote").textContent = data.generatedNote || "";
    renderTicker();
    render();
  } catch (e) {
    $("tbody").innerHTML = `<tr><td colspan="7">数据加载失败：${esc(e.message)}</td></tr>`;
  }
}

$("search").addEventListener("input", (e) => { state.query = e.target.value.trim().toLowerCase(); renderTable(); });
$("vendorSearch").addEventListener("input", (e) => { state.vendorQuery = e.target.value.trim().toLowerCase(); renderVendors(); });
$("onlyInStock").addEventListener("change", (e) => { state.onlyInStock = e.target.checked; renderTable(); });
$("routeFilter").addEventListener("change", (e) => { state.route = e.target.value; renderTable(); });
$("sort").addEventListener("change", (e) => { state.sort = e.target.value; renderTable(); });
init();
