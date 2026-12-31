// tests/betting-mechanics-30v.ts — pool kit 龙珏 573 Loongjue (betting-loongjue573.ts), MAX (betting) mode:
//   wiring, Dark Blood conversion (dealt / taken), ruin damage on Dark Blood, healing offset, Dragon Breath, automatic
//   cast (recover, purify, dispel 2, +50% bar), cast conditions, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30v.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, EV, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const L = await import(R + "compile/betting-loongjue573.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x: unknown = "") => { if (c) { pass++; console.log("  PASS " + n); } else { fail++; console.log("  FAIL " + n + "  " + (typeof x === "string" ? x : JSON.stringify(x))); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
async function match(seed = 1, foe: any = {}) {
  const red = [unit(573, 40000), unit(200, 40000), unit(203, 40000)];
  const blue = [unit(203, 60000, { spd: 50, ...foe }), unit(205, 60000, { spd: 50, ...foe }), unit(200, 60000, { spd: 50, ...foe })];
  const A = await assembleGuessingMatch({ _meta: { title: "t30v" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = L.KIT.install!(b, b.allEntities());
  await b.runStartup();
  return { b, l: b.teams[0].members[0], installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const hit = (b: any, s: any, v: any, amount: number, type = DamageType.NORMAL) => b.damage(s, v, amount, type);
const settle = (b: any, e: any) => b.bus.dispatch(EV.SKILL_END, { battle: b, actor: e }, e.id, e.teamId, (id: number) => b.teamOf(id));
const breaths = (tr: any[]) => tr.filter((t: any) => t.t === "DAMAGE" && t.type === DamageType.FORM_DESTROY);
const status = (id: string, extra: any = {}) => markDef({ id, name: id, category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: id, ...extra } as any, StatusBook);
/** What `amount` becomes on normal HP for this pair (DEF and modifiers of the moment). */
const normalOf = (s: any, v: any, amount: number) => amount * 300 / (300 + v.prop("def")) * (1 + s.prop("dmgDealtB")) * (1 + v.prop("dmgTakenB")) * (1 + v.prop("dmgTakenD"));

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(L.KIT));
  ok("coverage declares all skills", ["573_01", "573_02", "573_03"].every(id => bettingKitSkillOf(id)?.module === "betting-loongjue573.ts"));
  const { b, l, installed } = await match();
  const n = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && L.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("573_02: compiled heal / dispel removed", sk(l, "573_02").ir.heal.length === 0 && sk(l, "573_02").ir.purge.length === 0);
}

sec("[1] splitDamage");
{
  const eq = (a: any, w: any) => Object.keys(w).every(k => near(a[k], w[k]));
  ok("converted: HP kept", eq(L.splitDamage(1000, 0, 400, 2, true), { hp: 1000, blood: 400, converted: 400, dealt: 400 }));
  ok("converted with rest: rest x ruin", eq(L.splitDamage(1000, 800, 300, 2, true), { hp: 800, blood: 800, converted: 200, dealt: 400 }));
  ok("unconverted: normal HP first", eq(L.splitDamage(1000, 400, 300, 2, false), { hp: 700, blood: 400, converted: 0, dealt: 300 }));
  ok("unconverted reaching blood", eq(L.splitDamage(1000, 400, 700, 2, false), { hp: 200, blood: 200, dealt: 800 }));
  ok("lethal", eq(L.splitDamage(1000, 1000, 600, 2, true), { hp: 0, blood: 0 }));
}

sec("[2] Damage dealt: conversion, ruin damage, Dragon Breath");
{
  const { b, l, foes } = await match();
  const v = foes[1], max = v.hp;
  let mk = b.trace.length;
  const want = 3 * normalOf(l, v, l.prop("atk"));
  await cast(b, l, "573_01", v);
  ok("Dragon Rebuke: 3 hits, HP unchanged, all in Dark Blood", v.hp === max && near(L.bloodOf(v), want), { hp: v.hp, max, blood: L.bloodOf(v), want });
  ok("no Dragon Breath while normal HP is left", breaths(since(b, mk)).length === 0);
  const blood = L.bloodOf(v);
  const raw = 5000, n5 = normalOf(foes[0], v, raw);
  await hit(b, l.teamId === 0 ? b.teams[0].members[1] : l, v, raw);
  ok("ally hit takes normal HP, Dark Blood stays", near(max - v.hp, normalOf(b.teams[0].members[1], v, raw)) && near(L.bloodOf(v), blood), { lost: max - v.hp, n5 });
  // leave 100 normal HP
  v.hp = blood + 100;
  mk = b.trace.length;
  const hp0 = v.hp, amount = 1000, onNormal = normalOf(l, v, amount);
  const over = (onNormal - 100) * (300 + v.prop("def")) / 300;
  await hit(b, l, v, amount);
  ok("last 100 converted, rest is ruin damage, then 30% Dragon Breath", near(v.hp, hp0 - over - 300) && L.onlyBlood(v), { hp: v.hp, want: hp0 - over - 300 });
  ok("one Dragon Breath of 300, no DEF", breaths(since(b, mk)).length === 1 && near(breaths(since(b, mk))[0].final, 300, 1));
  const hp1 = v.hp;
  v.addModifier({ prop: "dmgTakenD", value: -0.5, mode: "FIXED", source: "t30v" });
  await hit(b, b.teams[0].members[1], v, 500);
  ok("ally hit on Dark Blood ignores DEF and reduction, no Breath", near(hp1 - v.hp, 500 * (1 + b.teams[0].members[1].prop("dmgDealtB"))), hp1 - v.hp);
  const hp2 = v.hp;
  v.addShield({ value: 1e6, sourceId: v.id, dispellable: true, tag: "t30v" });
  await hit(b, b.teams[0].members[1], v, 500);
  ok("shields absorb first", v.hp === hp2);
  for (const s of v.shields) s.broken = true;
  await hit(b, l, v, 1e6);
  ok("defeated once Dark Blood is gone", !v.alive && L.bloodOf(v) === 0 && since(b, mk).filter((t: any) => t.t === "DEATH" && (t.id ?? t.dst) === v.id).length <= 1);
}

sec("[3] Healing offset");
{
  const { b, l, foes } = await match();
  const v = foes[1];
  await hit(b, l, v, 20000);
  v.hp -= 5000;
  const hp = v.hp, blood = L.bloodOf(v);
  await b.heal(foes[0], v, blood - 1000);
  ok("heal below the Dark Blood: HP unchanged, blood -heal", near(v.hp, hp) && near(L.bloodOf(v), 1000), { hp: v.hp, was: hp, blood: L.bloodOf(v) });
  await b.heal(foes[0], v, 3000, { recover: true });
  ok("recovery: 1000 offset, 2000 HP", near(v.hp, hp + 2000) && L.bloodOf(v) === 0, { hp: v.hp - hp });
}

sec("[4] Damage taken and the automatic cast");
{
  const { b, l, foes, allies } = await match();
  const f = foes[0], max = l.maxHp;
  await hit(b, f, l, 10000);
  ok("damage taken converts", l.hp === max && near(L.bloodOf(l), normalOf(f, l, 10000)));
  await settle(b, f);
  ok("no cast while normal HP is left", L.bloodOf(l) > 0);
  for (const [i, a] of allies.entries()) a.addStatus(status("t30v:d" + i), f.id, 1, 5, [], 1);
  l.hp = L.bloodOf(l);          // only Dark Blood left, below 50% HP
  const pos = b.timeline.get(l.id); pos.pos = GOAL * 0.2;
  const stun = status("t30v:stun", { preventsAction: true, dispellable: false });
  l.addStatus(stun, f.id, 1, 5, [], 1);
  await settle(b, f);
  ok("controlled: no cast", L.onlyBlood(l));
  l.expireStatus(l.statuses.find((s: any) => s.def.id === "t30v:stun"));
  const seal = status("t30v:seal", { suppressPassive: true, dispellable: false });
  l.addStatus(seal, f.id, 1, 5, [], 1);
  await settle(b, f);
  ok("passive suppressed: no cast", L.onlyBlood(l));
  const hpS = l.hp;
  await hit(b, f, l, 100);
  ok("passive suppressed: no conversion, blood takes ruin damage", near(hpS - l.hp, 100 * (1 + f.prop("dmgDealtB"))), hpS - l.hp);
  l.expireStatus(l.statuses.find((s: any) => s.def.id === "t30v:seal"));
  const mk = b.trace.length;
  await settle(b, f);
  ok("cast: 50% max HP, no Dark Blood", near(l.hp, max * 0.5) && L.bloodOf(l) === 0, { hp: l.hp, half: max * 0.5 });
  ok("cast: bar +50%", near(pos.pos, GOAL * 0.7), pos.pos / GOAL);
  ok("cast: 2 of 3 ally debuffs dispelled", allies.flatMap(a => a.statuses).filter((s: any) => String(s.def.id).startsWith("t30v:d")).length === 1);
  ok("cast once", since(b, mk).filter((t: any) => t.t === "SUBCAST" && t.ref === "573_02").length === 1);
  await hit(b, f, l, 1e7);
  ok("a big enough hit defeats her", !l.alive);
}

sec("[5] Dragon Soars the Way");
{
  const { b, l, foes } = await match();
  setOrbs(b, l, 3);
  const mk = b.trace.length;
  await cast(b, l, "573_03", foes[2]);
  const n = (v: any) => since(b, mk).filter((t: any) => t.t === "DAMAGE" && t.dst === v.id).map((t: any) => Math.round(t.breakdown.base / l.prop("atk") * 100));
  ok("588% on every enemy, 3 x 198% on the target", [n(foes[0]), n(foes[1])].every(x => x.join() === "588") && n(foes[2]).join() === "588,198,198,198", [n(foes[0]), n(foes[2])]);
}

sec("[6] Full battles + AI");
{
  let autos = 0, procs = 0;
  for (const seed of [1, 2, 3]) {
    const { b, l } = await match(seed, { atk: 9000 });
    let bad = 0;
    b.bus.register({ id: "t30v:inv", ownerId: 0, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: false,
      fn: async () => { for (const e of b.allEntities()) if (!(L.bloodOf(e) <= e.hp && e.hp <= e.maxHp + 1e-6)) bad++; } });
    await b.run();
    const dec = b.trace.filter((t: any) => t.t === "AI_DECISION" && t.actor === l.id);
    ok("seed " + seed + ": ends, 0 <= blood <= HP <= max", b.winner !== undefined && bad === 0, { bad });
    ok("seed " + seed + ": AI casts 573_03 when affordable, never 573_02", dec.some((t: any) => t.chosen === "飞龙行道") && dec.every((t: any) => t.chosen === (t.orbs >= 3 ? "飞龙行道" : "龙叱")));
    autos += b.trace.filter((t: any) => t.t === "SUBCAST" && t.ref === "573_02").length;
    procs += breaths(b.trace).length;
  }
  ok("automatic casts and Dragon Breath happen", autos > 0 && procs > 0, { autos, procs });
}

sec("[7] BASE mode: nothing");
{
  setSkillLevelMode("BASE");
  const { b, l, foes, installed } = await match();
  const hp = foes[1].hp;
  await hit(b, l, foes[1], 1000);
  ok("BASE: nothing installed, no Dark Blood", installed.length === 0 && !b.bus.hasHandler("betting:573:landing") && foes[1].hp < hp && L.bloodOf(foes[1]) === 0);
  ok("BASE: afterCast inert", (await L.KIT.afterCast!(b, l, { id: "573_02" })) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30v: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
