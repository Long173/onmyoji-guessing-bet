// tests/betting-mechanics-31f.ts — pool kit 跳跳弟弟 225 Kyonshi Ototo (betting-tiaotiao225.ts), MAX (betting) mode:
//   wiring + IR patch, Expel (+9% of damage taken as ATK), Poison Gas Fountain (92% all, 2 poison ticks of 26% indirect,
//   Corrosive Toxin on dispel only), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-tiaotiao225.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const FOES = (extra: any = {}) => [203, 205, 202].map(id => unit(id, 900000, { atk: 1, spd: 50, ...extra }));
const RED = (extra: any = {}) => [unit(225, 60000, { efh: 10000, ...extra }), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isOtoto(e)) ?? b.teams[0].members[0];
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => { await b.runPseudoTurn(e, type, { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number, type?: string) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst && (!type || t.type === type));
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
/** Dispel through the same steps as the skill path. */
const removePoison = async (b: any, v: any, by: string) => {
  const s = st(v, M.POISON_ID);
  by === "DISPEL" ? v.dispel(M.POISON_ID) : v.remove(M.POISON_ID);
  b.queueEvent(EV.STATUS_REMOVE, { battle: b, entity: v, status: M.POISON_ID, name: s.def.name, by, side: "ALLY", what: "DEBUFF", src: v.id, skill: "test" }, v.id, v.teamId);
  await b.drainEvents();
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["225_01", "225_02", "225_03"].every(id => bettingKitSkillOf(id)?.module === "betting-tiaotiao225.ts"));
  ok("compiled AI kept (no hand-written rule)", bettingAiRuleOf(225) === null && !M.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 125% basic, 92% / 26% ultimate, cost 2", sk(m, "225_01").ir.damage[0].ratioMax === 125 && sk(m, "225_03").ir.damage[0].ratio === 92
    && sk(m, "225_03").ir.damage[1].ratio === M.OTOTO.poisonRatio && sk(m, "225_03").ir.orb.cost === 2);
}

