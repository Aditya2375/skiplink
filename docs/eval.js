import { Hnsw, l2 } from "./hnsw.js";
import { make, NAMES, DATASETS } from "./data.js";
import { rng } from "./rng.js";
export { NAMES, DATASETS };

export const CFG = { n: 1500, q: 150, k: 10, M: 8, efC: 64, efs: [10, 20, 40, 80, 160], dataSeed: 1, querySeed: 2, buildSeed: 5, deleteFrac: 0.3, sizes: [400, 1500, 4000] };

export function exact(data, q, k, skip) {
  const out = []; for (let i = 0; i < data.length; i++) if (!skip || !skip.has(i)) out.push([l2(q, data[i]), i]);
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, k).map((x) => x[1]);
}
const dsCache = new Map();
function dataset(name, n) {
  const key = `${name}|${n}|${CFG.dataSeed}|${CFG.querySeed}|${CFG.q}|${CFG.k}`;
  if (!dsCache.has(key)) { const data = make(name, n, CFG.dataSeed), qs = make(name, CFG.q, CFG.querySeed); dsCache.set(key, { data, qs, truth: qs.map((q) => new Set(exact(data, q, CFG.k))) }); }
  return dsCache.get(key);
}
const idxCache = new Map();
export function build(name, n, o = {}) {
  const p = { M: CFG.M, efC: CFG.efC, select: "heuristic", layers: true, ...o };
  const key = JSON.stringify([name, n, p.M, p.efC, p.select, p.layers, CFG.dataSeed, CFG.buildSeed]);
  if (!idxCache.has(key)) {
    const { data } = dataset(name, n), h = new Hnsw(data[0].length, { ...p, rng: rng(CFG.buildSeed) });
    for (const v of data) h.add(v);
    idxCache.set(key, { h, buildCalls: h.calls });
  }
  return idxCache.get(key);
}
// mean recall@k and mean distance calls per query at beam width ef
export function measure(h, name, n, ef, truth) {
  const { qs, truth: T0 } = dataset(name, n), T = truth || T0; let rec = 0, calls = 0;
  qs.forEach((q, i) => { const r = h.search(q, CFG.k, ef); rec += r.ids.filter((x) => T[i].has(x)).length / CFG.k; calls += r.calls; });
  return { recall: rec / qs.length, calls: calls / qs.length };
}
// share of all nodes reachable from the entry point along layer-0 links (deleted nodes still carry links)
export function reachable(h) {
  const seen = new Set([h.entry]), st = [h.entry];
  while (st.length) { const x = st.pop(); for (const y of h.links[x][0]) if (!seen.has(y)) { seen.add(y); st.push(y); } }
  return seen.size / h.size;
}
const r3 = (x) => Math.round(x * 1000) / 1000, r0 = Math.round;

// 1. default index: recall and cost against beam width, with brute force as the baseline
export function recallTable() {
  const out = [];
  for (const nm of NAMES) { const { h } = build(nm, CFG.n); for (const ef of CFG.efs) { const m = measure(h, nm, CFG.n, ef); out.push([DATASETS[nm].set, nm, ef, r3(m.recall), r0(m.calls), CFG.n, r3(CFG.n / m.calls)]); } }
  return out;
}
// 2. neighbour selection: simple (closest M) against heuristic (skip a candidate closer to a kept neighbour than to the new node)
export function selectTable() {
  const out = [];
  for (const nm of NAMES) for (const sel of ["simple", "heuristic"]) {
    const { h, buildCalls } = build(nm, CFG.n, { select: sel }), a = measure(h, nm, CFG.n, 10), b = measure(h, nm, CFG.n, 40), c = measure(h, nm, CFG.n, 160);
    out.push([DATASETS[nm].set, nm, sel, r0(buildCalls / 1000), r3(reachable(h)), r3(a.recall), r3(b.recall), r3(c.recall), r0(b.calls)]);
  }
  return out;
}
// 3. hierarchy: layers against one flat layer entered at the first node, at three sizes, beam width 40
export function layersTable() {
  const out = [];
  for (const nm of NAMES) for (const n of CFG.sizes) {
    const row = [DATASETS[nm].set, nm, n];
    for (const layers of [true, false]) { const { h } = build(nm, n, { layers }), m = measure(h, nm, n, 40); row.push(r3(m.recall), r0(m.calls)); }
    out.push(row);
  }
  return out;
}
// 4. deletion by marking: delete a random 30%, search the rest, against an index rebuilt from the survivors
export function deleteTable() {
  const out = [];
  for (const nm of NAMES) {
    const { data, qs } = dataset(nm, CFG.n), { h } = build(nm, CFG.n), r = rng(99), gone = new Set();
    while (gone.size < Math.round(CFG.n * CFG.deleteFrac)) gone.add(Math.floor(r() * CFG.n));
    const copy = new Hnsw(h.dim, h.o); Object.assign(copy, { vecs: h.vecs, links: h.links, level: h.level, entry: h.entry, top: h.top, deleted: new Set(gone), calls: 0 });
    const T = qs.map((q) => new Set(exact(data, q, CFG.k, gone)));
    const marked = measure(copy, nm, CFG.n, 40, T);
    const keep = data.filter((_, i) => !gone.has(i)), rb = new Hnsw(h.dim, h.o); rb.o = { ...h.o, rng: rng(CFG.buildSeed) }; for (const v of keep) rb.add(v);
    const map = [...Array(CFG.n).keys()].filter((i) => !gone.has(i)); // rebuilt id -> original id
    let rec = 0, calls = 0; qs.forEach((q, i) => { const s = rb.search(q, CFG.k, 40); rec += s.ids.filter((x) => T[i].has(map[x])).length / CFG.k; calls += s.calls; });
    out.push([DATASETS[nm].set, nm, gone.size, r3(marked.recall), r0(marked.calls), r3(rec / qs.length), r0(calls / qs.length)]);
  }
  return out;
}

