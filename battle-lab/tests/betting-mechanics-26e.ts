// tests/betting-mechanics-26e.ts — pool kit 帝释天 363 Taishakuten (betting-taishakuten.ts), MAX (betting) mode:
//   Golden Lotus (cast, one enemy, never a Taishakuten, 2 bearer turns, forced basic on his pick, L2 -80% ATK, L4 +1 onibi,
//   control block -1 turn per skill, lethal guard 5% HP), Feast of the King (opens at his turn start, -3% SPD per enemy,
//   +30% bar each enemy turn, closes on death), L3 bar, Lotus Blooms (159% AoE + heal self / lowest ally), L5 free
//   -40% cast when the lotus vanishes, hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, EV } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const E = await import(R + "compile/betting-taishakuten.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26e" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const t = b.teams[0].members.find((e: any) => E.isTaishakuten(e));
  return { b, t, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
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
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const lotusOn = (e: any) => e.statuses.find((s: any) => s.def.id === E.LOTUS_ID);
const stun = async (b: any, src: any, dst: any) => applyContested(b, src, dst, bearerTurnControl("freeze"), null, 1, [], { skill: "test-stun" });

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["363_01", "363_02", "363_03"].every(id => bettingKitSkillOf(id)?.module === "betting-taishakuten.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(363) === "betting-taishakuten.ts", String(bettingAiRuleOf(363)));
  const p: any = M7_PATCHES;
  ok("patches: 363_02 status condition-only, 363_03 heal removed", JSON.stringify(p["363_02"]?.patch?.statusRefConditionOnly) === "[0]" && p["363_03"]?.patch?.heal?.length === 0);
  const { t, installed } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 30000)]);
  ok("installed once for Taishakuten", installed.length === 1 && installed[0].entityId === t.id);
  ok("IR: 363_01 125%, 363_02 cost 2, 363_03 cost 3 / 159% / no heal",
    sk(t, "363_01").ir.damage[0].ratioMax === 125 && sk(t, "363_02").cost === 2 && sk(t, "363_03").cost === 3
    && sk(t, "363_03").ir.damage[0].ratioMax === 159 && sk(t, "363_03").ir.heal.length === 0);
}

sec("[1] Golden Lotus cast: one enemy, 2 bearer turns, never a Taishakuten");
{
  const { b, t, foes } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 30000), unit(306, 40000), unit(363, 20000)]);
  const [a, c, enemyT] = foes;
  ok("lands on an enemy", await E.applyLotus(b, t, a, "无垢莲华"));
  ok("2 turns, sourced by Taishakuten", lotusOn(a)?.remaining === 2 && lotusOn(a)?.sourceId === t.id);
  ok("Taishakuten gets the control guard", t.hasStatus(E.GUARD_ID));
  ok("bearer recorded", E.lotusBearer(b, t) === a);
  await E.applyLotus(b, t, c, "无垢莲华");
  ok("moving it: old bearer loses it, new one has it", !lotusOn(a) && !!lotusOn(c) && E.lotusBearer(b, t) === c);
  const m = b.trace.length;
  ok("an enemy Taishakuten cannot carry one", !(await E.applyLotus(b, t, enemyT, "无垢莲华")) && !lotusOn(enemyT));
  ok("move does not trigger L5", !since(b, m).some((x: any) => x.t === "PASSIVE_PROC" && x.skill === "刹那莲华绽放"));
  ok("KB target: Immaculate Lotus → highest current HP enemy (not a Taishakuten)",
    E.KIT.target!(t, sk(t, "363_02").ir, [...foes]).target === c);
}

