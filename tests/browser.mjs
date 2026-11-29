import * as E from "../docs/eval.js";
// browser end-to-end: serve docs/, drive the real page, assert the engine runs in-browser
// and the interactive flows work. needs @playwright/test.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, extname } from "node:path";
import { chromium } from "@playwright/test";

const root = new URL("..", import.meta.url).pathname;
const docs = join(root, "docs");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const server = createServer((req, res) => {
  const path = join(docs, req.url === "/" ? "index.html" : decodeURIComponent(req.url.split("?")[0]));
  let body;
  try { body = readFileSync(path); } catch { res.writeHead(404); res.end("nope"); return; }
  res.writeHead(200, { "content-type": MIME[extname(path)] || "application/octet-stream" });
  res.end(body);
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/`;

let failed = 0;
function ok(cond, name) { if (cond) console.log("ok - " + name); else { failed++; console.error("FAIL " + name); } }

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(base);
  await page.waitForSelector("#trace");
  const TR = () => page.textContent("#trace");
  const chips = () => page.$$eval("#status .chip", (e) => e.map((x) => x.textContent));
  ok(errors.length === 0, "page loads with no JS errors" + (errors.length ? ": " + errors[0] : ""));
  ok(!/null|undefined|NaN/.test((await TR()) + (await chips()).join(" ")), "no stray null or undefined on the playground");

  const sel = async (d, s, hh, e) => { await page.selectOption("#d-select", d); await page.selectOption("#s-select", s); await page.selectOption("#h-select", hh); await page.selectOption("#e-select", String(e)); };
  const same = async (d, s, hh, e) => {
    await sel(d, s, hh, e); const v = E.view(d, s, hh, e), name = `${d} ${s} ${hh} ef ${e}`;
    ok((await TR()) === v.text, `${name}: text equals Node`);
    ok(JSON.stringify(await chips()) === JSON.stringify([`recall@10 ${v.recall.toFixed(3)}`, `distance calls per query ${Math.round(v.calls)}`, `brute force ${E.CFG.n}`, `reachable ${(v.reach * 100).toFixed(1)}%`, `build calls ${Math.round(v.buildCalls / 1000)}k`]), `${name}: chips equal Node`);
  };
  for (const d of E.NAMES) await same(d, "heuristic", "layers", 40);
  await same("clusters", "simple", "layers", 10); await same("clusters", "simple", "layers", 160); await same("uniform", "heuristic", "flat", 20); await same("manifold", "simple", "flat", 80); await same("uniform", "simple", "layers", 40);
  // changing the beam changes the cost: a cache that ignored a parameter would fail here
  await sel("uniform", "heuristic", "layers", 10); const c10 = +(await chips())[1].split(" ").pop(); await page.selectOption("#e-select", "160"); const c160 = +(await chips())[1].split(" ").pop();
  ok(c160 > c10, `a wider beam spends more calls: ${c10} then ${c160}`);
  await sel("clusters", "simple", "layers", 40); ok((await chips())[3] === "reachable 85.1%", "simple selection on clusters shows 85.1% reachable");
  ok((await page.$$eval("#trace *", (e) => e.length)) === 0, "the view has no child elements (all text)");

  await page.click('[data-tab="results"]');
  await page.waitForSelector("#results-grid table");
  ok((await page.$$eval("#results-grid table", (t) => t.length)) === 4, "results lists four tables");
  ok(!/null|undefined|NaN/.test(await page.textContent("#results-grid")), "results contain no null, undefined or NaN");
  const rows = await page.$$eval("#results-grid table", (t) => t.map((x) => [...x.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => c.textContent))));
  [E.recallTable(), E.selectTable(), E.layersTable(), E.deleteTable()].forEach((t, i) => {
    const want = t.map((r) => r.map(String));
    ok(JSON.stringify(rows[i]) === JSON.stringify(want), `table ${i + 1} equals Node (all ${want.length} rows)`);
  });
  const x = E.reachExplain(), ptxt = await page.textContent("#results-grid");
  ok(ptxt.includes(`${x.allReachable.queries} queries have all neighbours reachable and reach recall ${x.allReachable.recall}`) && ptxt.includes(`${x.someUnreachable.queries} queries have an unreachable neighbour and reach ${x.someUnreachable.recall}`), "the reachability paragraph equals Node");

  const d = await browser.newPage();
  await d.goto(base + "#play/uniform/simple/flat/80"); await d.waitForSelector("#trace");
  const vals = await d.evaluate(() => ["d", "s", "h", "e"].map((k) => document.querySelector(`#${k}-select`).value));
  ok(JSON.stringify(vals) === JSON.stringify(["uniform", "simple", "flat", "80"]), "deep link selects all controls: " + vals);
  await d.close();
  const f = await browser.newPage();
  await f.goto(base + "#play/zzz/nope/up/7"); await f.waitForSelector("#trace");
  const fv = await f.evaluate(() => ["d", "s", "h", "e"].map((k) => document.querySelector(`#${k}-select`).value));
  ok(JSON.stringify(fv) === JSON.stringify(["clusters", "heuristic", "layers", "40"]) && !/zzz/.test(await f.textContent("#trace")), "unknown deep-link values fall back to defaults: " + fv);
  await f.close();

  const TAB_SEL = { "#results": "#results-grid table", "#method": "#tab-method dl", "#play": "#trace", "#play/uniform/simple/flat/80": "#trace" };
  for (const [hash, tab] of [["#results", "results"], ["#method", "method"], ["#play/uniform/simple/flat/80", "play"]]) {
    const c = await browser.newPage(); const errs = []; c.on("pageerror", (e) => errs.push(String(e)));
    await c.goto(base + hash); await c.waitForSelector(TAB_SEL[hash]);
    const on = await c.$eval("nav .tab.on", (e) => e.dataset.tab), vis = await c.$$eval(".panel", (p) => p.filter((x) => !x.classList.contains("hidden")).map((x) => x.id));
    ok(on === tab && JSON.stringify(vis) === JSON.stringify(["tab-" + tab]) && errs.length === 0, `cold load of ${hash} shows only the ${tab} tab: ${on} ${vis}`);
    if (tab === "results") ok((await c.$$eval("#results-grid table", (t) => t.length)) === 4, "cold #results builds four tables");
    await c.close();
  }

  for (const width of [1100, 390, 320]) for (const hash of Object.keys(TAB_SEL)) {
    const c = await browser.newPage({ viewport: { width, height: 800 } });
    await c.goto(base + hash); await c.waitForSelector(TAB_SEL[hash]); await c.waitForTimeout(200);
    const r = await c.evaluate(() => { const hd = document.querySelector("header").getBoundingClientRect().bottom, lede = document.querySelector(".panel:not(.hidden)").firstElementChild.getBoundingClientRect(); return { y: Math.round(scrollY), hd: Math.round(hd), top: Math.round(lede.top), bottom: Math.round(lede.bottom) }; });
    ok(r.y === 0 && r.top >= r.hd - 1, `cold ${hash} at ${width}px starts at the top, first paragraph below the header: ${JSON.stringify(r)}`);
    await c.close();
  }

  for (const width of [390, 320]) {
    const m = await browser.newPage({ viewport: { width, height: 800 } });
    for (const tab of ["play", "results", "method"]) {
      await m.goto(base + "#" + tab); await m.waitForSelector("#tab-" + tab + ":not(.hidden)");
      if (tab === "results") await m.waitForSelector("#results-grid table");
      if (tab === "play") { await m.selectOption("#d-select", "manifold"); await m.selectOption("#s-select", "simple"); }
      const r = await m.evaluate((w) => {
        const out = [...document.querySelectorAll("body *")].filter((e) => !e.closest("pre, .table-scroll, svg") && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > w + 0.5).map((e) => e.tagName + "." + e.className + " " + Math.round(e.getBoundingClientRect().right));
        const tables = [...document.querySelectorAll("table")].filter((t) => t.offsetParent !== null && !t.closest(".table-scroll") && t.getBoundingClientRect().right > w + 0.5).length;
        return { out: out.slice(0, 3), tables, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      }, width);
      ok(r.out.length === 0 && r.doc <= 0 && r.tables === 0, `no overflow at ${width}px on #${tab}: ${JSON.stringify(r)}`);
    }
    await m.close();
  }
  await page.click('[data-tab="method"]');
  const meth = await page.textContent("#tab-method");
  ok(meth.includes("Inspired by hnswlib (nmslib/hnswlib, Apache-2.0)") && meth.includes("does not run hnswlib"), "method tab credits hnswlib and its licence");
  ok(meth.includes("almost no difference holds for these sizes and data only"), "method tab limits the hierarchy finding");
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `browser: ${failed} FAILURES` : "browser: all flows pass");
process.exit(failed ? 1 : 0);
