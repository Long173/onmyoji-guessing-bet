// tests/betting-mechanics-26s.ts — pool kit 妖刀姬 269 Yoto Hime (betting-yoto269.ts), MAX (betting) mode:
//   Ominous Blade 120% (compiled), Hidden Edge (+10% Crit DMG per crit instance, max +200%, sealed by passive
//   suppression; Crit DMG >= 350% at her turn start → Mystic Bloom for good), Mystic Bloom (ignore 50% DEF; every 8 onibi
//   her side spends → free Hundred Flowers in Disarray at half coefficient on the last active target, not while she
//   cannot act), Slaughter 6 × 58% with switch-on-kill (+2 hits per switch), Hundred Flowers 6 × 80%, KB targets
//   (hand-written), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26s.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-yoto269.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26s" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const y = b.teams[0].members.find((e: any) => E.isYoto269(e));
  return { b, y, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, orbs = 8) => {
  if (orbs > 0) gainOrbs(b, e, e.teamId, orbs, "test");
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgBy = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const base = (t: any) => Math.round(t.breakdown?.base ?? NaN);
const turnStart = async (b: any, actor: any, type = "NORMAL") => {
  await b.bus.dispatch(EV.TURN_START, { actor, type }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const spend = async (b: any, actor: any, amount: number) => {
  b.queueEvent(EV.ORB_COST, { battle: b, team: actor.teamId, actor: actor.id, skill: "test", amount, before: 8, after: 8 - amount }, actor.id, actor.teamId);
  await b.drainEvents();
};
const sealDef = () => markDef({ id: "t26s:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
const stunDef = () => markDef({ id: "t26s:stun", name: "测试眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, desc: "test stun" } as any, StatusBook);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const toBloom = async (b: any, y: any) => {
  y.addStatus(markDef({ id: "t26s:crid", name: "测试暴伤", category: StatusCategory.BUFF_STATE, desc: "test crid" } as any, StatusBook), y.id, 1, 99999, [{ prop: "crid", value: 2.5, mode: "FIXED" }], 1);
  await turnStart(b, y);
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["269_01", "269_02", "269_03"].every(id => bettingKitSkillOf(id)?.module === "betting-yoto269.ts"));
  ok("no hand-written skill rule (KB cast rule compiled)", bettingAiRuleOf(269) === null && !E.KIT.ruleSkill);
  const p: any = M7_PATCHES;
  ok("patches: inert 2693_1 slots condition-only", JSON.stringify(p["269_02"]?.patch?.statusRefConditionOnly) === "[0]" && JSON.stringify(p["269_03"]?.patch?.statusRefConditionOnly) === "[0]");
  const { b, y, installed } = await match([unit(269, 20000), unit(203, 20000)], FOES());
  ok("installed once for Yoto Hime", installed.length === 1 && installed[0].entityId === y.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:269:" + EV.ORB_COST + ":" + y.id));
  ok("IR: 269_01 120%, 269_03 cost 3 / 58%",
    sk(y, "269_01").ir.damage[0].ratioMax === 120 && sk(y, "269_03").cost === 3 && sk(y, "269_03").ir.damage[0].ratioMax === 58,
    JSON.stringify([sk(y, "269_01").ir.damage, sk(y, "269_03").ir.damage]));
  ok("base Crit DMG read as 1.5", Math.abs(y.prop("crid") - 1.5) < 1e-9, String(y.prop("crid")));
}

sec("[1] Ominous Blade 120% + Hidden Edge (+10% Crit DMG per crit, cap +200%)");
{
  const { b, y, foes } = await match([unit(269, 20000, { cri: 100 })], FOES());
  const m = b.trace.length;
  await cast(b, y, "269_01", foes[0], 0);
  const d = dmgBy(b, m, y);
  ok("one hit, base = 120% ATK, crit", d.length === 1 && base(d[0]) === 3600, d.map(base).join(","));
  ok("1 stack, Crit DMG 160%", E.edgeStacks(y) === 1 && Math.abs(y.prop("crid") - 1.6) < 1e-9, String(y.prop("crid")));
  await cast(b, y, "269_03", foes[0]);
  ok("Slaughter: 6 crits → 7 stacks (gain applies within the cast)", E.edgeStacks(y) === 7 && Math.abs(y.prop("crid") - 2.2) < 1e-9, String(y.prop("crid")));
  for (let i = 0; i < 4; i++) await cast(b, y, "269_03", foes[0]);
  ok("capped at 20 stacks / +200% (350%)", E.edgeStacks(y) === 20 && Math.abs(y.prop("crid") - 3.5) < 1e-9, E.edgeStacks(y) + " " + y.prop("crid"));
  ok("edge status undispellable", y.statuses.filter((s: any) => s.def.id === E.EDGE_ID).every((s: any) => !s.def.dispellable));
  ok("not in Bloom until her turn starts", !E.inBloom(y));
  await turnStart(b, foes[0]);
  ok("an enemy turn start does not count", !E.inBloom(y));
  await turnStart(b, y, "PSEUDO_TURN");
  ok("a pseudo turn start does not count", !E.inBloom(y));
  await turnStart(b, y);
  ok("own turn start at 350% → Mystic Bloom (undispellable mark)", E.inBloom(y)
    && y.statuses.filter((s: any) => s.def.id === E.BLOOM_ID).every((s: any) => !s.def.dispellable && s.def.category === StatusCategory.BUFF_MARK));
  ok("no compiled 2693_1 put on the enemy", !foes[0].statuses.some((s: any) => String(s.def.id).includes("2693")));
}
{
  const { b, y, foes } = await match([unit(269, 20000, { cri: 0 })], FOES());
  await cast(b, y, "269_03", foes[0]);
  ok("no crit → no stack", E.edgeStacks(y) === 0);
}
{
  const { b, y, foes } = await match([unit(269, 20000, { cri: 100, crid: 340 })], FOES());
  await turnStart(b, y);
  ok("340% at turn start → no Bloom", !E.inBloom(y));
  y.addStatus(sealDef(), foes[0].id, 1, 99999, [], 1);
  await cast(b, y, "269_01", foes[0], 0);
  ok("sealed: no stack gained", E.edgeStacks(y) === 0);
  y.expireStatus(y.statuses.find((s: any) => s.def.id === "t26s:seal"));
  await cast(b, y, "269_01", foes[0], 0);
  y.addStatus(sealDef(), foes[0].id, 1, 99999, [], 1);
  await turnStart(b, y);
  ok("350% but sealed at turn start → no Bloom", Math.abs(y.prop("crid") - 3.5) < 1e-9 && !E.inBloom(y));
  y.expireStatus(y.statuses.find((s: any) => s.def.id === "t26s:seal"));
  await turnStart(b, y);
  ok("unsealed at the next turn start → Bloom", E.inBloom(y));
}

sec("[2] Slaughter: 6 × 58%, switch on kill to the lowest HP enemy, +2 hits per switch");
{
  const { b, y, foes } = await match([unit(269, 20000)], FOES());
  const m = b.trace.length;
  await cast(b, y, "269_03", foes[0]);
  const d = dmgBy(b, m, y);
  ok("6 hits × 1740 on the target", d.length === 6 && d.every((t: any) => t.dst === foes[0].id && base(t) === 1740), d.map((t: any) => t.dst + ":" + base(t)).join(","));
}
{
  const { b, y, foes } = await match([unit(269, 20000)], FOES());
  foes[0].hp = 1;
  const m = b.trace.length;
  await cast(b, y, "269_03", foes[0]);
  const d = dmgBy(b, m, y);
  ok("kill on hit 1 → 5 + 2 hits on the lowest HP enemy (Kitsune 700000)", d.length === 8 && d[0].dst === foes[0].id && d.slice(1).every((t: any) => t.dst === foes[2].id),
    d.map((t: any) => t.dst).join(","));
  ok("retarget traced", since(b, m).some((t: any) => t.t === "RETARGET" && t.to === foes[2].id && t.hitsLeft === 7));
}
{
  const { b, y, foes } = await match([unit(269, 20000)], FOES());
  drainOrbs(b, y, y.teamId, 8, "test");
  const m = b.trace.length;
  await cast(b, y, "269_03", foes[0], 0);
  const d = dmgBy(b, m, y);
  ok("onibi-short Slaughter falls back to one 120% basic", d.length === 1 && base(d[0]) === 3600, d.map(base).join(","));
}
{
  const { b, y, foes } = await match([unit(269, 20000)], [weak(203, 900000)]);
  foes[0].hp = 1;
  const m = b.trace.length;
  await cast(b, y, "269_03", foes[0]);
  ok("last enemy killed: the rest is lost", dmgBy(b, m, y).length === 1);
}

sec("[3] Mystic Bloom: Hundred Flowers in Disarray 6 × 80%, ignore 50% DEF");
{
  const { b, y, foes } = await match([unit(269, 20000)], FOES());
  const m0 = b.trace.length;
  await cast(b, y, "269_01", foes[0], 0);
  const plain = dmgBy(b, m0, y)[0];
  await toBloom(b, y);
  ok("in Bloom", E.inBloom(y));
  const m1 = b.trace.length;
  await cast(b, y, "269_01", foes[0], 0);
  const pierced = dmgBy(b, m1, y)[0];
  const want = (300 / (300 + 200)) / (300 / (300 + 400));
  ok("basic ignores 50% DEF (×1.4 vs 400 DEF)", Math.abs(pierced.final / plain.final - want) < 0.01, plain.final + " → " + pierced.final);
  const m2 = b.trace.length;
  await cast(b, y, "269_03", foes[1]);
  const d = dmgBy(b, m2, y);
  ok("6 hits × 2400 on the target", d.length === 6 && d.every((t: any) => t.dst === foes[1].id && base(t) === 2400), d.map((t: any) => t.dst + ":" + base(t)).join(","));
  ok("swap traced", since(b, m2).some((t: any) => t.t === "SKILL_SWAP" && t.to === E.FLOWERS && t.free === false));
  ok("last active target noted", E.lastFlowerTarget(y) === foes[1].id);
  ok("3 onibi counted", E.onibiCount(y) === 3, String(E.onibiCount(y)));
}
{
  const { b, y, foes } = await match([unit(269, 20000)], FOES());
  await toBloom(b, y);
  foes[0].hp = 1;
  const m = b.trace.length;
  await cast(b, y, "269_03", foes[0]);
  const d = dmgBy(b, m, y);
  ok("Hundred Flowers: kill switches to the lowest HP enemy, no +2 hits (6 total)", d.length === 6 && d.slice(1).every((t: any) => t.dst === foes[2].id), d.map((t: any) => t.dst).join(","));
}

sec("[4] Mystic Bloom: every 8 onibi spent → free Hundred Flowers at half coefficient");
{
  const { b, y, allies, foes } = await match([unit(269, 20000), unit(203, 20000)], FOES());
  await spend(b, allies[1], 8);
  ok("before Bloom: nothing counted", E.onibiCount(y) === 0);
  await toBloom(b, y);
  await cast(b, y, "269_03", foes[1]);
  await cast(b, y, "269_03", foes[1]);
  ok("6 counted after 2 active casts", E.onibiCount(y) === 6);
  await spend(b, foes[0], 5);
  ok("enemy spending ignored", E.onibiCount(y) === 6);
  const m = b.trace.length;
  await spend(b, allies[1], 3);
  const d = dmgBy(b, m, y);
  ok("ally spend reaches 9 → free cast", since(b, m).some((t: any) => t.t === "SUBCAST" && t.actor === y.id && t.onibi === 9));
  ok("free: 6 × 1200 on the last active target", d.length === 6 && d.every((t: any) => t.dst === foes[1].id && base(t) === 1200), d.map((t: any) => t.dst + ":" + base(t)).join(","));
  ok("counter cleared, free cast paid nothing", E.onibiCount(y) === 0 && !since(b, m).some((t: any) => t.t === "ORB_COST" && t.actor === y.id));
  ok("free cast does not change the last active target", E.lastFlowerTarget(y) === foes[1].id);

  foes[1].hp = 0; foes[1].alive = false;
  y.addStatus(stunDef(), foes[0].id, 1, 99999, [], 1);
  const m2 = b.trace.length;
  await spend(b, allies[1], 8);
  ok("stunned: no free cast, count kept", dmgBy(b, m2, y).length === 0 && E.onibiCount(y) === 8);
  y.expireStatus(y.statuses.find((s: any) => s.def.id === "t26s:stun"));
  const m3 = b.trace.length;
  await spend(b, allies[1], 1);
  const d3 = dmgBy(b, m3, y);
  ok("next spend once free → fires on a random living enemy (last target dead)", d3.length === 6 && d3[0].dst !== foes[1].id && E.onibiCount(y) === 0, d3.map((t: any) => t.dst).join(","));
}

sec("[5] Targets (KB, hand-written)");
{
  const { b, y, foes } = await match([unit(269, 20000)], [weak(203, 900000), weak(205, 800000), weak(202, 100000)]);
  foes[0].hp = 100000;   // 11% HP ratio, lowest current HP tied below Kitsune's
  foes[2].hp = 90000;    // 90% ratio, lowest absolute HP
  const r1 = E.KIT.target!(y, { id: "269_03" }, foes);
  ok("Slaughter → lowest HP ratio", r1?.target === foes[0], r1?.rule);
  await toBloom(b, y);
  const r2 = E.KIT.target!(y, { id: "269_03" }, foes);
  ok("Hundred Flowers → highest current HP", r2?.target === foes[1], r2?.rule);
  ok("basic not overridden", E.KIT.target!(y, { id: "269_01" }, foes) === null);
}

sec("[6] Full battle (KB AI compiled + hand-written targets)");
{
  const { b, y } = await match([unit(269, 60000, { spd: 150, cri: 100, crid: 250 }), unit(203, 60000), unit(205, 60000)],
    [unit(203, 120000, { atk: 1500 }), unit(205, 120000, { atk: 1500 }), unit(202, 120000, { atk: 1500 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === y.id).map((t: any) => t.chosen);
  ok("AI: Slaughter / Ominous Blade only, Slaughter used", dec.length > 0 && dec.every((c: string) => c === "杀戮" || c === "不祥之刃") && dec.includes("杀戮"), dec.join(","));
  ok("Hidden Edge stacked", tr.some((t: any) => t.t === "STACKS_GAINED" && t.status === E.EDGE_ID));
  ok("Mystic Bloom entered", tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.BLOOM_ID));
  ok("Hundred Flowers cast", tr.some((t: any) => t.t === "SKILL_SWAP" && t.actor === y.id && t.to === E.FLOWERS));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, y, installed, foes } = await match([unit(269, 900000, { cri: 100, crid: 400 })], FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:269:" + EV.ORB_COST + ":" + y.id) && !b.bus.hasHandler("betting:269:" + EV.AFTER_DAMAGE + ":" + y.id));
  ok("BASE: hooks inert", E.KIT.damageHook!({ id: "269_03" }) === null && E.KIT.target!(y, { id: "269_03" }, foes) === null);
  await turnStart(b, y);
  await cast(b, y, "269_03", foes[0]);
  ok("BASE: no stacks, no Bloom", E.edgeStacks(y) === 0 && !E.inBloom(y));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26s: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
