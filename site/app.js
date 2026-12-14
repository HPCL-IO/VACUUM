"use strict";
{
const D = window.VACUUM_DATA;
const SVGNS = "http://www.w3.org/2000/svg";
// what the button says, and what a sentence calls it
const TESTS = { plaintext: "Plaintext ×16", unpipelined: "Plaintext ×1", json: "JSON" };
const CALLED = { plaintext: "pipelined plaintext", unpipelined: "unpipelined plaintext", json: "JSON" };
const $ = sel => document.querySelector(sel);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
// where the results live, the way the page's own link to them says it
const DATA = $(".foot a").getAttribute("href").replace(/[^/]*$/, "");

// ------------------------------------------------------------------ helpers

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false || kid === "") continue;
    e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
function s(tag, attrs, ...kids) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return e;
}
const sig = (x, d = 3) => Number(x.toPrecision(d)).toLocaleString("en-US");
function big(n) {
  if (n == null) return "—";
  const a = Math.abs(n);
  if (a >= 1e9) return sig(n / 1e9) + "B";
  if (a >= 1e6) return sig(n / 1e6) + "M";
  if (a >= 1e4) return sig(n / 1e3) + "K";
  return Math.round(n).toLocaleString("en-US");
}
const int = n => n == null ? "—" : Math.round(n).toLocaleString("en-US");
const fix = (n, d = 2) => n == null ? "—" : n.toFixed(d);
const pct = (x, d = 0) => x == null ? "—" : (x * 100).toFixed(d) + "%";
function niceTicks(max, want = 5) {
  if (!(max > 0)) return [0, 1];
  const raw = max / want;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(st => st >= raw);
  const t = [];
  for (let v = 0; v < max + step * 0.999; v += step) t.push(+v.toPrecision(12));
  return t;
}

// the device you picked in red, every other one in grey: ten hues and more
// can't be told apart, and the field grows with every pull request
const cssCol = name => name === device ? "var(--sel)" : "var(--oth)";
const NAMES = Object.keys(D ? D.entries : {}).sort();
// colours live on .vac, so the probe that resolves them for the canvas has to sit inside it
const probe = h("i", { style: "display:none" });
$("#vac").append(probe);
function resolved(v) {
  probe.style.color = v;
  return getComputedStyle(probe).color;
}
const info = name => D.entries[name] || { display: name };
const meta = name => [info(name).language, info(name).engine].filter(Boolean).join(", ");

// ------------------------------------------------------------------ tooltip

const tip = $("#tip");
function showTip(lines, x, y) {
  tip.replaceChildren(...lines.map(l => l.title
    ? h("div", { class: "k" }, l.title)
    : h("div", { class: "ln" }, l.color ? h("i", { style: `background:${l.color}` }) : null,
        h("span", { class: "v" }, l.value), h("span", { class: "k" }, l.label))));
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(x + 16, innerWidth - r.width - 12)) + "px";
  tip.style.top = (y + 18 + r.height > innerHeight ? y - r.height - 12 : y + 18) + "px";
}
const hideTip = () => { tip.hidden = true; };
function hover(node, lines) {
  node.addEventListener("pointermove", ev => showTip(lines(), ev.clientX, ev.clientY));
  node.addEventListener("pointerleave", hideTip);
  node.addEventListener("focus", () => { const r = node.getBoundingClientRect(); showTip(lines(), r.left + 20, r.bottom - 10); });
  node.addEventListener("blur", hideTip);
}

// ------------------------------------------------------------------ data

const st = D && D.settings || {};
const CORES = st.cores || [1];
const K1 = CORES[0];
const headline = D && D.headline || [];
const tests = Object.keys(TESTS).filter(t => headline.some(r => r.test === t));
let test = tests[0];
let device = null;

const ranked = t => headline.filter(r => r.test === t).sort((a, b) => (b.vrps || 0) - (a.vrps || 0));
const row = (name, t = test) => headline.find(r => r.entry === name && r.test === t);
const cell = (name, t, k, conns) => (D.results || []).find(c => c.entry === name && c.test === t && c.k === k && c.conns === conns);
const bestCell = (name, t = test) => { const r = row(name, t); return r && cell(name, t, r.k, r.conns); };
const userOnly = () => !!(D.counters && D.counters.user_only);
const cyclesOf = r => r.cycles_per_req != null ? r.cycles_per_req : r.cycles_user_per_req;

// ------------------------------------------------------------------ header and front page

function header() {
  const d = new Date(D.date);
  const day = d.toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  $("#doc").textContent = `VAC-${D.id}, ${day}`;
  $("#foot-doc").textContent = `VRPS-256 datasheet, VAC-${D.id}`;
  $("#tests").replaceChildren(...tests.map(t => h("button", {
    role: "radio", "aria-checked": String(t === test), onclick: () => { test = t; render(); remember(); },
  }, TESTS[t])));
}

function front() {
  const rs = ranked(test);
  const f = $("#finding");
  if (!rs.length) { f.textContent = "No results for this test."; $("#kpis").replaceChildren(); return; }
  const [a, b] = rs;
  const z = rs[rs.length - 1];
  const tie = b && level(a, b);
  f.replaceChildren(
    h("b", {}, info(a.entry).display), ` leads ${CALLED[test]} at `, h("b", {}, `${big(a.vrps)} VRPS`),
    b ? (tie ? `, level with ${info(b.entry).display}: their runs can't tell them apart` : `, ${gap(a.vrps / b.vrps - 1)} ahead of ${info(b.entry).display}`) : "",
    rs.length > 2 ? `. ${info(z.entry).display} is last with ${big(z.vrps)}.` : ".");
}

// Two headline rows are level unless their runs say otherwise: an exact
// one-sided rank test (Mann-Whitney) of the higher median's runs against the
// other's, at 5%. Whether the slowest and fastest runs overlap is no test:
// more runs widen both ranges, so more data would mean more ties. Files
// without single runs fall back to that, for want of anything better.
function level(x, y) {
  const mx = (cell(x.entry, x.test, x.k, x.conns) || {}).median || {};
  const my = (cell(y.entry, y.test, y.k, y.conns) || {}).median || {};
  const a = mx.vrps_runs, b = my.vrps_runs;
  if (!(a && a.length && b && b.length))
    return mx.vrps_min != null && my.vrps_max != null && mx.vrps_min <= my.vrps_max && my.vrps_min <= mx.vrps_max;
  return (mx.vrps >= my.vrps ? rankP(a, b) : rankP(b, a)) > 0.05;
}

