// tests/betting-mechanics-25g.ts — pool kit 苍风一目连 327 Azurestorm Ichimokuren (betting-azurestorm.ts), MAX (betting) mode,
// November 2026 rework: Wind Shields are HP-based and stack (amounts add up, <= 60% of his initial max HP per bearer, 3 bearer turns
//   restarted by every grant, not dispellable, +10 SPD each, nothing on loss); Wind Sigil: Annihilate (100% + 12% shield on the lowest
//   ally without one); Wind Sigil: Guard (2 onibi, 25% on the target + 9% on every other ally; released for free at a turn end on an
//   ally below 40%, cooldown 2 of his turns; L4 50% of the shields other allies gain); Windstill: Azure Dragon's Fall (3 onibi, 20% max
//   HP AoE + one 20% hit per Wind Shield, <= 750% initial ATK, -20% per repeat; L3 +9% shields, L4 heal 35%, L5 cooldown -1);
//   the old damage reductions, crit overflow, bar on loss and 72% reset are gone; hand-written AI; full battle; BASE: nothing.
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
const { markDef, grantTimedShield } = await import(R + "compile/betting-shared.ts");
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
/** Real max HP of a unit with `hp` on the Lineup screen (betting HP scale). */
const SCALE = 2.42, HP = 20000, MAX_HP = HP * SCALE;
const windTotal = (b: any, e: any): number => wind(b, e)?.shield.value ?? 0;
const liveWinds = (e: any): any[] => e.shields.filter((s: any) => !s.broken && String(s.id).startsWith("sh_327w"));
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["327_01", "327_02", "327_03"].every(id => bettingKitSkillOf(id)?.module === "betting-azurestorm.ts"));
  ok("coverage notes tell the reworked numbers", /12%/.test(bettingKitSkillOf("327_01")!.note) && /25%/.test(bettingKitSkillOf("327_02")!.note) && /750%/.test(bettingKitSkillOf("327_03")!.note));
  ok("hand-written AI rule declared", bettingAiRuleOf(327) === "betting-azurestorm.ts", String(bettingAiRuleOf(327)));
  const p: any = M7_PATCHES;
  ok("patches: compiled shields of 327_01 / 327_02 removed", p["327_01"]?.patch?.shield?.length === 0 && p["327_02"]?.patch?.shield?.length === 0);
  const { a, installed } = await match([unit(327, HP)], [weak(200, 30000)]);
  ok("installed once for Azurestorm", installed.length === 1 && installed[0].entityId === a.id);
  const d = sk(a, "327_03").ir.damage[0];
  ok("IR: 327_01 100% no shield, 327_02 cost 2 no shield, 327_03 cost 3, 20% max HP",
    sk(a, "327_01").ir.damage[0].ratioMax === 100 && sk(a, "327_01").ir.shield.length === 0 && sk(a, "327_02").cost === 2
    && sk(a, "327_02").ir.shield.length === 0 && sk(a, "327_03").cost === 3 && d.base === "maxHp" && d.ratioMax === 20);
  ok("max HP is the Lineup HP x 2.42", near(a.maxHp, MAX_HP, 0.001), String(a.maxHp));
}