sec("[2] Controlled turn: forced basic on his pick, L2 -80% ATK, L4 +1 onibi");
{
  const { b, t, allies, foes } = await match([unit(363, 20000), unit(220, 50000)], [unit(220, 30000), unit(306, 30000)]);
  const a = foes[0];
  await E.applyLotus(b, t, a, "无垢莲华");
  ok("lotus forces basic attacks (counted as a control)", lotusOn(a).def.forcesBasicAttack === true);
  const atk0 = a.prop("atk");
  await fire(b, EV.TURN_START, a);
  ok("L2: ATK -80% in its own turn", near(a.prop("atk"), atk0 * 0.2), a.prop("atk") + " / " + atk0);
  const pick = E.KIT.target!(a, sk(a, "220_01")?.ir ?? { cost: 0 }, [...allies]);
  ok("forced basic aimed at the highest-HP unit of his side", pick?.target === allies[1], String(pick?.target?.id));
  const before = b.teams[0].orbs.current;
  await fire(b, EV.SKILL_END, a, { skill: a.skills[0], target: allies[1] });
  ok("L4: his side +1 onibi", b.teams[0].orbs.current === before + 1, before + " → " + b.teams[0].orbs.current);
  await fire(b, EV.SKILL_END, a, { skill: a.skills[0], target: allies[1] });
  ok("L4: once per turn", b.teams[0].orbs.current === before + 1);
  await fire(b, EV.TURN_END, a);
  ok("ATK restored after its turn", near(a.prop("atk"), atk0));
  const other = foes[1];
  ok("no pick for a unit without lotus", E.KIT.target!(other, { cost: 0 }, [...allies]) === null);
}

sec("[2b] Lotus counts the bearer's real turns only (pseudo turns tick nothing, no kit offset)");
{
  const { b, t, allies, foes } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 30000), unit(306, 30000)]);
  const a = foes[0];
  await E.applyLotus(b, t, a, "无垢莲华");
  await b.bus.dispatch(EV.ACTION_END, { actor: a, type: "PSEUDO_TURN" }, a.id, a.teamId, (id: number) => b.teamOf(id));
  ok("bearer's pseudo-turn action: unchanged (the engine no longer ticks pseudo turns)", lotusOn(a)?.remaining === 2, String(lotusOn(a)?.remaining));
  await b.bus.dispatch(EV.ACTION_END, { actor: allies[1], type: "PSEUDO_TURN" }, allies[1].id, allies[1].teamId, (id: number) => b.teamOf(id));
  ok("someone else's pseudo turn: unchanged", lotusOn(a)?.remaining === 2);
  await b.bus.dispatch(EV.ACTION_END, { actor: a, type: "NORMAL" }, a.id, a.teamId, (id: number) => b.teamOf(id));
  ok("bearer's real-turn ACTION_END: unchanged (the engine tick counts it)", lotusOn(a)?.remaining === 2);
}

sec("[3] Control block: immune, -1 lotus turn per skill; spent ⇒ L5 free cast");
{
  const { b, t, allies, foes } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 30000), unit(306, 30000)]);
  const a = foes[0];
  await E.applyLotus(b, t, a, "无垢莲华");
  ok("stun blocked", !(await stun(b, foes[1], t)) && !t.statuses.some((s: any) => s.def.id === "freeze"));
  await stun(b, foes[1], t);   // same skill: one turn only
  await fire(b, EV.SKILL_END, foes[1], { skill: foes[1].skills[0], target: t });
  ok("lotus 2 → 1 (two blocks in one skill)", lotusOn(a)?.remaining === 1, String(lotusOn(a)?.remaining));
  await stun(b, foes[1], t);
  allies[1].hp = allies[1].maxHp * 0.5;
  t.hp = t.maxHp * 0.5;
  const hp0 = foes.map((v: any) => v.hp);
  const m = b.trace.length;
  await fire(b, EV.SKILL_END, foes[1], { skill: foes[1].skills[0], target: t });
  ok("lotus spent", !lotusOn(a) && E.lotusBearer(b, t) === null && !t.hasStatus(E.GUARD_ID));
  ok("L5 queued", since(b, m).some((x: any) => x.t === "PASSIVE_PROC" && x.skill === "刹那莲华绽放"));
  const orbs = b.teams[0].orbs.current;
  const allyHp = allies[1].hp, selfHp = t.hp;
  await fire(b, EV.TURN_START, foes[1]);
  const tr = since(b, m);
  ok("free cast at the next turn start", tr.some((x: any) => x.t === "SUBCAST" && x.actor === t.id && x.ref === "363_03"));
  ok("free: no onibi spent", b.teams[0].orbs.current === orbs);
  const dmg = hp0[0] - foes[0].hp;
  const exp = t.prop("atk") * 1.59 * 0.6;
  ok("damage -40% (159% × 0.6 before defence)", dmg > 0 && dmg < exp, Math.round(dmg) + " < " + Math.round(exp));
  ok("heal -40% on himself and the lowest ally (60% ATK)", near(t.hp - selfHp, t.prop("atk") * 0.6) && near(allies[1].hp - allyHp, t.prop("atk") * 0.6),
    Math.round(t.hp - selfHp) + " / " + Math.round(allies[1].hp - allyHp));
  ok("controls are no longer blocked", await stun(b, foes[1], t));
}