// chance that runs drawn from one spread would put xs at least this far above ys
function rankP(xs, ys) {
  const pool = xs.concat(ys), n = xs.length, all = pool.length;
  const u = pick => {
    let s = 0;
    for (let i = 0; i < all; i++) if (pick[i]) for (let j = 0; j < all; j++) if (!pick[j])
      s += pool[i] > pool[j] ? 1 : pool[i] === pool[j] ? 0.5 : 0;
    return s;
  };
  const seen = u(pool.map((_, i) => i < n));
  if (all > 16) {
    // normal approximation where every split would be too many
    const m = all - n, mean = n * m / 2, sd = Math.sqrt(n * m * (all + 1) / 12);
    const z = (seen - 0.5 - mean) / sd;
    return 0.5 * erfc(z / Math.SQRT2);
  }
  let hit = 0, total = 0;
  const pick = new Array(all).fill(false);
  const walk = (from, left) => {
    if (!left) { total++; if (u(pick) >= seen) hit++; return; }
    for (let i = from; i <= all - left; i++) { pick[i] = true; walk(i + 1, left - 1); pick[i] = false; }
  };
  walk(0, n);
  return hit / total;
}

function erfc(x) {
  const t = 1 / (1 + 0.5 * Math.abs(x));
  const r = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}

// a gap under 1% reads as 0% with no decimals, and "0% ahead" says nothing
const gap = x => pct(x, x < 0.01 ? 1 : 0);
function place(name) {
  const rs = ranked(test);
  const i = rs.findIndex(r => r.entry === name);
  if (i < 0) return "";
  const of = `#${i + 1} of ${rs.length}`;
  if (rs.length < 2) return of;
  if (i === 0) return level(rs[0], rs[1]) ? `${of}, tied with ${info(rs[1].entry).display}`
    : `${of}, ${gap(rs[0].vrps / rs[1].vrps - 1)} ahead of ${info(rs[1].entry).display}`;
  return level(rs[i], rs[0]) ? `${of}, tied with ${info(rs[0].entry).display}`
    : `${of}, ${gap(1 - rs[i].vrps / rs[0].vrps)} behind ${info(rs[0].entry).display}`;
}