sec("[1] Wind Sigil: Annihilate: 12% max HP Wind Shield on the lowest-HP ally without one (himself included, not first)");
{
  const { b, a, allies, foes } = await match([unit(327, HP, { spd: 300 }), unit(200, HP), unit(203, HP)], [weak(205, 300000)]);
  const [x, y] = allies.filter((m: any) => m !== a);
  setRatio(x, 0.6); setRatio(y, 0.8);
  b.teams[0].orbs.orb = 0;
  const spd0 = a.prop("spd"), hp0 = foes[0].hp, m = b.trace.length;
  await b.runTurn(a, "NORMAL");
  const tr = since(b, m);
  ok("AI: short of onibi ⇒ Annihilate", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === a.id && t.chosen === sk(a, "327_01").name));
  ok("enemy damaged at 100% ATK", foes[0].hp < hp0 && tr.some((t: any) => t.t === "DAMAGE" && t.src === a.id && near(t.breakdown.atkPortion, a.prop("atk"))));
  ok("x (60%) gets 12% of his max HP, y nothing", near(windTotal(b, x), 0.12 * MAX_HP) && !wind(b, y), String(windTotal(b, x)));
  ok("L4: he gains 50% of it", near(windTotal(b, a), 0.06 * MAX_HP), String(windTotal(b, a)));
  ok("not dispellable, mark shown", wind(b, x)?.shield.dispellable === false && x.statuses.some((s: any) => s.def.id === E.WIND_ID));
  ok("+10 SPD per Wind Shield (2)", a.prop("spd") === spd0 + 20, a.prop("spd") + " vs " + spd0);
  b.teams[0].orbs.orb = 0;
  await b.runTurn(a, "NORMAL");
  ok("second cast: y, the only ally without one", near(windTotal(b, y), 0.12 * MAX_HP) && near(windTotal(b, x), 0.12 * MAX_HP));
  ok("SPD +30 with three shields", a.prop("spd") === spd0 + 30);
  const own = wind(b, a)!.shield.value;
  b.teams[0].orbs.orb = 0;
  await b.runTurn(a, "NORMAL");
  ok("everyone shielded: nobody gains", near(windTotal(b, y), 0.12 * MAX_HP) && (!wind(b, a) || windTotal(b, a) <= own));

  const s = await match([unit(327, HP, { spd: 300 }), unit(200, HP)], [weak(205, 300000)]);
  const sx = s.allies.find((e: any) => e !== s.a);
  setRatio(s.a, 0.5);
  s.b.teams[0].orbs.orb = 0;
  await s.b.runTurn(s.a, "NORMAL");
  ok("he is the lowest himself ⇒ himself", near(windTotal(s.b, s.a), 0.12 * MAX_HP) && !wind(s.b, sx));
}

sec("[2] Wind Sigil: Guard (AI cast): 25% on the target, 9% on every other ally, L4 self shield");
{
  const { b, a, allies } = await match([unit(327, HP, { spd: 300 }), unit(200, HP), unit(203, HP), unit(205, HP)], [weak(215, 300000)]);
  const [x, y, z] = allies.filter((m: any) => m !== a);
  setRatio(x, 0.9); setRatio(y, 0.5); setRatio(z, 0.7);
  const tgt = E.KIT.target!(a, sk(a, "327_02").ir, allies);
  ok("KB target rule: the lowest ally without a Wind Shield (y)", tgt?.target === y, String(tgt?.rule));
  b.teams[0].orbs.orb = 8;
  const m = b.trace.length;
  await b.runTurn(a, "NORMAL");
  const tr = since(b, m);
  ok("AI chose Guard (hand-written rule)", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === a.id && t.reason === "BETTING_RULE" && t.chosen === sk(a, "327_02").name));
  ok("2 onibi paid", b.teams[0].orbs.current === 6, String(b.teams[0].orbs.current));
  ok("target y 25% max HP", near(windTotal(b, y), 0.25 * MAX_HP), String(windTotal(b, y)));
  ok("x and z 9% each", near(windTotal(b, x), 0.09 * MAX_HP) && near(windTotal(b, z), 0.09 * MAX_HP));
  ok("he: 9% + 50% of the 43% the others gained", near(windTotal(b, a), (0.09 + 0.5 * 0.43) * MAX_HP), String(windTotal(b, a)));
  ok("one live Wind Shield per bearer", allies.every((e: any) => liveWinds(e).length === 1));
}

