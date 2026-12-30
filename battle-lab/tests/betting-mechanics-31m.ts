// tests/betting-mechanics-31m.ts — pool kit 犬夜叉 313 Inuyasha (betting-inuyasha313.ts), MAX (betting) mode:
//   wiring + IR patches, Wind Force, the onibi counter and the evolutions, Tessaiga (7 attacks + 80% extras, shield / DEF
//   piercing, dispel + Crit DMG, max HP cut), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31m.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setNote } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-inuyasha313.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
async function match(red: any[] = [unit(313, 60000), unit(202, 30000), unit(203, 30000)], blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31m" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, k: b.teams[0].members.find((e: any) => M.isInuyasha(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const setStage = (k: any, n: number) => setNote(k, "bet313:stage=", n);
const turn = async (b: any, e: any, id: string, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hits = (tr: any[], k: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === k.id);
/** Forces testHit: `yes(tag)` decides; the tag is the latest rng.expect. */
function rig(b: any, yes: (tag: string) => boolean): string[] {
  const seen: string[] = [], expect = b.rng.expect.bind(b.rng), test = b.rng.testHit.bind(b.rng);
  let tag = "";
  b.rng.expect = (t: string) => { tag = t; seen.push(t); return expect(t); };
  b.rng.testHit = (p: number) => { test(p); chances.set(tag, p); return yes(tag); };
  return seen;
}
const chances = new Map<string, number>();
const buff = (i: number, dispellable = true) => markDef({ id: "t31m:buff" + i, name: "b" + i, category: StatusCategory.BUFF_STATE, dispellable, removable: true, desc: "test " + i } as any, StatusBook);
/** foes[0] = Mouba: her 215_02 pays 1 onibi. */
const PAYER = () => [weak(215, 900000), weak(205, 800000), weak(202, 700000)];

sec("[0] Wiring");
{
  const { b, k, installed } = await match();
  ok("kit in POOL_KITS once", POOL_KITS.filter((x: any) => x === M.KIT).length === 1);
  ok("coverage declares the three skills", ["313_01", "313_02", "313_03"].every(id => bettingKitSkillOf(id)?.module === "betting-inuyasha313.ts"));
  ok("no hand-written AI rule", bettingAiRuleOf(313) === null && !M.KIT.ruleSkill);
  const n = (b.bus as any).handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 125% / 176% / 50% x 7", sk(k, "313_01").ir.damage[0].ratioMax === 125 && sk(k, "313_02").ir.damage[0].ratio === 176
    && sk(k, "313_03").ir.damage[0].ratioMax === 50 && sk(k, "313_03").ir.hits === 7 && sk(k, "313_03").ir.orb.cost === 3);
  ok("the AI never picks the counter", !!M.KIT.gate!(b, k, sk(k, "313_02")) && M.KIT.gate!(b, k, sk(k, "313_03")) === null);
}

sec("[1] Wind Force");
{
  const { b, k, foes } = await match();
  rig(b, () => false);
  const spd = k.prop("spd");
  let tr = await turn(b, k, "313_01", foes[0]);
  ok("basic 125% ATK, 10% chance asked", near(hits(tr, k)[0].breakdown.atkPortion, k.prop("atk") * 1.25, 1) && chances.get("inuyasha313_wind") === 0.1);
  ok("turn end: 1 stack that stays, +10 SPD, +5% damage", M.windOf(k) === 1 && near(k.prop("spd") - spd, 10) && near(k.prop("dmgDealtB"), 0.05));
  await turn(b, k, "313_01", foes[0], "PSEUDO_TURN");
  ok("pseudo turn: no turn-end stack", M.windOf(k) === 1);
  await turn(b, foes[0], "203_01", k);
  ok("enemy turn end: nothing", M.windOf(k) === 1);
  for (let i = 0; i < 6; i++) await turn(b, k, "313_01", foes[0]);
  ok("cap 5: +50 SPD, +25% damage", M.windOf(k) === 5 && near(k.prop("spd") - spd, 50) && near(k.prop("dmgDealtB"), 0.25));
  const r2 = await match();
  rig(r2.b, t => t === "inuyasha313_wind");
  await turn(r2.b, r2.k, "313_01", r2.foes[0], "PSEUDO_TURN");
  ok("10% roll won: +1 on the cast", M.windOf(r2.k) === 1);
  setOrbs(r2.b, r2.k, 0);
  await turn(r2.b, r2.k, "313_03", r2.foes[0], "PSEUDO_TURN");
  ok("onibi-short Tessaiga = basic attack, rolls too", M.windOf(r2.k) === 2);
}

sec("[2] Counter");
{
  ok("chance 10% / 42% / 90%", near(M.counterChance(0), 0.1) && near(M.counterChance(2), 0.42) && near(M.counterChance(5), 0.9));
  const { b, k, foes, allies } = await match(undefined, PAYER());
  rig(b, t => t === "inuyasha313_counter");
  const enemyPays = (type = "NORMAL") => { setOrbs(b, foes[0], 8); return turn(b, foes[0], "215_02", allies[1], type); };
  M.setWind(b, k, 3, "test");
  let tr = await enemyPays(), h = hits(tr, k);
  ok("chance used = 58%", near(chances.get("inuyasha313_counter")!, 0.58));
  ok("one counter on the payer: 176% x 1.3, Wind Force +15% still counted", h.length === 1 && h[0].dst === foes[0].id
    && near(h[0].breakdown.atkPortion, k.prop("atk") * 1.76 * 1.3, 1) && near(h[0].breakdown.modifiers.dmgDealtB, 1.15), JSON.stringify(h[0]?.breakdown?.atkPortion));
  ok("stacks used up, stage 1", M.windOf(k) === 0 && M.stageOf(k) === 1);
  ok("counter comes after the skill", tr.findIndex((t: any) => t.t === "COUNTER") > tr.findIndex((t: any) => t.t === "DAMAGE" && t.src === foes[0].id));
  tr = await turn(b, foes[0], "215_01", allies[1]);
  ok("free basic: no counter", hits(tr, k).length === 0);
  tr = await enemyPays("PSEUDO_TURN");
  ok("counters do not chain", hits(tr, k).length === 0 && M.stageOf(k) === 1);
  setOrbs(b, allies[1], 8);
  ok("ally or own onibi: nothing", hits(await turn(b, k, "313_03", foes[1]), k).every((t: any) => t.breakdown.rate === 1) && M.stageOf(k) === 1);
  k.addStatus(bearerTurnControl("silence"), foes[1].id, 1, 3, [], 1);
  tr = await enemyPays();
  ok("under a control effect: no counter", hits(tr, k).length === 0);
  k.statuses.filter((s: any) => s.def.id === "silence").forEach((s: any) => k.expireStatus(s));
  const seal = markDef({ id: "t31m:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "seal" } as any, StatusBook);
  const st = k.addStatus(seal, foes[1].id, 1, 50, [], 1);
  ok("sealed passive: no counter", hits(await enemyPays(), k).length === 0);
  k.expireStatus(k.statuses.find((s: any) => s.def.id === "t31m:seal") ?? st);
  M.setWind(b, k, 2, "test");
  for (let i = 0; i < 3; i++) await enemyPays();
  ok("fourth counter: stage 4, its stacks used", M.stageOf(k) === 4 && M.windOf(k) === 0);
  M.setWind(b, k, 5, "test");
  h = hits(await enemyPays(), k);
  ok("stage 4: 176% x 1.5, Wind Force kept, stage stays 4", near(h[0].breakdown.atkPortion, k.prop("atk") * 1.76 * 1.5, 1) && M.windOf(k) === 5 && M.stageOf(k) === 4);
}

sec("[3] Tessaiga, base form");
{
  const { b, k, foes } = await match();
  rig(b, t => t.startsWith("inuyasha313_extra"));
  setOrbs(b, k, 8);
  let h = hits(await turn(b, k, "313_03", foes[0]), k);
  ok("all extras: 14 attacks of 50%", h.length === 14 && h.every((t: any) => near(t.breakdown.atkPortion, k.prop("atk") * 0.5, 1)));
  ok("80% each, several targets, 3 onibi", chances.get("inuyasha313_extra#7") === 0.8 && new Set(h.map((t: any) => t.dst)).size > 1 && b.teams[0].orbs.current === 5);
  const r2 = await match();
  rig(r2.b, () => false);
  setOrbs(r2.b, r2.k, 8);
  for (const f of r2.foes) f.addShield({ value: 1e6, sourceId: f.id, dispellable: true, tag: "t" });
  h = hits(await turn(r2.b, r2.k, "313_03", r2.foes[0]), r2.k);
  ok("no extra: 7 attacks, shields and DEF count", h.length === 7 && h.every((t: any) => t.absorbed > 0 && t.applied === 0 && near(t.breakdown.defense.multiplier, 300 / 700)));
}

sec("[4] Tessaiga, evolved");
{
  const run = async (stage: number, prep: (f: any, b: any) => void = () => {}, blue = FOES()) => {
    const r = await match(undefined, blue);
    rig(r.b, t => t.startsWith("inuyasha313_extra"));
    setOrbs(r.b, r.k, 8);
    setStage(r.k, stage);
    for (const f of r.foes) prep(f, r.b);
    const hp = r.foes.map((f: any) => f.maxHp);
    const tr = await turn(r.b, r.k, "313_03", r.foes[0]);
    return { ...r, tr, h: hits(tr, r.k), hp };
  };
  const shield = (f: any) => f.addShield({ value: 1e6, sourceId: f.id, dispellable: true, tag: "t" });
  const intact = (f: any) => f.shields.every((s: any) => !s.broken && s.value === 1e6);
  let r = await run(1, shield);
  ok("stage 1: shields ignored and intact, DEF counts", r.h.every((t: any) => t.absorbed === 0 && t.applied > 0 && near(t.breakdown.defense.multiplier, 300 / 700)) && r.foes.every(intact));
  ok("no leftover shield piercing", r.foes.every((f: any) => !Object.hasOwn(f, "mutateHp")));
  r = await run(2, shield);
  const want = r.k.prop("atk") * 0.5 * 300 / (300 + 400 * 0.6);
  ok("stage 2: 40% DEF ignored, shields too", r.h.every((t: any) => near(t.breakdown.final, want * t.breakdown.modifiers.product, 1) && t.absorbed === 0), JSON.stringify([r.h[0].breakdown.final, want]));
  const b3 = await match();
  rig(b3.b, () => false);
  setStage(b3.k, 4);
  ok("the basic attack does not use the evolved effects", near(hits(await turn(b3.b, b3.k, "313_01", b3.foes[0]), b3.k)[0].breakdown.defense.multiplier, 300 / 700) && b3.foes[0].maxHp === r.hp[0]);

  r = await run(3, f => { for (let i = 0; i < 9; i++) f.addStatus(buff(i), f.id, 1, 50, [], 1); });
  const gone = r.tr.filter((t: any) => t.t === "STATUS_REMOVE" && t.src === r.k.id);
  const st = r.k.statuses.find((s: any) => s.def.id === M.CRID_ID);
  ok("stage 3: 1 buff gone before each attack", gone.length === 14 && r.tr.indexOf(gone[0]) < r.tr.indexOf(r.h[0]), String(gone.length));
  ok("+70% Crit DMG cap, through his next turn", near(r.k.prop("crid"), 1.5 + 0.7) && st.stacks === 7 && st.remaining === 1, JSON.stringify([r.k.prop("crid"), st?.remaining]));
  await turn(r.b, r.foes[0], "203_01", r.k);
  ok("enemy turns do not count", near(r.k.prop("crid"), 2.2));
  await turn(r.b, r.k, "313_01", r.foes[0]);
  ok("gone after his next turn", near(r.k.prop("crid"), 1.5));
  ok("no max HP cut before stage 4", r.foes.every((f: any, i: number) => f.maxHp === r.hp[i]));
  r = await run(3, f => f.addStatus(buff(20, false), f.id, 1, 50, [], 1));
  ok("undispellable buff: no Crit DMG", near(r.k.prop("crid"), 1.5) && r.foes.every((f: any) => f.hasStatus("t31m:buff20")));

  r = await run(4, shield);
  ok("stage 4: max HP cut by 50% of the damage dealt", r.foes.every((f: any, i: number) => {
    const dealt = r.h.filter((t: any) => t.dst === f.id).reduce((s: number, t: any) => s + t.breakdown.final, 0);
    return near(r.hp[i] - f.maxHp, dealt * 0.5, 1) && f.hp <= f.maxHp;
  }));
  const k5 = await match([unit(313, 60000, { atk: 3000 }), unit(202, 30000), unit(203, 30000)], [weak(203, 900000)]);
  rig(k5.b, t => t.startsWith("inuyasha313_extra"));
  setStage(k5.k, 4);
  const max0 = k5.foes[0].maxHp;
  k5.k.base.atk = max0 * 0.4;
  for (let i = 0; i < 3; i++) { setOrbs(k5.b, k5.k, 8); k5.foes[0].alive && (k5.foes[0].hp = k5.foes[0].maxHp); k5.foes[0].maxHp > max0 * 0.2 + 1 && await swordOnce(k5); }
  ok("floor: 20% of the original max HP", near(k5.foes[0].maxHp, max0 * 0.2, 1), JSON.stringify([k5.foes[0].maxHp / max0]));
}
/** One Tessaiga cast on a foe that is healed back before every hit, so that it survives to reach the floor. */
async function swordOnce(r: any): Promise<void> {
  const f = r.foes[0];
  const id = "t31m:heal";
  if (!r.b.bus.hasHandler(id)) r.b.bus.register({ id, ownerId: 0, code: "BEFORE_DAMAGE", range: "ALL", priority: 0, passive: false,
    fn: async (ctx: any) => { f.hp = f.maxHp; ctx.result.final = Math.min(ctx.result.final, f.hp * 0.5); } });
  await turn(r.b, r.k, "313_03", f);
}

sec("[5] AI and full battle");
{
  const { b, k } = await match([unit(313, 60000, { spd: 120 }), unit(202, 60000), unit(203, 60000)], [unit(215, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
  ok("battle finishes", b.winner !== null && b.winner !== undefined, String(b.winner));
  ok("AI: Tessaiga whenever affordable, else the basic, never the counter", dec.some((t: any) => t.chosen === "铁碎牙") && dec.every((t: any) => t.chosen !== "爆流破"), [...new Set(dec.map((t: any) => t.chosen))].join(","));
  ok("basic target rule (<30% HP)", tr.some((t: any) => t.t === "AI_TARGET" && t.actor === k.id && t.skill === "风之伤" && t.rule === "优先选择血量低于30%的单位"));
  ok("counters and evolved casts seen", tr.some((t: any) => t.t === "COUNTER" && t.actor === k.id) && tr.some((t: any) => t.t === "SKILL_VARIANT" && t.actor === k.id));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:313:counter:" + k.id) && !b.bus.hasHandler("betting:313:wind:" + k.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "313_03").ir) === null && await M.KIT.afterCast!(b, k, sk(k, "313_01").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31m: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