function kpis() {
  const r = device && row(device);
  if (!r) { $("#kpis").replaceChildren(); return; }
  const name = info(device).display;
  const rs = ranked(test);
  const i = rs.findIndex(x => x.entry === device);
  const cyc = cyclesOf(r);
  $("#kpis").replaceChildren(
    h("div", { class: "kpi" }, h("b", {}, big(r.vrps)), h("span", {}, `VRPS, ${name}`)),
    h("div", { class: "kpi" }, h("b", {}, `#${i + 1}`), h("span", {}, place(device).replace(/^#\d+ /, ""))),
    h("div", { class: "kpi" }, h("b", {}, cyc != null ? int(cyc) : "—"),
      h("span", {}, `cycles per request${r.cycles_per_req == null ? ", user space" : ""}`)),
    h("div", { class: "kpi" }, h("b", {}, big(r.rps / r.k)), h("span", {}, "req/s on one real core")));
}

// the bar at the top says what is selected once the tiles have scrolled away
function readout() {
  const r = device && row(device);
  $("#now").replaceChildren(...(r ? [h("i", { style: `background:${cssCol(device)}` }),
    h("b", {}, `${big(r.vrps)} VRPS`), h("span", {}, `#${ranked(test).findIndex(x => x.entry === device) + 1} of ${ranked(test).length}`)] : []));
}

// the address keeps the pick, so a link opens the page on it
const remember = () => history.replaceState(null, "", `#${test}/${device}`);

// ------------------------------------------------------------------ the chip

const chip = (() => {
  const cv = $("#die");
  const ctx = cv.getContext("2d");
  const N = 256;
  const heat = new Float32Array(N);
  let cells = [];
  let bg = null;
  let S = 0;
  let dpr = 1;
  let rate = 0;
  let col = "rgb(255,0,0)";
  let acc = 0;
  let count = 0;
  let last = 0;
  let lastText = 0;
  let running = false;
  let visible = true;
  const tick = $("#ticker");

  function geometry() {
    const L = S * 0.034;
    const pkg = { x: L, y: L, w: S - 2 * L };
    const Dd = S * 0.6;
    const die = { x: (S - Dd) / 2, y: (S - Dd) / 2 + S * 0.012, w: Dd };
    const m = Dd * 0.045, g = Dd * 0.022, io = Dd * 0.13;
    const half = (Dd - 2 * m - io - 2 * g) / 2;
    const cw = (Dd - 2 * m - 3 * g) / 4, ch = (half - g) / 2;
    const ccds = [];
    for (let band = 0; band < 2; band++) {
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          const y0 = band === 0 ? die.y + m + r * (ch + g) : die.y + m + half + g + io + g + r * (ch + g);
          ccds.push({ x: die.x + m + c * (cw + g), y: y0, w: cw, h: ch });
        }
      }
    }
    // each chiplet: two cores, a strip of L3, two cores; four rows
    cells = [];
    for (const c of ccds) {
      const p = c.w * 0.07, l3 = c.w * 0.16, cg = c.w * 0.035;
      const coreW = (c.w - 2 * p - l3 - 2 * cg) / 4;
      const coreH = (c.h - 2 * p - 3 * cg) / 4;
      c.l3 = { x: c.x + p + 2 * coreW + 1.5 * cg, y: c.y + p, w: l3 - cg, h: c.h - 2 * p };
      for (let r = 0; r < 4; r++) {
        for (let k = 0; k < 4; k++) {
          const x = c.x + p + k * (coreW + cg) + (k >= 2 ? l3 - cg : 0);
          cells.push({ x, y: c.y + p + r * (coreH + cg), w: coreW, h: coreH });
        }
      }
    }
    return { L, pkg, die, io: { x: die.x + m, y: die.y + m + half + g, w: Dd - 2 * m, h: io }, ccds };
  }

  function paintStatic() {
    const { L, pkg, die, io, ccds } = geometry();
    bg = document.createElement("canvas");
    bg.width = cv.width;
    bg.height = cv.height;
    const c = bg.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // leads, 20 a side
    const n = 20, span = pkg.w * 0.84, pitch = span / n, lw = pitch * 0.46, off = (pkg.w - span) / 2 + pitch / 2;
    c.fillStyle = "#c4c8ce";
    for (let i = 0; i < n; i++) {
      const p = pkg.x + off + i * pitch - lw / 2;
      c.fillRect(p, 0.6, lw, L + 2);
      c.fillRect(p, S - L - 2, lw, L + 1.4);
      c.fillRect(0.6, p, L + 2, lw);
      c.fillRect(S - L - 2, p, L + 1.4, lw);
    }
    // package body
    const body = c.createLinearGradient(0, pkg.y, 0, pkg.y + pkg.w);
    body.addColorStop(0, "#2d2e32");
    body.addColorStop(1, "#222326");
    c.fillStyle = body;
    c.beginPath();
    c.roundRect(pkg.x, pkg.y, pkg.w, pkg.w, S * 0.012);
    c.fill();
    c.strokeStyle = "#3a3b40";
    c.lineWidth = 1;
    c.stroke();
    // pin 1
    c.fillStyle = "#1b1c1e";
    c.beginPath();
    c.arc(pkg.x + S * 0.055, pkg.y + S * 0.055, S * 0.013, 0, 7);
    c.fill();
    c.strokeStyle = "#3d3e43";
    c.stroke();
    // laser marking
    const fs = Math.max(9, S * 0.032);
    c.fillStyle = "#8e9198";
    c.font = `600 ${fs}px "JetBrains Mono", Consolas, monospace`;
    c.textAlign = "center";
    c.fillText("VRPS-256", S / 2, die.y - S * 0.06);
    c.font = `500 ${fs * 0.78}px "JetBrains Mono", Consolas, monospace`;
    c.fillText((device ? info(device).display : "").toUpperCase(), S / 2, die.y - S * 0.027);
    c.fillText(`${D.machine.cpus}T HOST  ${D.id}`, S / 2, die.y + die.w + S * 0.05);
    c.fillText("MEASURED IN A VACUUM", S / 2, die.y + die.w + S * 0.083);
    // cavity and die
    c.fillStyle = "#141518";
    c.fillRect(die.x - S * 0.016, die.y - S * 0.016, die.w + S * 0.032, die.w + S * 0.032);
    const si = c.createLinearGradient(die.x, die.y, die.x + die.w, die.y + die.w);
    si.addColorStop(0, "#3a3640");
    si.addColorStop(0.55, "#2f3238");
    si.addColorStop(1, "#353a3a");
    c.fillStyle = si;
    c.fillRect(die.x, die.y, die.w, die.w);
    // I/O die with its PHY lanes
    c.fillStyle = "#43464d";
    c.fillRect(io.x, io.y, io.w, io.h);
    c.fillStyle = "#565a62";
    const lanes = Math.floor(io.w / 5);
    for (let i = 0; i < lanes; i++) {
      const x = io.x + 2 + i * (io.w - 4) / lanes;
      c.fillRect(x, io.y + 2, 1.2, io.h * 0.18);
      c.fillRect(x, io.y + io.h - 2 - io.h * 0.18, 1.2, io.h * 0.18);
    }
    c.fillStyle = "#3a3d43";
    c.fillRect(io.x + io.w * 0.3, io.y + io.h * 0.32, io.w * 0.4, io.h * 0.36);
    // chiplets
    for (const d of ccds) {
      c.fillStyle = "#26282d";
      c.fillRect(d.x, d.y, d.w, d.h);
      c.strokeStyle = "#4b4f57";
      c.strokeRect(d.x + 0.5, d.y + 0.5, d.w - 1, d.h - 1);
      c.fillStyle = "#34373e";
      c.fillRect(d.l3.x, d.l3.y, d.l3.w, d.l3.h);
      c.fillStyle = "#3e424a";
      for (let y = d.l3.y + 1.5; y < d.l3.y + d.l3.h - 1; y += 3) c.fillRect(d.l3.x + 1, y, d.l3.w - 2, 1);
    }
    for (const k of cells) {
      c.fillStyle = "#1c1e22";
      c.fillRect(k.x, k.y, k.w, k.h);
      c.fillStyle = "#2c2f35";
      c.fillRect(k.x, k.y, k.w, 1);
    }
  }

  function draw(now) {
    if (!cells.length) return;
    // the odometer keeps true time even when the browser throttles frames
    const real = Math.max(0, (now - last) / 1000 || 0);
    const dt = Math.min(0.1, real);
    last = now;
    if (!reduced.matches) {
      acc += rate / 1e6 * dt;
      while (acc >= 1) { acc -= 1; heat[(Math.random() * N) | 0] = 1; }
      const k = Math.exp(-dt / 0.22);
      for (let i = 0; i < N; i++) heat[i] *= k;
      count += rate * real;
      if (now - lastText > 60) { tick.textContent = Math.floor(count).toLocaleString("en-US"); lastText = now; }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (bg) ctx.drawImage(bg, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = col;
    for (let i = 0; i < N; i++) {
      const v = heat[i];
      if (v < 0.02) continue;
      const c = cells[i];
      ctx.globalAlpha = 0.25 * v;
      ctx.fillRect(c.x - 2, c.y - 2, c.w + 4, c.h + 4);
      ctx.globalAlpha = Math.min(1, 0.15 + v);
      ctx.fillRect(c.x, c.y, c.w, c.h);
    }
    ctx.globalAlpha = 1;
    const c0 = cells[0];
    if (c0) {
      ctx.strokeStyle = "#ff5145";
      ctx.lineWidth = 2;
      ctx.strokeRect(c0.x - 2.5, c0.y - 2.5, c0.w + 5, c0.h + 5);
    }
  }

  function loop(now) {
    if (!running) return;
    draw(now);
    requestAnimationFrame(loop);
  }
  function start() {
    if (running || reduced.matches || !visible) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(loop);
  }
  function stop() { running = false; }

  function still() {
    // with motion off the chip shows a still: brightness by VRPS against the best
    if (!reduced.matches) return;
    const top = Math.max(...ranked(test).map(r => r.vrps || 0), 1);
    heat.fill(0.15 + 0.7 * rate / top);
    $(".odo").replaceChildren(`With ${device ? info(device).display : "this device"} on it this chip answers `, h("b", {}, big(rate)), " requests a second");
  }
  function resize() {
    const r = cv.getBoundingClientRect();
    if (!r.width) return;
    dpr = Math.min(2, devicePixelRatio || 1);
    S = r.width;
    cv.width = Math.round(S * dpr);
    cv.height = Math.round(S * dpr);
    paintStatic();
    still();
    draw(performance.now());
  }
  const sizer = new ResizeObserver(resize);
  sizer.observe(cv);
  const watcher = new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) start(); else stop(); });
  watcher.observe(cv);
  reduced.addEventListener("change", () => { stop(); resize(); start(); });
  return {
    set(name) {
      const r = row(name);
      rate = r ? r.vrps || 0 : 0;
      col = resolved(cssCol(name));
      count = 0;
      acc = 0;
      $("#since").textContent = `you put ${info(name).display} on it`;
      if (S) { paintStatic(); still(); draw(performance.now()); }
      start();
    },
    recolour() { if (device) col = resolved(cssCol(device)); },
  };
})();