sec("[1] Expel");
{
  const { b, m, foes, allies } = await match(RED(), FOES({ atk: 3000 }));
  const atk0 = m.prop("atk");
  let hp0 = m.hp;
  await act(b, foes[0], "203_01", m);
  const lost1 = hp0 - m.hp;
  ok("first hit: +9% of the damage taken", lost1 > 0 && near(m.prop("atk") - atk0, lost1 * 0.09, 1e-3), JSON.stringify({ lost1, gain: m.prop("atk") - atk0 }));
  hp0 = m.hp;
  await act(b, foes[0], "203_01", m);
  const lost2 = hp0 - m.hp;
  ok("second hit accumulates", lost2 > 0 && near(m.prop("atk") - atk0, (lost1 + lost2) * 0.09, 1e-3));
  const mid = m.prop("atk");
  await act(b, foes[0], "203_01", allies[1]);
  ok("an ally's damage gives nothing", near(m.prop("atk"), mid));
  m.addShield({ value: 1e6, sourceId: m.id, dispellable: true, tag: "t31f" });
  hp0 = m.hp;
  await act(b, foes[0], "203_01", m);
  ok("shield-absorbed damage counts", near(m.hp, hp0) && near(m.prop("atk") - mid, lost2 * 0.09, 1), String(m.prop("atk") - mid));
  const sealed = m.prop("atk");
  m.addStatus(markDef({ id: "t31f:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook), foes[1].id, 1, 5, [], 1);
  await act(b, foes[0], "203_01", m);
  ok("sealed by passive suppression", near(m.prop("atk"), sealed));
}

sec("[2] Poison Gas Fountain");
{
  const { b, m, foes } = await match(RED(), FOES());
  setOrbs(b, m, 8);
  const atk = m.prop("atk"), mul = 300 / (300 + foes[0].prop("def"));
  let mk = b.trace.length;
  await act(b, m, "225_03", foes[0]);
  let tr = since(b, mk);
  ok("one 92% hit on every enemy, no indirect damage at cast time", foes.every((f: any) => dmgOn(tr, m.id, f.id).length === 1 && near(dmgOn(tr, m.id, f.id)[0].breakdown.final, atk * 0.92 * mul, 1)),
    JSON.stringify(dmgOn(tr, m.id, foes[0].id).map((t: any) => [t.type, t.final])));
  ok("poison on every enemy, 2 bearer turns", foes.every((f: any) => st(f, M.POISON_ID)?.remaining === 2 && st(f, M.POISON_ID).def.durationPolicy === "TARGET_TURN"));
  ok("no inert KB status", foes.every((f: any) => !st(f, "2253_1") && !st(f, "2255_1")));
  const tick = async (type: string) => { mk = b.trace.length; await act(b, foes[0], "203_01", m, type); return dmgOn(since(b, mk), m.id, foes[0].id, "INDIRECT"); };
  ok("pseudo turn: no tick, no countdown", (await tick("PSEUDO_TURN")).length === 0 && st(foes[0], M.POISON_ID).remaining === 2);
  const atk1 = m.prop("atk");
  const t1 = await tick("NORMAL");
  ok("first turn end: 26% indirect", t1.length === 1 && near(t1[0].breakdown.base, atk1 * 0.26, atk1 * 0.001), JSON.stringify(t1.map((t: any) => t.breakdown.base)));
  ok("second turn end ticks, then the poison expires without Corrosive Toxin", (await tick("NORMAL")).length === 1 && !st(foes[0], M.POISON_ID) && !st(foes[0], M.TOXIN_ID));
  ok("no third tick", (await tick("NORMAL")).length === 0);
  await act(b, m, "225_03", foes[0]);
  ok("recast refreshes, no stacking", st(foes[1], M.POISON_ID).stacks === 1 && st(foes[1], M.POISON_ID).remaining === 2);
}

sec("[3] Corrosive Toxin");
{
  const { b, m, foes } = await match(RED(), FOES());
  setOrbs(b, m, 8);
  const def0 = foes[0].prop("def");
  await act(b, m, "225_03", foes[0]);
  await removePoison(b, foes[0], "DISPEL");
  ok("dispelled: -40% DEF, 2 bearer turns", near(foes[0].prop("def"), def0 * 0.6, 1e-6) && st(foes[0], M.TOXIN_ID)?.remaining === 2, String(foes[0].prop("def")));
  ok("the toxin is not dispellable", !foes[0].dispel(M.TOXIN_ID));
  await act(b, m, "225_03", foes[0]);
  await removePoison(b, foes[0], "DISPEL");
  ok("dispelled again: still -40%", near(foes[0].prop("def"), def0 * 0.6, 1e-6));
  await removePoison(b, foes[1], "REMOVE");
  ok("removed without a dispel: nothing", !st(foes[1], M.TOXIN_ID));
  for (let i = 0; i < 2; i++) await act(b, foes[0], "203_01", m, "NORMAL");
  ok("toxin gone after 2 bearer turns, DEF back", !st(foes[0], M.TOXIN_ID) && near(foes[0].prop("def"), def0, 1e-6));
  const r = await match(RED({ efh: 0 }), FOES({ efr: 1e6 }));
  setOrbs(r.b, r.m, 8);
  await act(r.b, r.m, "225_03", r.foes[0]);
  ok("the poison can be resisted", r.foes.every((f: any) => !st(f, M.POISON_ID)));
  const s = await match(RED(), FOES());
  setOrbs(s.b, s.m, 0);
  await act(s.b, s.m, "225_03", s.foes[0]);
  ok("onibi-short: basic attack, no poison", s.foes.every((f: any) => !st(f, M.POISON_ID)));
}

sec("[4] AI (compiled KB rows) in real battles");
{
  const run = async (blue: any[], orbs: number | null, prep?: (foes: any[]) => void) => {
    const r = await match([unit(225, 900000, { spd: 300 })], blue, 3);
    if (orbs !== null) setOrbs(r.b, r.m, orbs);
    prep?.(r.foes);
    const mk = r.b.trace.length;
    await r.b.runPseudoTurn(r.m, "NEW_TURN");
    const tr = since(r.b, mk).filter((t: any) => t.actor === r.m.id);
    return { chosen: tr.find((t: any) => t.t === "AI_DECISION")?.chosen, target: tr.find((t: any) => t.t === "AI_TARGET")?.chosen, foes: r.foes };
  };
  ok("3 enemies, 2 onibi => Poison Gas Fountain", (await run(FOES(), 2)).chosen === "毒气喷泉");
  const low = await run(FOES(), 0, f => { f[2].hp = f[2].maxHp * 0.1; });
  ok("0 onibi => Straight Punch on the unit below 20% HP", low.chosen === "直拳" && low.target === low.foes[2].id, JSON.stringify([low.chosen, low.target]));
  const one = await run([FOES()[0]], 5), six = await run([FOES()[0]], 6);
  ok("1 enemy, 5 onibi => Straight Punch", one.chosen === "直拳", String(one.chosen));
  ok("1 enemy, 6 onibi => Poison Gas Fountain", six.chosen === "毒气喷泉", String(six.chosen));
}

sec("[5] Full battle");
{
  const { b, m } = await match([unit(225, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)], [203, 205, 202].map(id => unit(id, 60000)), 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner === 0 || b.winner === 1, String(b.winner));
  ok("poison applied and ticking", tr.some((t: any) => t.t === "STATUS_APPLY" && t.src === m.id && t.status === M.POISON_ID) && tr.some((t: any) => t.t === "DAMAGE" && t.type === "INDIRECT" && t.src === m.id));
  ok("Expel procs", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === m.id && t.skill === "驱逐"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:225:poison") && !b.bus.hasHandler("betting:225:expel:" + m.id));
  ok("BASE: damage hook inert", M.KIT.damageHook!(sk(m, "225_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
