// tests/betting-mechanics-32j.ts — pool kit 古笼火 274 Koroka (betting-koroka274.ts), MAX (betting) mode:
//   wiring + IR patches, 125% basic, 灵运 (30% onibi per attack, +1 at 0 onibi on her turn, sealed), 恶戏之火 (silence and
//   +30% damage for 2 bearer turns, refresh, resist, ally, onibi-short), KB AI target, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32j.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-koroka274.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32j" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKoroka(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(274, 900000, extra), unit(202, 900000), unit(203, 900000)];
const FOES = (extra: any = {}) => [unit(203, 900000, extra), unit(205, 900000, extra), unit(202, 900000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbs = (b: any, t = 0) => b.teams[t].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const play = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const luck = (b: any, mark = 0) => b.trace.slice(mark).filter((t: any) => t.t === "ORB_GAIN" && t.skill === "灵运");
const mis = (e: any) => e.statuses.find((s: any) => s.def.id === M.MISCHIEF_ID);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hit = async (b: any, src: any, id: string, dst: any) => { const h = dst.hp; await play(b, src, id, dst); return h - dst.hp; };
/** Forces every chance roll (true / false); returns the undo. */
const force = (b: any, v: boolean) => { const own = b.rng.testHit; b.rng.testHit = () => v; return () => { b.rng.testHit = own; }; };
const seal = () => markDef({ id: "t32j:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["274_01", "274_02", "274_03"].every(id => bettingKitSkillOf(id)?.module === "betting-koroka274.ts"));
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = (b.bus as any).handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  ok("IR: 125% basic, no compiled onibi on the passive, 274_03 cost 3 on an enemy", sk(k, "274_01").ir.damage[0].ratioMax === 125
    && sk(k, "274_02").ir.orb.gain === 0 && sk(k, "274_03").ir.orb.cost === 3 && sk(k, "274_03").ir.targeting[0] === "敌方目标");
}

sec("[1] 火风车: 125% ATK");
{
  const { b, k, foes } = await match(RED(), FOES());
  const d = await hit(b, k, "274_01", foes[0]);
  ok("3000 x 1.25 x 300/700", near(d, 3000 * 1.25 * 300 / 700, 2), String(d));
}

sec("[2] 灵运: onibi when attacked");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  setOrbs(b, k, 2);
  let undo = force(b, true);
  await play(b, foes[0], "203_01", k);
  ok("attacked, roll passes: +1", orbs(b) === 3, String(orbs(b)));
  await play(b, foes[0], "203_01", allies[1]);
  ok("an ally attacked: nothing", orbs(b) === 3);
  await b.withinResolution({ id: "SKILL:t", type: "SKILL" }, async () => { for (let i = 0; i < 4; i++) await b.damage(foes[0], k, 100, "NORMAL", 1, null); });
  await b.drainEvents();
  ok("4 hits of one attack: one roll", orbs(b) === 4, String(orbs(b)));
  await b.withinResolution({ id: "SKILL:t", type: "SKILL" }, () => b.damage(foes[0], k, 100, "INDIRECT", 1, null));
  await b.drainEvents();
  ok("indirect damage is no attack", orbs(b) === 4);
  undo(); undo = force(b, false);
  await play(b, foes[0], "203_01", k);
  ok("roll fails: nothing", orbs(b) === 4);
  undo(); undo = force(b, true);
  k.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  await play(b, foes[0], "203_01", k);
  ok("sealed by passive suppression", orbs(b) === 4);
  undo();
}
{
  const { b, k, foes } = await match(RED(), FOES(), 7);
  const N = 1000;
  for (let i = 0; i < N; i++) {
    setOrbs(b, k, 1);
    await b.withinResolution({ id: "SKILL:t", type: "SKILL" }, () => b.damage(foes[0], k, 1, "NORMAL", 1, null));
  }
  const rate = luck(b).length / N;
  ok("rate ~ 30% (L3)", Math.abs(rate - 0.3) < 0.05, rate.toFixed(3));
}

sec("[3] 灵运: acting with 0 onibi");
{
  const { b, k, foes } = await match(RED(), FOES());
  const start = async (type: string, n: number) => { setOrbs(b, k, n); const m = b.trace.length; await play(b, k, "274_01", foes[0], type); return luck(b, m).length; };
  ok("own turn at 0: +1", await start("NORMAL", 0) === 1);
  ok("own turn at 1: nothing", await start("NORMAL", 1) === 0);
  ok("counterattack at 0: nothing", await start("PSEUDO_TURN", 0) === 0);
  k.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  ok("stunned at 0: nothing", k.statusDefs().some((d: any) => d.preventsAction) && await start("NORMAL", 0) === 0);
  k.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  ok("sealed at 0: nothing", await start("NORMAL", 0) === 0);
}

sec("[4] 恶戏之火 on an enemy");
{
  const { b, k, foes, allies } = await match(RED({ efh: 100000 }), FOES());
  const plain = await hit(b, foes[0], "203_01", allies[1]);
  setOrbs(b, k, 8);
  await play(b, k, "274_03", foes[0]);
  ok("3 onibi paid", orbs(b) === 5, String(orbs(b)));
  ok("applied for 2 turns, only on the target", mis(foes[0])?.remaining === 2 && !mis(foes[1]) && !mis(k));
  ok("no compiled copy left", !foes.some((f: any) => f.statuses.some((s: any) => s.def.id === "2743_1")));
  ok("bearer deals +30%", near(await hit(b, foes[0], "203_01", allies[1]) / plain, 1.3, 2e-3));
  setOrbs(b, k, 8);
  await play(b, k, "274_03", foes[0]);
  ok("recast refreshes: still +30%, one status", near(foes[0].prop("dmgDealtB"), 0.3) && foes[0].statuses.filter((s: any) => s.def.id === M.MISCHIEF_ID).length === 1, String(foes[0].prop("dmgDealtB")));
  gainOrbs(b, foes[0], 1, 8, "test");
  const mk = b.trace.length;
  await b.runTurn(foes[0], "NORMAL");
  ok("silenced: only the basic attack", b.trace.slice(mk).some((t: any) => t.t === "SKILL_FORCED" && t.actor === foes[0].id && t.by?.includes(M.MISCHIEF_ID)));
  ok("1 turn left after a turn", mis(foes[0])?.remaining === 1);
  await b.runTurn(k, "NORMAL");
  ok("her own turns do not count it down", mis(foes[0])?.remaining >= 1);
  const left = mis(foes[0]).remaining;
  for (let i = 0; i < left; i++) await b.runTurn(foes[0], "NORMAL");
  ok("gone after its turns, bonus removed", !mis(foes[0]) && near(foes[0].prop("dmgDealtB"), 0));
}
{
  const r = await match(RED(), FOES({ efr: 10000000 }));
  setOrbs(r.b, r.k, 8);
  await play(r.b, r.k, "274_03", r.foes[0]);
  ok("an enemy can resist it: no silence, no bonus", !mis(r.foes[0]) && near(r.foes[0].prop("dmgDealtB"), 0));
  const s = await match(RED({ efh: 100000 }), FOES());
  setOrbs(s.b, s.k, 0);
  await play(s.b, s.k, "274_03", s.foes[0]);
  ok("onibi-short: basic attack, no status", !mis(s.foes[0]) && s.foes[0].hp < s.foes[0].maxHp);
}

sec("[5] 恶戏之火 on an ally / herself");
{
  const red = RED(); red[1] = unit(202, 900000, { efr: 10000000 });
  const { b, k, allies } = await match(red, FOES());
  const x = { id: "274_03", name: "恶戏之火" };
  ok("handled", await M.KIT.afterCast!(b, k, x, allies[1]) === true);
  ok("certain on an ally whatever its effect RES", mis(allies[1])?.remaining === 2 && near(allies[1].prop("dmgDealtB"), 0.3));
  await M.KIT.afterCast!(b, k, x, k);
  ok("never on herself", !mis(k));
}

sec("[6] AI target");
{
  const { b, k, foes } = await match(RED(), FOES());
  const x = sk(k, "274_03").ir, all = [k, ...foes];
  ok("an enemy first", M.KIT.target!(k, x, all)!.target.id === foes[0].id);
  foes[0].addStatus(bearerTurnControl("silence"), k.id, 1, 2, [], 1);
  ok("skips a silenced enemy", M.KIT.target!(k, x, all)!.target.id === foes[1].id);
  await M.KIT.afterCast!(b, k, { id: "274_03", name: "t" }, foes[1]);
  if (!mis(foes[1])) foes[1].addStatus(StatusBook.get(M.MISCHIEF_ID), k.id, 1, 2, [], 1);
  ok("恶戏状态 counts as silenced", M.KIT.target!(k, x, all)!.target.id === foes[2].id);
  foes[2].addStatus(bearerTurnControl("silence"), k.id, 1, 2, [], 1);
  ok("all silenced: still an enemy", M.KIT.target!(k, x, all)!.target.teamId === 1);
  ok("basic attack: compiled rule kept", M.KIT.target!(k, sk(k, "274_01").ir, all) === null);
}

sec("[7] Full battle");
{
  const { b, k } = await match([unit(274, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const rows = tr.filter(t => t.t === "AI_TARGET" && t.actor === k.id);
  const ult = rows.filter(t => t.skill === "恶戏之火");
  ok("恶戏之火 cast by the KB rule, always on an enemy", ult.length > 0 && ult.every(t => t.chosen >= 200), JSON.stringify(ult[0] ?? {}).slice(0, 260));
  ok("target rule is the hand-written one", ult.every(t => String(t.rule).startsWith("古笼火")));
  const basics = rows.filter(t => t.skill === "火风车");
  ok("basic target rule (<20% HP) compiled", basics.length > 0 && basics.every(t => t.rule === "优先选择血量低于20%的单位"));
  ok("恶戏状态 applied, silences a turn, onibi gained", tr.some(t => t.t === "STATUS_APPLY" && t.src === k.id && t.status === M.MISCHIEF_ID)
    && tr.some(t => t.t === "SKILL_FORCED" && t.by?.includes?.(M.MISCHIEF_ID)) && luck(b).length > 0);
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, foes } = await match(RED(), FOES());
  ok("nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:274:attacked:" + k.id) && !b.bus.hasHandler("betting:274:turn:" + k.id));
  ok("hooks inert", await M.KIT.afterCast!(b, k, { id: "274_03" }, foes[0]) === false && M.KIT.target!(k, { id: "274_03" }, foes) === null && !mis(foes[0]));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32j: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