function picker() {
  const rs = ranked(test);
  $("#devices").replaceChildren(...rs.map(r => h("button", {
    role: "radio", "aria-checked": String(r.entry === device), "data-e": r.entry,
    onclick: () => { setDevice(r.entry); remember(); },
  }, h("i"), info(r.entry).display)));
}

function setDevice(name) {
  if (name === device) return;
  device = name;
  chip.set(name);
  for (const b of $("#devices").children) b.setAttribute("aria-checked", String(b.dataset.e === name));
  for (const r of document.querySelectorAll(".row[data-e]")) r.classList.toggle("on", r.dataset.e === name);
  $("#vac").style.setProperty("--dev", cssCol(name));
  kpis();
  readout();
  spec();
  typical();
  dissection();
}

// ------------------------------------------------------------------ comparison

function standings() {
  const rs = ranked(test);
  const box = $("#standings");
  const top = Math.max(...rs.map(r => {
    const c = cell(r.entry, test, r.k, r.conns);
    return Math.max(r.vrps || 0, c && c.median.vrps_max || 0);
  }), 1);
  const last = CORES[CORES.length - 1];
  box.replaceChildren(
    h("div", { class: "row head" }, h("span", {}, "#"), h("span", {}, "Device"), h("span", {}, "VRPS, median of runs; ticks mark the slowest and fastest run"),
      h("span", {}, "VRPS"), h("span", {}, "cycles/req"), h("span", {}, `${last} cores`)),
    ...rs.map((r, i) => {
      const c = cell(r.entry, test, r.k, r.conns);
      const m = c ? c.median : {};
      const lo = m.vrps_min, hi = m.vrps_max;
      const sc = r.scaling && r.scaling[String(last)];
      const bar = h("div", { class: "bar", style: `width:${(r.vrps / top) * 100}%` });
      if (lo != null && hi != null && hi > lo) {
        bar.append(h("span", { class: "rng", style: `left:${(lo / r.vrps) * 100}%;width:${((hi - lo) / r.vrps) * 100}%` }));
      }
      const pick = () => { setDevice(r.entry); remember(); };
      const el = h("div", {
        class: "row" + (r.entry === device ? " on" : ""), "data-e": r.entry, tabindex: 0, role: "button",
        "aria-label": `${info(r.entry).display}, ${big(r.vrps)} VRPS, select it`,
        onclick: pick, onkeydown: ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(); } },
      },
        h("span", { class: "rank" }, i + 1),
        h("span", { class: "dev" }, h("b", {}, h("i"), info(r.entry).display), h("span", {}, meta(r.entry))),
        h("div", { class: "track" }, bar),
        h("span", { class: "num" }, big(r.vrps)),
        h("span", { class: "num sm" }, int(cyclesOf(r))),
        h("span", { class: "num sm" }, sc ? pct(sc.efficiency) : "—"));
      hover(el, () => [
        { value: big(r.vrps), label: "VRPS, median" },
        ...(lo != null ? [{ value: `${big(lo)} to ${big(hi)}`, label: `over ${m.reps || "the"} runs` }] : []),
        { value: big(r.rps / r.k), label: "req/s on the real core" },
        { title: `${r.conns} connections, server core ${pct(r.util)} busy` },
      ]);
      return el;
    }));
  const lowUtil = rs.filter(r => r.util != null && r.util < 0.9);
  $("#standings-note").textContent =
    `Cycles per request ${userOnly() ? "count user space only on this machine. " : "include the kernel. "}` +
    `The last column is throughput on ${last} cores as a share of ${last} × one core. Click a device to see its characteristics below and put it on the chip.` +
    (lowUtil.length ? ` ${lowUtil.map(r => info(r.entry).display).join(", ")} did not keep the core busy (under 90%), so wrk, not the server, set the pace there.` : "");
}

// ------------------------------------------------------------------ specifications

function dsTable(el, head, rows) {
  const val = v => typeof v === "object" && v && "v" in v ? v.v : v;
  const cls = (v, i) => typeof v === "object" && v && v.cls ? v.cls : (i ? "n" : "");
  el.replaceChildren(
    h("thead", {}, h("tr", {}, head.map(x => h("th", { scope: "col" }, x)))),
    h("tbody", {}, rows.map(r => r.group
      ? h("tr", { class: "grp" }, h("td", { colspan: head.length }, r.group))
      : h("tr", {}, r.map((v, i) => h("td", { class: cls(v, i) }, val(v)))))));
}

