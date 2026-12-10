// tests/betting-mechanics-25c.ts — pool kit 日和坊 297 Hiyoribo (betting-hiyoribo297.ts), MAX (betting) mode:
//   Heat Haze 125% (compiled), Fair Weather and Rain (energy: 25% of allies' damage, 20% of enemy heals, cap max HP;
//   after each enemy turn heals the lowest ally ≤ 30% of lost HP), Nourishment (ally death ⇒ doll sacrificed, random
//   revive at 100%, energy shared; rebirth 3 own turns; cast +40% max HP energy / rebirth −1), sealing, KB AI, patches,
//   full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-25c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-hiyoribo297.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t25c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const h = b.teams[0].members.find((e: any) => E.isHiyoribo297(e));
  return { b, h, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const hit = async (b: any, src: any, dst: any, base: number, type = DamageType.NORMAL) => {
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type });
  await b.drainEvents();
  return r;
};
const healRows = (tr: any[], src: number) => tr.filter((t: any) => t.t === "HEAL" && t.src === src);
const sealDef = () => markDef({ id: "t25c:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["297_01", "297_02", "297_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hiyoribo297.ts"));
  ok("no hand-written AI rule (compiled KB rule kept)", bettingAiRuleOf(297) === null);
  const p: any = M7_PATCHES;
  ok("patch: 297_02 compiled heal removed", Array.isArray(p["297_02"]?.patch?.heal) && p["297_02"].patch.heal.length === 0);
  const { h, installed } = await match([unit(297, 20000)], [unit(328, 30000)]);
  ok("installed once for Hiyoribo", installed.length === 1 && installed[0].entityId === h.id);
  ok("IR: 297_01 125%, 297_02 no heal, 297_03 no heal, cost 2",
    sk(h, "297_01").ir.damage[0].ratioMax === 125 && sk(h, "297_02").ir.heal.length === 0 && sk(h, "297_03").ir.heal.length === 0 && sk(h, "297_03").ir.orb.cost === 2);
  ok("doll present at start, no energy", E.hasDoll(h) && E.energyOf(h) === 0);
}

sec("[1] Fair Weather and Rain: energy from damage (25%) and enemy heals (20%), cap = max HP");
{
  const { b, h, allies, foes } = await match([unit(297, 20000), unit(306, 30000)], [unit(328, 300000)]);
  const v = foes[0];
  const r1 = await hit(b, allies[1], v, 4000);
  ok("ally damage stores 25%", near(E.energyOf(h), 0.25 * r1.final), `${E.energyOf(h)} vs ${0.25 * r1.final}`);
  const e1 = E.energyOf(h);
  const r2 = await hit(b, h, v, 4000);
  ok("her own damage counts", near(E.energyOf(h) - e1, 0.25 * r2.final));
  const e2 = E.energyOf(h);
  await hit(b, v, allies[1], 4000);
  ok("enemy damage on us stores nothing", E.energyOf(h) === e2);
  v.hp = v.maxHp - 5000;
  const healed = await b.heal(v, v, 3000);
  await b.drainEvents();
  ok("enemy heal stores 20% of the HP healed", near(E.energyOf(h) - e2, 0.2 * healed), `${E.energyOf(h) - e2} vs ${0.2 * healed}`);
  const e3 = E.energyOf(h);
  allies[1].hp = allies[1].maxHp - 5000;
  await b.heal(allies[1], allies[1], 3000);
  await b.drainEvents();
  ok("ally heal stores nothing", E.energyOf(h) === e3);
  for (let i = 0; i < 40; i++) await hit(b, allies[1], v, 30000);
  ok("capped at her max HP", E.energyOf(h) === h.maxHp, `${E.energyOf(h)} / ${h.maxHp}`);
}

sec("[2] Enemy turn end: lowest-ratio ally healed min(energy, 30% lost HP)");
{
  const { b, h, allies, foes } = await match([unit(297, 20000), unit(306, 30000), unit(306, 40000)], [unit(328, 30000)]);
  const [, a1, a2] = allies;
  a1.hp = a1.maxHp * 0.5;   // ratio 0.5
  a2.hp = a2.maxHp * 0.4;   // ratio 0.4 ⇒ chosen
  const lost2 = a2.maxHp - a2.hp;
  E.storeEnergy(b, h, h.maxHp, "TEST");
  const en0 = E.energyOf(h), hp0 = a2.hp;
  let mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: foes[0], type: "NORMAL" }, foes[0]);
  ok("lowest ratio healed 30% of lost HP", near(a2.hp - hp0, 0.3 * lost2), `${a2.hp - hp0}`);
  ok("energy spent by that amount", near(en0 - E.energyOf(h), 0.3 * lost2));
  ok("one heal only", healRows(since(b, mk), h.id).length === 1);
  setNoteEnergy(E, h, 1000);
  const hp1 = a1.hp;
  await dispatch(b, EV.TURN_END, { actor: foes[0], type: "NORMAL" }, foes[0]);
  ok("energy short ⇒ heals what is left (now a1 is the lowest ratio)", near(a1.hp - hp1, 1000) && E.energyOf(h) === 0, `${a1.hp - hp1}`);
  mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: foes[0], type: "NORMAL" }, foes[0]);
  ok("no energy ⇒ no heal", healRows(since(b, mk), h.id).length === 0);
  E.storeEnergy(b, h, 5000, "TEST");
  mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: a1, type: "NORMAL" }, a1);
  await dispatch(b, EV.TURN_END, { actor: h, type: "NORMAL" }, h);
  ok("ally / own turn end ⇒ no heal", healRows(since(b, mk), h.id).length === 0 && E.energyOf(h) === 5000);
  for (const a of allies) a.hp = a.maxHp;
  mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: foes[0], type: "NORMAL" }, foes[0]);
  ok("everyone full ⇒ nothing spent", healRows(since(b, mk), h.id).length === 0 && E.energyOf(h) === 5000);
  a1.hp = a1.maxHp * 0.5;
  h.addStatus(sealDef(), foes[0].id, 1, 5, [], 1);
  mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: foes[0], type: "NORMAL" }, foes[0]);
  ok("passive sealed ⇒ no heal", healRows(since(b, mk), h.id).length === 0);
}
function setNoteEnergy(Ek: any, h: any, v: number) { h.notes = h.notes.filter((n: string) => !n.startsWith("297:energy=")); h.notes.push("297:energy=" + v); }

