// tests/betting-mechanics-25g.ts — pool kit 苍风一目连 327 Azurestorm Ichimokuren (betting-azurestorm.ts), MAX (betting) mode:
//   Wind Shield rules (not dispellable, 600% initial-ATK cap, 3 bearer turns, +15 SPD per shield, lost ⇒ +12% bar,
//   one per unit), Wind Sigil: Annihilate (100% + 60% shield self / ally), Wind Sigil: Guard (2 onibi, 217% on target
//   + lowest ally; passive action-end shield <40% with cooldown 2, damage reduction 5%/shielded ally, L4 50% self
//   shield, L5 crit overflow), Windstill: Azure Dragon's Fall (3 onibi, L4 heal, 174% AoE + one hit per Wind Shield
//   −20%/repeat, L5 reset), hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-25g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, StatusCategory, EV } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-azurestorm.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t25g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const a = b.teams[0].members.find((e: any) => E.isAzurestorm(e));
  return { b, a, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const wind = (b: any, e: any) => E.windOf(b, e);
const hit = async (b: any, src: any, dst: any, base: number, type = DamageType.NORMAL) => {
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type });
  await b.drainEvents();
  return r;
};
const turnEnd = async (b: any, e: any) => {
  await b.bus.dispatch(EV.TURN_END, { actor: e, type: "NORMAL" }, e.id, e.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const actionEnd = async (b: any, e: any) => {
  await b.bus.dispatch(EV.ACTION_END, { actor: e, type: "NORMAL" }, e.id, e.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const setRatio = (e: any, r: number) => { e.hp = e.maxHp * r; };
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const sealDef = () => markDef({ id: "t25g:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["327_01", "327_02", "327_03"].every(id => bettingKitSkillOf(id)?.module === "betting-azurestorm.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(327) === "betting-azurestorm.ts", String(bettingAiRuleOf(327)));
  const p: any = M7_PATCHES;
  ok("patches: compiled shields of 327_01 / 327_02 removed", p["327_01"]?.patch?.shield?.length === 0 && p["327_02"]?.patch?.shield?.length === 0);
  const { a, installed } = await match([unit(327, 20000)], [weak(220, 30000)]);
  ok("installed once for Azurestorm", installed.length === 1 && installed[0].entityId === a.id);
  ok("IR: 327_01 100% no shield, 327_02 cost 2 no shield, 327_03 cost 3 174%",
    sk(a, "327_01").ir.damage[0].ratioMax === 100 && sk(a, "327_01").ir.shield.length === 0 && sk(a, "327_02").cost === 2
    && sk(a, "327_02").ir.shield.length === 0 && sk(a, "327_03").cost === 3 && sk(a, "327_03").ir.damage[0].ratioMax === 174);
}

sec("[1] Wind Sigil: Annihilate: 60% Wind Shield on himself, then on the lowest-HP ally without one");
{
  const { b, a, allies, foes } = await match([unit(327, 20000, { spd: 300 }), unit(220, 20000), unit(306, 20000)], [weak(220, 300000)]);
  const [x, y] = allies.filter((m: any) => m !== a);
  setRatio(x, 0.6); setRatio(y, 0.8);
  b.teams[0].orbs.orb = 0;
  const spd0 = a.prop("spd");
  const hp0 = foes[0].hp;
  const m = b.trace.length;
  await b.runTurn(a, "NORMAL");
  const tr = since(b, m);
  ok("AI: short of onibi ⇒ Annihilate", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === a.id && t.chosen === sk(a, "327_01").name));
  ok("enemy damaged", foes[0].hp < hp0);
  const w = wind(b, a);
  ok("self Wind Shield 60% ATK", !!w && near(w.shield.value, 0.6 * a.prop("atk") / 1, 0.02), String(w?.shield.value));
  ok("not dispellable, mark shown", w?.shield.dispellable === false && a.statuses.some((s: any) => s.def.id === E.WIND_ID));
  ok("+15 SPD per Wind Shield", a.prop("spd") === spd0 + 15, a.prop("spd") + " vs " + spd0);
  b.teams[0].orbs.orb = 0;
  await b.runTurn(a, "NORMAL");
  ok("second cast: the lowest-HP ally without one (x 60%) gets it", !!wind(b, x) && !wind(b, y) && wind(b, x)!.src.id === a.id);
  ok("SPD +30 with two shields", a.prop("spd") === spd0 + 30);
}

sec("[2] Wind Sigil: Guard (AI cast): 217% on the target (no shield, lowest HP) + the other lowest ally; L4 self shield");
{
  const { b, a, allies } = await match([unit(327, 20000, { spd: 300 }), unit(220, 20000), unit(306, 20000), unit(328, 20000)], [weak(220, 300000)]);
  const [x, y, z] = allies.filter((m: any) => m !== a);
  setRatio(x, 0.9); setRatio(y, 0.5); setRatio(z, 0.7);
  b.teams[0].orbs.orb = 8;
  const m = b.trace.length;
  await b.runTurn(a, "NORMAL");
  const tr = since(b, m);
  ok("AI chose Guard (hand-written rule)", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === a.id && t.reason === "BETTING_RULE" && t.chosen === sk(a, "327_02").name));
  ok("2 onibi paid", b.teams[0].orbs.current === 6, String(b.teams[0].orbs.current));
  const atk = a.prop("atk");
  ok("target y (lowest, no shield) 217%", !!wind(b, y) && near(wind(b, y)!.initial, 2.17 * atk));
  ok("other lowest ally z 217%, x none", !!wind(b, z) && near(wind(b, z)!.initial, 2.17 * atk) && !wind(b, x));
  ok("L4: Azurestorm gets 50% of an ally's shield", !!wind(b, a) && near(wind(b, a)!.initial, 0.5 * 2.17 * atk), String(wind(b, a)?.initial));
  const tgt = E.KIT.target!(a, sk(a, "327_02").ir, allies);
  ok("KB target rule: an ally without a Wind Shield (x)", tgt?.target === x, String(tgt?.rule));
}

sec("[3] Wind Shield rules: cap, one per unit, duration, lost ⇒ +12% bar");
{
  const { b, a, allies, foes } = await match([unit(327, 20000), unit(220, 20000)], [weak(220, 300000)]);
  const x = allies.find((m: any) => m !== a);
  const atk0 = a.prop("atk");
  E.grantWind(b, a, x, atk0 * 100, "t", "t");
  ok("capped at 600% initial ATK", near(wind(b, x)!.shield.value, 6 * atk0));
  const big = wind(b, x)!.shield;
  E.grantWind(b, a, x, atk0, "t", "t");
  ok("smaller re-grant keeps the larger shield", wind(b, x)!.shield === big && x.shields.filter((s: any) => !s.broken).length === 1);
  await turnEnd(b, x); await turnEnd(b, x);
  ok("2 bearer turns: still there", !!wind(b, x) && wind(b, x)!.turns === 1);
  const spd = a.prop("spd");
  const m = b.trace.length;
  await turnEnd(b, x);
  ok("3rd bearer turn end: expired, mark removed", !wind(b, x) && big.broken && !x.statuses.some((s: any) => s.def.id === E.WIND_ID));
  ok("lost ⇒ Azurestorm +12% bar, -15 SPD", since(b, m).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === a.id && t.percent === 0.12) && a.prop("spd") === spd - 15);
  E.grantWind(b, a, x, 500, "t", "t");
  const m2 = b.trace.length;
  await hit(b, foes[0], x, 50000);
  ok("broken by damage ⇒ lost (+12% bar)", !wind(b, x) && since(b, m2).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === a.id && t.percent === 0.12));
}