function spec() {
  const conns = Math.max(...(st.conns_per_core || [0]));
  const amr = [
    ["Connections per server core", int(conns), "the most tested"],
    ["Server cores", int(Math.max(...CORES)), `of ${D.machine.cpus}; wrk gets the rest`],
    ["Pipeline depth, plaintext ×16", int(st.depth), "requests per write; 1 in the other tests"],
  ];
  for (const n of NAMES) for (const [p, v, note] of info(n).limits || []) amr.push([`${p}, ${info(n).display}`, v, note]);
  dsTable($("#amr"), ["PARAMETER", "VALUE", "NOTE"], amr.map(([a, b, c]) => [a, { v: b, cls: "n typ" }, { v: c, cls: "cond" }]));
  const m = D.machine;
  const cm = D.counters;
  dsTable($("#roc"), ["CONDITION", "VALUE"], [
    ["Host CPU", { v: m.cpu, cls: "cond" }],
    ["Logical CPUs", m.cpus_total && m.cpus_total !== m.cpus ? `${m.cpus} of ${m.cpus_total}` : m.cpus],
    ["Linux kernel", m.kernel],
    ["Virtual machine", m.virtualized ? "yes" : "no"],
    ["Run per point", `${st.duration_s} s × ${st.reps}, after ${st.warmup_s} s warm-up`],
    ["Counters", { v: !cm ? "none" : cm.mode === "cpu" ? "CPU-wide, user and kernel" : `server threads${cm.user_only ? ", user space only" : ""}`, cls: "cond" }],
  ]);

  const r = device && row(device);
  const c = device && bestCell(device);
  $("#ec-dev").replaceChildren(...(device ? [h("i", { style: `background:${cssCol(device)}` }), info(device).display] : []));
  if (!r || !c) { $("#ec").replaceChildren(); $("#ec-cond").textContent = ""; return; }
  const md = c.median;
  const cond = `${test === "plaintext" ? `/plaintext, ${st.depth} deep` : test === "unpipelined" ? "/plaintext, one request at a time" : "/json"}, ${r.k} core, ${r.conns} conns`;
  $("#ec-cond").textContent = `Over ${md.reps || st.reps} runs of ${st.duration_s} s at ${cond}, unless noted. TYP is the median.`;
  const blank = { v: "", cls: "cond" };
  const line = (p, cnd, key, unit, f) => {
    const typ = md[key];
    if (typ == null) return null;
    return [p, { v: cnd, cls: "cond" }, md[key + "_min"] != null ? f(md[key + "_min"]) : "", { v: f(typ), cls: "n typ" },
      md[key + "_max"] != null ? f(md[key + "_max"]) : "", { v: unit, cls: "cond" }];
  };
  const fixed = (p, cnd, v) => [p, { v: cnd, cls: "cond" }, "", { v, cls: "n typ" }, "", blank];
  const rows = [
    { group: "Throughput" },
    line("VRPS", "256 × requests ÷ busy core-s", "vrps", "M req/s", v => sig(v / 1e6)),
    line("Requests per second", "on the real core", "rps", "M req/s", v => sig(v / 1e6 / r.k)),
    line("Server core busy", "", "util", "%", v => (v * 100).toFixed(0)),
    line("Latency, 99th percentile", test === "plaintext" ? "pipelined, as wrk sees it" : "", "latency_p99_ms", "ms", v => sig(v)),
    { group: "Cost per request" },
    line("CPU cycles", "user + kernel", "cycles_per_req", "cycles", int),
    line("CPU cycles, user space", "", "cycles_user_per_req", "cycles", int),
    line("Instructions", "user + kernel", "instructions_per_req", "instr", int),
    line("Instructions, user space", "", "instructions_user_per_req", "instr", int),
    md.ipc != null ? fixed("Instructions per cycle", md.instructions_per_req ? "" : "user space", fix(md.ipc)) : null,
    line("Syscalls", "", "syscalls_per_req", "per req", v => fix(v, 3)),
    line("Context switches", "", "context_switches_per_req", "per req", v => fix(v, 4)),
    line("Cache misses", "last level", "cache_misses_per_req", "per req", v => fix(v, 2)),
    line("Branch misses", "", "branch_misses_per_req", "per req", v => fix(v, 2)),
    { group: "Shape" },
    c.shape ? fixed("Processes / threads", "on one core", `${c.shape.processes} / ${c.shape.threads}`) : null,
    ...CORES.slice(1).map(k => {
      const sc = r.scaling && r.scaling[String(k)];
      return sc ? fixed(`Scaling to ${k} cores`, `vs ${k} × one core`, pct(sc.efficiency)) : null;
    }),
  ].filter(Boolean);
  // a group heading with nothing under it goes
  const clean = rows.filter((x, i) => !(x.group && (!rows[i + 1] || rows[i + 1].group)));
  dsTable($("#ec"), ["PARAMETER", "TEST CONDITIONS", "MIN", "TYP", "MAX", "UNIT"], clean);
}

// ------------------------------------------------------------------ plots

const observers = new Map();
function observe(box, draw) {
  if (observers.has(box)) observers.get(box).disconnect();
  const ro = new ResizeObserver(draw);
  ro.observe(box);
  observers.set(box, ro);
}

function linePlot(box, cfg) {
  observe(box, () => {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W) return;
    const m = { l: 58, r: 14, t: 12, b: 46 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const n = cfg.xs.length, pad = Math.min(36, iw / 8);
    const X = i => m.l + (n === 1 ? iw / 2 : pad + i * (iw - 2 * pad) / (n - 1));
    const vals = cfg.series.flatMap(sr => sr.pts.filter(v => v != null));
    const ticks = niceTicks(Math.max(...vals, cfg.ref || 0, 1e-9) * 1.06, ih < 240 ? 4 : 5);
    const top = ticks[ticks.length - 1];
    const Y = v => m.t + ih - (v / top) * ih;
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": cfg.aria });
    for (const t of ticks) {
      svg.append(s("line", { class: "grid", x1: m.l, x2: m.l + iw, y1: Y(t), y2: Y(t) }));
      svg.append(s("text", { class: "t2", x: m.l - 8, y: Y(t) + 4, "text-anchor": "end" }, cfg.yfmt(t)));
    }
    cfg.xs.forEach((x, i) => {
      svg.append(s("line", { class: "grid", x1: X(i), x2: X(i), y1: m.t, y2: m.t + ih }));
      svg.append(s("text", { class: "t2", x: X(i), y: m.t + ih + 18, "text-anchor": "middle" }, cfg.xfmt(x)));
    });
    svg.append(s("text", { class: "t2", x: m.l + iw / 2, y: H - 6, "text-anchor": "middle" }, cfg.xlabel));
    svg.append(s("text", { class: "t2", x: 14, y: m.t + ih / 2, "text-anchor": "middle", transform: `rotate(-90 14 ${m.t + ih / 2})` }, cfg.ylabel));
    if (cfg.ref != null) {
      svg.append(s("line", { x1: m.l, x2: m.l + iw, y1: Y(cfg.ref), y2: Y(cfg.ref), stroke: "var(--ink)", "stroke-width": 1, opacity: 0.55 }));
      svg.append(s("text", { class: "t2 lab", x: m.l + iw - 6, y: Y(cfg.ref) - 6, "text-anchor": "end" }, cfg.refLabel));
    }
    // the chosen device is drawn last, on top
    for (const sr of [...cfg.series].sort((a, b) => a.on - b.on)) {
      const pts = sr.pts.map((v, i) => v == null ? null : [X(i), Y(v)]).filter(Boolean);
      if (pts.length > 1) svg.append(s("path", { d: "M" + pts.map(p => p.join(",")).join("L"), fill: "none", stroke: sr.color, "stroke-width": sr.on ? 3 : 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      for (const [x, y] of pts) svg.append(s("circle", { cx: x, cy: y, r: sr.on ? 5 : 4, fill: sr.color, stroke: "var(--bg)", "stroke-width": 2 }));
    }
    svg.append(s("rect", { class: "frame", x: m.l, y: m.t, width: iw, height: ih }));
    const cross = s("line", { x1: 0, x2: 0, y1: m.t, y2: m.t + ih, stroke: "var(--ink)", "stroke-width": 1, visibility: "hidden" });
    svg.append(cross);
    const hit = s("rect", { x: m.l, y: m.t, width: iw, height: ih, fill: "transparent" });
    hit.addEventListener("pointermove", ev => {
      const r = svg.getBoundingClientRect();
      const px = ev.clientX - r.left;
      let i = 0;
      for (let j = 1; j < n; j++) if (Math.abs(X(j) - px) < Math.abs(X(i) - px)) i = j;
      cross.setAttribute("x1", X(i));
      cross.setAttribute("x2", X(i));
      cross.setAttribute("visibility", "visible");
      const lines = cfg.series.filter(sr => sr.pts[i] != null).sort((a, b) => b.pts[i] - a.pts[i])
        .map(sr => ({ value: cfg.vfmt(sr.pts[i]), label: sr.name, color: sr.color }));
      showTip([{ title: cfg.tipTitle(cfg.xs[i]) }, ...lines], ev.clientX, ev.clientY);
    });
    hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); hideTip(); });
    svg.append(hit);
    box.replaceChildren(svg);
  });
}