sec("[4] Lethal guard: lotus removed, hit blocked, 5% HP");
{
  const { b, t, foes } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 30000, { atk: 1e6 }), unit(306, 30000)]);
  await E.applyLotus(b, t, foes[0], "无垢莲华");
  await hit(b, foes[0], t, 1e9);
  ok("survives at 5% max HP", t.alive && near(t.hp, t.maxHp * 0.05), String(t.hp));
  ok("lotus removed", !lotusOn(foes[0]) && E.lotusBearer(b, t) === null);
  await hit(b, foes[0], t, 1e9);
  ok("second lethal hit kills (no lotus)", !t.alive);
}

sec("[5] His death closes the illusion");
{
  const { b, t, allies, foes } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 30000), unit(306, 30000)]);
  await fire(b, EV.TURN_START, t);
  ok("illusion open at his turn start", E.feastOpen(t) && allies[1].hasStatus(E.FEAST_SPD_ID));
  await hit(b, foes[0], t, 1e9);
  ok("he died", !t.alive);
  ok("illusion closed, SPD malus gone", !E.feastOpen(t) && !allies[1].hasStatus(E.FEAST_SPD_ID));
}

sec("[6] Feast of the King: opening, SPD, enemy-turn pull, L3");
{
  const { b, t, allies, foes } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 30000), unit(306, 30000), unit(328, 30000)]);
  const spd0 = allies[1].prop("spd");
  t.addStatus(bearerTurnControl("freeze"), foes[0].id, 1, 2, [], 1);
  await fire(b, EV.TURN_START, t);
  ok("unable to act ⇒ not opened", !E.feastOpen(t));
  const pos0 = b.timeline.get(t.id)?.pos ?? 0;
  const m0 = b.trace.length;
  await fire(b, EV.TURN_END, t);
  ok("L3: not open at his turn end ⇒ +50% bar", since(b, m0).some((x: any) => x.t === "TIMELINE_SHIFT" && x.id === t.id && x.percent === 0.5), pos0 + " → " + b.timeline.get(t.id)?.pos);
  for (const st of t.statuses.filter((s: any) => s.def.id === "freeze")) t.expireStatus(st);
  await fire(b, EV.TURN_START, t);
  ok("opened at his turn start", E.feastOpen(t) && t.hasStatus(E.FEAST_ID));
  ok("ally SPD -9% (3 enemies)", near(allies[1].prop("spd"), spd0 * 0.91, 0.002), allies[1].prop("spd") + " / " + spd0);
  b.timeline.get(allies[1].id).pos = 0.7; b.timeline.get(t.id).pos = 0.2;
  const m = b.trace.length;
  await fire(b, EV.TURN_START, foes[0]);
  ok("enemy turn start: front-runner ally +30% bar", since(b, m).some((x: any) => x.t === "TIMELINE_SHIFT" && x.id === allies[1].id && x.percent === 0.3));
  const m2 = b.trace.length;
  await fire(b, EV.TURN_END, t);
  ok("L3 silent once open", !since(b, m2).some((x: any) => x.t === "TIMELINE_SHIFT" && x.id === t.id));
  await hit(b, t, foes[2], 1e9);
  await fire(b, EV.ACTION_END, t);
  ok("SPD recounted after an enemy dies (-6%)", near(allies[1].prop("spd"), spd0 * 0.94, 0.002), String(allies[1].prop("spd")));
}

