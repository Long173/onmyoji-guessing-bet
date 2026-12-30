// tests/betting-mechanics-30n.ts — pool kit 鬼金羊 577 Guijinyang (betting-guijinyang577.ts), MAX (betting) mode:
//   wiring, 宿影阵 (start 5, enemy 泛鬼火 losses, cap 8 ⇒ 庇护 + cast), 长星 (effect hit −30%, 长星锁, skipped turn, −3 onibi),
//   compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30n.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-guijinyang577.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(577, 60000, { efh: 10000, ...extra }), unit(202, 30000), unit(203, 30000)];
const BLUE = (extra: any = {}) => [203, 205, 202].map((id, i) => unit(id, 900000 - i * 100000, { atk: 1, spd: 50, efh: 100, ...extra }));
async function match(red: any[] = RED(), blue: any[] = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30n" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, g: b.teams[0].members[0], foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const pool = (b: any, t: number) => b.teams[t].orbs;
/** Sets a pool directly (not a loss). */
const setOrbs = (b: any, t: number, n: number) => { pool(b, t).orb = n; };
const setStacks = (g: any, n: number) => { g.statuses.find((s: any) => s.def.id === M.ARRAY_ID).stacks = n; };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const costOf = (b: any, e: any, base: number) => M.KIT.cost!(b, e, null, base);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["577_01", "577_02", "577_03"].every(id => bettingKitSkillOf(id)?.module === "betting-guijinyang577.ts"));
  const { b, g, installed } = await match();
  const n = (b.bus as any).handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 125% basic, 577_03 costs 3", sk(g, "577_01").ir.damage[0].ratioMax === 125 && sk(g, "577_03").cost === 3);
  ok("Upper Hand: 5 stacks", M.arrayStacks(g) === 5, String(M.arrayStacks(g)));
}