function legendFor(box, names) {
  const prev = box.previousElementSibling;
  if (prev && prev.classList.contains("legend")) prev.remove();
  const rest = names.filter(n => n !== device).length;
  box.before(h("div", { class: "legend" },
    h("span", {}, h("i", { style: "background:var(--sel)" }), info(device).display),
    rest ? h("span", {}, h("i", { style: "background:var(--oth)" }), `the other ${rest}; hover for names`) : null));
}

function typical() {
  const rs = ranked(test);
  const names = rs.map(r => r.entry);
  const per = st.conns_per_core || [];
  const f1 = $("#f-conns");
  legendFor(f1, names);
  linePlot(f1, {
    aria: "VRPS against connections per core for each framework",
    xs: per, xfmt: x => `${x}`, xlabel: "connections per server core", ylabel: "VRPS",
    yfmt: big, vfmt: big, tipTitle: x => `${x} connections per core`,
    series: names.map(n => ({
      name: info(n).display, color: cssCol(n), on: n === device,
      pts: per.map(c => { const x = cell(n, test, K1, c * K1); return x ? x.median.vrps : null; }),
    })),
  });
  const f2 = $("#f-scale");
  legendFor(f2, names);
  linePlot(f2, {
    aria: "Scaling efficiency against server cores for each framework",
    xs: CORES, xfmt: k => `${k}`, xlabel: "server cores", ylabel: "share of linear",
    yfmt: v => `${Math.round(v * 100)}%`, vfmt: v => pct(v), tipTitle: k => `${k} server core${k > 1 ? "s" : ""}`,
    ref: 1, refLabel: "linear",
    series: names.map(n => {
      const r = row(n);
      return { name: info(n).display, color: cssCol(n), on: n === device, pts: CORES.map(k => r && r.scaling && r.scaling[String(k)] ? r.scaling[String(k)].efficiency : null) };
    }),
  });

  // 5-3, cycles split into user and kernel
  const f3 = $("#f-cycles");
  const withC = rs.filter(r => cyclesOf(r) != null).sort((a, b) => cyclesOf(a) - cyclesOf(b));
  if (!withC.length) {
    f3.replaceChildren(h("p", { class: "empty" }, "No hardware counters on this machine, so no cycle counts."));
  } else {
    const split = withC.every(r => r.cycles_per_req != null && r.cycles_user_per_req != null);
    const top = Math.max(...withC.map(cyclesOf));
    f3.replaceChildren(
      h("div", { class: "legend" }, h("span", {}, h("i", { style: "background:var(--ink)" }), "user space"),
        split ? h("span", {}, h("i", { style: "background:var(--kern)" }), "kernel") : h("span", {}, "kernel not counted on this machine")),
      h("div", { class: "hbars" }, withC.map(r => {
        const user = split ? r.cycles_user_per_req : cyclesOf(r);
        const kern = split ? Math.max(0, r.cycles_per_req - user) : 0;
        const el = h("div", { class: "hb" + (r.entry === device ? " on" : "") },
          h("span", { class: "nm" }, info(r.entry).display),
          h("span", { class: "tk" },
            h("span", { style: `width:${(user / top) * 100}%;background:var(--ink)` }),
            kern ? h("span", { style: `width:calc(${(kern / top) * 100}% - 2px);background:var(--kern)` }) : null),
          h("span", { class: "v" }, int(cyclesOf(r))));
        hover(el, () => [{ value: int(cyclesOf(r)), label: "cycles per request" },
          { value: int(user), label: "user space", color: "var(--ink)" },
          ...(split ? [{ value: int(kern), label: "kernel", color: "var(--kern)" }] : []),
          ...(r.ipc != null ? [{ title: `IPC ${fix(r.ipc)}` }] : [])]);
        return el;
      })));
  }
  $("#f-cycles-cap").textContent = `Figure 3-3. CPU cycles per request${userOnly() ? ", user space (this machine hides the kernel)" : ", user space and kernel"}`;

  // 5-4, syscalls and context switches per 1,000 requests
  const f4 = $("#f-sys");
  const sysRows = rs.filter(r => r.syscalls_per_req != null || r.context_switches_per_req != null);
  if (!sysRows.length) {
    f4.replaceChildren(h("p", { class: "empty" }, "No syscall or context switch counts in this run."));
    return;
  }
  const hasSys = sysRows.some(r => r.syscalls_per_req != null);
  const hasCs = sysRows.some(r => r.context_switches_per_req != null);
  const v = r => (r.syscalls_per_req || 0) * 1000;
  const w = r => (r.context_switches_per_req || 0) * 1000;
  const top = Math.max(...sysRows.map(r => Math.max(v(r), w(r))), 1e-9);
  f4.replaceChildren(
    h("div", { class: "legend" },
      hasSys ? h("span", {}, h("i", { style: "background:var(--ink)" }), "syscalls") : h("span", {}, "syscalls not counted here (no tracefs)"),
      hasCs ? h("span", {}, h("i", { style: "background:var(--kern)" }), "context switches") : null),
    h("div", { class: "hbars" }, sysRows.sort((a, b) => (v(a) + w(a)) - (v(b) + w(b))).map(r => {
      const el = h("div", { class: "hb" + (r.entry === device ? " on" : "") },
        h("span", { class: "nm" }, info(r.entry).display),
        h("span", { class: "pair" },
          hasSys ? h("span", { class: "tk thin" }, h("span", { style: `width:${(v(r) / top) * 100}%;background:var(--ink)` })) : null,
          hasCs ? h("span", { class: "tk thin" }, h("span", { style: `width:${(w(r) / top) * 100}%;background:var(--kern)` })) : null),
        h("span", { class: "v" }, sig(hasSys ? v(r) : w(r))));
      hover(el, () => [
        ...(hasSys ? [{ value: sig(v(r)), label: "syscalls per 1,000 requests", color: "var(--ink)" }] : []),
        ...(hasCs ? [{ value: sig(w(r)), label: "context switches per 1,000", color: "var(--kern)" }] : []),
      ]);
      return el;
    })));
}

