import { rng } from "./rng.js";
// Synthetic datasets. dev: uniform, clusters. held-out: manifold (defined with them, never used to change a setting).
export const DATASETS = {
  uniform: { set: "Dev", dim: 16, about: "16-d, uniform in the unit cube" },
  clusters: { set: "Dev", dim: 16, about: "16-d, 20 tight Gaussian clusters" },
  manifold: { set: "Held-out", dim: 32, about: "32-d points on a 4-d linear manifold plus noise" },
};
export const NAMES = Object.keys(DATASETS);
function gauss(r) { return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); }
export function make(name, n, seed) {
  const D = DATASETS[name]; if (!D) throw new Error("unknown dataset " + name);
  const r = rng(seed), shape = rng(777 + name.length * 31 + D.dim); // structure (centres, projection) is fixed per dataset; points use seed
  const out = [];
  if (name === "uniform") for (let i = 0; i < n; i++) out.push(Array.from({ length: D.dim }, () => r()));
  else if (name === "clusters") {
    const C = Array.from({ length: 20 }, () => Array.from({ length: D.dim }, () => shape()));
    for (let i = 0; i < n; i++) { const c = C[Math.floor(r() * 20)]; out.push(c.map((x) => x + 0.05 * gauss(r))); }
  } else {
    const P = Array.from({ length: 4 }, () => Array.from({ length: D.dim }, () => gauss(shape)));
    for (let i = 0; i < n; i++) { const z = Array.from({ length: 4 }, () => r()); out.push(Array.from({ length: D.dim }, (_, j) => z.reduce((s, zi, a) => s + zi * P[a][j], 0) + 0.01 * gauss(r))); }
  }
  return out;
}