sec("[1] Lodging Shadow Array");
{
  const { b, g, foes } = await match();
  setOrbs(b, 0, 4); setOrbs(b, 1, 5);
  pool(b, 1).pay(2, "orb", "COST");
  ok("enemy pays 2 => 7 stacks, no cast", M.arrayStacks(g) === 7 && pool(b, 0).orb === 4 && pool(b, 1).orb === 3);
  drainOrbs(b, g, 0, 1, "t"); gainOrbs(b, g, 0, 1, "t"); gainOrbs(b, foes[0], 1, 1, "t");
  ok("own loss / enemy gain => no stack", M.arrayStacks(g) === 7);
  const mark = b.trace.length;
  drainOrbs(b, g, 1, 3, "t");   // 4 -> 1; 7+1 = cap, 2 left over, the stolen onibi adds 1
  const drains = b.trace.slice(mark).filter((t: any) => t.t === "ORB_DRAIN" && t.skill === "宿影暗渡");
  ok("cap: 2 own cycled, 1 stolen", drains.length === 2 && drains[0].team === 0 && drains[0].before - drains[0].after === 2 && drains[1].team === 1, JSON.stringify(drains));
  ok("own 4 -> 5, enemy 1 -> 0", pool(b, 0).orb === 5 && pool(b, 1).orb === 0, pool(b, 0).orb + "/" + pool(b, 1).orb);
  ok("leftover 2 + stolen 1 => 3 stacks", M.arrayStacks(g) === 3, String(M.arrayStacks(g)));
  ok("1 shelter", has(g, M.SHELTER_ID)?.stacks === 1);
  // 庇护 blocks every control of one action, then goes
  const stun = bearerTurnControl("stun");
  await applyContested(b, foes[0], g, stun, 1, 1, [], { skill: "t" });
  await applyContested(b, foes[0], g, bearerTurnControl("silence"), 1, 1, [], { skill: "t" });
  ok("shelter blocks both controls of the action", !has(g, "stun") && !has(g, "silence"));
  await cast(b, foes[0], "203_01", g);
  ok("shelter removed at the end of the action", !has(g, M.SHELTER_ID));

  // Wish Power / Righteous Flame
  pool(b, 1).willpower = 4; pool(b, 1).righteousFire = 2;
  ok("gaining them => no stack", M.arrayStacks(g) === 3);
  pool(b, 1).willpower -= 1; pool(b, 1).righteousFire -= 1;
  ok("losing 1 + 1 => 5 stacks", M.arrayStacks(g) === 5, String(M.arrayStacks(g)));
  ok("snapshot still reads both", pool(b, 1).snapshot().willpower === 3 && pool(b, 1).snapshot().righteousFire === 1);
  // own Righteous Flame is turned into onibi first
  pool(b, 0).righteousFire = 1; setOrbs(b, 0, 3); setOrbs(b, 1, 0);
  M.castSleight(b, g);
  ok("own side: Righteous Flame deducted first, 2 onibi restored", pool(b, 0).righteousFire === 0 && pool(b, 0).orb === 4, String(pool(b, 0).orb));
  // empty pools
  setOrbs(b, 0, 0);
  M.castSleight(b, g);
  ok("nothing to deduct / steal => nothing", pool(b, 0).orb === 0 && pool(b, 1).orb === 0);
  // seal, death
  const seal = markDef({ id: "t30n:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  g.addStatus(seal, foes[1].id, 1, 5, [], 1);
  setOrbs(b, 1, 5);
  pool(b, 1).pay(2);
  ok("passive suppression seals it", M.arrayStacks(g) === 5);
  // a real enemy cast pays through the skill path
  const r = await match(RED(), [unit(577, 900000), unit(205, 800000), unit(202, 700000)]);
  setOrbs(r.b, 1, 3); setOrbs(r.b, 0, 0); setStacks(r.g, 0);
  await cast(r.b, r.foes[0], "577_03", r.g);
  ok("enemy skill cost 3 => 3 stacks", M.arrayStacks(r.g) === 3, String(M.arrayStacks(r.g)));
  // mirror: both at 7
  setOrbs(r.b, 0, 4); setOrbs(r.b, 1, 4); setStacks(r.g, 7); setStacks(r.foes[0], 7);
  pool(r.b, 1).pay(1);
  ok("mirror: both cast once and it ends", M.arrayStacks(r.g) < 8 && M.arrayStacks(r.foes[0]) < 8 && !!has(r.g, M.SHELTER_ID) && !!has(r.foes[0], M.SHELTER_ID),
    M.arrayStacks(r.g) + "/" + M.arrayStacks(r.foes[0]));
}

sec("[2] Comet: effect hit, Comet Chain, skipped turn");
{
  const { b, g, foes } = await match();
  setOrbs(b, 0, 8);
  const def0 = foes.map((f: any) => f.prop("def")), efh0 = foes.map((f: any) => f.prop("efh"));
  await cast(b, g, "577_03", foes[0]);
  ok("3 onibi paid", pool(b, 0).orb === 5);
  ok("every enemy effect hit -30%, 1 bearer turn", foes.every((f: any, i: number) => near(efh0[i] - f.prop("efh"), 0.3) && has(f, M.EFH_ID).def.durationPolicy === "TARGET_TURN" && has(f, M.EFH_ID).remaining === 1));
  ok("chain on the target only, DEF -100", !!has(foes[0], M.CHAIN_ID) && !has(foes[1], M.CHAIN_ID) && near(def0[0] - foes[0].prop("def"), 100) && near(def0[1], foes[1].prop("def")));
  await cast(b, g, "577_03", foes[0]);
  ok("recast on the bearer: numbers unchanged", near(def0[0] - foes[0].prop("def"), 100) && near(efh0[0] - foes[0].prop("efh"), 0.3));
  setOrbs(b, 0, 8);
  await cast(b, g, "577_03", foes[1]);
  ok("new target => old mark gone, DEF back", !has(foes[0], M.CHAIN_ID) && !!has(foes[1], M.CHAIN_ID) && near(def0[0], foes[0].prop("def")));
  // the bearer's pseudo turn does not trigger it
  await cast(b, foes[1], "205_01", g);
  ok("pseudo turn: chain stays", !!has(foes[1], M.CHAIN_ID));
  const mark = b.trace.length;
  await b.runTurn(foes[1], "NORMAL");
  const tr = b.trace.slice(mark);
  ok("bearer's turn is skipped", tr.some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === foes[1].id) && !tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === foes[1].id));
  ok("chain, skip and effect-hit debuff gone after it", ![M.CHAIN_ID, M.SKIP_ID, M.EFH_ID].some(id => has(foes[1], id)) && near(def0[1], foes[1].prop("def")) && near(efh0[1], foes[1].prop("efh")));
  const mark2 = b.trace.length;
  await b.runTurn(foes[1], "NORMAL");
  ok("next turn is normal", b.trace.slice(mark2).some((t: any) => t.t === "SKILL_CAST" && t.actor === foes[1].id));

  // Guijinyang controlled when the bearer's turn comes: no skip, the mark waits.
  for (const id of ["stun", "silence"]) {
    const c = await match();
    setOrbs(c.b, 0, 8);
    await cast(c.b, c.g, "577_03", c.foes[1]);
    c.g.addStatus(StatusBook.get(id)!, c.foes[0].id, 1, 3, [], 1);
    const acted = async () => { const at = c.b.trace.length; await c.b.runTurn(c.foes[1], "NORMAL"); return c.b.trace.slice(at).some((t: any) => t.t === "SKILL_CAST" && t.actor === c.foes[1].id); };
    ok(id + " on Guijinyang: the bearer acts, the chain stays", await acted() && !!has(c.foes[1], M.CHAIN_ID));
    for (const st of [...c.g.statuses]) if (st.def.id === id) c.g.expireStatus(st);
    ok(id + " over: the next turn is skipped", !(await acted()) && !has(c.foes[1], M.CHAIN_ID));
  }

  const r = await match(RED({ efh: 0 }), BLUE({ efr: 1000000 }));
  setOrbs(r.b, 0, 8);
  await cast(r.b, r.g, "577_03", r.foes[0]);
  ok("resisted: no debuff, no chain", r.foes.every((f: any) => !has(f, M.CHAIN_ID) && !has(f, M.EFH_ID)));
  const s = await match();
  setOrbs(s.b, 0, 0);
  await cast(s.b, s.g, "577_03", s.foes[0]);
  await s.b.runTurn(s.allies[1], "NORMAL");
  ok("onibi-short fallback: no chain, no relief", !has(s.foes[0], M.CHAIN_ID) && !s.b.trace.some((t: any) => t.status === M.RELIEF_ID));
  // base chance 75% at 0 effect hit / RES
  const c = await match(RED({ efh: 0 }));
  let landed = 0;
  for (let i = 0; i < 600; i++) {
    setOrbs(c.b, 0, 8);
    await cast(c.b, c.g, "577_03", c.foes[0]);
    const st = has(c.foes[0], M.CHAIN_ID);
    if (st) { landed++; c.foes[0].expireStatus(st); }
  }
  ok("chain lands about 75%", landed > 405 && landed < 495, landed + "/600");
}