sec("[7] Lotus Blooms: 159% AoE, 100% ATK heal self + lowest other ally");
{
  const { b, t, allies, foes } = await match([unit(363, 20000), unit(220, 20000), unit(306, 20000)], [unit(220, 30000, { atk: 1 }), unit(220, 30000, { atk: 1 })]);
  allies[1].hp = allies[1].maxHp * 0.3; allies[2].hp = allies[2].maxHp * 0.6; t.hp = t.maxHp * 0.5;
  const h1 = allies[1].hp, h2 = allies[2].hp, hs = t.hp, f0 = foes.map((v: any) => v.hp);
  const run = E.KIT.damageHook!(sk(t, "363_03").ir)!;
  await run.run(b, t, [], foes[0]);
  await b.drainEvents();
  ok("every enemy hit", foes.every((v: any, i: number) => v.hp < f0[i]));
  ok("heal 100% ATK on himself", near(t.hp - hs, t.prop("atk")), String(t.hp - hs));
  ok("heal 100% ATK on the lowest-ratio other ally", near(allies[1].hp - h1, t.prop("atk")) && allies[2].hp === h2);
}

sec("[8] KB AI (hand-written)");
{
  const { b, t, foes } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 30000), unit(306, 30000)]);
  b.teams[0].orbs.orb = 3;
  ok("no lotus, 3 onibi ⇒ Immaculate Lotus", E.KIT.ruleSkill!(b, t, costOf(b, t))?.skill === sk(t, "363_02"));
  b.teams[0].orbs.orb = 1;
  ok("no lotus, 1 onibi ⇒ basic", E.KIT.ruleSkill!(b, t, costOf(b, t))?.skill === sk(t, "363_01"));
  await E.applyLotus(b, t, foes[0], "无垢莲华");
  b.teams[0].orbs.orb = 3;
  ok("lotus out, 3 onibi ⇒ Lotus Blooms", E.KIT.ruleSkill!(b, t, costOf(b, t))?.skill === sk(t, "363_03"));
  b.teams[0].orbs.orb = 2;
  ok("lotus out, 2 onibi ⇒ basic (KB: otherwise skill 3)", E.KIT.ruleSkill!(b, t, costOf(b, t))?.skill === sk(t, "363_01"));
}

sec("[9] Full battle");
{
  const { b, t } = await match([unit(363, 30000, { spd: 160, efh: 100 }), unit(220, 30000), unit(306, 30000)],
    [unit(220, 30000, { cri: 60 }), unit(306, 30000, { cri: 60 }), unit(328, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Immaculate Lotus cast", tr.some((x: any) => x.t === "SKILL_CAST" && x.actor === t.id && x.skill === sk(t, "363_02").name));
  ok("Lotus Blooms cast", tr.some((x: any) => x.t === "SKILL_CAST" && x.actor === t.id && x.skill === sk(t, "363_03").name));
  ok("Golden Lotus applied", tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === E.LOTUS_ID));
  ok("a lotus bearer was forced to attack", tr.some((x: any) => x.t === "SKILL_FORCED" && x.by === E.LOTUS_ID));
  ok("illusion opened", tr.some((x: any) => x.t === "FIELD_OPEN" && x.actor === t.id));
  ok("Taishakuten decides through the hand-written rule", tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === t.id).every((x: any) => x.reason === "BETTING_RULE"));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, t, installed } = await match([unit(363, 20000), unit(220, 20000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no damage hook / rule / target", E.KIT.damageHook!(sk(t, "363_03").ir) === null && E.KIT.ruleSkill!(b, t, costOf(b, t)) === null
    && E.KIT.target!(t, { id: "363_02" }, []) === null);
  ok("BASE: no handler", !b.bus.hasHandler("betting:363:cast:" + t.id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26e: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
