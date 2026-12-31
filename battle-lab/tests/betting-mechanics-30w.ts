// tests/betting-mechanics-30w.ts — pool kit 一反木绵 320 Ittan-momen (betting-ittanmomen320.ts), MAX (betting) mode:
//   wiring, Hinder, bind (layers, SPD, steal, release), permanent steal, repeat cast, Crimson Night Bloom, AI, full battle;
//   BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30w.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-ittanmomen320.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const ATK = 3000, HALF = 0.5;   // 300 DEF
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: ATK, hp, def: 300, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(320, 60000, { efh: 1000, ...extra }), unit(202, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [203, 205, 202].map((id, i) => unit(id, 900000 - i * 1e5, { atk: 1, spd: 50, efh: 20, ...extra }));
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30w" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, it: b.teams[0].members[0] as any, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, onibi = 6) => {
  setOrbs(b, e, onibi);
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const loss = async (v: any, fn: () => Promise<void>) => { const h = v.hp; await fn(); return h - v.hp; };
const kill = async (b: any, src: any, v: any) => { await b.damage(src, v, 1e9, DamageType.FIXED); await b.drainEvents(); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["320_01", "320_02", "320_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ittanmomen320.ts"));
  ok("AI rule declared", bettingAiRuleOf(320) === "betting-ittanmomen320.ts");
  const { b, it, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === it.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: costs 0 / 1 / 3, compiled steal removed", sk(it, "320_01").cost === 0 && sk(it, "320_02").cost === 1 && sk(it, "320_03").cost === 3 && sk(it, "320_02").ir.steals.length === 0);
}

sec("[1] Binding Strike");
{
  const { b, it, foes } = await match(RED(), FOES());
  const v = foes[0], before = v.prop("dmgDealtB");
  const d = await loss(v, () => cast(b, it, "320_01", v));
  ok("120% ATK", near(d, ATK * 1.2 * HALF, 1), String(d));
  const st = () => v.statuses.find((s: any) => s.def.id === M.HINDER_ID);
  ok("Hinder -15%, 2 bearer turns", near(v.prop("dmgDealtB") - before, -0.15) && st()?.remaining === 2);
  await cast(b, it, "320_01", v);
  ok("refresh does not stack", near(v.prop("dmgDealtB") - before, -0.15));
  await b.runTurn(it, "NORMAL");
  ok("does not tick on her turn", st()?.remaining === 2);
  await b.runTurn(v, "NORMAL"); await b.runTurn(v, "NORMAL");
  ok("gone after 2 turns of the bearer", !st() && near(v.prop("dmgDealtB"), before));
}

sec("[2] Snow Weave: bind, SPD, steal, layers");
{
  const { b, it, foes } = await match(RED({ cri: 10 }), FOES({ efr: 50, cri: 30 }));
  const [v, w] = foes;
  const s0 = { spd: v.prop("spd"), efh: v.prop("efh"), efr: v.prop("efr"), cri: v.prop("cri") };
  const i0 = { efh: it.prop("efh"), efr: it.prop("efr"), cri: it.prop("cri") };
  it.effects.push({ prop: "cri", value: -it.prop("cri"), mode: "FIXED", source: "t30w" });
  const d = await loss(v, () => cast(b, it, "320_02", v));
  it.effects = it.effects.filter((e: any) => e.source !== "t30w");
  ok("80% ATK, 1 onibi", near(d, ATK * 0.8 * HALF, 1) && orbs(b, it) === 5, d + " / " + orbs(b, it));
  ok("3 layers, -25 SPD", M.layersOn(v, it) === 3 && near(v.prop("spd"), s0.spd - 25));
  const moved = (p: "efh" | "efr" | "cri") => near(v.prop(p), Math.max(0, s0[p] - 0.4)) && near(it.prop(p), i0[p] + 0.4);
  ok("40 points of effect hit, RES and crit moved", moved("efh") && moved("efr") && moved("cri"), [v.prop("efh"), it.prop("efh"), v.prop("cri"), it.prop("cri")].join(" / "));
  ok("other enemies untouched", near(w.prop("efh"), s0.efh));
  setOrbs(b, it, 0);
  await b.runTurn(it, "NORMAL");
  ok("her own turn end adds nothing", M.layersOn(v, it) === 3);
  v.addStatus(markDef({ id: "t30w:stun", name: "stun", category: StatusCategory.COMMON_MARK, desc: "t", preventsAction: true }, StatusBook), v.id, 1, 99, [], 1);
  for (let i = 0; i < 3; i++) await b.runTurn(v, "NORMAL");
  ok("+1 at each turn end of the bearer, SPD stays -25", M.layersOn(v, it) === 6 && near(v.prop("spd"), s0.spd - 25), String(M.layersOn(v, it)));

  const c = await match(RED(), FOES());
  await cast(c.b, c.it, "320_02", c.foes[0]);
  await cast(c.b, c.it, "320_02", c.foes[1]);
  ok("new target: old bind dropped, stats returned", M.layersOn(c.foes[0], c.it) === 0 && M.layersOn(c.foes[1], c.it) === 3
    && near(c.foes[0].prop("efh"), 0.2) && near(c.foes[0].prop("spd"), 50) && near(c.it.prop("efh"), 10 + 0.4), String(c.it.prop("efh")));
  c.foes[1].dispel(M.TANGLE_ID);
  await c.b.runTurn(c.foes[2], "NORMAL");
  ok("dispelled: steal ends on both sides", near(c.foes[1].prop("efh"), 0.2) && near(c.it.prop("efh"), 10));
  const r = await match(RED({ efh: 0 }), FOES({ efr: 1e9 }));
  await cast(r.b, r.it, "320_02", r.foes[0]);
  ok("resisted: no bind, no steal", M.layersOn(r.foes[0], r.it) === 0 && near(r.it.prop("efh"), 0));
}

sec("[3] Layers lost to normal attacks, turn end");
{
  const { b, it, foes } = await match(RED(), FOES());
  const [v, w] = foes;
  await cast(b, it, "320_02", v);
  await b.damage(w, it, 10, DamageType.NORMAL); await b.drainEvents();
  ok("damage outside a normal attack: unchanged", M.layersOn(v, it) === 3);
  it.addStatus(markDef({ id: "t30w:seal", name: "seal", category: StatusCategory.COMMON_MARK, desc: "t", suppressPassive: true }, StatusBook), it.id, 1, 99, [], 1);
  await cast(b, w, "205_01", it);
  ok("normal attack on her: -1 (passive suppression does not stop it)", M.layersOn(v, it) === 2, String(M.layersOn(v, it)));
  const [ally] = b.teams[0].members.slice(1);
  await cast(b, w, "205_01", ally);
  ok("normal attack on an ally: unchanged", M.layersOn(v, it) === 2);
  await cast(b, w, "205_01", it); await cast(b, w, "205_01", it);
  ok("0 layers: unbound, stats back", M.layersOn(v, it) === 0 && near(v.prop("spd"), 50) && near(it.prop("efh"), 10));
}

sec("[4] Repeat cast on the bound target");
{
  const { b, it, foes } = await match(RED(), FOES());
  await cast(b, it, "320_02", foes[0]);
  const d = await loss(foes[0], () => cast(b, it, "320_02", foes[0]));
  ok("185% + 3 x 36% = 293%", near(d, ATK * 2.93 * HALF, 1), String(d));
  ok("all layers used, unbound", M.boundBy(b, it) === null && near(it.prop("efh"), 10));
}

sec("[5] Defeats");
{
  const { b, it, foes } = await match(RED(), FOES());
  const v = foes[0];
  await cast(b, it, "320_02", v);
  await kill(b, it, v);
  ok("own kill: stolen stats kept, bind over", near(it.prop("efh"), 10.4) && M.boundBy(b, it) === null && !it.hasStatus(M.STOLEN_ID));
  await b.revive(v, 1000);
  ok("revived enemy stays without them, SPD back", near(v.prop("efh"), 0) && near(v.prop("spd"), 50));
  await cast(b, it, "320_02", foes[1]);
  await kill(b, it, foes[1]);
  ok("second kill adds up", near(it.prop("efh"), 10.8), String(it.prop("efh")));
  const o = await match(RED(), FOES());
  await cast(o.b, o.it, "320_02", o.foes[0]);
  await kill(o.b, o.b.teams[0].members[1], o.foes[0]);
  ok("another killer: nothing kept", near(o.it.prop("efh"), 10));
  const x = await match(RED(), FOES());
  await cast(x.b, x.it, "320_02", x.foes[0]);
  await kill(x.b, x.foes[1], x.it);
  ok("Ittan-momen defeated: bind ends, stats returned", !x.it.alive && near(x.foes[0].prop("efh"), 0.2) && near(x.foes[0].prop("spd"), 50));
}

sec("[6] Crimson Night Bloom");
{
  const { b, it, foes } = await match(RED(), FOES());
  const [v, w, u] = foes;
  it.effects.push({ prop: "cri", value: -9, mode: "FIXED", source: "t30w" });   // the stolen crit must not show in the numbers
  const full = ATK * 3.44 * HALF;
  const d = await loss(v, () => cast(b, it, "320_03", v, 6));
  ok("nobody bound: 344% on one target, 2 onibi back", near(d, full, 1) && orbs(b, it) === 5, d + " / " + orbs(b, it));
  await cast(b, it, "320_02", v);
  const hw = w.hp, hu = u.hp;
  const dv = await loss(v, () => cast(b, it, "320_03", w, 6));
  ok("target and bound enemy both take 344%", near(dv, full, 1) && near(hw - w.hp, full, 1) && u.hp === hu);
  ok("two targets: no refund, +1 layer", orbs(b, it) === 3 && M.layersOn(v, it) === 4, orbs(b, it) + " / " + M.layersOn(v, it));
  const ds = await loss(v, () => cast(b, it, "320_03", v, 6));
  ok("target = bound enemy: hit once, refund, +1 layer", near(ds, full, 1) && orbs(b, it) === 5 && M.layersOn(v, it) === 5);
  const df = await loss(v, () => cast(b, it, "320_03", v, 1));
  ok("onibi short: one normal attack, no refund, no layer", near(df, ATK * 1.2 * HALF, 1) && orbs(b, it) === 1 && M.layersOn(v, it) === 5, String(df));
  v.hp = 100;
  await cast(b, it, "320_03", w, 6);
  ok("bound enemy defeated by the second target hits: stats kept", !v.alive && near(it.prop("efh"), 10.4));
}

sec("[7] AI");
{
  const { b, it, foes } = await match(RED(), FOES());
  const rule = () => M.KIT.ruleSkill!(b, it, (s: any) => s.cost)?.skill?.ir?.id;
  const tgt = (id: string) => M.KIT.target!(it, sk(it, id).ir, foes.filter((f: any) => f.alive))?.target;
  setOrbs(b, it, 4);
  ok("nobody Entangled: Snow Weave", rule() === "320_02");
  await cast(b, it, "320_02", foes[1]);
  setOrbs(b, it, 4);
  ok("somebody Entangled: Crimson Night Bloom", rule() === "320_03");
  ok("... on an enemy without Entangle", Array.from({ length: 12 }, () => tgt("320_03")).every(t => t !== foes[1]));
  setOrbs(b, it, 2);
  ok("... onibi short: normal attack", rule() === "320_01");
  await cast(b, it, "320_01", foes[0]);
  ok("normal attack: an enemy without Hinder", Array.from({ length: 12 }, () => tgt("320_01")).every(t => t !== foes[0]));
  foes[1].hp = foes[1].maxHp * 0.25; foes[2].hp = foes[2].maxHp * 0.1;
  setOrbs(b, it, 3);
  ok("enemy below 30%: Crimson Night Bloom on the lowest", rule() === "320_03" && tgt("320_03") === foes[2]);
  foes[1].dispel(M.TANGLE_ID); setOrbs(b, it, 1);
  ok("enemy below 30%, onibi short: normal attack on the one below 20%", rule() === "320_01" && tgt("320_01") === foes[2]);
}
for (const seed of [3, 4]) {
  const { b, it } = await match([unit(320, 60000, { spd: 150, efh: 100 }), unit(202, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(202, 60000)], seed, false);
  await b.run();
  const tr = b.trace as any[];
  ok("seed " + seed + ": battle finishes", b.winner === 0 || b.winner === 1, String(b.winner));
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === it.id).map(t => t.chosen);
  ok("seed " + seed + ": opens with Snow Weave, uses Crimson Night Bloom", dec[0] === "雪织" && dec.includes("绯夜散华"), dec.join(","));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, it, foes, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed, hooks inert", installed.length === 0 && !b.bus.hasHandler("betting:320:death:" + it.id)
    && M.KIT.damageHook!(sk(it, "320_03").ir) === null && M.KIT.ruleSkill!(b, it, () => 0) === null && M.KIT.target!(it, sk(it, "320_03").ir, foes) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30w: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
