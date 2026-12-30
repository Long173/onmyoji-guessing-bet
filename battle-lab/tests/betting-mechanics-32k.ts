// tests/betting-mechanics-32k.ts — pool kit 於菊虫 318 Okikumushi (betting-okikumushi318.ts), MAX (betting) mode:
//   wiring + IR patches, basic + Lv.3 Poison, detonation (16% x level, upgraded Poison), 6 random shots, 105% indirect and
//   Poison copies, DEF cut on indirect damage, -10% SPD once, +10 SPD per poisoned enemy, suppression, KB AI, full battle;
//   BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32k.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-okikumushi318.ts");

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
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32k" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, k: b.teams[0].members.find((e: any) => M.isOkikumushi(e)), installed, foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** Casts and returns the trace rows of the cast. */
const cast = async (b: any, e: any, id: string, target: any): Promise<any[]> => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
  return since(b, mark);
};
const near = (a: number, b: number, eps = 1.01) => Math.abs(a - b) < eps;
const hits = (tr: any[], type: string, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.type === type && (dst === undefined || t.dst === dst));
const levels = (v: any) => M.ownPoisons(v).map((s: any) => Number(s.def.desc.match(/(\d+)级/)[1])).sort((a: number, b: number) => a - b);
const expected = (ratio: number, def: number) => 3000 * ratio * 300 / (300 + def);
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const FOES5 = (extra: any = {}) => [...FOES3(extra), weak(203, 600000, extra), weak(205, 600000, extra)];
const RED = (extra: any = {}) => [unit(318, 60000, extra), unit(202, 30000), unit(203, 30000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["318_01", "318_02", "318_03"].every(id => bettingKitSkillOf(id)?.module === "betting-okikumushi318.ts"));
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: 72%, 36% + 105% indirect, cost 2", sk(k, "318_01").ir.damage[0].ratioMax === 72 && sk(k, "318_03").ir.damage[0].ratio === 36
    && sk(k, "318_03").ir.damage[1].ratio === 105 && sk(k, "318_03").ir.orb.cost === 2);
}

sec("[1] Basic attack: 72%, Poison, detonation chain");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const v = foes[0];
  const spd0 = v.prop("spd"), own0 = k.prop("spd");
  let tr = await cast(b, k, "318_01", v);
  ok("72% ATK, one hit, nothing detonated on a clean target", hits(tr, "NORMAL", v.id).length === 1 && near(hits(tr, "NORMAL", v.id)[0].final, expected(0.72, 400)) && hits(tr, "INDIRECT").length === 0);
  ok("Lv.3 Poison, 2 bearer turns", levels(v).join() === "3" && M.ownPoisons(v)[0].remaining === 2 && M.ownPoisons(v)[0].def.durationPolicy === "TARGET_TURN");
  ok("no compiled 99_1", !tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === "99_1"));
  ok("-10% SPD on the target, +10 SPD on her", near(v.prop("spd"), spd0 * 0.9, 1e-6) && near(k.prop("spd"), own0 + 10, 1e-6));
  tr = await cast(b, k, "318_01", v);
  ok("detonation: 16% x 3, the detonated Poison is gone first", hits(tr, "INDIRECT", v.id).length === 1 && near(hits(tr, "INDIRECT", v.id)[0].final, expected(0.48, 400)), String(hits(tr, "INDIRECT", v.id)[0]?.final));
  ok("then Lv.4 with 3 turns, plus the shot's Lv.3", levels(v).join() === "3,4" && M.ownPoisons(v).find((s: any) => s.def.desc.includes("4级")).remaining === 3);
  ok("-10% SPD once with two Poisons", near(v.prop("spd"), spd0 * 0.9, 1e-6));
  tr = await cast(b, k, "318_01", v);
  const left = levels(v), usedFour = left.join() === "3,3,5";
  ok("third cast: one random Poison detonated, the other one cuts DEF by 10 per level",
    (usedFour || left.join() === "3,4,4") && near(hits(tr, "INDIRECT", v.id)[0].final, usedFour ? expected(0.64, 370) : expected(0.48, 360)), left.join() + " " + hits(tr, "INDIRECT", v.id)[0].final);
  // The SPD cut moves to a remaining Poison when its holder leaves.
  const holder = M.ownPoisons(v).find((s: any) => s.effects.length > 0);
  v.dispel(holder.def.id);
  await b.bus.dispatch("STATUS_REMOVE", { battle: b, entity: v }, v.id, v.teamId, (id: number) => b.teamOf(id));
  ok("dispelling the SPD holder keeps -10% once", M.ownPoisons(v).length === 2 && near(v.prop("spd"), spd0 * 0.9, 1e-6));
  for (const s of [...M.ownPoisons(v)]) v.expireStatus(s);
  await b.bus.dispatch("STATUS_EXPIRE", { battle: b, entity: v }, v.id, v.teamId, (id: number) => b.teamOf(id));
  ok("no Poison left: both SPD changes end", near(v.prop("spd"), spd0, 1e-6) && near(k.prop("spd"), own0, 1e-6));
}

