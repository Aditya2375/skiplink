import { Hnsw, Heap, l2 } from "../docs/hnsw.js";
import { make, NAMES } from "../docs/data.js";
import * as E from "../docs/eval.js";
import { rng } from "../docs/rng.js";

let failed = 0;
function ok(c, name) { if (!c) { failed++; console.error("FAIL " + name); } }
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const throws = (f, name) => { try { f(); ok(false, name + " (no throw)"); } catch { ok(true, name); } };

// ---- parts
{ const h = new Heap((a, b) => a < b); for (const x of [5, 1, 4, 1, 9, 2, 8]) h.push(x); const out = []; while (h.size) out.push(h.pop()); eq(out, [1, 1, 2, 4, 5, 8, 9], "heap pops in order"); }
eq(l2([0, 0, 0], [1, 2, 2]), 9, "squared L2"); eq(l2([1, 1], [1, 1]), 0, "zero distance to self");
eq(E.exact([[0], [1], [1], [5]], [1], 3), [1, 2, 0], "exact: nearest first, ties by id");
eq(E.exact([[0], [1], [1], [5]], [1], 2, new Set([1])), [2, 0], "exact: skips deleted ids");
throws(() => new Hnsw(2, { M: 1, efC: 8, rng: rng(1) }), "M below 2 is rejected");
throws(() => new Hnsw(2, { M: 8, efC: 4, rng: rng(1) }), "build beam below M is rejected");
throws(() => new Hnsw(2, { select: "x", rng: rng(1) }), "unknown selection is rejected");
throws(() => new Hnsw(2, {}), "a seeded rng is required");
{ const h = new Hnsw(2, { rng: rng(1) }); eq(h.search([0, 0], 3, 10), { ids: [], calls: 0 }, "an empty index returns nothing"); h.add([0, 0]); throws(() => h.add([1]), "wrong dimension is rejected"); throws(() => h.remove(5), "removing an unknown id is rejected");
  eq(h.search([1, 1], 3, 10).ids, [0], "one point is found"); }
{ // heuristic tie: e is exactly as far from kept r as from the query, so it is dropped; simple keeps both
  const h = new Hnsw(2, { select: "heuristic", rng: rng(1) }); h.vecs = [[0, 0], [2, 4], [5, 0]];
  const cs = [{ id: 1, d: 20 }, { id: 2, d: 25 }];
  eq(h.choose(cs, 2).map((x) => x.id), [1], "heuristic drops a candidate exactly as far from a kept neighbour as from the query");
  h.o = { ...h.o, select: "simple" }; eq(h.choose(cs, 2).map((x) => x.id), [1, 2], "simple keeps both"); eq(h.choose(cs, 1).map((x) => x.id), [1], "simple keeps at most m"); }
{ const data = make("uniform", 200, 1), h = new Hnsw(16, { rng: rng(5) }); for (const v of data) h.add(v); eq(h.search(data[0], 10, 3).ids.length, 10, "a beam narrower than k still returns k results"); }
throws(() => E.build("nope", 10), "unknown dataset is rejected");

// ---- data
for (const n of NAMES) { const a = make(n, 20, 3), b = make(n, 20, 3), c = make(n, 20, 4); eq(a, b, `${n}: same seed, same points`); ok(JSON.stringify(a) !== JSON.stringify(c), `${n}: another seed, other points`); ok(a.every((v) => v.length === E.DATASETS[n].dim && v.every(Number.isFinite)), `${n}: right dimension, finite`); }
{ const u = make("uniform", 500, 1); ok(u.flat().every((x) => x >= 0 && x < 1), "uniform points lie in the unit cube"); }

// ---- graph invariants on every dataset and build style
for (const nm of NAMES) for (const sel of E.SELECTS) for (const shape of E.SHAPES) {
  const { h } = E.stats(nm, sel, shape), tag = `${nm} ${sel} ${shape}`; let bad = 0, deg = 0, lay = 0;
  for (let i = 0; i < h.size; i++) for (let lc = 0; lc <= h.level[i]; lc++) {
    const l = h.links[i][lc]; if (l.length > h.maxLinks(lc)) deg++;
    for (const j of l) if (j === i || j < 0 || j >= h.size || h.level[j] < lc) bad++; else if (new Set(l).size !== l.length) bad++;
  }
  ok(bad === 0, `${tag}: no self links, no bad ids, links only to nodes present at that layer, no duplicates`);
  ok(deg === 0, `${tag}: no node exceeds M (2M at layer 0) links`);
  ok(h.level[h.entry] === h.top && h.top === Math.max(...h.level), `${tag}: the entry point is at the top layer`);
  ok(h.links.every((x, i) => x.length === h.level[i] + 1), `${tag}: every node has one link list per layer it is on`);
  const up = h.level.filter((x) => x >= 1).length / h.size;
  if (shape === "flat") ok(h.top === 0, `${tag}: flat index has only layer 0`); else ok(up > 0.08 && up < 0.17, `${tag}: about 1/M of nodes reach layer 1 (${up.toFixed(3)})`);
}