sec("[3] Wind Shield rules: amounts add up, cap, duration restarted, nothing on loss");
{
  const { b, a, allies, foes } = await match([unit(327, HP), unit(200, HP)], [weak(205, 300000)]);
  const x = allies.find((m: any) => m !== a);
  const spd0 = a.prop("spd"), cap = 0.6 * MAX_HP;
  E.grantWind(b, a, x, 1000, "t", "t");
  await turnEnd(b, x); await turnEnd(b, x);
  ok("2 bearer turns: 1 left", wind(b, x)!.turns === 1);
  E.grantWind(b, a, x, 500, "t", "t");
  await b.drainEvents();
  ok("a second grant adds up (1500) and restarts the 3 turns", near(windTotal(b, x), 1500) && wind(b, x)!.turns === 3 && liveWinds(x).length === 1);
  ok("still one Wind Shield for the SPD", a.prop("spd") === spd0 + 20, "x + his L4 one: " + a.prop("spd"));
  ok("L4 counts each grant alone: 500 + 250", near(windTotal(b, a), 750), String(windTotal(b, a)));
  E.grantWind(b, a, x, MAX_HP, "t", "t");
  await b.drainEvents();
  ok("capped at 60% of his max HP", near(windTotal(b, x), cap), String(windTotal(b, x)));
  ok("L4 reads what was really gained", near(windTotal(b, a), 750 + 0.5 * (cap - 1500)), String(windTotal(b, a)));
  const own = windTotal(b, a);
  await turnEnd(b, x);
  E.grantWind(b, a, x, 1000, "t", "t");
  await b.drainEvents();
  ok("at the cap: only the duration restarts", near(windTotal(b, x), cap) && wind(b, x)!.turns === 3 && near(windTotal(b, a), own));
  await hit(b, foes[0], x, 7000);
  const left = windTotal(b, x);
  E.grantWind(b, a, x, 1000, "t", "t");
  ok("a used shield is refilled by the new amount", left < cap && near(windTotal(b, x), left + 1000));
  const sh = wind(b, x)!.shield, spd = a.prop("spd"), m = b.trace.length;
  await turnEnd(b, x); await turnEnd(b, x); await turnEnd(b, x);
  ok("3rd bearer turn end: expired, mark removed", !wind(b, x) && sh.broken && !x.statuses.some((s: any) => s.def.id === E.WIND_ID));
  ok("expired ⇒ -10 SPD, no action bar", a.prop("spd") === spd - 10 && !since(b, m).some((t: any) => t.t === "TIMELINE_SHIFT"));
  E.grantWind(b, a, x, 500, "t", "t");
  await b.drainEvents();
  const m2 = b.trace.length;
  await hit(b, foes[0], x, 50000);
  ok("broken by damage ⇒ gone, no action bar", !wind(b, x) && !since(b, m2).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === a.id));
}

sec("[4] Passive: at a turn end he releases Guard on an ally below 40%; cooldown 2 of his turns; sealed / controlled ⇒ nothing");
{
  const { b, a, allies, foes } = await match([unit(327, HP), unit(200, HP), unit(203, HP)], [weak(205, 300000)]);
  const [x, y] = allies.filter((m: any) => m !== a);
  setRatio(x, 0.41);
  await turnEnd(b, foes[0]);
  ok("41%: nothing", !wind(b, x) && E.guardCooldown(a) === 0);
  setRatio(x, 0.3); setRatio(y, 0.35);
  b.teams[0].orbs.orb = 4;
  await actionEnd(b, foes[0]);
  ok("an action end alone is not a turn end", !wind(b, x));
  await turnEnd(b, foes[0]);
  ok("enemy turn end: the lowest ally (x) 25%, y 9%", near(windTotal(b, x), 0.25 * MAX_HP) && near(windTotal(b, y), 0.09 * MAX_HP));
  ok("he: 9% + 50% of 34%", near(windTotal(b, a), 0.26 * MAX_HP), String(windTotal(b, a)));
  ok("no onibi paid, cooldown 2", b.teams[0].orbs.current === 4 && E.guardCooldown(a) === 2);
  await turnEnd(b, foes[0]);
  ok("cooldown: no second release", near(windTotal(b, x), 0.25 * MAX_HP));
  await turnEnd(b, a);
  ok("after 1 of his turns: still cooling down", E.guardCooldown(a) === 1 && near(windTotal(b, x), 0.25 * MAX_HP));
  await turnEnd(b, a);
  ok("end of his 2nd turn: released again, adds up", near(windTotal(b, x), 0.5 * MAX_HP) && E.guardCooldown(a) === 2, String(windTotal(b, x)));

  const o = await match([unit(327, HP), unit(200, HP)], [weak(205, 300000)]);
  const ox = o.allies.find((m: any) => m !== o.a);
  setRatio(ox, 0.3);
  await turnEnd(o.b, ox);
  ok("released at the bearer's own turn end: 3 full turns left", wind(o.b, ox)?.turns === 3 && !wind(o.b, ox)!.skipOwn, String(wind(o.b, ox)?.turns));
  const h = await match([unit(327, HP), unit(200, HP)], [weak(205, 300000)]);
  setRatio(h.a, 0.3);
  await turnEnd(h.b, h.foes[0]);
  ok("he is the low ally himself: 25% on himself", near(windTotal(h.b, h.a), (0.25 + 0.045) * MAX_HP), String(windTotal(h.b, h.a)));

  for (const [why, st] of [["sealed", sealDef()], ["stunned (not 可行动)", StatusBook.get("stun")]] as const) {
    const s = await match([unit(327, HP), unit(200, HP)], [weak(205, 300000)]);
    const sx = s.allies.find((m: any) => m !== s.a);
    setRatio(sx, 0.3);
    s.a.addStatus(st, s.foes[0].id, 1, 99, [], 1);
    await turnEnd(s.b, s.foes[0]);
    ok(why + " ⇒ no release", !wind(s.b, sx));
  }
  const t = await match([unit(327, HP), unit(327, HP), unit(200, HP)], [weak(205, 300000)]);
  const tx = t.allies.find((m: any) => !E.isAzurestorm(m));
  setRatio(tx, 0.3);
  await turnEnd(t.b, t.foes[0]);
  ok("two on one side: one release (unique effect), no L4 ping-pong", near(windTotal(t.b, tx), 0.25 * MAX_HP) && t.b.trace.length < 2000, String(windTotal(t.b, tx)));
}

