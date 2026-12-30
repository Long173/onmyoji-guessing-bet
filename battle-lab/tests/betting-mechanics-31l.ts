// tests/betting-mechanics-31l.ts — pool kit 人面树 317 Jinmenju (betting-jinmenju317.ts), MAX (betting) mode:
//   wiring + IR patches, DEF-based basic, Calamity Flower planting / 3-flower hits / own turn-end detonation, DEF-gap
//   bonus, dispelled-flower DEF buff, Bane (buff + detonation), hand-written AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31l.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-jinmenju317.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
// efh 100000: flowers always land unless a test raises the RES.
const RED = (extra: any = {}) => [unit(317, 60000, { efh: 100000, ...extra }), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31l" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, k: b.teams[0].members.find((e: any) => M.isJinmenju(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const turnEnd = (b: any, e: any, type = "NORMAL") => b.bus.dispatch(EV.TURN_END, { actor: e, type }, e.id, e.teamId, (id: number) => b.teamOf(id));
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const hitsOn = (b: any, mark: number, src: any, dst: any) => (b.trace as any[]).slice(mark).filter(t => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** Expected non-crit damage of `ratio` x his DEF. */
const want = (k: any, v: any, ratio: number) =>
  k.prop("def") * ratio * 300 / (300 + v.prop("def")) * (1 + M.defGapPercent(k.prop("def"), v.prop("def")) / 100);
const plant = async (b: any, v: any, n: number) => { for (let i = 0; i < n; i++) await turnEnd(b, v); };

sec("[0] Wiring");
{
  ok("kit in POOL_KITS once", POOL_KITS.filter((x: any) => x === M.KIT).length === 1);
  ok("coverage declares the three skills", ["317_01", "317_02", "317_03"].every(id => bettingKitSkillOf(id)?.module === "betting-jinmenju317.ts"));
  ok("AI rule declared", bettingAiRuleOf(317) === "betting-jinmenju317.ts");
  const { b, k, installed } = await match(RED(), FOES());
  const n = b.bus.handlers.length;
  ok("installed, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: no compiled 317_02 damage", sk(k, "317_02").ir.damage.length === 0);
}

sec("[1] Basic attack: 125% DEF, DEF gap");
{
  ok("gap: 400/400 0, 600/400 50, 405.9/400 1, 1200/400 100, x/0 100", M.defGapPercent(400, 400) === 0 && M.defGapPercent(600, 400) === 50
    && M.defGapPercent(405.9, 400) === 1 && M.defGapPercent(1200, 400) === 100 && M.defGapPercent(10, 0) === 100 && M.defGapPercent(300, 400) === 0);
  for (const [def, mult] of [[400, 1], [600, 1.5], [2000, 2]] as const) {
    const { b, k, foes } = await match(RED({ def }), FOES());
    const mk = b.trace.length;
    await act(b, k, "317_01", foes[1]);
    const h = hitsOn(b, mk, k, foes[1]);
    ok(`DEF ${def}: one hit of 125% DEF x ${mult}`, h.length === 1 && near(h[0].breakdown.final, def * 1.25 * 300 / 700 * mult), JSON.stringify(h[0]?.breakdown?.final));
    ok(`DEF ${def}: only the target hit`, hitsOn(b, mk, k, foes[0]).length === 0);
  }
}

sec("[2] Calamity Flower");
{
  const { b, k, foes, allies } = await match(RED({ def: 600 }), FOES());
  await act(b, foes[0], "203_01", allies[1], "NORMAL");
  ok("a real enemy turn plants 1", M.flowersOn(foes[0]) === 1 && M.flowersOn(foes[1]) === 0);
  await act(b, foes[0], "203_01", allies[1]);
  ok("a pseudo turn plants nothing", M.flowersOn(foes[0]) === 1);
  await turnEnd(b, allies[1]);
  ok("an ally turn plants nothing", M.flowersOn(allies[1]) === 0 && M.flowersOn(foes[0]) === 1);
  let mk = b.trace.length;
  await plant(b, foes[0], 2);
  ok("3 flowers, no damage yet", M.flowersOn(foes[0]) === 3 && hitsOn(b, mk, k, foes[0]).length === 0);
  mk = b.trace.length;
  await plant(b, foes[0], 1);
  let h = hitsOn(b, mk, k, foes[0]);
  ok("4th turn: 3 x 90% DEF indirect, flowers stay", h.length === 3 && h.every((t: any) => t.type === "INDIRECT" && near(t.breakdown.final, want(k, foes[0], 0.9))) && M.flowersOn(foes[0]) === 3);
  await plant(b, foes[1], 2);
  mk = b.trace.length;
  await act(b, k, "317_01", foes[2], "NORMAL");
  h = hitsOn(b, mk, k, foes[0]);
  ok("own turn end: 3 x 105% on foe 0", h.length === 3 && h.every((t: any) => t.type === "INDIRECT" && near(t.breakdown.final, want(k, foes[0], 1.05))), String(h.length));
  ok("2 x 105% on foe 1, all flowers gone", hitsOn(b, mk, k, foes[1]).length === 2 && foes.every((f: any) => M.flowersOn(f) === 0));
  ok("the unmarked foe only took the basic", hitsOn(b, mk, k, foes[2]).length === 1);
  await plant(b, foes[0], 1);
  await act(b, k, "317_01", foes[2]);
  ok("his pseudo turn consumes nothing", M.flowersOn(foes[0]) === 1);
  // contest, passive seal, death
  const r = await match(RED({ efh: 0 }), FOES({ efr: 1000000 }));
  await plant(r.b, r.foes[0], 1);
  ok("resisted by effect RES", M.flowersOn(r.foes[0]) === 0);
  const seal = markDef({ id: "t31l:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  k.addStatus(seal, foes[1].id, 1, 5, [], 1);
  await plant(b, foes[1], 1);
  mk = b.trace.length;
  await turnEnd(b, k);
  ok("passive suppression: no planting, no detonation", M.flowersOn(foes[1]) === 0 && M.flowersOn(foes[0]) === 1 && hitsOn(b, mk, k, foes[0]).length === 0);
}
{
  const { b, foes, allies } = await match([unit(317, 60000, { efh: 100000 }), unit(317, 60000, { efh: 100000 }), unit(203, 30000)], FOES());
  await plant(b, foes[0], 1);
  ok("two Jinmenju: 1 flower per enemy turn (唯一效果)", M.flowersOn(foes[0]) === 1);
  allies[0].alive = false; allies[0].dead = true;
  await plant(b, foes[0], 1);
  ok("first one fallen: the second goes on stacking", M.flowersOn(foes[0]) === 2 && foes[0].statuses.filter((s: any) => s.def.id === M.FLOWER_ID).length === 1);
}

sec("[3] Flower dispelled: +5% DEF, 2 turns");
{
  const { b, k, foes } = await match(RED(), FOES());
  const dispel = async (v: any, by = "DISPEL") => {
    v.dispel(M.FLOWER_ID);
    b.queueEvent(EV.STATUS_REMOVE, { battle: b, entity: v, status: M.FLOWER_ID, name: "灾厄花", by, src: v.id }, v.id, v.teamId);
    await b.drainEvents();
  };
  await plant(b, foes[0], 2); await plant(b, foes[1], 1);
  ok("flowers are dispellable", foes[0].statuses.find((s: any) => s.def.id === M.FLOWER_ID).def.dispellable === true);
  await dispel(foes[0]);
  const st = () => k.statuses.find((s: any) => s.def.id === M.DISPEL_DEF_ID);
  ok("+5% DEF, 2 turns, dispellable", near(k.prop("def"), 420) && st()?.remaining === 2 && st().def.dispellable);
  await dispel(foes[1]);
  ok("second dispel does not stack", near(k.prop("def"), 420));
  await act(b, k, "317_01", foes[0], "NORMAL");
  ok("one turn later still on", near(k.prop("def"), 420));
  await act(b, k, "317_01", foes[0], "NORMAL");
  ok("gone after 2 of his turns", near(k.prop("def"), 400));
  await plant(b, foes[0], 1);
  await act(b, k, "317_01", foes[0], "NORMAL");
  ok("consumption is not a dispel", near(k.prop("def"), 400) && M.flowersOn(foes[0]) === 0);
}

sec("[4] Bane");
{
  const { b, k, foes } = await match(RED({ def: 600 }), FOES());
  await plant(b, foes[0], 3); await plant(b, foes[1], 1);
  setOrbs(b, k, 5);
  const mk = b.trace.length;
  await act(b, k, "317_03", foes[2], "NORMAL");
  const guard = () => k.statuses.find((s: any) => s.def.id === M.GUARD_ID);
  ok("+20 effect RES, +6% initial DEF", near(k.prop("efr"), 0.2) && near(k.prop("def"), 636), `${k.prop("efr")} ${k.prop("def")}`);
  const h = hitsOn(b, mk, k, foes[0]);
  ok("3 x 248% DEF (buffed DEF) on foe 0", h.length === 3 && h.every((t: any) => t.type === "INDIRECT" && near(t.breakdown.final, want(k, foes[0], 2.48))), JSON.stringify([h[0]?.breakdown?.final, want(k, foes[0], 2.48)]));
  ok("1 hit on foe 1, none on the target without flowers", hitsOn(b, mk, k, foes[1]).length === 1 && hitsOn(b, mk, k, foes[2]).length === 0);
  ok("flowers gone, 3 onibi paid", foes.every((f: any) => M.flowersOn(f) === 0) && (b.trace as any[]).slice(mk).some(t => t.t === "ORB_PAY" && t.actor === k.id && t.amount === 3));
  ok("no compiled statuses left on anyone", [k, ...foes].every((e: any) => !e.statuses.some((s: any) => s.def.id === "3171_1" || s.def.id === "3172_1")));
  ok("3 turns left after the casting turn", guard()?.remaining === 3, String(guard()?.remaining));
  for (let i = 0; i < 3; i++) await act(b, k, "317_01", foes[2], "NORMAL");
  ok("gone after 3 more turns", !guard() && near(k.prop("def"), 600) && near(k.prop("efr"), 0));
  setOrbs(b, k, 0);
  await plant(b, foes[0], 1);
  await act(b, k, "317_03", foes[0]);
  ok("onibi-short: no buff, flowers kept", !guard() && M.flowersOn(foes[0]) === 1);
}

sec("[5] AI (a flower => Bane)");
{
  const { b, k, foes } = await match(RED(), FOES());
  const pick = () => M.KIT.ruleSkill!(b, k, (s: any) => Number(s?.ir?.orb?.cost ?? 0))!.skill.ir.id;
  setOrbs(b, k, 3);
  ok("no flower, 3 onibi => basic", pick() === "317_01");
  await plant(b, foes[2], 1);
  setOrbs(b, k, 3);
  ok("a flower, 3 onibi => Bane", pick() === "317_03");
  setOrbs(b, k, 2);
  ok("a flower, 2 onibi => basic", pick() === "317_01");
}

sec("[6] Full battle");
{
  const { b, k } = await match([unit(317, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null);
  const dec = tr.filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  ok("first turn, no flower yet: basic by the hand-written rule", dec[0]?.chosen === "神木" && JSON.stringify(dec[0]).includes("人面树"), JSON.stringify(dec[0]).slice(0, 200));
  ok("later: Bane, with a flower on the field", dec.some(x => x.chosen === "祸根"));
  ok("KB basic target rule applied", tr.some(x => x.t === "AI_TARGET" && x.actor === k.id && x.rule === "优先选择血量低于30%的单位"));
  ok("flowers planted and consumed", tr.some(x => x.t === "STATUS_APPLY" && x.status === M.FLOWER_ID) && tr.some(x => x.t === "STACKS_CONSUMED" && x.status === M.FLOWER_ID));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:317:turn-end:" + k.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "317_01").ir) === null && M.KIT.ruleSkill!(b, k, () => 0) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31l: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