sec("[2] Worm Venom");
{
  const { b, k, foes } = await match(RED(), FOES5());
  setOrbs(b, k, 8);
  let tr = await cast(b, k, "318_03", foes[1]);
  const shots = hits(tr, "NORMAL");
  ok("6 shots of 36%", shots.length === 6 && shots.every((t: any) => near(t.final, expected(0.36, 400))));
  ok("the first five shots hit five different enemies", new Set(shots.slice(0, 5).map((t: any) => t.dst)).size === 5);
  ok("every enemy poisoned, +50 SPD", foes.every(v => M.ownPoisons(v).length >= 1) && near(k.prop("spd"), 150, 1e-6), String(k.prop("spd")));
  ok("cost 2 onibi", tr.some((t: any) => t.t === "ORB_PAY" && t.actor === k.id && t.amount === 2));
  const detonated = tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.effect === "引爆中毒");
  ok("only the sixth shot detonates", detonated.length === 1 && detonated[0].target === shots[5].dst);
  const grudge = (rows: any[]) => rows.find((t: any) => t.t === "DAMAGE" && String(t.breakdown?.skill) === "betting-318:grudge");
  ok("Insect Grudge waits on the main target", !grudge(tr) && foes.every(v => v.statuses.some((s: any) => s.def.id === M.GRUDGE_ID) === (v === foes[1])));
  // A second match, so that the turn ends do not disturb the Poison counts below.
  {
    const m = await match(RED(), FOES5());
    setOrbs(m.b, m.k, 8);
    await cast(m.b, m.k, "318_03", m.foes[1]);
    await cast(m.b, m.k, "318_03", m.foes[1]);
    const turnOf = async (e: any, type: string) => { const at = m.b.trace.length; await m.b.runPseudoTurn(e, type, { skill: e.skills[0], target: m.k }); await m.b.drainEvents(); return since(m.b, at).filter((t: any) => t.t === "DAMAGE" && String(t.breakdown?.skill) === "betting-318:grudge"); };
    ok("not at another enemy's turn end, nor after a counterattack", (await turnOf(m.foes[0], "NEW_TURN")).length === 0 && (await turnOf(m.foes[1], "PSEUDO_TURN")).length === 0);
    const rows = await turnOf(m.foes[1], "NEW_TURN");
    ok("after the target's own turn: 105% indirect, once per cast", rows.length === 2 && rows.every((t: any) => t.dst === m.foes[1].id && t.type === "INDIRECT" && near(t.breakdown.base, 3150)), String(rows.length));
    ok("then it is gone", (await turnOf(m.foes[1], "NEW_TURN")).length === 0);
  }
  // Every unit now carries Poisons: each shot detonates, those on others are copied.
  const before = M.ownPoisons(foes[1]).length;
  tr = await cast(b, k, "318_03", foes[1]);
  const procs = tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.effect === "引爆中毒");
  const onMain = procs.filter((t: any) => t.target === foes[1].id).length;
  ok("second cast: 6 detonations", procs.length === 6);
  ok("Poisons detonated on others are copied to the main target", M.ownPoisons(foes[1]).length === before + onMain + (6 - onMain),
    `${before} + ${onMain} + ${6 - onMain} = ${M.ownPoisons(foes[1]).length}`);
  ok("SPD cut still once", near(foes[1].prop("spd"), 45, 1e-6));
  setOrbs(b, k, 0);
  tr = await cast(b, k, "318_03", foes[2]);
  ok("onibi-short: basic attack only", hits(tr, "NORMAL").length === 1 && near(hits(tr, "NORMAL")[0].final, expected(0.72, 400)) && !grudge(tr));
}

