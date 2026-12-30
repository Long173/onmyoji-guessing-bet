// tests/betting-mechanics-30x.ts — pool kit 山风 296 Yamakaze (betting-yamakaze296.ts), MAX (betting) mode:
//   wiring + IR patches, basic (2 x 95%, sure crit below 35% HP), awakened damage per lost HP, freed-from-control bar and
//   困兽, 斩 (two targets, sure crit, 撕裂 tick / cap / DEF ignore, healing reduction), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30x.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-yamakaze296.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t30x" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isYamakaze296(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune. DEF 400.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(296, 60000, extra), unit(202, 30000), unit(203, 30000)];
const isBleed = (s: any) => s.def.id === M.BLEED_ID;
const bleedOf = (e: any) => e.statuses.find(isBleed);
const downOf = (e: any) => e.statuses.find((s: any) => s.def.id === M.HEALDOWN_ID);
const beastOf = (e: any) => e.statuses.find((s: any) => s.def.id === M.BEAST_ID);
const turnOf = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target }); await b.drainEvents(); };
const seal = () => markDef({ id: "t30x:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
const dfMul = (e: any, ignore = 0) => 300 / (300 + Math.max(0, e.prop("def") - ignore));
const bigDown = (e: any, ratio: number) => { e.hp = e.maxHp * ratio; };
const SURE = { efh: 100000 };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS once", POOL_KITS.filter((k: any) => k === M.KIT).length === 1);
  ok("coverage declares all three skills", ["296_01", "296_02", "296_03"].every(id => bettingKitSkillOf(id)?.module === "betting-yamakaze296.ts"));
  const { b, m, installed } = await match(RED(), FOES3());
  ok("installed once for Yamakaze", installed.length === 1 && installed[0].entityId === m.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 296_01 95% x 2", sk(m, "296_01").ir.damage[0].ratioMax === 95 && sk(m, "296_01").ir.hits === 2);
  ok("IR: 296_02 no compiled bar gain", sk(m, "296_02").ir.timeline.length === 0);
  ok("IR: 296_03 one 152% slot, cost 3", sk(m, "296_03").ir.damage.length === 1 && sk(m, "296_03").ir.damage[0].ratioMax === 152 && sk(m, "296_03").ir.orb.cost === 3);
  const other = await match([unit(357, 60000), unit(202, 30000)], FOES3());
  ok("Valiant Yamakaze 357 is not this unit", other.installed.length === 0);
}

sec("[1] Basic + awakened damage bonus");
{
  const { b, m, foes } = await match(RED(), FOES3());
  const atk = m.prop("atk");
  const run = async (ratio: number) => {
    bigDown(foes[0], ratio);
    const mk = b.trace.length;
    await cast(b, m, "296_01", foes[0]);
    return dmgOn(since(b, mk), m.id, foes[0].id);
  };
  const full = await run(1);
  ok("two hits of 95% ATK, no crit at full HP", full.length === 2 && full.every((t: any) => !t.crit) && near(full[0].final, atk * 0.95 * dfMul(foes[0]), 1), full.map((t: any) => t.final).join(","));
  const half = await run(0.5);
  ok("50% HP lost => +25%, no crit", !half[0].crit && near(half[0].final, atk * 0.95 * dfMul(foes[0]) * 1.25, 1), String(half[0].final));
  const low = await run(0.34);
  ok("below 35% HP: sure crit (0% crit rate), +33%", low.every((t: any) => t.crit) && near(low[0].final, atk * 0.95 * dfMul(foes[0]) * 1.33 * m.prop("crid"), 1), String(low[0].final));
  foes[0].addModifier({ prop: "critRes", value: 1, mode: "FIXED", source: "t" });
  ok("sure crit beats 100% crit RES", (await run(0.34)).every((t: any) => t.crit));
  foes[0].removeModifiersBySource("t");
  m.addStatus(seal(), foes[1].id, 1, 5, [], 1);
  const sealed = await run(0.5);
  ok("passive sealed: no bonus", near(sealed[0].final, atk * 0.95 * dfMul(foes[0]), 1));
  const sealedLow = await run(0.3);
  ok("passive sealed: the basic still crits below 35%", sealedLow.every((t: any) => t.crit));
  ok("no modifier left behind", m.prop("dmgDealtB") === 0 && m.prop("cri") < 1);
}

sec("[2] Freed from control");
{
  const { b, m, foes } = await match(RED(), FOES3());
  const atk0 = m.prop("atk"), res0 = m.prop("efr"), base = m.base.atk;
  const stun = bearerTurnControl("stun"), sil = bearerTurnControl("silence");
  const free = async (extra?: any) => {
    setPos(b, m, GOAL * 0.1);
    b.turn = (b.turn ?? 0) + 1;
    m.addStatus(stun, foes[0].id, 1, 1, [], 1);
    if (extra) m.addStatus(extra, foes[0].id, 1, 2, [], 1);
    clearOne(stun.id);
    await b.drainEvents();
  };
  const clearOne = (id: string) => {
    const st = m.statuses.find((s: any) => s.def.id === id);
    m.expireStatus(st);
    b.queueEvent("STATUS_REMOVE", { battle: b, entity: m, status: id, name: st.def.name, by: "REMOVE" }, m.id, m.teamId);
  };
  await free(sil);
  ok("another control still on him => nothing", near(pos(b, m), GOAL * 0.1) && !beastOf(m));
  clearOne(sil.id); await b.drainEvents();
  ok("free => +35% bar", near(pos(b, m), GOAL * 0.45, 1e-6), String(pos(b, m) / GOAL));
  ok("Beast: +25% ATK, +50% effect RES, 1 turn", !!beastOf(m) && beastOf(m).remaining === 1 && m.prop("atk") > atk0 && near(m.prop("efr") - res0, 0.5, 1e-9), JSON.stringify({ atk0, atk: m.prop("atk"), base }));
  const atk1 = m.prop("atk");
  bigDown(foes[2], 0.34);
  await free();
  ok("an enemy below 35% HP => +70% bar", near(pos(b, m), GOAL * 0.8, 1e-6), String(pos(b, m) / GOAL));
  ok("refresh does not stack", near(m.prop("atk"), atk1) && near(m.prop("efr") - res0, 0.5, 1e-9));
  setOrbs(b, m, 0);
  await turnOf(b, m, "296_01", foes[0]);
  ok("gone after his turn", !beastOf(m) && near(m.prop("atk"), atk0));
  // Stun runs out at the end of his own turn
  bigDown(foes[2], 1);
  m.addStatus(stun, foes[0].id, 1, 1, [], 1);
  setPos(b, m, 0);
  b.turn++;
  await turnOf(b, m, "296_01", foes[0]);
  ok("Stun expires at his turn end => +35% bar, Beast for the next turn", near(pos(b, m), GOAL * 0.35, 1e-6) && beastOf(m)?.remaining === 1, String(pos(b, m) / GOAL));
  m.expireStatus(beastOf(m));
  m.addStatus(seal(), foes[1].id, 1, 5, [], 1);
  await free();
  ok("passive sealed => nothing", near(pos(b, m), GOAL * 0.1) && !beastOf(m));
}

sec("[3] Slash: two targets, sure crit");
{
  const { b, m, foes } = await match(RED(SURE), FOES3());
  bigDown(foes[1], 0.8); bigDown(foes[2], 0.6);
  setOrbs(b, m, 3);
  const atk = m.prop("atk"), crid = m.prop("crid");
  const mk = b.trace.length;
  await cast(b, m, "296_03", foes[0]);
  const tr = since(b, mk);
  const d0 = dmgOn(tr, m.id, foes[0].id), d2 = dmgOn(tr, m.id, foes[2].id);
  ok("target 152% crit", d0.length === 1 && d0[0].crit && near(d0[0].final, atk * 1.52 * crid * dfMul(foes[0]), 1), String(d0[0]?.final));
  ok("second hit on the lowest HP ratio, +20%", d2.length === 1 && d2[0].crit && near(d2[0].final, atk * 1.52 * crid * dfMul(foes[2]) * 1.2, 1), String(d2[0]?.final));
  ok("third enemy untouched, no immediate bleed damage", dmgOn(tr, m.id, foes[1].id).length === 0);
  ok("bleed on both, 1 bearer turn", [foes[0], foes[2]].every(f => bleedOf(f)?.remaining === 1 && bleedOf(f).def.durationPolicy === "TARGET_TURN") && !bleedOf(foes[1]));
  ok("onibi paid", b.teams[0].orbs.current === 0);
  const mk2 = b.trace.length;
  await cast(b, m, "296_03", foes[1]);
  ok("onibi-short: basic only, no bleed", dmgOn(since(b, mk2), m.id, foes[1].id).length === 2 && !bleedOf(foes[1]));
  // single enemy
  const one = await match(RED(SURE), [weak(203, 900000)]);
  setOrbs(one.b, one.m, 3);
  const mk3 = one.b.trace.length;
  await cast(one.b, one.m, "296_03", one.foes[0]);
  ok("single enemy: one hit", dmgOn(since(one.b, mk3), one.m.id, one.foes[0].id).length === 1);
  const res = await match(RED(), FOES3({ efr: 1000000 }));
  setOrbs(res.b, res.m, 3);
  await cast(res.b, res.m, "296_03", res.foes[0]);
  ok("bleed can be resisted", res.foes.every((f: any) => !bleedOf(f)));
}

sec("[4] Bleed and healing reduction");
{
  ok("pure: 12% HP + 88% ATK, cap 320% ATK", near(M.bleedAmount(10000, 1000), 2080) && near(M.bleedAmount(1e6, 1000), 3200));
  const { b, m, foes } = await match(RED(SURE), [weak(203, 900000, { def: 1000 }), weak(205, 4000), weak(202, 700000)]);
  const atk = m.prop("atk");
  const tick = async (f: any) => {
    const mk = b.trace.length, hp = f.hp;
    await turnOf(b, f, f.skills.find((s: any) => s.cost === 0).ir.id, m);
    const own = dmgOn(since(b, mk), m.id, f.id);
    return { own, hp };
  };
  setOrbs(b, m, 3);
  bigDown(foes[2], 0.9);
  await cast(b, m, "296_03", foes[0]);
  const lost = 1 - foes[0].hp / foes[0].maxHp;
  const r = await tick(foes[0]);
  ok("tick once at the bearer's turn end: cap 320% ATK, 600 DEF ignored, awakened bonus", r.own.length === 1 && r.own[0].type === "INDIRECT"
    && near(r.own[0].final, atk * 3.2 * dfMul(foes[0], 600) * (1 + lost * 0.5), 1), String(r.own[0]?.final));
  ok("no sure crit on the bleed", !r.own[0]?.crit);
  ok("bleed gone, healing -100% for the next turn", !bleedOf(foes[0]) && downOf(foes[0])?.remaining === 1 && near(foes[0].prop("healDown"), 1));
  bigDown(foes[0], 0.5);
  const hp = foes[0].hp;
  await b.heal(foes[1], foes[0], 5000);
  ok("healing blocked", near(foes[0].hp, hp));
  await tick(foes[0]);
  ok("healing back after 1 turn", !downOf(foes[0]) && near(foes[0].prop("healDown"), 0));
  // below the cap, after his death
  b.teams[0].members.forEach((e: any) => { e.hp = e.maxHp; });
  setOrbs(b, m, 3);
  bigDown(foes[1], 1); foes[1].hp = 6000;
  foes[1].addStatus(bleedOf(foes[2]).def, m.id, 1, 1, [], 1);
  const lost1 = 1 - 6000 / foes[1].maxHp;
  const r1 = await tick(foes[1]);
  ok("below the cap: 12% of the current HP + 88% ATK, sure crit (all DEF ignored)", near(r1.own[0]?.final, m.prop("crid") * (6000 * 0.12 + atk * 0.88) * (1 + lost1 * 0.5), 1), String(r1.own[0]?.final));
  // dispelled
  const st = bleedOf(foes[2]);
  foes[2].dispel(M.BLEED_ID);
  b.queueEvent("STATUS_REMOVE", { battle: b, entity: foes[2], status: M.BLEED_ID, name: st.def.name, by: "DISPEL" }, foes[2].id, foes[2].teamId);
  await b.drainEvents();
  ok("dispelled => healing reduction, no damage", !!downOf(foes[2]) && downOf(foes[2]).remaining === 1);
  const r2 = await tick(foes[2]);
  ok("no tick after the dispel", r2.own.length === 0);
  // outlives him
  setOrbs(b, m, 3);
  await cast(b, m, "296_03", foes[0]);
  m.alive = false;
  const r3 = await tick(foes[0]);
  ok("the bleed outlives him, healing reduction too", r3.own.length === 1 && !!downOf(foes[0]));
}

sec("[5] Full battle and KB AI");
{
  const { b, m } = await match([unit(296, 60000, { spd: 130, efh: 100 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("AI casts 斩 and 风", dec.some((x: any) => x.chosen === "斩"), JSON.stringify(dec[0] ?? {}).slice(0, 220));
  const rules = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id);
  ok("KB target rule compiled for both skills", rules.length > 0 && rules.some((x: any) => /低于50%/.test(String(x.rule))), JSON.stringify([...new Set(rules.map((x: any) => x.skill + ":" + x.rule))]));
  ok("bleed ticked and left its healing reduction", tr.some((x: any) => x.t === "DAMAGE" && x.src === m.id && x.type === "INDIRECT") && tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === M.HEALDOWN_ID));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:296:bleed") && !b.bus.hasHandler("betting:296:freed-expire:" + m.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(m, "296_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30x: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
