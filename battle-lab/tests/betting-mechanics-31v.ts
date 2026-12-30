// tests/betting-mechanics-31v.ts — pool kit 巡音流歌 582 Megurine Luka (betting-luka582.ts), MAX (betting) mode:
//   wiring + IR patches, Harmony gain (count, quota, seal) and use, Resonance Wall, damage cut, speed after a control,
//   律动巡游, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31v.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-luka582.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = [unit(582, 60000, { efr: 100 }), unit(202, 60000, { efr: 50 }), unit(203, 60000), unit(205, 60000)];
const BLUE = [203, 205, 202].map(id => unit(id, 900000, { atk: 1, spd: 50 }));
async function match(red: any[] = RED, blue: any[] = BLUE, seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31v" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[];
  return { b, l: allies.find((e: any) => M.isLuka(e)), installed, allies, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const control = (e: any, src: any, id: string, turns = 5) => e.addStatus(bearerTurnControl(id), src.id, 1, turns, [], 1);
const mark = (id: string, o: any = {}) => markDef({ id: "t31v:" + id, name: id, category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "test " + id, ...o } as any, StatusBook);
const debuff = (e: any, src: any, id: string, o: any = {}) => e.addStatus(mark(id, o), src.id, 1, 50, [], 1);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["582_01", "582_02", "582_03"].every(id => bettingKitSkillOf(id)?.module === "betting-luka582.ts"));
  const { b, l, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === l.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: basic 125%", sk(l, "582_01").ir.damage[0].ratioMax === 125);
  const s3 = sk(l, "582_03");
  ok("IR: 582_03 cost 2, no compiled purge / status", s3.cost === 2 && !s3.ir.purge.length && !s3.ir.statusRefs.length);
  ok("initial effect RES noted as a fraction", near(M.initialEfr(l), 1), String(M.initialEfr(l)));
}

sec("[1] Harmony gain");
{
  const { b, l, allies, foes } = await match();
  debuff(allies[1], foes[0], "a"); debuff(allies[2], foes[0], "b"); await b.drainEvents();
  ok("2 debuffs: nothing", M.harmonyOf(l) === 0);
  control(l, foes[0], "silence"); await b.drainEvents();
  ok("third (a control on herself): +1", M.harmonyOf(l) === 1, String(M.harmonyOf(l)));
  for (let i = 0; i < 3; i++) debuff(foes[1], l, "e" + i);
  for (let i = 0; i < 3; i++) allies[1].addStatus(mark("buff" + i, { category: StatusCategory.BUFF_STATE }), l.id, 1, 9, [], 1);
  await b.drainEvents();
  ok("enemy debuffs and ally buffs do not count", M.harmonyOf(l) === 1);
  M.setHarmony(b, l, 4, "test");
  for (let i = 0; i < 15; i++) debuff(allies[1], foes[0], "q" + i);
  await b.drainEvents();
  ok("cap 5 stacks", M.harmonyOf(l) === 5, String(M.harmonyOf(l)));
  M.setHarmony(b, l, 0, "test");
  for (let i = 0; i < 9; i++) debuff(allies[2], foes[0], "r" + i);
  await b.drainEvents();
  ok("gains lost at the cap did not use the quota: 3 more", M.harmonyOf(l) === 3, String(M.harmonyOf(l)));
  for (let i = 0; i < 3; i++) debuff(allies[2], foes[0], "s" + i);
  await b.drainEvents();
  ok("quota 5 used up", M.harmonyOf(l) === 3);
  M.setHarmony(b, l, 0, "test");
  setOrbs(b, l, 0);
  await b.runTurn(l, "NORMAL");
  for (let i = 0; i < 3; i++) debuff(allies[3], foes[0], "u" + i);
  await b.drainEvents();
  ok("quota back after her own turn start", M.harmonyOf(l) === 1, String(M.harmonyOf(l)));
  l.addStatus(mark("seal", { suppressPassive: true, category: StatusCategory.COMMON_MARK }), foes[0].id, 1, 50, [], 1);
  for (let i = 0; i < 3; i++) debuff(allies[3], foes[0], "v" + i);
  await b.drainEvents();
  ok("sealed: nothing", M.harmonyOf(l) === 1);
}

sec("[2] Harmony use + wall duration");
{
  const { b, l, allies, foes } = await match();
  M.setHarmony(b, l, 3, "test");
  debuff(allies[1], foes[0], "a"); debuff(allies[1], foes[0], "b"); debuff(allies[1], foes[0], "c");
  debuff(allies[2], foes[0], "d"); control(allies[2], foes[0], "freeze"); debuff(allies[2], foes[0], "e");
  await b.drainEvents();
  const h0 = M.harmonyOf(l);
  await b.runTurn(foes[0], "NORMAL");
  ok("enemy turn end: 1 stack used", M.harmonyOf(l) === h0 - 1, h0 + " -> " + M.harmonyOf(l));
  ok("controlled ally first: control + oldest debuff", !has(allies[2], "freeze") && !has(allies[2], "t31v:d") && has(allies[2], "t31v:e") && has(allies[1], "t31v:a"));
  ok("it gets 1 wall for 2 turns, others none", st(allies[2], M.WALL_ID)?.stacks === 1 && st(allies[2], M.WALL_ID)?.remaining === 2 && !has(allies[1], M.WALL_ID));
  allies[2].expireStatus(st(allies[2], "t31v:e"));
  M.setHarmony(b, l, 1, "test");
  await b.runTurn(allies[1], "NORMAL");
  ok("own side's turn end too: 2 of 3 dispelled, wall keeps 2 turns after its own tick",
    !has(allies[1], "t31v:a") && !has(allies[1], "t31v:b") && has(allies[1], "t31v:c") && st(allies[1], M.WALL_ID)?.remaining === 2, String(st(allies[1], M.WALL_ID)?.remaining));
  await b.runTurn(allies[2], "NORMAL"); await b.runTurn(allies[2], "NORMAL");
  ok("wall gone after 2 bearer turns", !has(allies[2], M.WALL_ID));
  for (const a of allies) for (const s of [...a.statuses]) if (String(s.def.id).startsWith("t31v:")) a.expireStatus(s);
  allies[3].addStatus(mark("undispellable", { dispellable: false, preventsAction: true }), foes[0].id, 1, 50, [], 1);
  await b.drainEvents();
  M.setHarmony(b, l, 1, "test");
  await b.runTurn(foes[1], "NORMAL");
  ok("undispellable control: stack used, kept, no wall", M.harmonyOf(l) === 0 && has(allies[3], "t31v:undispellable") && !has(allies[3], M.WALL_ID));
  M.setHarmony(b, l, 1, "test");
  await b.runPseudoTurn(foes[1], "PSEUDO_TURN", { skill: foes[1].skills[0], target: l });
  ok("pseudo turn uses nothing", M.harmonyOf(l) === 1);
}

sec("[3] Wall absorption, damage cut");
{
  const { b, l, allies, foes } = await match();
  const a = allies[1];
  M.grantWall(b, l, a, "test"); M.grantWall(b, l, a, "test"); M.grantWall(b, l, a, "test");
  ok("max 2 layers of her 1.0 x 8000", st(a, M.WALL_ID).stacks === 2 && near(M.wallPool(a), 16000), String(M.wallPool(a)));
  const hit = async (v: any, base: number, crit: boolean) => {
    foes[0].base.cri = crit ? 1 : 0;
    v.base.def = 0;
    const hp = v.hp;
    const r = await b.damage(foes[0], v, base, DamageType.NORMAL, 1, null);
    return { r, lost: hp - v.hp };
  };
  const plain = await hit(a, 1000, false);
  ok("normal damage is not absorbed", near(plain.lost, 1000, 1) && near(M.wallPool(a), 16000), String(plain.lost));
  const c1 = await hit(a, 6000, true);
  const crid = foes[0].prop("crid");
  ok("crit damage absorbed", c1.lost === 0 && near(M.wallPool(a), 16000 - 6000 * crid, 1), M.wallPool(a) + " crid " + crid);
  ok("first layer used up", st(a, M.WALL_ID).stacks === 1);
  const left = M.wallPool(a);
  const c2 = await hit(a, 8000, true);
  ok("wall breaks, the rest goes through", near(c2.lost, 8000 * crid - left, 1) && !has(a, M.WALL_ID), String(c2.lost));
  M.grantWall(b, l, allies[2], "test");
  const z = await hit(allies[2], 1000, true);
  ok("bearer with 0 initial RES: same wall", z.lost === 0 && near(M.wallPool(allies[2]), 8000 - 1000 * crid, 1));
  ok("100% RES: 2 full steps = 20%", near(M.damageCut(l), 0.2));
  const d = await hit(l, 1000, false);
  ok("she takes 20% less", near(d.lost, 800, 1), String(d.lost));
  l.base.efr = 9;
  ok("initial RES only (later changes ignored)", near(M.damageCut(l), 0.2));
  l.addStatus(mark("seal", { suppressPassive: true }), foes[0].id, 1, 50, [], 1);
  const s = await hit(l, 1000, false);
  ok("sealed: no cut", near(s.lost, 1000, 1), String(s.lost));
}

sec("[4] Speed after a control");
{
  const { b, l, foes } = await match();
  const spd = l.prop("spd");
  setOrbs(b, l, 0);
  control(l, foes[0], "freeze", 1); await b.drainEvents();
  ok("controlled: no bonus", near(l.prop("spd"), spd));
  await b.runTurn(l, "NORMAL");
  ok("control over: +60 SPD", near(l.prop("spd"), spd + 60), String(l.prop("spd")));
  await b.runTurn(l, "NORMAL");
  ok("1 turn only", near(l.prop("spd"), spd), String(l.prop("spd")));
  control(l, foes[0], "freeze"); control(l, foes[0], "silence"); await b.drainEvents();
  M.setHarmony(b, l, 0, "test");
  l.expireStatus(st(l, "freeze")); await b.runTurn(foes[0], "NORMAL");
  ok("another control left: no bonus", near(l.prop("spd"), spd));
}

sec("[5] 律动巡游");
{
  const { b, l, allies, foes } = await match();
  setOrbs(b, l, 4);
  debuff(allies[1], foes[0], "a"); debuff(allies[1], foes[0], "b");
  control(allies[2], foes[0], "freeze"); control(allies[2], foes[0], "silence");
  await b.drainEvents();
  const h0 = M.harmonyOf(l);
  for (const e of allies) b.timeline.get(e.id).pos = 0;
  await cast(b, l, "582_03", l);
  ok("2 onibi", b.teams[0].orbs.current === 2, String(b.teams[0].orbs.current));
  ok("1 dispel per ally", !has(allies[1], "t31v:a") && has(allies[1], "t31v:b") && allies[2].statuses.filter((s: any) => ["freeze", "silence"].includes(s.def.id)).length === 1);
  ok("wall on every ally", allies.every((e: any) => st(e, M.WALL_ID)?.stacks === 1));
  ok("+2 Harmony", M.harmonyOf(l) === h0 + 2, h0 + " -> " + M.harmonyOf(l));
  const pos = (e: any) => b.timeline.get(e.id).pos / GOAL;
  ok("+30% bar on the ally still controlled only", near(pos(allies[2]), 0.3, 1e-3) && near(pos(allies[1]), 0, 1e-3) && near(pos(allies[3]), 0, 1e-3), pos(allies[2]) + " / " + pos(allies[1]));
  setOrbs(b, l, 0);
  const h1 = M.harmonyOf(l);
  await cast(b, l, "582_03", foes[0]);
  ok("onibi short: basic attack, no effect", M.harmonyOf(l) === h1 && allies.every((e: any) => st(e, M.WALL_ID)?.stacks === 1));
}

sec("[6] Full battle, compiled KB AI");
{
  const { b, l } = await match([unit(582, 60000, { spd: 130, efr: 200 }), unit(202, 60000), unit(203, 60000)], [203, 205, 202].map(id => unit(id, 60000)), 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const chosen = tr.filter(t => t.t === "AI_DECISION" && t.actor === l.id).map(t => t.chosen);
  ok("律动巡游 chosen", chosen.includes("律动巡游"), chosen.slice(0, 6).join(","));
  ok("Harmony used after turns", tr.some(t => t.t === "STACKS" && t.id === l.id && t.stacks < t.from));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, l, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:582:count:" + l.id) && !b.bus.hasHandler("betting:582:before-damage"));
  ok("BASE: afterCast inert", (await M.KIT.afterCast!(b, l, sk(l, "582_03").ir)) === false && M.harmonyOf(l) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31v: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
