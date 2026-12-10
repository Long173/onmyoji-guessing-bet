// tests/betting-mechanics-26g.ts — pool kit 不见岳 379 Fukengaku (betting-fukengaku.ts), MAX (betting) mode:
//   先机 barrier (L5) + stacks (L4), barrier countdown / death close, L4 ATK aura, Cloud Robe (first action / same
//   skill), Mountain Hue (other skill / no action: shield + RES), passive stack gains, basic-attack consumption
//   (Cloud non-crit buff, Mountain heal + L3 dispel), Layered Peaks L5 RES, L2 / L3 damage modifiers, passive seal,
//   tips_11 duplicate, hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, EV, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef, stacksOn } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const E = await import(R + "compile/betting-fukengaku.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, tol = 0.01) => Math.abs(a / b - 1) < tol;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const f = b.teams[0].members.find((e: any) => E.isFukengaku(e));
  return { b, f, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const hit = async (b: any, src: any, dst: any, base: number) => {
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  return r;
};
const fire = async (b: any, code: string, e: any, extra: any = {}) => {
  await b.bus.dispatch(code, { actor: e, type: "NORMAL", battle: b, ...extra }, e.id, e.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
/** One own turn of `e`: TURN_START, optional skill (attack ⇒ SKILL_START, always SKILL_END), ACTION_END. */
const turn = async (b: any, e: any, skill: any | null) => {
  await fire(b, EV.TURN_START, e);
  if (skill) {
    if (skill.ir?.damage?.length) await fire(b, EV.SKILL_START, e, { skill });
    await fire(b, EV.SKILL_END, e, { skill });
  }
  await fire(b, EV.ACTION_END, e);
};
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const hueShield = (e: any) => (e.shields ?? []).find((s: any) => !s.broken && String(s.id).startsWith("sh_379hue_"));
const robeAtk = (e: any) => (st(e, E.ROBE_ID)?.effects ?? []).reduce((a: number, x: any) => a + (x.prop === "atk" ? x.value : 0), 0);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["379_01", "379_02", "379_03"].every(id => bettingKitSkillOf(id)?.module === "betting-fukengaku.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(379) === "betting-fukengaku.ts", String(bettingAiRuleOf(379)));
  const p: any = M7_PATCHES;
  ok("patches: 379_02 four slots condition-only, 379_03 field removed + three slots",
    JSON.stringify(p["379_02"]?.patch?.statusRefConditionOnly) === "[0,1,2,3]" && p["379_03"]?.patch?.field === null
    && JSON.stringify(p["379_03"]?.patch?.statusRefConditionOnly) === "[0,1,2]");
  const { f, installed } = await match([unit(379, 20000), unit(220, 20000)], [unit(220, 30000)]);
  ok("installed once for Fukengaku", installed.length === 1 && installed[0].entityId === f.id);
  ok("IR: 379_01 125%, 379_03 cost 3 / no field", sk(f, "379_01").ir.damage[0].ratioMax === 125 && sk(f, "379_03").cost === 3 && !sk(f, "379_03").ir.field);
}

sec("[1] 先机: L5 barrier, L4 stacks, L4 ATK aura");
{
  const { b, f, allies } = await match([unit(379, 20000), unit(220, 20000), unit(306, 20000, { atk: 500 })], [unit(220, 30000)]);
  ok("barrier open, 3 turns", E.trekUp(f) && E.trekLeft(f) === 3 && E.trekOnSide(b, 0) && !E.trekOnSide(b, 1));
  ok("L4: 1 Cloud + 1 Mountain", stacksOn(f, E.CLOUD_ID, f.id) === 1 && stacksOn(f, E.MOUNTAIN_ID, f.id) === 1);
  const aura = (e: any) => st(e, E.AURA_ID)?.effects?.[0]?.value ?? 0;
  ok("L4 aura: +50% of his DEF (400 → 200)", near(aura(allies[1]), 200), String(aura(allies[1])));
  ok("L4 aura cap: 20% of a 500-ATK ally = 100", near(aura(allies[2]), 100), String(aura(allies[2])));
}

sec("[2] Barrier countdown (his turn starts) and close");
{
  const { b, f, allies } = await match([unit(379, 20000), unit(220, 20000)], [unit(220, 30000)]);
  await fire(b, EV.TURN_START, f);
  await fire(b, EV.TURN_START, f);
  ok("2 turn starts: 1 left", E.trekLeft(f) === 1);
  const m = b.trace.length;
  await fire(b, EV.TURN_START, f);
  ok("3rd turn start: closed", !E.trekUp(f) && since(b, m).some((x: any) => x.t === "FIELD_CLOSE" && x.actor === f.id));
  ok("aura removed", !st(allies[1], E.AURA_ID));
  ok("ally turn start does not count", (E.openTrek(b, f, "test"), await fire(b, EV.TURN_START, allies[1]), E.trekLeft(f) === 3));
  await b.bus.dispatch(EV.DEATH, { target: f, battle: b }, f.id, f.teamId, (id: number) => b.teamOf(id));
  ok("his death closes it", !E.trekUp(f) && noteGone(f));
}
function noteGone(f: any) { return !(f.notes ?? []).some((n: string) => n.startsWith("379:trek=")); }

sec("[3] Cloud Robe / Mountain Hue on an ally's turns");
{
  const { b, f, allies } = await match([unit(379, 20000), unit(220, 20000), unit(220, 20000, { atk: 1000 })], [unit(220, 30000)]);
  const a = allies[1], basic = a.skills[0], other = a.skills.find((s: any) => s !== basic && s.cost > 0) ?? a.skills[1];
  const c0 = stacksOn(f, E.CLOUD_ID, f.id), m0 = stacksOn(f, E.MOUNTAIN_ID, f.id);
  await fire(b, EV.TURN_START, a);
  const atk0 = a.prop("atk");
  await fire(b, EV.SKILL_START, a, { skill: basic });
  ok("first action: Cloud Robe before the hit (+200% DEF = 800)", near(a.prop("atk") - atk0, 800), String(a.prop("atk") - atk0));
  ok("lands in own turn: 2 turns", st(a, E.ROBE_ID)?.remaining === 2);
  ok("passive: +1 Cloud", stacksOn(f, E.CLOUD_ID, f.id) === c0 + 1);
  await fire(b, EV.SKILL_END, a, { skill: basic });
  await fire(b, EV.ACTION_END, a);
  ok("first action: no Mountain Hue", !st(a, E.HUE_ID) && !hueShield(a));
  await turn(b, a, basic);
  ok("same skill as last turn: Cloud Robe again (+1 Cloud)", !!st(a, E.ROBE_ID) && stacksOn(f, E.CLOUD_ID, f.id) === c0 + 2 && !st(a, E.HUE_ID));
  await turn(b, a, other);
  ok("other skill: Mountain Hue (30% RES, shield 350% DEF = 1400)", !!st(a, E.HUE_ID) && near(hueShield(a)?.value ?? 0, 1400), String(hueShield(a)?.value));
  ok("Hue lasts to the end of its next turn (2 at the action end)", st(a, E.HUE_ID)?.remaining === 2);
  ok("passive: +1 Mountain", stacksOn(f, E.MOUNTAIN_ID, f.id) === m0 + 1);
  const efr0 = a.prop("efr");
  ok("Hue RES +0.3", efr0 >= 0.3 - 1e-9, String(efr0));
  await turn(b, a, null);
  ok("no action (controlled): Mountain Hue", !!st(a, E.HUE_ID) && stacksOn(f, E.MOUNTAIN_ID, f.id) === m0 + 2);
  const lo = allies[2];
  await fire(b, EV.TURN_START, lo);
  await fire(b, EV.SKILL_START, lo, { skill: lo.skills[0] });
  ok("Robe cap: 40% of a 1000-ATK ally = 400", near(robeAtk(lo), 400), String(robeAtk(lo)));
  await fire(b, EV.ACTION_END, lo);
  E.closeTrek(b, f, "test");
  await turn(b, a, other);
  ok("no barrier: nothing granted", stacksOn(f, E.MOUNTAIN_ID, f.id) === m0 + 2);
  const r0 = st(a, E.HUE_ID)?.remaining ?? -9;
  await b.bus.dispatch(EV.ACTION_END, { actor: a, type: "PSEUDO_TURN" }, a.id, a.teamId, (id: number) => b.teamOf(id));
  ok("pseudo-turn action: unchanged (the engine no longer ticks pseudo turns, no kit offset)", st(a, E.HUE_ID)?.remaining === r0, r0 + " -> " + st(a, E.HUE_ID)?.remaining);
}

sec("[4] His own cast turn is not an ally action; next turn is his first");
{
  const { b, f } = await match([unit(379, 20000), unit(220, 20000)], [unit(220, 30000)]);
  E.closeTrek(b, f, "test");
  await fire(b, EV.TURN_START, f);
  await E.KIT.afterCast!(b, f, sk(f, "379_03").ir);
  await fire(b, EV.SKILL_END, f, { skill: sk(f, "379_03") });
  await fire(b, EV.ACTION_END, f);
  ok("cast opens the barrier (3 turns)", E.trekLeft(f) === 3);
  ok("opening turn: no Robe / Hue", !st(f, E.ROBE_ID) && !st(f, E.HUE_ID));
  await fire(b, EV.TURN_START, f);
  await fire(b, EV.SKILL_START, f, { skill: sk(f, "379_01") });
  ok("next turn: first action ⇒ Cloud Robe", !!st(f, E.ROBE_ID));
}

sec("[5] Basic attack consumes the stacks: Cloud buff, Mountain heal + L3 dispel, L5 RES");
{
  const { b, f, allies } = await match([unit(379, 20000), unit(220, 20000), unit(306, 20000)], [unit(220, 30000)]);
  E.gainStack(b, f, "CLOUD", 2, "test");
  E.gainStack(b, f, "MOUNTAIN", 1, "test");
  ok("stacks 3 / 2", stacksOn(f, E.CLOUD_ID, f.id) === 3 && stacksOn(f, E.MOUNTAIN_ID, f.id) === 2);
  E.gainStack(b, f, "CLOUD", 9, "test");
  ok("cap 5", stacksOn(f, E.CLOUD_ID, f.id) === 5);
  E.gainStack(b, f, "CLOUD", -2, "test");
  for (const m of allies) m.hp = m.maxHp * 0.5;
  const h = allies.map((m: any) => m.hp);
  const debuff = markDef({ id: "t26g_debuff", name: "测试减益", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "t26g" }, StatusBook);
  allies[1].addStatus(debuff, 999, 1, 3, [], 1);
  allies[2].addStatus(bearerTurnControl("freeze"), 999, 1, 3, [], 1);
  allies[2].addStatus(debuff, 999, 1, 3, [], 1);
  await E.KIT.afterCast!(b, f, sk(f, "379_01").ir);
  await b.drainEvents();
  ok("all stacks consumed", stacksOn(f, E.CLOUD_ID, f.id) === 0 && stacksOn(f, E.MOUNTAIN_ID, f.id) === 0);
  ok("Cloud: every ally 3 stacks (+9% non-crit), 2 turns", allies.every((m: any) => stacksOn(m, E.CLOUD_DMG_ID) === 3 && st(m, E.CLOUD_DMG_ID)?.remaining === 2));
  ok("Mountain: 2 x 100% DEF (800) healed on every ally", allies.every((m: any, i: number) => near(m.hp - h[i], 800)), allies.map((m: any, i: number) => m.hp - h[i]).join(","));
  ok("L3: the control is dispelled first", !allies[2].statuses.some((s: any) => s.def.id === bearerTurnControl("freeze").id));
  ok("L3: then one debuff", [allies[1], allies[2]].filter((m: any) => st(m, "t26g_debuff")).length === 1);
  ok("L5: +50% Effect RES on himself", st(f, E.RES_ID)?.effects?.[0]?.value === 0.5);
  E.gainStack(b, f, "CLOUD", 4, "test");
  await E.KIT.afterCast!(b, f, sk(f, "379_01").ir);
  ok("repeat Cloud adds up to the 15% cap (5 stacks) and refreshes", allies.every((m: any) => stacksOn(m, E.CLOUD_DMG_ID) === 5 && st(m, E.CLOUD_DMG_ID)?.remaining === 2));
}

sec("[6] Damage: L3 +25% non-crit (+3% per Cloud buff stack), L2 -25% crit taken");
{
  const { b, f, allies, foes } = await match([unit(379, 1e9), unit(220, 1e9, { cri: 0 })], [unit(220, 1e9, { cri: 100 }), unit(220, 1e9)]);
  const a = allies[1], e = foes[0], e2 = foes[1];
  let d0 = e2.hp; await hit(b, a, e2, 10000); const inBarrier = d0 - e2.hp;
  E.closeTrek(b, f, "test");
  d0 = e2.hp; await hit(b, a, e2, 10000); const plain = d0 - e2.hp;
  ok("non-crit in barrier x1.25", near(inBarrier / plain, 1.25), (inBarrier / plain).toFixed(3));
  a.addStatus(StatusBook.get(E.CLOUD_DMG_ID), f.id, 3, 2, [], 5);
  d0 = e2.hp; await hit(b, a, e2, 10000);
  ok("Cloud buff 3 stacks: x1.09", near((d0 - e2.hp) / plain, 1.09), ((d0 - e2.hp) / plain).toFixed(3));
  d0 = a.hp; await hit(b, e, a, 10000); const critPlain = d0 - a.hp;
  E.openTrek(b, f, "test");
  for (const sh of a.shields ?? []) sh.broken = true;
  d0 = a.hp; await hit(b, e, a, 10000); const critIn = d0 - a.hp;
  ok("crit taken in barrier x0.75", near(critIn / critPlain, 0.75), (critIn / critPlain).toFixed(3));
}

sec("[7] Passive seal / tips_11 duplicate");
{
  const { b, f, allies } = await match([unit(379, 20000), unit(379, 20000)], [unit(220, 30000)]);
  const dup = allies[1];
  ok("only the first is the holder", E.isHolder(f) && !E.isHolder(dup));
  const m = b.trace.length;
  E.closeTrek(b, f, "test");
  await E.KIT.afterCast!(b, dup, sk(dup, "379_03").ir);
  ok("duplicate's cast opens nothing", !E.trekOnSide(b, 0) && since(b, m).some((x: any) => x.t === "PASSIVE_PROC" && x.actor === dup.id));
  const seal = markDef({ id: "t26g_seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "t26g" }, StatusBook);
  f.addStatus(seal, 999, 1, 3, [], 1);
  const c = stacksOn(f, E.CLOUD_ID, f.id);
  ok("passive suppressed: no stack gain", E.gainStack(b, f, "CLOUD", 1, "test") === 0 && stacksOn(f, E.CLOUD_ID, f.id) === c);
}

sec("[8] KB AI (hand-written)");
{
  const { b, f, foes } = await match([unit(379, 20000), unit(220, 20000)], [unit(379, 30000)]);
  b.teams[0].orbs.orb = 3;
  ok("own barrier up ⇒ basic", E.KIT.ruleSkill!(b, f, costOf(b, f))?.skill === sk(f, "379_01"));
  E.closeTrek(b, f, "test");
  ok("enemy barrier does not count; none on his side, 3 onibi ⇒ Waterside Mountain Trek",
    E.trekOnSide(b, 1) && E.KIT.ruleSkill!(b, f, costOf(b, f))?.skill === sk(f, "379_03"));
  b.teams[0].orbs.orb = 2;
  ok("no barrier, 2 onibi ⇒ basic", E.KIT.ruleSkill!(b, f, costOf(b, f))?.skill === sk(f, "379_01"));
  ok("not this kit for others", E.KIT.ruleSkill!(b, b.teams[0].members[1], costOf(b, f)) === null && !!foes.length);
}

sec("[9] Full battle");
{
  const { b, f } = await match([unit(379, 40000, { spd: 160 }), unit(220, 30000), unit(306, 30000)],
    [unit(220, 30000, { cri: 60 }), unit(306, 30000, { cri: 60 }), unit(328, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("先机 barrier opened", tr.some((x: any) => x.t === "FIELD_OPEN" && x.actor === f.id && x.reason === "先机"));
  ok("Cloud Robe and Mountain Hue granted", tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === E.ROBE_ID) && tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === E.HUE_ID));
  ok("stacks consumed by a basic attack", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.actor === f.id && (x.skill === "峦纹·云" || x.skill === "峦纹·山")));
  ok("no compiled kernel field", !tr.some((x: any) => x.t === "FIELD_ENTER" && x.owner === f.id));
  const decisions = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === f.id);
  ok("Fukengaku decides through the hand-written rule", decisions.length > 0 && decisions.every((x: any) => x.reason === "BETTING_RULE"), String(decisions.length));
  const casts = tr.filter((x: any) => x.t === "SKILL_CAST" && x.actor === f.id && x.skill === sk(f, "379_03").name).length;
  const closes = tr.filter((x: any) => x.t === "FIELD_CLOSE" && x.actor === f.id && x.reason === "持续回合结束").length;
  ok("barrier renewed by casting after it closes", closes === 0 || casts >= 1, casts + " casts / " + closes + " closes");
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, f, installed } = await match([unit(379, 20000), unit(220, 20000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no afterCast / rule", (await E.KIT.afterCast!(b, f, sk(f, "379_01").ir)) === false && E.KIT.ruleSkill!(b, f, costOf(b, f)) === null);
  ok("BASE: no handler, no barrier", !b.bus.hasHandler("betting:379:senki-trek:" + f.id) && !E.trekUp(f));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