sec("[4] Passive: action-end Wind Shield on an ally <40%, cooldown 2 of his turns; sealed / controlled ⇒ nothing");
{
  const { b, a, allies, foes } = await match([unit(327, 20000), unit(220, 20000), unit(306, 20000)], [weak(220, 300000)]);
  const [x, y] = allies.filter((m: any) => m !== a);
  setRatio(x, 0.3); setRatio(y, 0.35);
  await actionEnd(b, foes[0]);
  ok("enemy action end: lowest ally <40% (x) gets 217%", !!wind(b, x) && near(wind(b, x)!.initial, 2.17 * a.prop("atk")) && !wind(b, y));
  await actionEnd(b, foes[0]);
  ok("cooldown: y gets nothing on the next action", !wind(b, y));
  await turnEnd(b, a);
  await actionEnd(b, foes[0]);
  ok("after 1 of his turns: still cooling down", !wind(b, y));
  await turnEnd(b, a);
  await actionEnd(b, foes[0]);
  ok("after 2 of his turns: y gets one", !!wind(b, y));

  const s = await match([unit(327, 20000), unit(220, 20000)], [weak(220, 300000)]);
  const sx = s.allies.find((m: any) => m !== s.a);
  setRatio(sx, 0.3);
  s.a.addStatus(sealDef(), s.foes[0].id, 1, 99, [], 1);
  await actionEnd(s.b, s.foes[0]);
  ok("sealed ⇒ no action-end shield", !wind(s.b, sx));
  const c = await match([unit(327, 20000), unit(220, 20000)], [weak(220, 300000)]);
  const cx = c.allies.find((m: any) => m !== c.a);
  setRatio(cx, 0.3);
  c.a.addStatus(StatusBook.get("stun"), c.foes[0].id, 1, 5, [], 1);
  await actionEnd(c.b, c.foes[0]);
  ok("stunned (not 可行动) ⇒ no action-end shield", !wind(c.b, cx));
}