sec("[5] L4 on any shield; the old damage reductions and crit overflow are gone");
{
  const { b, a, allies, foes } = await match([unit(327, HP, { cri: 130 }), unit(200, HP), unit(203, HP)], [weak(205, 300000)]);
  const [x, y] = allies.filter((m: any) => m !== a);
  grantTimedShield(b, x, x, 4000, 3, { tag: "t", skill: "t", reason: "t" });
  await b.drainEvents();
  ok("another kit's shield (4000) ⇒ he gains a 2000 Wind Shield", near(windTotal(b, a), 2000));
  grantTimedShield(b, a, a, 4000, 3, { tag: "t", skill: "t", reason: "t" });
  await b.drainEvents();
  ok("his own shields do not count", near(windTotal(b, a), 2000));
  E.grantWind(b, a, y, 3000, "t", "t");
  await b.drainEvents();
  const m = b.trace.length;
  await hit(b, foes[0], a, 1000); await hit(b, foes[0], y, 1000);
  ok("no damage reduction on him or the bearers", !since(b, m).some((t: any) => t.t === "DAMAGE_REDUCED"));
  ok("no crit DMG from crit overflow", near(a.prop("crid"), 1.5), String(a.prop("crid")));
}

sec("[6] Windstill: Azure Dragon's Fall (AI): 20% max HP AoE + one hit per Wind Shield (−20%/repeat), L3 shields, L4 heal, L5 cooldown");
{
  const { b, a, allies, foes } = await match([unit(327, HP, { spd: 300 }), unit(200, HP), unit(203, HP)], [weak(205, 3000000)]);
  const [x, y] = allies.filter((m: any) => m !== a);
  setRatio(x, 0.3);
  await turnEnd(b, foes[0]);
  ok("setup: Guard released, cooldown 2", E.guardCooldown(a) === 2);
  const wx = wind(b, x)!;
  wx.shield.value = 100; wx.turns = 1;
  setRatio(x, 0.5);
  const hpx = x.hp, y0 = windTotal(b, y);
  b.teams[0].orbs.orb = 8;
  const m = b.trace.length;
  await b.runTurn(a, "NORMAL");
  const tr = since(b, m);
  ok("AI: every ally has a Wind Shield ⇒ Dragon's Fall", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === a.id && t.reason === "BETTING_RULE" && t.chosen === sk(a, "327_03").name));
  ok("3 onibi paid", b.teams[0].orbs.current === 5, String(b.teams[0].orbs.current));
  const dmg = tr.filter((t: any) => t.t === "DAMAGE" && t.src === a.id && t.dst === foes[0].id).map((t: any) => Number(t.breakdown.base));
  ok("1 AoE + 3 per-shield hits on the single enemy", dmg.length === 4, String(dmg.length));
  ok("bases 20% max HP, then 100 / 80 / 60 %", [1, 1, 0.8, 0.6].every((k, i) => near(dmg[i], 0.2 * MAX_HP * k)), dmg.map((v: number) => v.toFixed(0)).join(","));
  ok("L3: x 100 + 9%, y + 9%, durations restarted", near(windTotal(b, x), 100 + 0.09 * MAX_HP) && near(windTotal(b, y), y0 + 0.09 * MAX_HP) && wind(b, x)!.turns === 3);
  ok("L4 after L3: x healed 35% of 100 + 9%", near(x.hp - hpx, 0.35 * (100 + 0.09 * MAX_HP)), String(x.hp - hpx));
  const at = (f: (t: any) => boolean) => tr.findIndex(f);
  ok("order: damage, shields, heal", at((t: any) => t.t === "DAMAGE") < at((t: any) => t.t === "SHIELD_APPLY") && at((t: any) => t.t === "SHIELD_APPLY") < at((t: any) => t.t === "HEAL" && t.dst === x.id));
  ok("L5 -1, then his turn end -1: ready again", E.guardCooldown(a) === 0, String(E.guardCooldown(a)));
}
{
  const { b, a, allies, foes } = await match([unit(327, 100000, { spd: 300 }), unit(200, HP)], [weak(205, 3000000)]);
  const x = allies.find((m: any) => m !== a);
  E.grantWind(b, a, a, 2000, "t", "t");
  const m = b.trace.length;
  await E.KIT.damageHook!(sk(a, "327_03").ir)!.run(b, a, []);
  await E.KIT.afterCast!(b, a, sk(a, "327_03").ir);
  const dmg = since(b, m).filter((t: any) => t.t === "DAMAGE" && t.src === a.id && t.dst === foes[0].id).map((t: any) => Number(t.breakdown.base));
  ok("242000 max HP: every hit capped at 750% initial ATK", dmg.length === 2 && dmg.every((v: number) => near(v, 7.5 * 3000)), dmg.join(","));
  ok("L3 gives nothing to an ally without a Wind Shield", !wind(b, x));
}

