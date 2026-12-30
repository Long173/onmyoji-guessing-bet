// tests/betting-mechanics-32f.ts — pool kit 狸猫 208 Tanuki (betting-tanuki208.ts), MAX (betting) mode:
//   wiring + IR patches, Demon Sake Gourd (120%, Sake Fume, provoke), Drunken Stupor (pass out, recover, woken by an attack),
//   Blazing Sake (heal, 20% current HP, Fume → Fire, burn tick), AI weights, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-tanuki208.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(208, 40000, extra), unit(202, 30000), unit(203, 30000)];
const BLUE = (extra: any = {}) => [unit(203, 900000, extra), unit(205, 800000, extra), unit(202, 700000, extra)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, k: (b.teams[0].members as any[]).find((e: any) => M.isTanuki(e)), installed, foes: b.teams[1].members as any[] };
}
/** Fixes the outcome of the rolls whose tag starts with a key of `rolls`; returns the count of each. */
function rig(b: any, rolls: Record<string, boolean>): Record<string, number> {
  const seen: Record<string, number> = {};
  const orig = Object.getPrototypeOf(b.rng).testHit;
  b.rng.testHit = function (p: number) {
    const key = Object.keys(rolls).find(k => String(this.pending ?? "").startsWith(k));
    const v = orig.call(this, p);
    if (!key) return v;
    seen[key] = (seen[key] ?? 0) + 1;
    return rolls[key];
  };
  return seen;
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const fumes = (b: any, k: any, v: any, n: number) => {
  setStackedStatus(v, StatusBook.get(M.FUME_ID), n, 5, k.id, []);
};
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id) ?? null;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const afterDef = (v: any) => 300 / (300 + v.prop("def"));
const seal = () => markDef({ id: "t32f:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
const MISS = { "status_prob:": false, tanuki208_drunk: false };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["208_01", "208_02", "208_03"].every(id => bettingKitSkillOf(id)?.module === "betting-tanuki208.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(208) === "betting-tanuki208.ts");
  const { b, k, installed } = await match(RED(), BLUE());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 120%, compiled drunk / heal / provoke removed, cost 3", sk(k, "208_01").ir.damage[0].ratioMax === 120 && !sk(k, "208_01").ir.controlRefs.length
    && !sk(k, "208_02").ir.drunk && !sk(k, "208_03").ir.heal.length && sk(k, "208_03").ir.orb.cost === 3);
}

sec("[1] Demon Sake Gourd: 120% ATK, 1 Sake Fume (max 5), 50% provoke");
{
  const { b, k, foes } = await match(RED(), BLUE());
  const f = foes[0], hp0 = f.hp;
  rig(b, MISS);
  await cast(b, k, "208_01", f);
  ok("120% ATK", near(hp0 - f.hp, k.prop("atk") * 1.2 * afterDef(f)), String(hp0 - f.hp));
  ok("1 Fume, no provoke on a miss", M.fumesOn(f) === 1 && !has(f, "provoke"));
  for (let i = 0; i < 6; i++) await cast(b, k, "208_01", f);
  ok("capped at 5, one status", M.fumesOn(f) === 5 && f.statuses.filter((s: any) => s.def.id === M.FUME_ID).length === 1);
  ok("nothing on himself", M.fumesOn(k) === 0);
  rig(b, { "status_prob:": true, tanuki208_wake: false });
  await cast(b, k, "208_01", f);
  ok("provoke lands", has(f, "provoke")?.sourceId === k.id && has(f, "provoke")?.remaining === 1);
  const from = (b.trace as any[]).length;
  await b.runTurn(f, "NORMAL");
  await b.drainEvents();
  const hit = (b.trace as any[]).slice(from).find(t => t.t === "SKILL_CAST" && t.actor === f.id);
  ok("provoked unit basic-attacks him", hit?.target === k.id && hit?.cost === 0, JSON.stringify(hit ?? {}).slice(0, 120));
  ok("provoke gone after its turn, Fumes stay", !has(f, "provoke") && M.fumesOn(f) === 5);
}

sec("[2] Drunken Stupor: pass out, wake up on his turn");
{
  const { b, k, foes } = await match(RED(), BLUE());
  const seen = rig(b, { "status_prob:": false, tanuki208_drunk: true, tanuki208_wake: false });
  await cast(b, foes[0], "203_01", b.teams[0].members[1], "NORMAL");
  ok("another unit's turn end: no roll", !seen.tanuki208_drunk && !M.isDrunk(k));
  await cast(b, k, "208_01", foes[0]);
  ok("his pseudo turn: no roll", !seen.tanuki208_drunk);
  await cast(b, k, "208_01", foes[0], "NORMAL");
  ok("his own turn end: passed out", seen.tanuki208_drunk === 1 && M.isDrunk(k));
  await cast(b, foes[0], "203_01", b.teams[0].members[1], "NORMAL");
  ok("still passed out through another unit's turn", M.isDrunk(k));
  k.hp = 1000;
  rig(b, MISS);
  await cast(b, k, "208_01", foes[0], "NORMAL");
  ok("next turn: awake, recovered 8% max HP", !M.isDrunk(k) && near(k.hp, 1000 + k.maxHp * 0.08), String(k.hp - 1000));
  ok("it is a recovery, not a heal", (b.trace as any[]).some(t => t.t === "RECOVER" && t.dst === k.id));
  k.addStatus(seal(), foes[1].id, 1, 9, [], 1);
  const s2 = rig(b, { ...MISS, tanuki208_drunk: true });
  await cast(b, k, "208_01", foes[0], "NORMAL");
  ok("passive suppression seals it", !s2.tanuki208_drunk && !M.isDrunk(k));
}
{
  let n = 0;
  const { b, k, foes } = await match(RED(), BLUE());
  for (let i = 0; i < 300; i++) { await cast(b, k, "208_01", foes[0], "NORMAL"); if (M.isDrunk(k)) n++; }
  ok("about 40% of his turns", n > 90 && n < 150, n + "/300");
}

sec("[3] Attacked while passed out");
{
  const { b, k, foes } = await match(RED(), BLUE());
  const drink = async () => { rig(b, { "status_prob:": false, tanuki208_drunk: true }); await cast(b, k, "208_01", foes[0], "NORMAL"); };
  await drink();
  let seen = rig(b, { ...MISS, tanuki208_wake: false });
  await cast(b, foes[0], "203_01", k);
  ok("50% fails: still passed out", seen.tanuki208_wake === 1 && M.isDrunk(k));
  await b.damage(foes[0], k, 100, "INDIRECT", 1, null);
  await b.damage(foes[0], k, 100, "CONDUCTION", 1, null);
  ok("indirect / conduction damage is no attack", seen.tanuki208_wake === 1);
  const before = foes.map(f => M.fumesOn(f)), p0 = pos(b, k);
  k.hp = k.maxHp / 2;
  const hp0 = k.hp;
  rig(b, { ...MISS, tanuki208_wake: true });
  await cast(b, foes[1], "205_01", k);
  ok("woken: +30% action bar", !M.isDrunk(k) && near(pos(b, k) - p0, GOAL * 0.3), String((pos(b, k) - p0) / GOAL));
  ok("1 Fume on every enemy", foes.every((f, i) => M.fumesOn(f) === before[i] + 1), foes.map(f => M.fumesOn(f)).join());
  ok("no recovery when woken by an attack", k.hp < hp0);
  seen = rig(b, { ...MISS, tanuki208_wake: true });
  await cast(b, foes[1], "205_01", k);
  ok("awake: attacks do nothing", !seen.tanuki208_wake && foes.every((f, i) => M.fumesOn(f) === before[i] + 1));
}

sec("[4] Blazing Sake");
{
  const { b, k, foes } = await match(RED({ efh: 10000 }), BLUE());
  await cast(b, k, "208_01", foes[0]);
  fumes(b, k, foes[0], 3); fumes(b, k, foes[1], 2);
  k.hp = k.maxHp * 0.5;
  setOrbs(b, k, 3);
  rig(b, { tanuki208_drunk: false });
  const hp0 = foes.map(f => f.hp);
  await cast(b, k, "208_03", foes[0]);
  ok("healed 18% first, 3 onibi paid", near(k.hp, k.maxHp * 0.68) && b.teams[0].orbs.current === 0, String(k.hp / k.maxHp));
  ok("20% of the HP after the heal, on every enemy", foes.every((f, i) => near(hp0[i] - f.hp, k.hp * 0.2 * afterDef(f))), String(hp0[0] - foes[0].hp));
  ok("Fumes turned into as many Fires", foes.every(f => M.fumesOn(f) === 0) && has(foes[0], M.FIRE_ID)?.stacks === 3 && has(foes[1], M.FIRE_ID)?.stacks === 2 && !has(foes[2], M.FIRE_ID));
  const h0 = foes[0].hp, h1 = foes[1].hp;
  await cast(b, foes[0], "203_01", b.teams[0].members[1], "NORMAL");
  const tick = (b.trace as any[]).filter(t => t.t === "DAMAGE" && t.type === "INDIRECT" && t.dst === foes[0].id);
  ok("bearer's turn end: 3 x 5% of his max HP, indirect", tick.length === 1 && near(h0 - foes[0].hp, k.maxHp * 0.15 * afterDef(foes[0])), String(h0 - foes[0].hp));
  ok("the Fire lasts 1 turn, the other bearer keeps his", !has(foes[0], M.FIRE_ID) && has(foes[1], M.FIRE_ID)?.stacks === 2 && foes[1].hp === h1);
  k.hp = 0; k.hpZero = true; await b.resolveLethal(k, foes[2].id); await b.drainEvents();
  await cast(b, foes[1], "205_01", b.teams[0].members[1], "NORMAL");
  ok("burns on after his death", near(h1 - foes[1].hp, k.maxHp * 0.1 * afterDef(foes[1])), String(h1 - foes[1].hp));

  const r = await match(RED(), BLUE({ efr: 1000000 }));
  await cast(r.b, r.k, "208_01", r.foes[0]);
  setOrbs(r.b, r.k, 3);
  await cast(r.b, r.k, "208_03", r.foes[0]);
  ok("resisted conversion: no Fire, Fumes stay", !has(r.foes[0], M.FIRE_ID) && M.fumesOn(r.foes[0]) === 1);

  const s = await match(RED(), BLUE());
  s.k.hp = 1000;
  setOrbs(s.b, s.k, 2);
  await cast(s.b, s.k, "208_03", s.foes[0]);
  ok("onibi short: basic only (Fume, no heal)", s.k.hp === 1000 && M.fumesOn(s.foes[0]) === 1 && s.foes[1].hp === s.foes[1].maxHp);
}

sec("[5] AI: 12.5% + 25% per Fume");
{
  const { b, k, foes } = await match(RED(), BLUE());
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? s?.cost ?? 0);
  const rate = () => { let n = 0; for (let i = 0; i < 4000; i++) if (M.KIT.ruleSkill!(b, k, costOf)!.skill.ir.id === "208_03") n++; return n / 4000; };
  setOrbs(b, k, 3);
  await cast(b, k, "208_01", foes[0]);
  const one = rate();
  ok("1 Fume: 37.5%", Math.abs(one - 0.375) < 0.03, String(one));
  fumes(b, k, foes[0], 0);
  const none = rate();
  ok("0 Fumes: 12.5%", Math.abs(none - 0.125) < 0.03, String(none));
  fumes(b, k, foes[0], 2); fumes(b, k, foes[1], 2);
  ok("4 Fumes on two enemies: always", rate() === 1);
  setOrbs(b, k, 2);
  ok("2 onibi: never", rate() === 0);
}