// ------------------------------------------------------------------ block diagram

function blockDiagram() {
  const box = $("#f-block");
  observe(box, () => {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W) return;
    const cpus = D.machine.cpus;
    const n = Math.min(cpus, 32);
    const k = K1;
    const ink = "var(--ink)";
    const narrow = W < 520;
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Block diagram: the framework on core 0, wrk on cores ${k} to ${cpus - 1}, talking over loopback; counters read from the server's cores` });
    const m = 10;
    const block = (x, y, w, hh, label, sub, red) => {
      svg.append(s("rect", { x, y, width: w, height: hh, fill: red ? "color-mix(in srgb, var(--red) 10%, var(--bg))" : "var(--bg)", stroke: red ? "var(--red)" : ink, "stroke-width": red ? 2 : 1.3 }));
      svg.append(s("text", { x: x + w / 2, y: y + hh / 2 + (sub ? -3 : 5), "text-anchor": "middle", "font-weight": 700 }, label));
      if (sub) svg.append(s("text", { class: "t2", x: x + w / 2, y: y + hh / 2 + 15, "text-anchor": "middle" }, sub));
    };
    const arrow = (x1, y1, x2, y2, both) => {
      svg.append(s("line", { x1, y1, x2, y2, stroke: ink, "stroke-width": 1.3, "marker-end": "url(#ah)", "marker-start": both ? "url(#ah)" : null }));
    };
    svg.append(s("defs", {}, s("marker", { id: "ah", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" },
      s("path", { d: "M0,0L10,5L0,10z", fill: ink }))));
    // the container
    const boxH = H * 0.62;
    svg.append(s("rect", { x: m, y: m, width: W - 2 * m, height: boxH, fill: "none", stroke: ink, "stroke-width": 1.3 }));
    svg.append(s("text", { class: "t2", x: m + 10, y: m + 18 }, narrow ? `container, no network, ${cpus} CPUs` : `container, --network none, on ${cpus} CPUs`));
    // its CPUs, server's in red
    const rowY = m + H * 0.40, rowW = W - 2 * m - 24, cw = rowW / n, ch = Math.min(26, cw * 1.1);
    for (let i = 0; i < n; i++) {
      const x = m + 12 + i * cw;
      svg.append(s("rect", { x: x + 1.5, y: rowY, width: cw - 3, height: ch, fill: i < k ? "var(--red)" : "var(--fill)", stroke: i < k ? "var(--red)" : "var(--ink2)", "stroke-width": 1 }));
    }
    svg.append(s("text", { class: "t2", x: m + 12, y: rowY + ch + 16 }, `cpu 0${k > 1 ? `–${k - 1}` : ""}`));
    svg.append(s("text", { class: "t2", x: m + 12 + rowW, y: rowY + ch + 16, "text-anchor": "end" }, `cpu ${cpus - 1}`));
    // the framework and wrk
    const topY = m + 30, bh = 46;
    const sw = Math.min(230, (W - 2 * m - 24 - 90) / 2);
    const sx = m + 12, wx = W - m - 12 - sw;
    block(sx, topY, sw, bh, "framework", `taskset -c ${k > 1 ? `0-${k - 1}` : 0}`, true);
    block(wx, topY, sw, bh, "wrk", `cores ${k}–${cpus - 1}`);
    arrow(sx + sw + 6, topY + bh / 2, wx - 6, topY + bh / 2, true);
    svg.append(s("text", { class: "lab", x: (sx + sw + wx) / 2, y: topY + bh / 2 - 8, "text-anchor": "middle" }, "lo :8080"));
    arrow(sx + 20, topY + bh + 2, sx + 20, rowY - 4);
    arrow(wx + sw / 2, topY + bh + 2, wx + sw / 2, rowY - 4);
    // the counters and the way out
    const by = boxH + m + 34, bw = Math.min(170, (W - 2 * m - 40) / 3), gap = (W - 2 * m - 3 * bw) / 2;
    block(m, by, bw, 50, narrow ? "counters" : "perf_event_open", narrow ? "PMU, /proc" : "+ /proc/stat");
    block(m + bw + gap, by, bw, 50, "vacuum.py", "÷ requests");
    block(m + 2 * (bw + gap), by, bw, 50, narrow ? "datasheet" : "this datasheet", "JSON");
    arrow(m + bw / 2, rowY + ch + 22, m + bw / 2, by - 4);
    arrow(m + bw + 4, by + 25, m + bw + gap - 4, by + 25);
    arrow(m + 2 * bw + gap + 4, by + 25, m + 2 * (bw + gap) - 4, by + 25);
    box.replaceChildren(svg);
  });
}

// ------------------------------------------------------------------ dissection

function dissection() {
  const p = (D.profiles || []).find(x => x.entry === device && x.test === test);
  const box = $("#prof");
  const name = device ? info(device).display : "this device";
  if (!p || !p.top || !p.top.length) {
    $("#prof-cond").textContent = "";
    box.replaceChildren(h("p", { class: "empty" }, p && p.error ? `No profile for ${name}: ${p.error}.` : `No profile for ${name} in this run.`));
    return;
  }
  $("#prof-cond").textContent = `${name}, ${CALLED[test]}: perf record at ${p.conns} connections, ` +
    (p.scope === "cpu" ? "everything on the server's core, kernel included." : "the server's own threads, user space only.") + " Share of samples.";
  const rows = p.top.slice(0, 24);
  const topPct = Math.max(...rows.map(r => r.pct));
  const make = r => h("div", { class: "pr" },
    h("span", { class: "p" }, r.pct.toFixed(1) + "%"),
    h("span", {}, h("div", { class: "b", style: `width:${(r.pct / topPct) * 100}%;background:${r.kernel ? "var(--kern)" : "var(--ink)"}` })),
    h("span", { class: "s" }, r.sym, " ", h("em", {}, r.kernel ? "[kernel]" : r.dso)));
  box.replaceChildren(...rows.map(make));
}

