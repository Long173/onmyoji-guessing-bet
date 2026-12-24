// tests/betting-mechanics-29b.ts — pool kit 数珠 301 Juzu (betting-juzu301.ts), MAX (betting) mode:
//   wiring + IR patches, 降魔 (-10% effect hit), Prayer Beads (gain, 6-bead wave, refill, seals), 禅意 (dispel chance,
//   heal, bead cost, bar after the turn, RES on failure, 2-turn duration), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const J = await import(R + "compile/betting-juzu301.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const RED = (extra: any = {}) => [unit(301, 40000, extra), weak(202, 30000), weak(203, 30000)];
const BLUE = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
async function match(red: any[] = RED(), blue: any[] = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t29b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = J.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const j = b.teams[0].members.find((e: any) => J.isJuzu(e));
  return { b, j, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basicOf = (e: any) => e.skills.find((s: any) => Number(s.cost) === 0);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** Real (counted) turn with a forced action. */
const turn = async (b: any, e: any, skill: any, target: any) => { await b.runTurnInner(e, "NORMAL", { skill, target }); await b.drainEvents(); };
const pseudo = async (b: any, e: any, skill: any, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill, target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const sumOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const giveBeads = (j: any, n: number) => {
  j.addStatus(StatusBook.get(J.BEAD_ID) ?? markDef({ id: J.BEAD_ID, name: "佛珠", category: StatusCategory.COMMON_MARK, desc: "t" }, StatusBook), j.id, 1, 99999, [], 6);
  setStackedStatus(j, has(j, J.BEAD_ID).def, n, 6, j.id, []);
};
const debuff = (i: number, extra: any = {}) => markDef({ id: "t29b:deb" + i, name: "debuff" + i, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, desc: "test debuff " + i, ...extra } as any, StatusBook);
const seal = () => debuff(90, { suppressPassive: true, dispellable: false });
/** Fixes every random roll (0 = all chances succeed, 0.999 = all fail). */
const fixRng = (b: any, v: number) => { b.rng.next = () => v; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(J.KIT));
  ok("coverage declares all three skills", ["301_01", "301_02", "301_03"].every(id => bettingKitSkillOf(id)?.module === "betting-juzu301.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(301) === "betting-juzu301.ts" && !!J.KIT.ruleSkill);
  const { b, j, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === j.id);
  const n = (b.bus as any).handlers.length;
  J.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  ok("IR: 301_01 125% kept", sk(j, "301_01").ir.damage[0].ratioMax === 125);
  const z = sk(j, "301_03").ir;
  ok("IR: 301_03 cost 2, no compiled pull / purge / heal", z.orb.cost === 2 && !z.timeline.length && !z.purge.length && !z.heal.length);
}

sec("[1] 降魔杖: -10% effect hit, 2 bearer turns");
{
  const { b, j, foes } = await match(RED({ efh: 10000 }), BLUE({ efh: 50 }));
  const before = foes[0].prop("efh");
  await pseudo(b, j, sk(j, "301_01"), foes[0]);
  ok("effect hit -10", near(before - foes[0].prop("efh"), 0.1), before + " -> " + foes[0].prop("efh"));
  ok("one 降魔 only (no inert KB copy)", foes[0].statuses.filter((s: any) => s.def.name === "降魔").length === 1);
  await turn(b, foes[1], basicOf(foes[1]), j);
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("still there after 1 bearer turn", !!has(foes[0], J.HITDOWN_ID));
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("gone after 2 bearer turns", !has(foes[0], J.HITDOWN_ID) && near(foes[0].prop("efh"), before));
  const r = await match(RED(), BLUE({ efr: 1000000 }));
  await pseudo(r.b, r.j, sk(r.j, "301_01"), r.foes[0]);
  ok("can be resisted", !has(r.foes[0], J.HITDOWN_ID));
}

sec("[2] Prayer Beads: gain");
{
  const { b, j, foes, allies } = await match();
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("enemy action => 1 bead", J.beadsOf(j) === 1);
  await turn(b, allies[1], basicOf(allies[1]), foes[0]);
  ok("ally action => none", J.beadsOf(j) === 1);
  await pseudo(b, foes[1], basicOf(foes[1]), j);
  ok("enemy pseudo turn => none", J.beadsOf(j) === 1);
  foes[1].addStatus(StatusBook.get("stun"), j.id, 1, 1, [], 1);
  await turn(b, foes[1], basicOf(foes[1]), j);
  ok("enemy turn lost to control => none", J.beadsOf(j) === 1);
  j.addStatus(StatusBook.get("stun"), foes[0].id, 1, 1, [], 1);
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("Juzu unable to act => none", J.beadsOf(j) === 1);
  j.statuses.filter((s: any) => s.def.id === "stun").forEach((s: any) => j.expireStatus(s));
  j.addStatus(seal(), foes[0].id, 1, 50, [], 1);
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("passive suppressed => none", J.beadsOf(j) === 1);
}

sec("[3] 6 beads: 150% ATK on every enemy, 30% chance of -50% bar");
{
  const { b, j, foes } = await match();
  const mk0 = b.trace.length;
  await pseudo(b, j, sk(j, "301_01"), foes[2]);
  const basic = sumOn(since(b, mk0), j.id, foes[2].id);
  giveBeads(j, 5);
  for (const f of foes) setPos(b, f, GOAL * 0.8);
  fixRng(b, 0.29);
  let mk = b.trace.length;
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("all beads consumed", J.beadsOf(j) === 0);
  ok("every enemy hit", foes.every((f: any) => sumOn(since(b, mk), j.id, f.id) > 0));
  const r = sumOn(since(b, mk), j.id, foes[2].id) / basic;
  ok("ratio 150 / 125", near(r, 150 / 125, 1e-3), r.toFixed(4));
  ok("roll 0.29 < 30% => -50% bar", foes.every((f: any) => near(pos(b, f), GOAL * 0.3, 1e-6)), foes.map((f: any) => pos(b, f) / GOAL).join(","));
  giveBeads(j, 5);
  for (const f of foes) setPos(b, f, GOAL * 0.8);
  fixRng(b, 0.31);
  mk = b.trace.length;
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("roll 0.31 => damage, no push", sumOn(since(b, mk), j.id, foes[1].id) > 0 && foes.every((f: any) => near(pos(b, f), GOAL * 0.8)));
}

sec("[4] 禅意: cast, chance, dispel, heal, bead, bar");
{
  const { b, j, allies, foes } = await match();
  const a = allies[1];
  setOrbs(b, j, 4);
  setPos(b, j, GOAL * 0.2);
  await turn(b, j, sk(j, "301_03"), j);
  ok("costs 2 onibi", b.teams[0].orbs.current === 2, String(b.teams[0].orbs.current));
  ok("meditating with 1 bead at once", J.isMeditating(j) && J.beadsOf(j) === 1);
  ok("no compiled self pull", near(pos(b, j), GOAL * 0.2));
  // 3 beads => 70%: 0.69 succeeds, 0.71 fails
  giveBeads(j, 3);
  for (let i = 0; i < 4; i++) a.addStatus(debuff(i), foes[0].id, 1, 9, [], 1);
  a.hp = 1000;
  setPos(b, a, GOAL * 0.1);
  fixRng(b, 0.69);
  await turn(b, a, basicOf(a), foes[0]);
  ok("3 of 4 debuffs dispelled", a.statuses.filter((s: any) => String(s.def.id).startsWith("t29b:deb")).length === 1);
  ok("healed 3 x 5% of Juzu's max HP", near(a.hp, 1000 + 3 * 0.05 * j.maxHp, 1), a.hp + " / " + (1000 + 0.15 * j.maxHp));
  ok("1 bead consumed", J.beadsOf(j) === 2);
  ok("+30% bar after the turn, once", near(pos(b, a), GOAL * 0.4, 1e-6) && !has(a, J.PULL_ID), String(pos(b, a) / GOAL));
  ok("no RES on success", !has(a, J.RES_ID));
  fixRng(b, 0.61);   // 2 beads => 60%
  const efr0 = a.prop("efr");
  setPos(b, a, GOAL * 0.1);
  await turn(b, a, basicOf(a), foes[0]);
  ok("failed roll: debuff stays, +40 RES, bead kept, no bar", !!has(a, "t29b:deb3") && near(a.prop("efr") - efr0, 0.4) && J.beadsOf(j) === 2 && near(pos(b, a), GOAL * 0.1));
  // nothing to dispel => RES as well
  const c = allies[2];
  fixRng(b, 0);
  await turn(b, c, basicOf(c), foes[0]);
  ok("nothing to dispel => +40 RES, bead kept", !!has(c, J.RES_ID) && J.beadsOf(j) === 2);
  // enemy turns are not served
  foes[0].addStatus(debuff(5), j.id, 1, 9, [], 1);
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("enemies are not dispelled", !!has(foes[0], "t29b:deb5"));
}

sec("[5] 禅意: controls, refill, seals, duration");
{
  const { b, j, allies, foes } = await match();
  const a = allies[1];
  setOrbs(b, j, 8);
  await turn(b, j, sk(j, "301_03"), j);
  fixRng(b, 0);
  a.addStatus(StatusBook.get("freeze"), foes[0].id, 1, 2, [], 1);
  let mk = b.trace.length;
  await turn(b, a, basicOf(a), foes[0]);
  ok("freeze dispelled before the turn: the ally acts", !has(a, "freeze") && !since(b, mk).some((t: any) => t.t === "ACTION_PREVENTED"));
  ok("last bead refilled at once", J.beadsOf(j) === 1);
  a.addStatus(StatusBook.get("stun"), foes[0].id, 1, 1, [], 1);
  mk = b.trace.length;
  await turn(b, a, basicOf(a), foes[0]);
  ok("stun cannot be dispelled", since(b, mk).some((t: any) => t.t === "ACTION_PREVENTED"));
  // Juzu unable to act: nothing, meditation kept
  a.statuses.filter((s: any) => s.def.id === J.RES_ID).forEach((s: any) => a.expireStatus(s));
  a.addStatus(debuff(1), foes[0].id, 1, 9, [], 1);
  j.addStatus(StatusBook.get("stun"), foes[0].id, 1, 1, [], 1);
  await turn(b, a, basicOf(a), foes[0]);
  ok("Juzu stunned: no dispel, no RES, still meditating", !!has(a, "t29b:deb1") && !has(a, J.RES_ID) && J.isMeditating(j));
  j.statuses.filter((s: any) => s.def.id === "stun").forEach((s: any) => j.expireStatus(s));
  // own turns: dispels herself, lasts 2 own turns after the cast
  j.addStatus(debuff(2), foes[0].id, 1, 9, [], 1);
  await turn(b, j, sk(j, "301_01"), foes[0]);
  ok("own turn 1: dispels herself, still meditating", !has(j, "t29b:deb2") && J.isMeditating(j));
  await turn(b, j, sk(j, "301_01"), foes[0]);
  ok("own turn 2: meditation ends", !J.isMeditating(j));
  a.addStatus(debuff(3), foes[0].id, 1, 9, [], 1);
  await turn(b, a, basicOf(a), foes[0]);
  ok("no dispel afterwards", !!has(a, "t29b:deb3"));
  // onibi-short: fallback, no meditation
  setOrbs(b, j, 0);
  await turn(b, j, sk(j, "301_03"), foes[0]);
  ok("onibi-short: no meditation", !J.isMeditating(j));
}

sec("[6] AI");
{
  const { b, j } = await match();
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? s?.cost ?? 0);
  const pick = () => J.KIT.ruleSkill!(b, j, costOf)!.skill.ir.id;
  setOrbs(b, j, 2);
  ok("not meditating, 2 onibi => 禅意", pick() === "301_03");
  setOrbs(b, j, 1);
  ok("1 onibi => 降魔杖", pick() === "301_01");
  setOrbs(b, j, 8);
  await turn(b, j, sk(j, "301_03"), j);
  ok("meditating => 降魔杖", pick() === "301_01");
}

sec("[7] Full battle");
{
  const { b, j } = await match([unit(301, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 60000, { spd: 120 }), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === j.id).map((x: any) => x.chosen);
  ok("AI uses both skills", dec.includes("禅意") && dec.includes("降魔杖"), dec.join(","));
  const casts = dec.map((x: string, i: number) => (x === "禅意" ? i : -1)).filter((i: number) => i >= 0);
  ok("never recast while meditating (2 basics between)", casts.every((c: number, i: number) => i === 0 || c - casts[i - 1] >= 3), casts.join(","));
  ok("bead wave fired", tr.some((x: any) => x.t === "SKILL_CAST" && x.actor === j.id && x.skill === "轮回"));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === j.id && x.skill === "降魔杖");
  ok("basic keeps the KB target rule", tgt.some((x: any) => x.rule === "优先选择血量低于20%的单位"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, j, installed, foes } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:301:bead:" + j.id) && !b.bus.hasHandler("betting:301:zen:" + j.id));
  await turn(b, foes[0], basicOf(foes[0]), j);
  ok("BASE: no bead, AI hook inert", J.beadsOf(j) === 0 && J.KIT.ruleSkill!(b, j, () => 0) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