sec("[6] Full battle");
{
  const { b, k } = await match([unit(208, 60000), unit(202, 30000), unit(203, 30000)], [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === k.id);
  ok("AI rows hand-written", dec.length > 0 && dec.every(t => JSON.stringify(t).includes("狸猫:")), JSON.stringify(dec[0] ?? {}).slice(0, 200));
  ok("both skills cast", ["妖酒壶", "烈焰之酒"].every(n => tr.some(t => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === n)));
  ok("passed out at least once", tr.some(t => t.t === "STATUS_APPLY" && t.status === M.DRUNK_ID));
  ok("compiled statuses never appear", !tr.some(t => t.t === "STATUS_APPLY" && (t.status === "2081_1" || t.status === "DRUNK")));
  const tgt = tr.filter(t => t.t === "AI_TARGET" && t.actor === k.id && t.skill === "妖酒壶");
  ok("KB target rule kept on the basic", tgt.length > 0 && tgt.every(t => t.rule === "优先选择血量低于20%的单位"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, foes, installed } = await match(RED(), BLUE());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:208:drunk:" + k.id));
  ok("BASE: hooks inert", M.KIT.ruleSkill!(b, k, () => 0) === null && M.KIT.damageHook!(sk(k, "208_03").ir) === null
    && await M.KIT.afterCast!(b, k, sk(k, "208_01").ir, foes[0]) === false && M.fumesOn(foes[0]) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