sec("[3] Nourishment cast: +40% max HP energy with the doll");
{
  const { b, h } = await match([unit(297, 20000)], [unit(328, 30000)]);
  ok("cast handled", (await E.KIT.afterCast!(b, h, sk(h, "297_03").ir)) === true);
  ok("energy +40% of her max HP", near(E.energyOf(h), 0.4 * h.maxHp), `${E.energyOf(h)}`);
  ok("basic attack not handled", (await E.KIT.afterCast!(b, h, sk(h, "297_01").ir)) === false);
}

sec("[4] Ally death ⇒ revive at 100%, energy shared, doll sacrificed and reborn after 3 own turns");
{
  const { b, h, allies, foes } = await match([unit(297, 20000), unit(306, 30000), unit(306, 40000)], [unit(328, 30000, { atk: 99999 })]);
  const [, a1, a2] = allies;
  a2.hp = a2.maxHp * 0.2;
  h.hp = h.maxHp * 0.5;
  E.storeEnergy(b, h, 8000, "TEST");
  const hpH = h.hp, hpA2 = a2.hp;
  const mk = b.trace.length;
  await hit(b, foes[0], a1, 10_000_000);
  const tr = since(b, mk);
  ok("ally died", tr.some((t: any) => t.t === "DEATH" && t.id === a1.id));
  ok("revived at 100% max HP", a1.alive && a1.hp === a1.maxHp && tr.some((t: any) => t.t === "REVIVE" && t.id === a1.id), `${a1.hp}/${a1.maxHp}`);
  ok("doll sacrificed, rebirth 3", !E.hasDoll(h) && E.rebirthLeft(h) === 3);
  ok("energy fully shared (L4 100%)", E.energyOf(h) === 0);
  ok("each living non-summon ally healed 8000/3", near(h.hp - hpH, 8000 / 3) && near(a2.hp - hpA2, 8000 / 3), `${h.hp - hpH}, ${a2.hp - hpA2}`);
  ok("no KILLED for the revived ally", !tr.some((t: any) => t.t === "KILLED" && t.id === a1.id) || !a1.killed);
  E.storeEnergy(b, h, 3000, "TEST");
  ok("no storage while the doll is gone", E.energyOf(h) === 0);
  // Second death while the doll is gone: stays dead.
  await hit(b, foes[0], a1, 10_000_000);
  ok("second death without doll ⇒ stays dead", !a1.alive);
  // Rebirth: 3 own turn ends, a cast cuts 1.
  await dispatch(b, EV.TURN_END, { actor: h, type: "NORMAL" }, h);
  ok("own turn end ⇒ rebirth 2", E.rebirthLeft(h) === 2);
  await dispatch(b, EV.TURN_END, { actor: foes[0], type: "NORMAL" }, foes[0]);
  ok("enemy turn end does not count", E.rebirthLeft(h) === 2);
  await E.KIT.afterCast!(b, h, sk(h, "297_03").ir);
  ok("cast with doll gone ⇒ rebirth 1, no energy", E.rebirthLeft(h) === 1 && E.energyOf(h) === 0);
  await dispatch(b, EV.TURN_END, { actor: h, type: "NORMAL" }, h);
  ok("doll reborn", E.hasDoll(h) && E.rebirthLeft(h) === 0);
  await E.KIT.afterCast!(b, h, sk(h, "297_03").ir);
  ok("reborn doll stores again on cast", near(E.energyOf(h), 0.4 * h.maxHp));
  await hit(b, foes[0], a2, 10_000_000);
  ok("next death: random dead ally revived (one of the two)", [a1, a2].filter((x: any) => x.alive).length === 1 && !E.hasDoll(h));
}

