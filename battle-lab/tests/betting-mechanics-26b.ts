// tests/betting-mechanics-26b.ts — pool kit 禅心云外镜 393 Zen Ungaikyo (betting-zenungaikyo.ts), MAX (betting) mode:
//   Boundless Water L5 (own debuffs -1 turn), Clear Mind (battle-start +25% RES, -1 onibi per 30% HP lost, HP shared
//   at her turn start, cast: debuffs -1 turn + 30% initial RES 2 turns + 30% / 100% bar), All Dharmas Are Void (HP
//   -50%, 50% max-HP undispellable shield +60% RES, cooldown 2 with +25% SPD, Flip after 2 of her turns with the 20%
//   floor, 75% of the shield left healed, protection gone => +10 SPD), hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26b.ts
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
const E = await import(R + "compile/betting-zenungaikyo.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const z = b.teams[0].members.find((e: any) => E.isZen(e));
  return { b, z, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const hit = async (b: any, src: any, dst: any, base: number) => {
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  return r;
};
const fire = async (b: any, code: string, e: any) => {
  await b.bus.dispatch(code, { actor: e, type: "NORMAL" }, e.id, e.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const setRatio = (e: any, r: number) => { e.hp = e.maxHp * r; };
const ratio = (e: any) => e.hp / e.maxHp;
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const sealDef = () => markDef({ id: "t26b:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
const curseDef = () => markDef({ id: "t26b:curse", name: "测试减益", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: "test debuff" } as any, StatusBook);
const boonDef = () => markDef({ id: "t26b:boon", name: "测试增益", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", desc: "test buff" } as any, StatusBook);
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const mirrorShield = (e: any) => e.shields.find((s: any) => !s.broken && s.sourceId !== undefined && e.notes.some((n: string) => n === "393:mirrorShield=" + s.id));

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["393_01", "393_02", "393_03"].every(id => bettingKitSkillOf(id)?.module === "betting-zenungaikyo.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(393) === "betting-zenungaikyo.ts", String(bettingAiRuleOf(393)));
  const p: any = M7_PATCHES;
  ok("patch: 393_03 status slots condition-only, purge removed", JSON.stringify(p["393_03"]?.patch?.statusRefConditionOnly) === "[0,1]" && p["393_03"]?.patch?.purge?.length === 0);
  const { z, installed } = await match([unit(393, 20000), unit(220, 20000)], [weak(220, 30000)]);
  ok("installed once for Zen Ungaikyo", installed.length === 1 && installed[0].entityId === z.id);
  ok("IR: 393_01 125%, 393_02 / 393_03 cost 3, 393_03 no purge",
    sk(z, "393_01").ir.damage[0].ratioMax === 125 && sk(z, "393_02").cost === 3 && sk(z, "393_03").cost === 3 && sk(z, "393_03").ir.purge.length === 0);
}

sec("[1] Clear Mind passive: +25% Effect RES at battle start, cost -1 per 30% HP lost");
{
  const { b, z, allies } = await match([unit(393, 20000, { efr: 50 }), unit(220, 20000), unit(306, 20000)], [weak(220, 30000)]);
  ok("every non-summon ally carries the +25% RES status", allies.every((m: any) => m.hasStatus(E.START_EFR_ID)));
  const x = allies.find((m: any) => m !== z);
  ok("ally RES 0 → 0.25", near(x.prop("efr"), 0.25), String(x.prop("efr")));
  ok("initial RES recorded before the buff (50%)", near(E.initialEfr(z), 0.5), String(E.initialEfr(z)));
  const c = costOf(b, z);
  ok("full HP: 3 onibi", c(sk(z, "393_02")) === 3 && c(sk(z, "393_03")) === 3);
  setRatio(z, 0.65);
  ok("35% lost: 2", c(sk(z, "393_02")) === 2 && c(sk(z, "393_03")) === 2);
  setRatio(z, 0.4);
  ok("60% lost: 1", c(sk(z, "393_03")) === 1);
  setRatio(z, 0.05);
  ok("95% lost: 0", c(sk(z, "393_02")) === 0);
  ok("basic untouched", c(sk(z, "393_01")) === 0);
  z.addStatus(sealDef(), 999, 1, 3, [], 1);
  ok("passive sealed: full cost", c(sk(z, "393_02")) === 3);
}

sec("[2] Clear Mind passive: HP shared at her turn start");
{
  const { b, z, allies } = await match([unit(393, 20000), unit(220, 30000), unit(306, 40000)], [weak(220, 30000)]);
  const [x, y] = allies.filter((m: any) => m !== z);
  setRatio(z, 0.2); setRatio(x, 0.6); setRatio(y, 1);
  const want = (z.hp + x.hp + y.hp) / (z.maxHp + x.maxHp + y.maxHp);
  await fire(b, EV.TURN_START, z);
  ok("all three at the same ratio = total HP / total max HP", [z, x, y].every((m: any) => near(ratio(m), want, 0.001)), [z, x, y].map((m: any) => ratio(m).toFixed(3)).join(","));
  setRatio(z, 0.2);
  await fire(b, EV.TURN_START, x);
  ok("another ally's turn start: nothing", near(ratio(z), 0.2));
  z.addStatus(sealDef(), 999, 1, 3, [], 1);
  await fire(b, EV.TURN_START, z);
  ok("passive sealed: nothing", near(ratio(z), 0.2));
}

sec("[3] Boundless Water L5: her debuffs lose 1 turn");
{
  const { b, z, foes } = await match([unit(393, 20000)], [weak(220, 30000)]);
  z.addStatus(curseDef(), foes[0].id, 1, 2, [], 1);
  const boon = boonDef();
  z.addStatus(boon, z.id, 1, 2, [], 1);
  await E.KIT.afterCast!(b, z, { id: "393_01", name: "水无垠" });
  ok("2-turn debuff → 1", z.statuses.find((s: any) => s.def.id === "t26b:curse")?.remaining === 1);
  ok("buff untouched", z.statuses.find((s: any) => s.def.id === "t26b:boon")?.remaining === 2);
  await E.KIT.afterCast!(b, z, { id: "393_01", name: "水无垠" });
  ok("1 → expired", !z.hasStatus("t26b:curse"));
}

sec("[4] Clear Mind cast (AI, on cooldown): most-debuffed ally, -1 turn, 30% initial RES 2 turns, +30% bar");
{
  const { b, z, allies, foes } = await match([unit(393, 20000, { spd: 300, efr: 100 }), unit(220, 20000), unit(306, 20000)], [weak(220, 3000000)]);
  const [x, y] = allies.filter((m: any) => m !== z);
  y.addStatus(curseDef(), foes[0].id, 1, 3, [], 1);
  E.KIT.install!(b, b.allEntities());
  z.notes.push("393:void=2");
  b.teams[0].orbs.orb = 3;
  const efr0 = y.prop("efr");
  const m = b.trace.length;
  await b.runTurn(z, "NORMAL");
  const tr = since(b, m);
  ok("AI: Void on cooldown ⇒ Clear Mind", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === z.id && t.reason === "BETTING_RULE" && t.chosen === sk(z, "393_02").name));
  ok("cast on the debuffed ally", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === z.id && t.target === y.id));
  ok("3 onibi paid", b.teams[0].orbs.current === 0, String(b.teams[0].orbs.current));
  ok("debuff 3 → 2", y.statuses.find((s: any) => s.def.id === "t26b:curse")?.remaining === 2);
  ok("RES +30% of her initial 100%", near(y.prop("efr") - efr0, 0.3), String(y.prop("efr") - efr0));
  ok("RES buff lasts 2 of its turns", y.statuses.find((s: any) => s.def.id === E.TARGET_EFR_ID)?.remaining === 2);
  ok("+30% bar", tr.some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === y.id && t.percent === 0.3));
  ok("cooldown counted on her turn end: 2 → 1", E.voidLeft(z) === 1);
  void x;
}

sec("[5] Clear Mind with nothing to shorten: highest-ATK other ally, +100% bar");
{
  const { b, z, allies } = await match([unit(393, 20000, { atk: 9000 }), unit(220, 20000, { atk: 2000 }), unit(306, 20000, { atk: 5000 })], [weak(220, 30000)]);
  const y = allies.find((m: any) => m.shikigamiId === 306) ?? allies[2];
  const t = E.clearMindTarget(b, z);
  ok("target: highest-ATK ally other than her", t === y, String(t?.id) + " vs " + y.id);
  const m = b.trace.length;
  E.clearMind(b, z, t, "心净明");
  ok("+100% bar", since(b, m).some((x: any) => x.t === "TIMELINE_SHIFT" && x.id === y.id && x.percent === 1));
}

sec("[6] All Dharmas Are Void: HP -50%, protection, cooldown, Flip after 2 of her turns");
{
  const { b, z, allies, foes } = await match([unit(393, 20000, { spd: 300 }), unit(220, 20000), unit(306, 20000)], [weak(220, 3000000)]);
  const [x, y] = allies.filter((m: any) => m !== z);
  b.teams[0].orbs.orb = 3;
  const spd0 = x.prop("spd"), efr0 = x.prop("efr");
  const m = b.trace.length;
  await b.runTurn(z, "NORMAL");
  const tr = since(b, m);
  ok("AI: off cooldown ⇒ Void", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === z.id && t.chosen === sk(z, "393_03").name));
  ok("allies at 50% HP (HP loss)", allies.every((a: any) => near(ratio(a), 0.5)) && tr.filter((t: any) => t.t === "HP_LOSS").length === 3);
  ok("shield 50% max HP, undispellable", allies.every((a: any) => { const s = mirrorShield(a); return s && near(s.value, a.maxHp * 0.5) && s.dispellable === false; }));
  ok("protection +60% RES", near(x.prop("efr") - efr0, 0.6), String(x.prop("efr") - efr0));
  ok("cooldown +25% SPD", near(x.prop("spd"), spd0 * 1.25), x.prop("spd") + " vs " + spd0);
  ok("gate: COOLDOWN, 2 turns left after the cast turn", E.KIT.gate!(b, z, sk(z, "393_03")) === "COOLDOWN" && E.voidLeft(z) === 2, String(E.voidLeft(z)));
  await fire(b, EV.TURN_END, x);
  ok("an ally's turn end does not count", E.voidLeft(z) === 2);
  await fire(b, EV.TURN_END, z);
  ok("her turn end: 1 left, no Flip yet", E.voidLeft(z) === 1 && x.hasStatus(E.MIRROR_ID));
  setRatio(x, 0.3); mirrorShield(x).value = 1000;
  setRatio(y, 0.9);
  const ys = mirrorShield(y).value;
  setRatio(z, 0.5);
  const zs = mirrorShield(z).value;
  const m2 = b.trace.length;
  await fire(b, EV.TURN_END, z);
  const tr2 = since(b, m2);
  ok("Flip traced for all three", tr2.filter((t: any) => t.t === "HP_FLIP").length === 3);
  ok("x: 30% → 70% + 75% of 1000", near(x.hp, x.maxHp * 0.7 + 750, 0.002), String(x.hp));
  ok("y: 90% → floor 20% + 75% of its shield", near(y.hp, y.maxHp * 0.2 + ys * 0.75, 0.002), String(y.hp / y.maxHp));
  ok("z: 50% → 50% + 75% of its shield", near(z.hp, Math.min(z.maxHp, z.maxHp * 0.5 + zs * 0.75), 0.002));
  ok("protections and shields gone", allies.every((a: any) => !a.hasStatus(E.MIRROR_ID) && !mirrorShield(a)));
  ok("cooldown speed gone", allies.every((a: any) => !a.hasStatus(E.CD_SPD_ID)) && near(x.prop("spd"), spd0));
  ok("cooldown over", E.KIT.gate!(b, z, sk(z, "393_03")) === null && E.voidLeft(z) === 0);
  const sp = z.statuses.find((s: any) => s.def.id === E.MIRROR_SPD_ID);
  ok("Zen +10 SPD, survives her own turn-end tick", !!sp && sp.remaining === 2);
  void foes;
}

sec("[7] Protection broken by damage: gone, no heal, Zen +10 SPD for 1 turn");
{
  const { b, z, allies, foes } = await match([unit(393, 20000), unit(220, 20000)], [unit(220, 30000, { atk: 100000 })]);
  const x = allies.find((m: any) => m !== z);
  await E.dharmasVoid(b, z, "万法皆空");
  const spd0 = z.prop("spd");
  await hit(b, foes[0], x, x.maxHp * 0.6 / 0.4);
  ok("x protection removed", !x.hasStatus(E.MIRROR_ID));
  ok("no heal from an empty shield", !(b.trace as any[]).some((t: any) => t.t === "HEAL" && t.dst === x.id));
  const sp = z.statuses.find((s: any) => s.def.id === E.MIRROR_SPD_ID);
  ok("Zen +10 SPD (1 turn; the engine scales flat SPD by the +25% cooldown buff)", near(z.prop("spd") - spd0, 10 * 1.25) && sp?.remaining === 1
    && sp?.effects?.[0]?.value === 10, String(z.prop("spd") - spd0));
  ok("Zen keeps her own protection", z.hasStatus(E.MIRROR_ID));
}

sec("[8] AI rule");
{
  const { b, z } = await match([unit(393, 20000), unit(220, 20000)], [weak(220, 300000)]);
  b.teams[0].orbs.orb = 3;
  ok("off cooldown, 3 onibi ⇒ Void", E.KIT.ruleSkill!(b, z, costOf(b, z))?.skill === sk(z, "393_03"));
  b.teams[0].orbs.orb = 2;
  ok("off cooldown, 2 onibi ⇒ basic", E.KIT.ruleSkill!(b, z, costOf(b, z))?.skill === sk(z, "393_01"));
  setRatio(z, 0.6);
  ok("40% HP lost (cost 2), 2 onibi ⇒ Void", E.KIT.ruleSkill!(b, z, costOf(b, z))?.skill === sk(z, "393_03"));
  z.notes.push("393:void=1");
  ok("on cooldown, 2 onibi ⇒ Clear Mind", E.KIT.ruleSkill!(b, z, costOf(b, z))?.skill === sk(z, "393_02"));
  b.teams[0].orbs.orb = 0;
  ok("on cooldown, 0 onibi ⇒ basic", E.KIT.ruleSkill!(b, z, costOf(b, z))?.skill === sk(z, "393_01"));
}

sec("[9] Her death ends the cooldown speed");
{
  const { b, z, allies, foes } = await match([unit(393, 20000), unit(220, 20000)], [unit(220, 30000, { atk: 1000000 })]);
  await E.dharmasVoid(b, z, "万法皆空");
  const x = allies.find((m: any) => m !== z);
  ok("speed while alive", x.hasStatus(E.CD_SPD_ID));
  await hit(b, foes[0], z, 1e9);
  ok("she died", !z.alive);
  ok("speed gone", !x.hasStatus(E.CD_SPD_ID));
}

sec("[10] Full battle");
{
  const { b, z } = await match([unit(393, 30000, { spd: 160, efr: 150 }), unit(220, 30000), unit(306, 30000)],
    [unit(220, 30000, { cri: 60 }), unit(306, 30000, { cri: 60 }), unit(328, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Void cast", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === z.id && t.skill === sk(z, "393_03").name));
  ok("Clear Mind cast", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === z.id && t.skill === sk(z, "393_02").name));
  ok("Flip happened", tr.some((t: any) => t.t === "HP_FLIP"));
  ok("Zen decides through the hand-written rule", tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === z.id).every((t: any) => t.reason === "BETTING_RULE"));
  const casts = tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === z.id && t.skill === sk(z, "393_03").name).map((t: any) => t.frame);
  const flips = tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.actor === z.id && t.skill === "万法皆空").map((t: any) => t.frame);
  ok("a Flip between every two Void casts (cooldown respected)", casts.slice(1).every((f: number, i: number) => flips.some((g: number) => g > casts[i] && g < f)), casts.length + " casts / " + flips.length + " flips");
}

sec("[11] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, z, installed } = await match([unit(393, 20000), unit(220, 20000)], [weak(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, z, { id: "393_03" })) === false);
  ok("BASE: no rule / gate / target / cost", E.KIT.ruleSkill!(b, z, costOf(b, z)) === null && E.KIT.gate!(b, z, sk(z, "393_03")) === null
    && E.KIT.target!(z, { id: "393_02" }, []) === null && E.KIT.cost!(b, z, sk(z, "393_02"), 3) === 3);
  ok("BASE: no start RES", !z.hasStatus(E.START_EFR_ID));
  ok("BASE: no handler", !b.bus.hasHandler("betting:393:void:" + z.id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
