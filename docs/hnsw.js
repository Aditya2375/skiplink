// A small HNSW (hierarchical navigable small world) graph index, written from the paper's description.
// Squared L2 distance. Every distance evaluation is counted, so cost is exact and machine independent.
export class Heap {
  constructor(less) { this.a = []; this.less = less; }
  get size() { return this.a.length; }
  top() { return this.a[0]; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (!this.less(a[i], a[p])) break; [a[i], a[p]] = [a[p], a[i]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && this.less(a[l], a[m])) m = l; if (r < a.length && this.less(a[r], a[m])) m = r; if (m === i) break; [a[i], a[m]] = [a[m], a[i]]; i = m; } }
    return top;
  }
}
export function l2(a, b) { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return s; }

export const SELECT = ["simple", "heuristic"];
export class Hnsw {
  // opts: M (links per node above layer 0; layer 0 allows 2M), efC (build beam), select, layers (false = one flat layer), rng
  constructor(dim, opts) {
    const o = { M: 8, efC: 64, select: "heuristic", layers: true, ...opts };
    if (!(o.M >= 2) || !(o.efC >= o.M)) throw new Error("need M >= 2 and efC >= M");
    if (!SELECT.includes(o.select)) throw new Error("unknown select " + o.select);
    if (typeof o.rng !== "function") throw new Error("a seeded rng is required");
    this.dim = dim; this.o = o; this.mL = 1 / Math.log(o.M);
    this.vecs = []; this.links = []; this.level = []; this.deleted = new Set();
    this.entry = -1; this.top = -1; this.calls = 0;
  }
  get size() { return this.vecs.length; }
  d(a, b) { this.calls++; return l2(a, b); }
  maxLinks(lc) { return lc === 0 ? 2 * this.o.M : this.o.M; }
  // beam search at one layer; returns [{id, d}] sorted nearest first, at most ef long
  searchLayer(q, eps, ef, lc) {
    const seen = new Set(), cand = new Heap((x, y) => x.d < y.d), res = new Heap((x, y) => x.d > y.d);
    for (const id of eps) { if (seen.has(id)) continue; seen.add(id); const e = { id, d: this.d(q, this.vecs[id]) }; cand.push(e); res.push(e); }
    while (res.size > ef) res.pop();
    while (cand.size) {
      const c = cand.pop();
      if (res.size >= ef && c.d > res.top().d) break;
      for (const nb of this.links[c.id][lc] || []) {
        if (seen.has(nb)) continue; seen.add(nb);
        const dn = this.d(q, this.vecs[nb]);
        if (res.size < ef || dn < res.top().d) { const e = { id: nb, d: dn }; cand.push(e); res.push(e); if (res.size > ef) res.pop(); }
      }
    }
    return res.a.slice().sort((x, y) => x.d - y.d || x.id - y.id);
  }
  // choose up to m neighbours from candidates sorted nearest first
  choose(sorted, m) {
    if (this.o.select === "simple") return sorted.slice(0, m);
    const keep = [];
    for (const e of sorted) {
      if (keep.length >= m) break;
      if (keep.every((r) => this.d(this.vecs[e.id], this.vecs[r.id]) > e.d)) keep.push(e); // closer to q than to every kept neighbour
    }
    return keep;
  }
  add(v) {
    if (v.length !== this.dim) throw new Error("wrong dimension");
    const id = this.vecs.length, lvl = this.o.layers ? Math.floor(-Math.log(1 - this.o.rng()) * this.mL) : 0;
    this.vecs.push(v); this.level.push(lvl); this.links.push(Array.from({ length: lvl + 1 }, () => []));
    if (this.entry < 0) { this.entry = id; this.top = lvl; return id; }
    let eps = [this.entry];
    for (let lc = this.top; lc > lvl; lc--) eps = [this.searchLayer(v, eps, 1, lc)[0].id];
    for (let lc = Math.min(lvl, this.top); lc >= 0; lc--) {
      const W = this.searchLayer(v, eps, this.o.efC, lc), nbrs = this.choose(W, this.o.M);
      this.links[id][lc] = nbrs.map((e) => e.id);
      for (const e of nbrs) {
        const l = this.links[e.id][lc]; l.push(id);
        if (l.length > this.maxLinks(lc)) {
          const cs = l.map((x) => ({ id: x, d: this.d(this.vecs[e.id], this.vecs[x]) })).sort((a, b) => a.d - b.d || a.id - b.id);
          this.links[e.id][lc] = this.choose(cs, this.maxLinks(lc)).map((x) => x.id);
        }
      }
      eps = W.map((e) => e.id);
    }
    if (lvl > this.top) { this.entry = id; this.top = lvl; }
    return id;
  }
  remove(id) { if (id < 0 || id >= this.size) throw new Error("no such id"); this.deleted.add(id); } // mark only, links stay
  // k nearest live ids with ef-wide beam at layer 0; also returns the distance calls this one query spent
  search(q, k, ef) {
    const before = this.calls;
    if (this.entry < 0) return { ids: [], calls: 0 };
    let eps = [this.entry];
    for (let lc = this.top; lc > 0; lc--) eps = [this.searchLayer(q, eps, 1, lc)[0].id];
    const W = this.searchLayer(q, eps, Math.max(ef, k), 0).filter((e) => !this.deleted.has(e.id));
    return { ids: W.slice(0, k).map((e) => e.id), calls: this.calls - before };
  }
}
