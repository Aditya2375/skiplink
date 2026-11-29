import * as E from "./eval.js";

const $ = (sel) => document.querySelector(sel);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === "text") el.textContent = v; else el.setAttribute(k, v); }
  for (const kid of kids.flat(9)) if (kid !== null && kid !== undefined) el.append(kid);
  return el;
}
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
function into(sel, ...kids) { const el = $(sel); clear(el); el.append(...kids.flat(9).filter((k) => k !== null && k !== undefined)); return el; }

// ---------- playground ----------
const S = { d: "clusters", s: "heuristic", h: "layers", e: 40 };
const PICK = { d: E.NAMES, s: E.SELECTS, h: E.SHAPES, e: E.EFS };
const IDS = { d: "#d-select", s: "#s-select", h: "#h-select", e: "#e-select" };
const LABEL = {
  d: (v) => `dataset: ${v} (${E.DATASETS[v].set}) - ${E.DATASETS[v].about}`,
  s: (v) => `neighbour selection: ${v}`,
  h: (v) => (v === "layers" ? "hierarchy: layers" : "hierarchy: one flat layer"),
  e: (v) => `search beam width ef: ${v}`,
};
function initPlay() {
  for (const k of Object.keys(PICK)) {
    const el = $(IDS[k]);
    for (const v of PICK[k]) el.append(h("option", { value: String(v), text: LABEL[k](v) }));
    el.addEventListener("change", () => { S[k] = k === "e" ? +el.value : el.value; draw(); setHash(); });
  }
}
function draw() {
  for (const k of Object.keys(IDS)) $(IDS[k]).value = String(S[k]);
  const v = E.view(S.d, S.s, S.h, S.e);
  into("#trace", document.createTextNode(v.text));
  into("#status", ...[["recall@10", v.recall.toFixed(3)], ["distance calls per query", Math.round(v.calls)], ["brute force", E.CFG.n], ["reachable", `${(v.reach * 100).toFixed(1)}%`], ["build calls", `${Math.round(v.buildCalls / 1000)}k`]].map(([k, x]) => h("span", { class: "chip", text: `${k} ${x}` })));
}

// ---------- results ----------
function results() {
  const table = (title, head, rows, note) => [h("h2", { text: title }), h("div", { class: "table-scroll" }, h("table", {}, h("thead", {}, h("tr", {}, head.map((t) => h("th", { text: t })))), h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c) => h("td", { text: String(c) }))))))), note ? h("p", { class: "fine", text: note }) : null];
  const out = [];
  out.push(...table("1. Recall and cost against beam width", ["Set", "Dataset", "ef", "Recall@10", "Distance calls per query", "Brute force", "Fewer calls than brute force (x)"], E.recallTable(),
    "Default index: heuristic selection, layers, M 8, build beam 64, 1,500 points, 150 queries. Calls are means per query."));
  out.push(...table("2. Neighbour selection: simple against heuristic", ["Set", "Dataset", "Selection", "Build calls (thousands)", "Reachable from entry", "Recall@10, ef 10", "ef 40", "ef 160", "Calls per query, ef 40"], E.selectTable(),
    "Reachable is the share of nodes reachable from the entry point along layer-0 links. On clusters, simple selection leaves 15% of the nodes unreachable and recall stops short of 1 even at ef 160."));
  out.push(...table("3. Layers against one flat layer, ef 40", ["Set", "Dataset", "Points", "Recall, layers", "Calls, layers", "Recall, flat", "Calls, flat"], E.layersTable(),
    "The hierarchy made almost no difference here. A flat graph entered at the first point reaches the same recall at about the same cost, and on clusters at 4,000 points the layers need fewer calls (203 against 242)."));
  out.push(...table("4. Deleting 30% by marking, ef 40", ["Set", "Dataset", "Deleted", "Recall, marked", "Calls, marked", "Recall, rebuilt", "Calls, rebuilt"], E.deleteTable(),
    "Recall is against the exact neighbours among the surviving points. The rebuilt index holds only the survivors, so its calls are lower partly because it is smaller."));
  const x = E.reachExplain();
  out.push(h("h2", { text: "5. Why simple selection stalls on clusters" }), h("p", { class: "fine", text: `Split the 150 queries by whether all of their exact neighbours are reachable from the entry point. ${x.allReachable.queries} queries have all neighbours reachable and reach recall ${x.allReachable.recall} at ef 160. ${x.someUnreachable.queries} queries have an unreachable neighbour and reach ${x.someUnreachable.recall}. Reachability explains most of the loss but not all of it.` }));
  into("#results-grid", out);
}

// ---------- routing: #play/<dataset>/<selection>/<layers|flat>/<ef> ----------
function setHash() { if (!location.hash || location.hash.startsWith("#play")) history.replaceState(null, "", `#play/${S.d}/${S.s}/${S.h}/${S.e}`); }
function parse(hash) {
  const [tab, ...p] = hash.slice(1).split("/");
  if (tab !== "play") return;
  ["d", "s", "h", "e"].forEach((k, i) => { const v = p[i]; if (v !== undefined && PICK[k].map(String).includes(v)) S[k] = k === "e" ? +v : v; });
}
let built = false;
function route() {
  const name = ["play", "results", "method"].includes(location.hash.slice(1).split("/")[0]) ? location.hash.slice(1).split("/")[0] : "play";
  if (name === "play") { parse(location.hash); draw(); }
  if (name === "results" && !built) { built = true; results(); }
  for (const a of document.querySelectorAll("nav .tab")) a.classList.toggle("on", a.dataset.tab === name);
  for (const s of document.querySelectorAll(".panel")) s.classList.toggle("hidden", s.id !== `tab-${name}`);
}
initPlay();
route();
addEventListener("hashchange", route);
