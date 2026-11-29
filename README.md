# Skiplink

Finding the nearest points to a query by comparing it to every point costs one distance calculation per point. An HNSW index keeps a graph of near neighbours and walks it toward the query, so it compares the query to a small fraction of the points and usually still finds the true nearest ones. Skiplink is a small HNSW index written from the paper's description and measured on three synthetic datasets: recall against exact search, distance calls, neighbour selection, the layer hierarchy and deletion by marking. **No network access, zero runtime dependencies, runs in the browser.**

**Live:** https://aditya2375.github.io/skiplink/

![status](https://github.com/Aditya2375/skiplink/actions/workflows/ci.yml/badge.svg)

## What this is

[hnswlib](https://github.com/nmslib/hnswlib) (Apache-2.0) is a header-only C++ HNSW library with Python bindings. Skiplink is an original, small study of the algorithm it implements. It does not use hnswlib's code, is not affiliated with it, does not run it, and says nothing about its speed. hnswlib's optimised C++, SIMD distances, other metrics, multithreading, filtering, persistence and replacing deleted points are not here.

- **Index.** `docs/hnsw.js`: random top layers, insertion by greedy descent and a beam search at each layer, two-way links, at most M links per node above layer 0 and 2M at layer 0, pruning on overflow, a layer-0 beam search for queries, and deletion by marking.
- **Neighbour selection.** **simple** keeps the M closest candidates. **heuristic** keeps a candidate only if it is closer to the new point than to every neighbour already kept.
- **Counting.** Every distance evaluation is counted in building and in queries. Brute force costs one per point. Recall@10 is the share of the exact 10 nearest points returned, over 150 queries that are not in the index.
- **Datasets.** `docs/data.js`, seeded, 1,500 points. Dev: uniform (16-d) and clusters (16-d, 20 tight clusters). Held-out, defined with them but never used to change a setting: manifold (32-d points on a 4-d linear manifold plus noise).

What is not here: other distances, timings, large indexes, real embeddings, persistence, filtering, updates that reuse deleted slots. M 8 and build beam 64 are the only build settings measured.

## Run it

Needs Node 20 or newer.

```bash
git clone https://github.com/Aditya2375/skiplink && cd skiplink
make test            # unit, parity locks, static checks
make serve           # http://localhost:8000
npm ci --ignore-scripts && npx playwright install chromium && make browser-test   # optional browser E2E
```

```js
import * as E from "./docs/eval.js";
console.log(E.view("clusters", "heuristic", "layers", 40).text);   // index shape and one query, with true ranks
console.log(E.recallTable());                                      // recall and calls against beam width
```

## Results

Computed by `docs/eval.js`, locked in `tests/parity.mjs`, and recomputed live on the Results tab (a browser test compares every table to the Node numbers).

### Read this first: what is by construction

Recall rises and cost rises as the beam widens. Any graph search with a wider beam does that. The findings worth reading are where the graph fails (table 2), and what the layers did not do (table 3).

### 1. Recall and cost against beam width

| Set | Dataset | ef | Recall@10 | Distance calls per query | Brute force | Fewer calls than brute force (x) |
|---|---|---|---|---|---|---|
| Dev | uniform | 10 | 0.797 | 151 | 1500 | 9.954 |
| Dev | uniform | 20 | 0.921 | 222 | 1500 | 6.743 |
| Dev | uniform | 40 | 0.986 | 349 | 1500 | 4.298 |
| Dev | uniform | 80 | 0.999 | 552 | 1500 | 2.718 |
| Dev | uniform | 160 | 1 | 836 | 1500 | 1.794 |
| Dev | clusters | 10 | 0.971 | 86 | 1500 | 17.348 |
| Dev | clusters | 20 | 0.999 | 107 | 1500 | 14.062 |
| Dev | clusters | 40 | 1 | 126 | 1500 | 11.936 |
| Dev | clusters | 80 | 1 | 178 | 1500 | 8.416 |
| Dev | clusters | 160 | 1 | 321 | 1500 | 4.67 |
| Held-out | manifold | 10 | 0.994 | 81 | 1500 | 18.435 |
| Held-out | manifold | 20 | 1 | 112 | 1500 | 13.355 |
| Held-out | manifold | 40 | 1 | 164 | 1500 | 9.125 |
| Held-out | manifold | 80 | 1 | 250 | 1500 | 6.004 |
| Held-out | manifold | 160 | 1 | 392 | 1500 | 3.825 |

Default index: heuristic selection, layers, M 8, build beam 64, 1,500 points. At ef 40 recall is at least 0.986 on all three datasets, at 4.3x to 11.9x fewer distance calls than brute force on this small index.

### 2. Neighbour selection: simple against heuristic

| Set | Dataset | Selection | Build calls (thousands) | Reachable from entry | Recall@10, ef 10 | ef 40 | ef 160 | Calls per query, ef 40 |
|---|---|---|---|---|---|---|---|---|
| Dev | uniform | simple | 645 | 1 | 0.787 | 0.979 | 0.999 | 342 |
| Dev | uniform | heuristic | 792 | 1 | 0.797 | 0.986 | 1 | 349 |
| Dev | clusters | simple | 299 | 0.851 | 0.855 | 0.877 | 0.909 | 107 |
| Dev | clusters | heuristic | 440 | 1 | 0.971 | 1 | 1 | 126 |
| Held-out | manifold | simple | 395 | 1 | 0.994 | 1 | 1 | 170 |
| Held-out | manifold | heuristic | 509 | 1 | 0.994 | 1 | 1 | 164 |

On clusters, simple selection leaves 15% of the nodes unreachable from the entry point and recall stops at 0.909 even at ef 160, while heuristic reaches everything and recall is 1. On the other two datasets the two are close, and simple builds with fewer calls. Checked rather than assumed: 120 queries have all exact neighbours reachable and reach recall 0.965 at ef 160 under simple selection, and 30 queries have an unreachable neighbour and reach 0.687. Reachability explains most of the loss but not all of it, and this check does not say why the links are lost.

### 3. Layers against one flat layer, ef 40

| Set | Dataset | Points | Recall, layers | Calls, layers | Recall, flat | Calls, flat |
|---|---|---|---|---|---|---|
| Dev | uniform | 400 | 0.998 | 247 | 0.998 | 235 |
| Dev | uniform | 1500 | 0.986 | 349 | 0.986 | 334 |
| Dev | uniform | 4000 | 0.975 | 399 | 0.974 | 389 |
| Dev | clusters | 400 | 1 | 129 | 1 | 123 |
| Dev | clusters | 1500 | 1 | 126 | 1 | 134 |
| Dev | clusters | 4000 | 0.999 | 203 | 0.999 | 242 |
| Held-out | manifold | 400 | 1 | 136 | 1 | 126 |
| Held-out | manifold | 1500 | 1 | 164 | 1 | 159 |
| Held-out | manifold | 4000 | 1 | 181 | 1 | 180 |

Negative result: the hierarchy made almost no difference here. A flat graph entered at the first point reaches the same recall at about the same cost. Recall differs by at most 0.002 in every row and calls by under 20%, and on clusters at 4,000 points the layers need fewer calls (203 against 242). This holds for these sizes and data only.

### 4. Deleting 30% by marking, ef 40

| Set | Dataset | Deleted | Recall, marked | Calls, marked | Recall, rebuilt | Calls, rebuilt |
|---|---|---|---|---|---|---|
| Dev | uniform | 450 | 0.979 | 349 | 0.991 | 323 |
| Dev | clusters | 450 | 1 | 126 | 1 | 113 |
| Held-out | manifold | 450 | 1 | 164 | 1 | 158 |

Recall is against the exact neighbours among the survivors. Marked points keep their links, so the graph stays walkable. The only visible cost is on uniform (0.979 against 0.991 rebuilt). The rebuilt index is smaller, so part of its lower call count is size.

## How it was checked

- Graph invariants on all twelve built indexes (3 datasets x 2 selections x layers or flat): no self links, no duplicates, links only to nodes on that layer, no node over its link limit, the entry point on the top layer, about 1/M of nodes on layer 1.
- A beam as wide as the index returns the exact 10 nearest in order, and with marks, the exact answer over the survivors. Deleted points never come back.
- Cache keys: every build parameter is part of the key (an earlier bug class in other projects), tested by building with each parameter changed.
- Mutation checks run by hand: 29 deliberate breakages (link limits, the heuristic and its tie, the beam stopping rule and admission test, linking, pruning, entry update, descent, level distribution, deletion filter, beam floor, call counting, result order, the layer loop, cache key parts, the reachability walk, dataset shape) each make the tests fail. Two survived the first round and got a tie-case test and a narrow-beam test.
- CI runs the tests on Node 20, 22 and 24, the browser test, gitleaks on full history and two semgrep rules (no innerHTML, no eval, no network calls).

## Limits

Three synthetic datasets, at most 4,000 points, squared Euclidean distance, one M and one build beam, and no timings. Counts of distance calls do not predict speed. The hierarchy finding is not a claim about large indexes or real embeddings.

## License

MIT. Inspired by hnswlib (Apache-2.0, github.com/nmslib/hnswlib). Skiplink uses none of its code.