// Why simple selection stalls on clusters: split the queries by whether all of their true neighbours are reachable from the entry.
export function reachExplain(nm = "clusters", sel = "simple", ef = 160) {
  const { h } = build(nm, CFG.n, { select: sel }), { qs, truth } = dataset(nm, CFG.n);
  const seen = new Set([h.entry]), st = [h.entry];
  while (st.length) { const x = st.pop(); for (const y of h.links[x][0]) if (!seen.has(y)) { seen.add(y); st.push(y); } }
  const acc = { all: [0, 0], some: [0, 0] };
  qs.forEach((q, i) => {
    const T = [...truth[i]], key = T.every((t) => seen.has(t)) ? "all" : "some", r = h.search(q, CFG.k, ef);
    acc[key][0]++; acc[key][1] += r.ids.filter((x) => truth[i].has(x)).length / CFG.k;
  });
  return { allReachable: { queries: acc.all[0], recall: r3(acc.all[1] / (acc.all[0] || 1)) }, someUnreachable: { queries: acc.some[0], recall: r3(acc.some[1] / (acc.some[0] || 1)) } };
}

export const SELECTS = ["heuristic", "simple"], SHAPES = ["layers", "flat"], EFS = CFG.efs;
export function stats(nm, sel, shape) {
  const { h, buildCalls } = build(nm, CFG.n, { select: sel, layers: shape === "layers" });
  const layers = []; for (let lc = 0; lc <= h.top; lc++) { let nodes = 0, links = 0; for (let i = 0; i < h.size; i++) if (h.level[i] >= lc) { nodes++; links += h.links[i][lc].length; } layers.push({ lc, nodes, avg: nodes ? links / nodes : 0 }); }
  return { h, buildCalls, layers };
}
export function view(nm, sel, shape, ef) {
  const { h, buildCalls, layers } = stats(nm, sel, shape), m = measure(h, nm, CFG.n, ef), D = dataset(nm, CFG.n), q = D.qs[0], res = h.search(q, CFG.k, ef), tr = exact(D.data, q, CFG.k);
  const rank = new Map(exact(D.data, q, 30).map((id, i) => [id, i + 1]));
  const lines = [
    `${nm}: ${DATASETS[nm].about}. ${CFG.n} points, M ${CFG.M}, build beam ${CFG.efC}, neighbour selection ${sel}, ${shape === "layers" ? "hierarchical layers" : "one flat layer entered at the first point"}.`, "",
    `index: ${layers.map((l) => `layer ${l.lc}: ${l.nodes} nodes, ${l.avg.toFixed(1)} links each`).reverse().join("; ")}. Entry point ${h.entry}. Building took ${r0(buildCalls / 1000)}k distance calls.`,
    `reachable from the entry along layer-0 links: ${(reachable(h) * 100).toFixed(1)}% of the nodes.`, "",
    `query 0, beam width ${ef}: ${res.calls} distance calls (brute force needs ${CFG.n}). Returned ids, nearest first, with their true rank:`,
    ...res.ids.map((id, i) => `  ${String(i + 1).padStart(2)}. id ${String(id).padStart(4)}  true rank ${rank.get(id) ? String(rank.get(id)).padStart(2) : ">30"}${tr.includes(id) ? "" : "   <- not a true top-10 neighbour"}`),
    "", `over all ${CFG.q} queries: recall@${CFG.k} ${m.recall.toFixed(3)}, ${r0(m.calls)} distance calls per query on average (${(CFG.n / m.calls).toFixed(1)}x fewer than brute force).`,
  ];
  return { text: lines.join("\n"), recall: m.recall, calls: m.calls, reach: reachable(h), buildCalls };
}