sec("[5] Passive damage reduction: 5% per allied unit with any shield (max 30%)");
{
  const { b, a, allies, foes } = await match([unit(327, 200000), unit(220, 20000), unit(306, 20000), unit(328, 20000)], [weak(220, 300000)]);
  const [x, y] = allies.filter((m: any) => m !== a);
  x.addShield({ value: 100000, sourceId: x.id, tag: "t" });
  y.addShield({ value: 100000, sourceId: y.id, tag: "t" });
  await b.drainEvents();
  const n = allies.filter((m: any) => m.shields.some((s: any) => !s.broken && s.value > 0)).length;
  const m = b.trace.length;
  await hit(b, foes[0], a, 1000);
  const dr = since(b, m).find((t: any) => t.t === "DAMAGE_REDUCED" && t.by === "风符·守");
  ok("x, y (plain shields) + L4 self Wind Shield ⇒ 3 shielded ⇒ 15%", n === 3 && !!dr && near(dr.ratio, 0.15), String(dr?.ratio) + " n=" + n);
  ok("L4 fired on a non-Wind shield (50% of 100000, capped 600% ATK)", near(wind(b, a)!.initial, Math.min(50000, 6 * a.prop("atk"))));
}

sec("[6] L5: initial crit overflow 10% ⇒ Wind Shield bearers -20% damage taken, +20% crit DMG");
{
  const { b, a, allies, foes } = await match([unit(327, 20000, { cri: 110 }), unit(220, 2000000)], [weak(220, 300000)]);
  const x = allies.find((m: any) => m !== a);
  ok("crit DMG +0.2", a.statuses.some((s: any) => s.def.id === "327_l5_crid") && near(a.prop("crid"), 1.7), String(a.prop("crid")));
  E.grantWind(b, a, x, 1000, "t", "t");
  const m = b.trace.length;
  await hit(b, foes[0], x, 1000);
  const dr = since(b, m).find((t: any) => t.t === "DAMAGE_REDUCED" && t.by === "风盾 L5");
  ok("bearer takes 20% less", !!dr && near(dr.ratio, 0.2), String(dr?.ratio));
  const n = await match([unit(327, 20000), unit(220, 2000000)], [weak(220, 300000)]);
  ok("no overflow ⇒ no crit DMG status", !n.a.statuses.some((s: any) => s.def.id === "327_l5_crid"));
}

