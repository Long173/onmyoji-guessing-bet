// tests/betting-mechanics-26q.ts — pool kit 般若 271 Hannya (betting-hannya271.ts), MAX (betting) mode:
//   Mask of the Demon 120% / Demon Claw 2 × 108% while Frenzied, Heart of Jealousy (40% base Demon Mask per hit: souls +
//   passives suppressed, 2 bearer turns, sealed by passive suppression), Demon Assault 130% on every enemy + Frenzy for
//   her next 2 own turns + 2-turn cooldown (gate), onibi-short fallback, KB AI (compiled), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26q.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingGate } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-hannya271.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26q" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const h = b.teams[0].members.find((e: any) => E.isHannya271(e));
  return { b, h, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, orbs = 8) => {
  if (orbs > 0) gainOrbs(b, e, e.teamId, orbs, "test");
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgBy = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const ev = async (b: any, code: string, actor: any, type = "NORMAL") => {
  await b.bus.dispatch(code, { actor, type }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const masks = (v: any) => v.statuses.filter((x: any) => x.def.id === E.MASK_ID);
const maskApplies = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.MASK_ID && t.src === src.id);
const maskRolls = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => (t.t === "STATUS_APPLY" || t.t === "STATUS_MISS") && t.status === E.MASK_ID && t.src === src.id);
const sealDef = () => markDef({ id: "t26q:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 900000), weak(202, 900000)];
const SURE = { efh: 200 };   // stats in percent: 40% × (1 + 200%) ≥ 100% against 0 RES

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["271_01", "271_02", "271_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hannya271.ts"));
  ok("no hand-written AI rule (KB rule compiled correctly)", bettingAiRuleOf(271) === null && !E.KIT.ruleSkill);
  const p: any = M7_PATCHES;
  ok("patch: inert 2712_1 slot condition-only", JSON.stringify(p["271_02"]?.patch?.statusRefConditionOnly) === "[0]");
  const { b, h, installed } = await match([unit(271, 20000), unit(203, 20000)], FOES());
  ok("installed once for Hannya", installed.length === 1 && installed[0].entityId === h.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:271:mask:" + h.id) && b.bus.hasHandler("betting:271:turn-end:" + h.id));
  ok("IR: 271_01 120%, 271_03 cost 3 / 130%",
    sk(h, "271_01").ir.damage[0].ratioMax === 120 && sk(h, "271_03").cost === 3 && sk(h, "271_03").ir.damage[0].ratioMax === 130,
    JSON.stringify([sk(h, "271_01").ir.damage, sk(h, "271_03").ir.damage]));
  ok("not the SP 331 unit", !E.isHannya271(b.teams[1].members[0]));
}

sec("[1] Mask of the Demon 120% + Demon Mask (souls + passives suppressed)");
{
  const { b, h, foes } = await match([unit(271, 20000, SURE)], FOES());
  const v = foes[0];
  const m = b.trace.length;
  await cast(b, h, "271_01", v);
  const d = dmgBy(b, m, h);
  ok("one hit, base = 120% ATK", d.length === 1 && Math.abs(d[0].breakdown.base - 3600) < 1, d.map((t: any) => Math.round(t.breakdown.base)).join(","));
  ok("no Frenzy, no swap", !E.isFrenzied(h) && !since(b, m).some((t: any) => t.t === "SKILL_SWAP"));
  ok("Demon Mask landed (sure hit), 2 turns", masks(v).length === 1 && maskApplies(b, m, h)[0]?.duration === 2, JSON.stringify(maskApplies(b, m, h)));
  const s = b.bus.suppressProvider(v.id);
  ok("bearer's souls and passives suppressed (bus)", s.passive === true && s.soul === true, JSON.stringify(s));
  ok("Demon Mask is a dispellable debuff state", masks(v)[0].def.category === StatusCategory.DEBUFF_STATE && masks(v)[0].def.dispellable === true);
  const m2 = b.trace.length;
  await cast(b, h, "271_01", v);
  ok("re-landing refreshes (still one Demon Mask)", masks(v).length === 1 && maskApplies(b, m2, h).length === 1);
}

sec("[2] Heart of Jealousy: 40% base chance per hit (no effect hit)");
{
  const { b, h, foes } = await match([unit(271, 20000)], FOES(), 7);
  const v = foes[0];
  const m = b.trace.length;
  for (let i = 0; i < 200; i++) { await cast(b, h, "271_01", v, 0); for (const st of masks(v)) v.expireStatus(st); }
  const rolls = maskRolls(b, m, h), hits = maskApplies(b, m, h).length;
  ok("one roll per hit", rolls.length === 200, String(rolls.length));
  ok("probability 0.4 written", rolls.every((t: any) => t.t === "STATUS_APPLY" || t.probability === 0.4));
  ok("≈40% landed", hits > 55 && hits < 105, String(hits));
}

sec("[3] Heart of Jealousy: RES contest, passive seal on Hannya, masked enemy Hannya loses its passive");
{
  const { b, h, foes } = await match([unit(271, 20000)], [weak(203, 900000, { efr: 1000 }), weak(205, 900000), weak(202, 900000)]);
  const m = b.trace.length;
  for (let i = 0; i < 20; i++) await cast(b, h, "271_01", foes[0], 0);
  ok("1000% RES: never lands", maskApplies(b, m, h).length === 0 && masks(foes[0]).length === 0);
  h.addStatus(sealDef(), foes[1].id, 1, 99999, [], 1);   // GLOBAL duration: keep it through the 10 casts
  const m2 = b.trace.length;
  for (let i = 0; i < 10; i++) await cast(b, h, "271_01", foes[1], 0);
  ok("sealed Hannya: no roll at all", maskRolls(b, m2, h).length === 0, JSON.stringify({ n: maskRolls(b, m2, h).length, st: h.statuses.map((s: any) => s.def.id), sup: b.bus.suppressProvider(h.id) }));
}
{
  const { b, h, foes } = await match([unit(271, 20000, SURE)], [unit(271, 900000, { atk: 1, spd: 50, efh: 1000 }), weak(205, 900000)]);
  const foeH = foes[0];
  await cast(b, h, "271_01", foeH);
  ok("enemy Hannya masked", masks(foeH).length === 1);
  const m = b.trace.length;
  await cast(b, foeH, "271_01", h, 0);
  ok("masked enemy Hannya: its Heart of Jealousy does not run", maskRolls(b, m, foeH).length === 0 && masks(h).length === 0);
}

sec("[4] Demon Assault: 130% on every enemy, masks per enemy, Frenzy + cooldown");
{
  const { b, h, foes } = await match([unit(271, 20000, SURE)], FOES());
  const m = b.trace.length;
  await cast(b, h, "271_03", foes[0]);
  const d = dmgBy(b, m, h);
  ok("every enemy once at 130%", d.length === 3 && new Set(d.map((t: any) => t.dst)).size === 3 && d.every((t: any) => Math.abs(t.breakdown.base - 3900) < 1),
    d.map((t: any) => t.dst + ":" + Math.round(t.breakdown.base)).join(","));
  ok("Demon Mask on every enemy", foes.every((v: any) => masks(v).length === 1));
  ok("Frenzied, 2 turns (cast outside her turn)", E.isFrenzied(h) && E.frenzyTurnsLeft(h) === 2, String(E.frenzyTurnsLeft(h)));
  ok("Frenzy is an undispellable stance", h.statuses.filter((s: any) => s.def.id === E.FRENZY_ID).every((s: any) => !s.def.dispellable && !s.def.removable));
  ok("cooldown 2: gate refuses Demon Assault", E.assaultCooldown(h) === 2 && bettingGate(b, h, sk(h, "271_03")) === "COOLDOWN");
  ok("gate allows the basic", bettingGate(b, h, sk(h, "271_01")) === null);

  const m2 = b.trace.length;
  await cast(b, h, "271_01", foes[1]);
  const c = dmgBy(b, m2, h);
  ok("Demon Claw: 2 hits × 108% on the target", c.length === 2 && c.every((t: any) => t.dst === foes[1].id && Math.abs(t.breakdown.base - 3240) < 1),
    c.map((t: any) => t.dst + ":" + Math.round(t.breakdown.base)).join(","));
  ok("swap traced", since(b, m2).some((t: any) => t.t === "SKILL_SWAP" && t.to === "鬼之爪"));
  ok("Demon Claw rolls Demon Mask per hit", maskRolls(b, m2, h).length === 2);
  ok("pseudo turns do not burn Frenzy", E.frenzyTurnsLeft(h) === 2);

  await ev(b, EV.TURN_END, foes[0]);
  ok("an enemy turn end does not count", E.frenzyTurnsLeft(h) === 2 && E.assaultCooldown(h) === 2);
  await ev(b, EV.TURN_END, h);
  ok("1st own turn end: 1 left, still on cooldown", E.frenzyTurnsLeft(h) === 1 && E.assaultCooldown(h) === 1 && bettingGate(b, h, sk(h, "271_03")) === "COOLDOWN");
  await ev(b, EV.TURN_END, h);
  ok("2nd own turn end: Frenzy over, cooldown over", !E.isFrenzied(h) && E.assaultCooldown(h) === 0 && bettingGate(b, h, sk(h, "271_03")) === null);
  const m3 = b.trace.length;
  await cast(b, h, "271_01", foes[1]);
  ok("basic back to 1 × 120%", dmgBy(b, m3, h).length === 1 && Math.abs(dmgBy(b, m3, h)[0].breakdown.base - 3600) < 1);
}
{
  const { b, h, foes } = await match([unit(271, 20000)], [weak(203, 5000), weak(205, 900000)]);
  await cast(b, h, "271_03", foes[1]);
  const v = foes[0];
  v.hp = 1;
  const m = b.trace.length;
  await cast(b, h, "271_01", v, 0);
  ok("Demon Claw stops when the target dies", dmgBy(b, m, h).length === 1 && !v.alive, String(dmgBy(b, m, h).length));
}
{
  const { b, h, foes } = await match([unit(271, 20000)], FOES());
  drainOrbs(b, h, h.teamId, 8, "test");
  await cast(b, h, "271_03", foes[0], 0);
  ok("onibi-short Demon Assault: no Frenzy, no cooldown", !E.isFrenzied(h) && E.assaultCooldown(h) === 0);
}

sec("[5] Full battle (KB AI compiled + cooldown gate)");
{
  const { b, h } = await match([unit(271, 40000, { spd: 150, efh: 50 }), unit(203, 30000), unit(205, 30000)],
    [unit(203, 30000, { atk: 2500 }), unit(205, 30000, { atk: 2500 }), unit(202, 30000, { atk: 2500 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === h.id).map((t: any) => t.chosen);
  ok("AI: Demon Assault and Mask of the Demon only, Demon Assault used", dec.length > 0 && dec.every((c: string) => c === "鬼袭" || c === "鬼之假面") && dec.includes("鬼袭"), dec.join(","));
  const after = dec.map((c: string, i: number) => (c === "鬼袭" ? dec.slice(i + 1, i + 3) : [])).flat();
  ok("never Demon Assault in the 2 turns after one", after.every((c: string) => c === "鬼之假面"), dec.join(","));
  ok("Demon Claw used", tr.some((t: any) => t.t === "SKILL_SWAP" && t.actor === h.id));
  ok("Demon Mask only on enemies", tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.MASK_ID)
    && tr.filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.MASK_ID).every((t: any) => b.teamOf(t.dst) !== h.teamId));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, h, installed, foes } = await match([unit(271, 900000, SURE)], FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:271:mask:" + h.id) && !b.bus.hasHandler("betting:271:turn-end:" + h.id));
  ok("BASE: hooks inert", E.KIT.damageHook!({ id: "271_01" }) === null && E.KIT.gate!(b, h, sk(h, "271_03")) === null);
  await cast(b, h, "271_03", foes[0]);
  ok("BASE: no Frenzy, no cooldown, no kit Demon Mask", !E.isFrenzied(h) && E.assaultCooldown(h) === 0 && foes.every((v: any) => masks(v).length === 0));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26q: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
