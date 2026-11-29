// behaviour locks: every number the README and the Results tab quote.
import * as E from "../docs/eval.js";

let failed = 0;
function ok(c, name) { if (!c) { failed++; console.error("FAIL " + name); } }
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

eq(E.CFG, {"n":1500,"q":150,"k":10,"M":8,"efC":64,"efs":[10,20,40,80,160],"dataSeed":1,"querySeed":2,"buildSeed":5,"deleteFrac":0.3,"sizes":[400,1500,4000]}, "config");
eq(E.recallTable(), [["Dev","uniform",10,0.797,151,1500,9.954],["Dev","uniform",20,0.921,222,1500,6.743],["Dev","uniform",40,0.986,349,1500,4.298],["Dev","uniform",80,0.999,552,1500,2.718],["Dev","uniform",160,1,836,1500,1.794],["Dev","clusters",10,0.971,86,1500,17.348],["Dev","clusters",20,0.999,107,1500,14.062],["Dev","clusters",40,1,126,1500,11.936],["Dev","clusters",80,1,178,1500,8.416],["Dev","clusters",160,1,321,1500,4.67],["Held-out","manifold",10,0.994,81,1500,18.435],["Held-out","manifold",20,1,112,1500,13.355],["Held-out","manifold",40,1,164,1500,9.125],["Held-out","manifold",80,1,250,1500,6.004],["Held-out","manifold",160,1,392,1500,3.825]], "recallTable");
eq(E.selectTable(), [["Dev","uniform","simple",645,1,0.787,0.979,0.999,342],["Dev","uniform","heuristic",792,1,0.797,0.986,1,349],["Dev","clusters","simple",299,0.851,0.855,0.877,0.909,107],["Dev","clusters","heuristic",440,1,0.971,1,1,126],["Held-out","manifold","simple",395,1,0.994,1,1,170],["Held-out","manifold","heuristic",509,1,0.994,1,1,164]], "selectTable");
eq(E.layersTable(), [["Dev","uniform",400,0.998,247,0.998,235],["Dev","uniform",1500,0.986,349,0.986,334],["Dev","uniform",4000,0.975,399,0.974,389],["Dev","clusters",400,1,129,1,123],["Dev","clusters",1500,1,126,1,134],["Dev","clusters",4000,0.999,203,0.999,242],["Held-out","manifold",400,1,136,1,126],["Held-out","manifold",1500,1,164,1,159],["Held-out","manifold",4000,1,181,1,180]], "layersTable");
eq(E.deleteTable(), [["Dev","uniform",450,0.979,349,0.991,323],["Dev","clusters",450,1,126,1,113],["Held-out","manifold",450,1,164,1,158]], "deleteTable");
eq(E.reachExplain(), {"allReachable":{"queries":120,"recall":0.965},"someUnreachable":{"queries":30,"recall":0.687}}, "reachExplain");

// statements the Results notes and the README make, checked on the live values
const sel = E.selectTable(), lay = E.layersTable();
ok(sel.find((r) => r[1] === "clusters" && r[2] === "simple")[4] === 0.851, "simple selection leaves 15% of clusters nodes unreachable (reachable 0.851)");
const c4 = lay.find((r) => r[1] === "clusters" && r[2] === 4000); ok(c4[4] === 203 && c4[6] === 242, "clusters at 4000: layers 203 calls against flat 242");
ok(lay.every((r) => Math.abs(r[3] - r[5]) <= 0.002), "layers and flat recall differ by at most 0.002 in every row");
ok(lay.every((r) => Math.abs(r[4] - r[6]) / r[6] < 0.2), "layers and flat calls are within 20% in every row");
ok(E.recallTable().every((r) => r[6] > 1), "every setting uses fewer calls than brute force");
ok(E.recallTable().filter((r) => r[2] === 40).every((r) => r[3] >= 0.986), "recall at ef 40 is at least 0.986 on all three datasets");

console.log(failed ? `parity: ${failed} FAILURES` : "parity: all locks hold");
process.exit(failed ? 1 : 0);