sec("[7] Windstill: Azure Dragon's Fall (AI): L4 heal, 174% AoE + one hit per Wind Shield (−20%/repeat), L5 reset");
{
  const { b, a, allies, foes } = await match([unit(327, 200000, { spd: 300 }), unit(220, 200000), unit(306, 200000)], [weak(220, 3000000)]);
  const [x, y] = allies.filter((m: any) => m !== a);
  for (const m of allies) E.grantWind(b, a, m, 2000, "t", "t");
  await b.drainEvents();
  const wx = wind(b, x)!;
  wx.shield.value = 100; wx.turns = 1;
  setRatio(x, 0.5);
  const hpx = x.hp;
  b.teams[0].orbs.orb = 8;
  const m = b.trace.length;
  await b.runTurn(a, "NORMAL");
  const tr = since(b, m);
  ok("AI: every ally has a Wind Shield ⇒ Dragon's Fall", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === a.id && t.reason === "BETTING_RULE" && t.chosen === sk(a, "327_03").name));
  ok("3 onibi paid", b.teams[0].orbs.current === 5, String(b.teams[0].orbs.current));
  ok("L4: x healed 35% of its remaining 100", near(x.hp - hpx, 35, 0.05), String(x.hp - hpx));
  const dmg = tr.filter((t: any) => t.t === "DAMAGE" && t.src === a.id && t.dst === foes[0].id);
  ok("1 AoE + 3 per-shield hits on the single enemy", dmg.length === 4, String(dmg.length));
  const f = dmg.map((t: any) => Number(t.final));
  ok("repeats: 100 / 80 / 60 % of the first hit", near(f[1], f[0]) && near(f[2], f[0] * 0.8) && near(f[3], f[0] * 0.6), f.map(v => v.toFixed(0)).join(","));
  ok("L5: x's shield raised to 72% of 2000 and its duration restarted", near(wind(b, x)!.shield.value, 1440) && wind(b, x)!.turns === 3);
  ok("L5: own shield duration restarted (his own turn end skipped)", wind(b, a)!.turns === 3, String(wind(b, a)?.turns));
  void y;
}

sec("[8] AI rule");
{
  const { b, a, allies } = await match([unit(327, 20000), unit(220, 20000)], [weak(220, 300000)]);
  const x = allies.find((m: any) => m !== a);
  b.teams[0].orbs.orb = 2;
  ok("not all shielded, 2 onibi ⇒ Guard", E.KIT.ruleSkill!(b, a, costOf(b, a))?.skill === sk(a, "327_02"));
  E.grantWind(b, a, a, 100, "t", "t"); E.grantWind(b, a, x, 100, "t", "t");
  ok("all shielded, 2 onibi ⇒ basic (save for Dragon's Fall)", E.KIT.ruleSkill!(b, a, costOf(b, a))?.skill === sk(a, "327_01"));
  b.teams[0].orbs.orb = 3;
  ok("all shielded, 3 onibi ⇒ Dragon's Fall", E.KIT.ruleSkill!(b, a, costOf(b, a))?.skill === sk(a, "327_03"));
  b.teams[0].orbs.orb = 1;
  for (const s of x.shields) s.broken = true;
  ok("not all shielded, 1 onibi ⇒ basic", E.KIT.ruleSkill!(b, a, costOf(b, a))?.skill === sk(a, "327_01"));
}

sec("[9] Full battle");
{
  const { b, a } = await match([unit(327, 30000, { spd: 150, cri: 105 }), unit(220, 30000), unit(306, 30000)],
    [unit(220, 30000, { cri: 60 }), unit(306, 30000, { cri: 60 }), unit(328, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Guard cast", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === a.id && t.skill === sk(a, "327_02").name));
  ok("Dragon's Fall cast", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === a.id && t.skill === sk(a, "327_03").name));
  ok("Wind Shields applied", tr.filter((t: any) => t.t === "SHIELD_APPLY" && t.src === a.id).length >= 3);
  ok("Azurestorm decides through the hand-written rule", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === a.id && t.reason === "BETTING_RULE"));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, a, installed } = await match([unit(327, 20000)], [weak(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, a, { id: "327_01" })) === false);
  ok("BASE: no rule / damage hook", E.KIT.ruleSkill!(b, a, costOf(b, a)) === null && E.KIT.damageHook!({ id: "327_03" }) === null);
  ok("BASE: compiled shields kept", sk(a, "327_01").ir.shield.length === 1 && sk(a, "327_02").ir.shield.length === 1);
  ok("BASE: no Wind Shield handler", !b.bus.hasHandler("betting:327:wind-turn"));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
