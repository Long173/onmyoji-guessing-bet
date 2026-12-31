// tests/betting-mechanics-33i.ts — pool kit 雨女 224 Ame Onna (betting-ame-onna224.ts), MAX (betting) mode:
//   wiring + IR patches, turn-start cleanse, +40 SPD once per window, 天之泪 (all controls off the chosen ally, 4 dispels per ally,
//   2 buffs per enemy, contested -20 SPD, +80% effect RES), AI target, suppression, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33i.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-ame-onna224.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, extra: any = {}) => unit(id, 900000, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33i" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const units = b.allEntities().filter((e: any) => M.isAmeOnna(e));
  return { b, k: units[0], units, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(224, 60000, { efh: 10000, ...extra }), weak(200), weak(203)];
const FOES3 = (extra: any = {}) => [weak(203, extra), weak(205, extra), weak(215, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const tears = async (b: any, k: any, target: any, type = "PSEUDO_TURN") => { setOrbs(b, k, 2); return act(b, k, "224_03", target, type); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const testDef = (n: number, category: any, o: any = {}) => markDef({ id: "t33i:" + category + n, name: "t" + n, category, dispellable: true, removable: true, desc: "test " + category + n, ...o } as any, StatusBook);
/** Gives `n` different test statuses of one category. */
const give = (e: any, src: any, n: number, category: any, o: any = {}) => { for (let i = 0; i < n; i++) e.addStatus(testDef(i, category, o), src.id, 1, 99, [], 1); };
const countOf = (e: any, category: any) => e.statuses.filter((s: any) => String(s.def.id).startsWith("t33i:" + category)).length;
const control = (e: any, src: any, id: string) => e.addStatus({ ...StatusBook.get(id)!, durationPolicy: "GLOBAL" }, src.id, 1, 99, [], 1);
const { DEBUFF_STATE, DEBUFF_MARK, BUFF_STATE, BUFF_MARK } = StatusCategory;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["224_01", "224_02", "224_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ame-onna224.ts"));
  ok("compiled KB skill rule kept", bettingAiRuleOf(224) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  const ir = sk(k, "224_03").ir;
  ok("224_03: 2 onibi, no compiled dispel or slow", ir.orb.cost === 2 && ir.purge.length === 0 && ir.statusRefConditionOnly.join() === "0" && sk(k, "224_02").ir.purge.length === 0);
}

sec("[1] Purifying Rain: controls removed and debuffs dispelled at the own turn start");
{
  const { b, k, foes } = await match(RED(), FOES3());
  control(k, foes[0], "stun"); control(k, foes[0], "freeze");
  give(k, foes[0], 5, DEBUFF_STATE); give(k, foes[0], 1, DEBUFF_MARK); give(k, foes[0], 1, BUFF_STATE);
  await b.drainEvents();
  await act(b, k, "224_01", foes[0]);
  ok("a pseudo turn cleans nothing", k.hasStatus("stun") && countOf(k, DEBUFF_STATE) === 5);
  const mark = b.trace.length;
  await b.runTurn(k, "NORMAL");
  ok("undispellable stun, freeze and every debuff state gone", !k.hasStatus("stun") && !k.hasStatus("freeze") && countOf(k, DEBUFF_STATE) === 0);
  ok("Ame Onna acts in that turn", (b.trace.slice(mark) as any[]).some(t => t.t === "SKILL_CAST" && t.actor === k.id));
  ok("marks and own buffs stay", countOf(k, DEBUFF_MARK) === 1 && countOf(k, BUFF_STATE) === 1);
}

sec("[2] +40 SPD when a debuff state or control lands, once until the own turn starts");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const v = k.prop("spd");
  give(k, foes[0], 1, DEBUFF_MARK); give(k, foes[0], 1, BUFF_STATE);
  await b.drainEvents();
  ok("a mark or a buff gives nothing", k.prop("spd") === v);
  give(k, foes[0], 1, DEBUFF_STATE);
  await b.drainEvents();
  ok("+40", k.prop("spd") === v + 40, String(k.prop("spd") - v));
  control(k, foes[0], "silence");
  await b.drainEvents();
  ok("second debuff before the turn: still +40", k.prop("spd") === v + 40);
  k.dispel(M.HASTE_ID);
  give(k, foes[1], 1, DEBUFF_STATE);
  await b.drainEvents();
  ok("at most once, even when it was dispelled", k.prop("spd") === v);
  await act(b, k, "224_01", foes[0], "NORMAL");
  control(k, foes[0], "stun");
  await b.drainEvents();
  ok("control in the next window: +40", k.prop("spd") === v + 40);
  await act(b, foes[0], foes[0].skills[0].ir.id, k, "NORMAL");
  ok("kept through enemy turns", k.prop("spd") === v + 40);
  await act(b, k, "224_01", foes[0], "NORMAL");
  ok("gone after the own turn", k.prop("spd") === v, String(k.prop("spd") - v));
}

sec("[3] Tears of Heaven, allies: every control off the chosen one, 4 dispels per ally, +80% effect RES");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  control(allies[1], foes[0], "stun"); control(allies[2], foes[0], "stun"); control(allies[2], foes[0], "sleep");
  give(allies[1], foes[0], 5, DEBUFF_STATE); give(allies[2], foes[0], 5, DEBUFF_STATE); give(allies[2], foes[0], 1, DEBUFF_MARK);
  const res = [allies[1].prop("efr"), allies[2].prop("efr")];
  await tears(b, k, allies[1]);
  ok("chosen: undispellable stun removed", !allies[1].hasStatus("stun"));
  ok("chosen: 4 of 5 debuffs dispelled as well", countOf(allies[1], DEBUFF_STATE) === 1, String(countOf(allies[1], DEBUFF_STATE)));
  ok("other: stun stays, sleep goes first, then 3 debuffs", allies[2].hasStatus("stun") && !allies[2].hasStatus("sleep") && countOf(allies[2], DEBUFF_STATE) === 2, String(countOf(allies[2], DEBUFF_STATE)));
  ok("marks stay", countOf(allies[2], DEBUFF_MARK) === 1);
  ok("+80% effect RES on the chosen one only", near(allies[1].prop("efr"), res[0] + 0.8) && near(allies[2].prop("efr"), res[1]));
  await tears(b, k, allies[1]);
  ok("cast again: refreshed, not doubled", near(allies[1].prop("efr"), res[0] + 0.8));
  await act(b, allies[1], allies[1].skills[0].ir.id, foes[0], "NORMAL");
  ok("lasts 1 turn of the bearer", near(allies[1].prop("efr"), res[0]));
}