// ------------------------------------------------------------------ the daily round

// status.json sits next to the results: the harness keeps it while a round
// runs, and the job that starts the rounds leaves the schedule in it after.
// No file, or one nobody has touched for a while, and the line stays hidden.
const round = (() => {
  const box = $("#run");
  let timer = 0;
  const span = sec => {
    const m = Math.max(1, Math.round(sec / 60));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  };
  const nextStart = daily => {
    const [hh, mm] = daily.split(":").map(Number), now = new Date();
    const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hh, mm);
    return t > now ? t : t + 864e5;
  };

  function paint(x) {
    const now = Date.now() / 1000;
    const running = x && (x.state === "running" || x.state === "measured") && now - x.updated < 600;
    const idle = x && x.state === "idle" && x.daily;
    box.hidden = !running && !idle;
    box.classList.toggle("live", !!running);
    if (running) {
      const done = x.state === "measured" ? 1 : x.done;
      const what = x.state === "measured" ? "adding it up" : x.run ? `${x.entry}, ${CALLED[x.test] || x.test}, ${x.k} core${x.k > 1 ? "s" : ""}, run ${x.run} of ${x.runs}`
        : `${x.entry}, ${CALLED[x.test] || x.test}, hardware counters`;
      const left = x.left_s != null && x.state === "running" ? Math.max(0, x.left_s - (now - x.updated)) : null;
      box.replaceChildren(h("p", {}, h("i"), h("b", {}, `Today's round is running, ${Math.floor(done * 100)}%`),
        h("span", { class: "what" }, what), left != null ? h("span", { class: "when" }, `about ${span(left)} left`) : null),
        h("div", { class: "prog", role: "progressbar", "aria-label": "Today's round", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.floor(done * 100) },
          h("span", { style: `width:${done * 100}%` })));
    } else if (idle) {
      const at = nextStart(x.daily);
      const local = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const fresh = x.id && x.id > D.id;
      box.replaceChildren(h("p", {}, h("b", {}, `A new round every day at ${x.daily} UTC`),
        fresh ? h("a", { href: "", onclick: ev => { ev.preventDefault(); location.reload(); } }, "Today's is in, load it")
          : x.ok === false ? h("span", { class: "what" }, "the last one didn't finish, so these are the numbers before it") : null,
        h("span", { class: "when" }, `next in ${span((at - Date.now()) / 1000)}, ${local} your time`)));
    }
    return running ? 15e3 : 6e4;
  }

  async function poll() {
    clearTimeout(timer);
    let wait = 3e5;
    try {
      const r = await fetch(DATA + "status.json", { cache: "no-store" });
      if (r.ok) wait = paint(await r.json());
      else box.hidden = true;
    } catch { box.hidden = true; }
    if (!document.hidden) timer = setTimeout(poll, wait);
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) clearTimeout(timer); else poll(); });
  return poll;
})();

// ------------------------------------------------------------------ revision history and devices

// A to Z, then AA: a year of daily rounds needs more than one letter
const letters = i => (i >= 26 ? letters(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + i % 26);

function revision() {
  const tested = Object.keys(TESTS).filter(t => headline.some(r => r.test === t)).length;
  const hist = D.history && D.history.length ? D.history
    : [{ id: D.id, date: D.date, machine: D.machine.label || D.machine.cpu, entries: NAMES, points: (D.results || []).length }];
  const name = n => (D.entries[n] && D.entries[n].display) || n;
  const rows = hist.map((r, i) => {
    const prev = i ? new Set(hist[i - 1].entries) : null;
    const added = prev ? r.entries.filter(n => !prev.has(n)).map(name) : [];
    const before = i ? new Set(hist[i - 1].tests || []) : null;
    if (before && before.size) added.push(...(r.tests || []).filter(t => !before.has(t)).map(t => CALLED[t] || t));
    const what = !prev ? "First run" : added.length ? `Added ${added.join(", ")}` : "Rerun";
    const id = `VAC-${r.id}`;
    return { news: !i || added.length > 0, cells: [{ v: letters(i), cls: "n typ" }, String(r.date).slice(0, 10), { v: r.machine, cls: "cond" },
      { v: h("span", {}, r.raw ? h("a", { href: DATA + r.raw }, id) : id,
          `. ${what}: ${r.entries.length} devices, ${r.points} points${r.id === D.id ? `, ${tested} tests` : ""}`), cls: "cond" }] };
  }).reverse();
  // a round a day: the last ten, then only the ones that added something
  const shown = [];
  let skipped = 0;
  const skip = () => { if (skipped) shown.push({ group: `${skipped} rerun${skipped > 1 ? "s" : ""} in between` }); skipped = 0; };
  rows.forEach((r, i) => { if (i < 10 || r.news) { skip(); shown.push(r.cells); } else skipped++; });
  skip();
  dsTable($("#rev"), ["REV", "DATE", "MACHINE", "CHANGES"], shown);
  $("#devnotes").replaceChildren(...NAMES.map(n => h("div", {},
    h("h4", {}, info(n).display),
    h("p", {}, meta(n), ". ", info(n).notes || "", " ", info(n).url ? h("a", { href: info(n).url }, "Source") : ""))));
}

// ------------------------------------------------------------------ go

function render() {
  header();
  front();
  const rs = ranked(test);
  const want = rs.some(r => r.entry === device) ? device : rs[0] && rs[0].entry;
  device = null;
  picker();
  standings();
  if (want) setDevice(want);
  else { spec(); typical(); dissection(); }
}

if (!D) {
  $("#vac .sheet").replaceChildren(h("p", { class: "band" }, "No results yet."));
} else {
  const fromHash = () => {
    const [t, e] = decodeURIComponent(location.hash.slice(1)).split("/");
    if (tests.includes(t)) test = t;
    if (e && D.entries[e]) device = e;
  };
  fromHash();
  render();
  addEventListener("hashchange", () => { fromHash(); render(); });
  // past the tiles, the bar at the top carries the pick's VRPS and place
  new IntersectionObserver(([en]) => $("#now").classList.toggle("show", !en.isIntersecting && en.boundingClientRect.top < 0),
    { rootMargin: "-160px 0px 0px 0px" }).observe($("#kpis"));
  blockDiagram();
  revision();
  // straight from disk there is nothing to poll
  if (location.protocol !== "file:") round();
  const repaint = () => { chip.recolour(); typical(); };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", repaint);
  const themer = new MutationObserver(repaint);
  themer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}
}