sec("[7] AI rule");
{
  const { b, a, allies } = await match([unit(327, HP), unit(200, HP)], [weak(205, 300000)]);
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

sec("[8] Full battles");
for (const seed of [3, 4, 5]) {
  const { b, a } = await match([unit(327, 30000, { spd: 150 }), unit(200, 30000), unit(203, 30000)],
    [unit(327, 30000, { spd: 140 }), unit(205, 30000, { cri: 60 }), unit(215, 30000, { cri: 60 })], seed, false);
  let over = 0;
  const cap = 0.6 * 30000 * SCALE * 1.001;
  const push = b.trace.push.bind(b.trace);
  b.trace.push = (...r: any[]) => { for (const e of b.allEntities()) if (windTotal(b, e) > cap) over++; return push(...r); };
  await b.run();
  const tr = b.trace as any[], cast = (id: string) => tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === a.id && t.skill === sk(a, id).name).length;
  ok("battle " + seed + " finishes", b.winner !== undefined && b.winner !== null, "winner " + b.winner + ", casts 1/2/3: " + ["327_01", "327_02", "327_03"].map(cast).join("/"));
  ok("Guard and Dragon's Fall cast, never above the cap", cast("327_02") > 0 && cast("327_03") > 0 && over === 0, "over " + over);
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, a, installed } = await match([unit(327, HP)], [weak(200, HP)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, a, { id: "327_01" })) === false);
  ok("BASE: no rule / damage hook", E.KIT.ruleSkill!(b, a, costOf(b, a)) === null && E.KIT.damageHook!({ id: "327_03" }) === null);
  ok("BASE: compiled shields kept", sk(a, "327_01").ir.shield.length === 1 && sk(a, "327_02").ir.shield.length === 1);
  ok("BASE: no Wind Shield handler", !b.bus.hasHandler("betting:327:wind-turn"));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