sec("[3] Single enemy, resistance, suppression, other Poisons");
{
  const s = await match(RED(), [weak(203, 900000)]);
  setOrbs(s.b, s.k, 8);
  const tr = await cast(s.b, s.k, "318_03", s.foes[0]);
  ok("one enemy: 6 shots, 5 detonations, no copy", hits(tr, "NORMAL").length === 6 && tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.effect === "引爆中毒").length === 5 && M.ownPoisons(s.foes[0]).length === 6);

  const r = await match(RED(), FOES3({ efr: 100000 }));
  await cast(r.b, r.k, "318_01", r.foes[0]);
  ok("effect RES blocks the Poison", M.ownPoisons(r.foes[0]).length === 0);

  const p = await match(RED(), FOES3());
  await cast(p.b, p.k, "318_01", p.foes[0]);
  const seal = markDef({ id: "test:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "t" }, StatusBook);
  p.k.addStatus(seal, p.foes[0].id, 1, 99);
  const sealed = await cast(p.b, p.k, "318_01", p.foes[0]);
  ok("passive sealed: no detonation, no SPD bonus, Poison still lands", hits(sealed, "INDIRECT").length === 0 && levels(p.foes[0]).join() === "3,3" && near(p.k.prop("spd"), 100, 1e-6), String(p.k.prop("spd")));

  const o = await match(RED(), FOES3());
  const foreign = markDef({ id: "test:poison5", name: "中毒", category: StatusCategory.DEBUFF_STATE, dispellable: true, durationPolicy: "TARGET_TURN", desc: "5级中毒" }, StatusBook);
  o.foes[0].addStatus(foreign, o.b.teams[0].members[1].id, 2, 4, [], 3);
  const ally = await cast(o.b, o.k, "318_01", o.foes[0]);
  const fs = o.foes[0].statuses.find((x: any) => x.def.id === "test:poison5");
  ok("an ally's Lv.5 Poison: one stack detonated for 80%, Lv.6 with 5 turns", fs?.stacks === 1 && near(hits(ally, "INDIRECT")[0].final, expected(0.8, 400))
    && levels(o.foes[0]).join() === "3,6" && M.ownPoisons(o.foes[0]).some((x: any) => x.remaining === 5));

  const x = await match(RED(), FOES3());
  await M.addPoison(x.b, x.k, x.foes[0], 60, 2, 1, "test");
  ok("the DEF cut stops at 0 DEF, where indirect damage always crits", await (async () => { const d = await x.b.damage(x.k, x.foes[0], 1000, "INDIRECT", 1, null); return d.isCrit && near(d.final, 1000 * x.k.prop("crid")); })());
}

sec("[4] AI and full battle");
{
  const { b, k } = await match([unit(318, 60000, { spd: 130 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id);
  ok("KB AI: Worm Venom chosen every time onibi allow", dec.length > 0 && dec.some((x: any) => x.chosen === "虫之毒"), JSON.stringify(dec[0] ?? {}).slice(0, 300));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === k.id);
  console.log("  info " + [...new Set(dec.map((x: any) => x.chosen + "|" + (x.rule ?? x.reason)))].join(" ; ") + " // " + [...new Set(tgt.map((x: any) => x.skill + "|" + x.rule))].join(" ; "));
  ok("KB target rule (<10% HP) compiled", tgt.some((x: any) => x.rule === "优先选择血量低于10%的单位"), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  const pz = tr.filter((x: any) => x.t === "STATUS_APPLY" && String(x.status).startsWith(M.POISON_PREFIX));
  ok("Poisons land on enemies only, detonate and expire", pz.length > 0 && pz.every((x: any) => b.teamOf(x.dst) !== k.teamId)
    && tr.some((x: any) => x.t === "PASSIVE_PROC" && x.effect === "引爆中毒"));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:318:poison-def"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "318_03").ir) === null && M.KIT.damageHook!(sk(k, "318_01").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32k: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