sec("[4] Tears of Heaven, enemies: 2 buff states each, -20 SPD for 2 turns");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const spd = foes.map(f => f.prop("spd"));
  give(foes[0], foes[0], 3, BUFF_STATE); give(foes[1], foes[1], 1, BUFF_STATE); give(foes[1], foes[1], 1, BUFF_MARK, { dispellable: false });
  give(foes[2], foes[2], 1, BUFF_STATE, { dispellable: false, id: "t33i:BUFF_STATE_fixed" });
  const fixed = foes[2].statuses.length;
  await tears(b, k, allies[1]);
  ok("2 of 3 / 1 of 1 dispelled, mark and undispellable buff stay", countOf(foes[0], BUFF_STATE) === 1 && countOf(foes[1], BUFF_STATE) === 0 && countOf(foes[1], BUFF_MARK) === 1 && foes[2].statuses.length === fixed + 1);
  ok("-20 SPD on every enemy", foes.every((f, i) => f.prop("spd") === spd[i] - 20), foes.map((f, i) => f.prop("spd") - spd[i]).join());
  await tears(b, k, allies[1]);
  ok("not doubled by a second cast", foes.every((f, i) => f.prop("spd") === spd[i] - 20));
  await act(b, foes[0], foes[0].skills[0].ir.id, k, "NORMAL");
  ok("still there after 1 turn of the bearer", foes[0].prop("spd") === spd[0] - 20);
  await act(b, foes[0], foes[0].skills[0].ir.id, k, "NORMAL");
  ok("gone after 2", foes[0].prop("spd") === spd[0]);
  const r = await match(RED({ efh: 0 }), FOES3({ efr: 1e9 }));
  await tears(r.b, r.k, r.allies[1]);
  ok("effect RES resists it", r.foes.every(f => !f.hasStatus(M.BOND_ID)) && r.b.trace.some((t: any) => t.t === "STATUS_RESIST"));
  setOrbs(r.b, r.k, 1);
  give(r.foes[0], r.foes[0], 1, BUFF_STATE);
  await act(r.b, r.k, "224_03", r.allies[1]);
  ok("onibi-short: nothing of the skill", countOf(r.foes[0], BUFF_STATE) === 1);
}

sec("[5] Passive suppression, two copies");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const v = k.prop("spd");
  control(k, foes[0], "morph");
  await b.drainEvents();
  await b.runTurn(k, "NORMAL");
  ok("Morph seals the passive: no SPD, no cleanse", k.prop("spd") === v && k.hasStatus("morph"));
  const two = await match([unit(224, 60000), unit(224, 60000), weak(200)], FOES3());
  give(two.units[0], two.foes[0], 1, DEBUFF_STATE);
  await two.b.drainEvents();
  ok("only the debuffed copy speeds up", two.units[0].hasStatus(M.HASTE_ID) && !two.units[1].hasStatus(M.HASTE_ID));
}

sec("[6] AI and full battle");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const turn = async (orbs: number) => {
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { tr, name: tr.find(t => t.t === "AI_DECISION" && t.actor === k.id)?.chosen, target: tr.find(t => t.t === "AI_TARGET" && t.actor === k.id)?.chosen };
  };
  control(allies[1], foes[0], "freeze"); control(allies[2], foes[0], "stun");
  const a = await turn(2);
  ok("2 onibi: Tears of Heaven on the ally with an undispellable control", a.name === "天之泪" && a.target === allies[2].id && !allies[2].hasStatus("stun") && !allies[1].hasStatus("freeze"));
  foes[1].hp = foes[1].maxHp * 0.15;
  const low = await turn(0);
  ok("short: basic on the enemy below 20% HP", low.name === "泪珠" && low.target === foes[1].id);
  const f = await match([unit(224, 60000, { spd: 130 }), unit(200, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(215, 50000)], 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== undefined && f.b.winner !== null, String(f.b.winner));
  ok("the slow lands, no compiled one", tr.some(x => x.t === "STATUS_APPLY" && x.status === M.BOND_ID) && !tr.some(x => x.t === "STATUS_APPLY" && x.status === "2243_1"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, allies } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:224")));
  control(allies[1], k, "stun");
  ok("BASE: hooks inert", M.KIT.target!(k, sk(k, "224_03").ir, allies) === null && await M.KIT.afterCast!(b, k, sk(k, "224_03").ir, allies[1]) === false && allies[1].hasStatus("stun"));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33i: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