sec("[5] No revive: sealed passive, Hiyoribo dead, summons ignored");
{
  const { b, h, allies, foes } = await match([unit(297, 20000), unit(306, 30000)], [unit(328, 30000)]);
  h.addStatus(sealDef(), foes[0].id, 1, 5, [], 1);
  await hit(b, foes[0], allies[1], 10_000_000);
  ok("sealed ⇒ ally stays dead, doll kept", !allies[1].alive && E.hasDoll(h));
  const m2 = await match([unit(297, 20000), unit(306, 30000)], [unit(328, 30000)]);
  await hit(m2.b, m2.foes[0], m2.h, 10_000_000);
  ok("her own death ⇒ no self-revive", !m2.h.alive);
  await hit(m2.b, m2.foes[0], m2.allies[1], 10_000_000);
  ok("dead Hiyoribo ⇒ no revive", !m2.allies[1].alive && !m2.h.alive);
}

sec("[6] KB AI (compiled): Nourishment when affordable, else Heat Haze");
{
  const { b, h } = await match([unit(297, 30000, { spd: 300 }), unit(220, 30000)], [unit(328, 30000, { atk: 500 })], 2, false);
  await b.run();
  const tr = b.trace as any[];
  const casts = tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === h.id).map((t: any) => t.skill);
  ok("casts 滋养", casts.includes("滋养"), casts.slice(0, 8).join(","));
  ok("casts 阳炎 when short", casts.includes("阳炎"));
  ok("滋养 stored energy in the real cast", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === h.id && t.skill === "滋养" && String(t.effect).includes("施放")));
}

sec("[7] Full battle");
{
  const { b, h } = await match([unit(297, 30000, { spd: 130 }), unit(220, 8000), unit(306, 8000)],
    [unit(220, 30000, { atk: 9000 }), unit(306, 30000, { atk: 9000 }), unit(328, 30000, { atk: 9000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("turn-end energy heal happens", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === h.id && t.skill === "晴雨"));
  ok("a triggered revive happens", tr.some((t: any) => t.t === "REVIVE") && tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === h.id && String(t.effect).includes("复活")));
  ok("no compiled 30% max-HP passive heal", !tr.some((t: any) => t.t === "HEAL" && t.src === h.id && t.skill === "晴雨"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, h, installed } = await match([unit(297, 20000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, h, { id: "297_03" })) === false);
  ok("BASE: compiled passive heal kept", sk(h, "297_02").ir.heal.length === 1);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