sec("[3] L5: next turn of another ally costs 3 less");
{
  const { b, g, foes, allies } = await match();
  setOrbs(b, 0, 8);
  await cast(b, g, "577_03", foes[0]);
  await b.runTurn(foes[2], "NORMAL");
  ok("enemy turn: nothing", !b.trace.some((t: any) => t.status === M.RELIEF_ID));
  const costs: Record<string, number[]> = {};
  b.bus.register({ id: "t30n:cost", ownerId: 0, code: "SKILL_SELECT", range: "ALL", priority: 0, passive: false,
    fn: async (ctx: any) => { (costs[ctx.actor.id] ??= []).push(costOf(b, ctx.actor, 4), costOf(b, ctx.actor, 2), costOf(b, ctx.actor, 0)); } });
  setOrbs(b, 0, 0);
  await b.runTurn(g, "NORMAL");
  ok("his own turn: not used", costs[g.id].join() === "4,2,0");
  await b.runTurn(allies[1], "NORMAL");
  ok("next ally: 4 -> 1, 2 -> 0", costs[allies[1].id].join() === "1,0,0", JSON.stringify(costs));
  await b.runTurn(allies[2], "NORMAL");
  ok("the ally after it pays in full", costs[allies[2].id].join() === "4,2,0" && costOf(b, allies[1], 4) === 4);
}

sec("[4] Full battle, compiled AI");
{
  const { b, g } = await match([unit(577, 60000, { spd: 160, efh: 60 }), unit(202, 60000, { atk: 5000 }), unit(255, 60000)], [unit(255, 50000), unit(283, 60000), unit(202, 40000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, b.winner + " in " + b.turn);
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === g.id);
  ok("577_03 whenever affordable, 577_02 never picked", dec.some(d => d.chosen === "鬼宿奇惊·长星") && dec.every(d => d.chosen !== "宿影暗渡" && (d.orbs < 3 || d.chosen === "鬼宿奇惊·长星")));
  ok("target rule: highest HP", tr.some(t => t.t === "AI_TARGET" && t.actor === g.id && t.rule === "优先选择血量高的敌方单位" && t.applied));
  const subs = tr.filter(t => t.t === "SUBCAST" && t.actor === g.id);
  ok("passive casts and skipped turns happen", subs.some(t => t.ref === "577_02") && subs.some(t => t.ref === "577_03"), subs.length + " casts");
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, g, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:577:turn-start") && M.arrayStacks(g) === 0);
  ok("BASE: hooks inert", costOf(b, g, 3) === 3 && !(await M.KIT.afterCast!(b, g, sk(g, "577_03").ir, null as any)));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30n: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