// ---- search
{ // a wide enough beam finds the exact answer
  const data = make("uniform", 300, 1), qs = make("uniform", 20, 2), h = new Hnsw(16, { M: 8, efC: 64, rng: rng(5) }); for (const v of data) h.add(v);
  ok(qs.every((q) => JSON.stringify(h.search(q, 10, 300).ids) === JSON.stringify(E.exact(data, q, 10))), "beam as wide as the index returns the exact 10 nearest, in order");
  const q = qs[0], r = h.search(q, 10, 40); ok(r.ids.length === 10 && r.ids.every((id, i) => i === 0 || l2(q, data[r.ids[i - 1]]) <= l2(q, data[id])), "results come back nearest first");
  const c0 = h.calls, r2 = h.search(q, 10, 40); eq(h.calls - c0, r2.calls, "per-query calls equal the counter's change");
  ok(r2.calls < data.length, "a 300-point search spends fewer calls than brute force at ef 40");
  for (const id of r.ids.slice(0, 5)) h.remove(id);
  const r3 = h.search(q, 10, 40); ok(r3.ids.every((id) => !r.ids.slice(0, 5).includes(id)) && r3.ids.length === 10, "marked points never come back and the result is still k long");
  ok(JSON.stringify(h.search(q, 10, 300).ids) === JSON.stringify(E.exact(data, q, 10, new Set(r.ids.slice(0, 5)))), "with a full beam, marked deletion gives the exact answer over the survivors");
}
// determinism and cache keys
{ const a = E.build("uniform", 500), b = E.build("uniform", 500), c = E.build("uniform", 500, { M: 4 }), d = E.build("uniform", 500, { efC: 32 }), e = E.build("uniform", 500, { select: "simple" }), f = E.build("uniform", 500, { layers: false });
  ok(a === b, "same parameters reuse the index"); ok(new Set([a, c, d, e, f]).size === 5, "every build parameter is part of the cache key");
  ok(c.buildCalls !== a.buildCalls && d.buildCalls !== a.buildCalls, "different M or beam gives a different build cost");
  const x = new Hnsw(16, { M: 8, efC: 64, rng: rng(5) }); for (const v of make("uniform", 500, 1)) x.add(v); eq(x.links, a.h.links, "the same seed gives the same graph"); }

// ---- documented findings, recomputed
{ const s = Object.fromEntries(E.selectTable().map((r) => [r[1] + "/" + r[2], r]));
  ok(s["clusters/simple"][4] < 0.9 && s["clusters/heuristic"][4] === 1, "simple selection leaves clusters partly unreachable, heuristic reaches everything");
  ok(s["clusters/heuristic"][7] === 1 && s["clusters/simple"][7] < 0.95, "so recall at ef 160 is 1 under heuristic and below 0.95 under simple");
  const x = E.reachExplain(); ok(x.allReachable.recall > 0.9 && x.someUnreachable.recall < 0.75 && x.allReachable.queries + x.someUnreachable.queries === 150, "queries with unreachable neighbours do much worse");
  ok(E.reachExplain("clusters", "heuristic").someUnreachable.queries === 0, "under heuristic every query's neighbours are reachable");
  const d = E.deleteTable(); ok(d.every((r) => r[2] === 450 && r[3] > 0.9), "deleting 30% by marking keeps recall above 0.9 here"); }
{ const t = E.recallTable(); ok(t.every((r, i) => i % 5 === 0 || r[3] >= t[i - 1][3]), "recall never falls as the beam widens"); ok(t.every((r, i) => i % 5 === 0 || r[4] > t[i - 1][4]), "calls rise as the beam widens");
  ok(t.every((r) => r[4] < 1500), "every setting beats brute force on calls"); }
{ const v = E.view("clusters", "heuristic", "layers", 40); ok(v.text.includes("query 0, beam width 40") && v.text.includes("reachable from the entry"), "view text names the query and reachability"); }

console.log(failed ? `unit: ${failed} FAILURES` : "unit: all pass");
process.exit(failed ? 1 : 0);
