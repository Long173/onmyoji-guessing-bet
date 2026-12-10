// tests/betting-mechanics-26h.ts — pool kit 空相面灵气 366 Void Menreiki (betting-void-menreiki.ts), MAX (betting) mode:
//   Faceless (deaths, cap 7, 50 DEF ignored each, L4 turn-window gain), Dream Void Realm (one Thread Eye on an enemy,
//   −20% DEF, +25% ally bar, grudge L2/L3/L4, ignite on recast / after 3 bearer turns, L5 passive seal), Two Faces cast
//   (≥ 4 Faceless gate, ignite, Black Light, L5 new turn), Black Light (lethal guard, 100% HP, debuffs removed,
//   +200 DEF ignore, 15% lifesteal, L2 SPD aura, Breath of Samsara (1 + Faceless) × 63% with kill re-target),
//   hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26h.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { pendingExtraTurns, clearExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, kbBaseAtk, gainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-void-menreiki.ts");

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
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26h" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => E.isVoidMenreiki(e));
  return { b, s, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, orbs = 8) => {
  if (orbs > 0) gainOrbs(b, e, e.teamId, orbs, "test");
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgBy = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const ev = async (b: any, code: string, actor: any) => {
  await b.bus.dispatch(code, { actor, type: "NORMAL" }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const hit = async (b: any, src: any, dst: any, base: number) => { const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type: DamageType.NORMAL } as any); await b.drainEvents(); return r; };
const kill = async (b: any, src: any, dst: any) => hit(b, src, dst, 1e9);
const setFaceless = (b: any, s: any, n: number) => E.gainFaceless(b, s, n - E.faceless(s), "test");
const eyeOn = (v: any) => v.statuses.find((x: any) => x.def.id === E.EYE_ID);
const sealOn = (v: any) => v.statuses.find((x: any) => x.def.id === E.SEAL_ID);
const sealDef = () => markDef({ id: "t26h:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
const debuffDef = () => markDef({ id: "t26h:debuff", name: "测试减益", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "test debuff" } as any, StatusBook);
const defMul = (def: number) => 300 / (300 + Math.max(0, def));

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["366_01", "366_02", "366_03"].every(id => bettingKitSkillOf(id)?.module === "betting-void-menreiki.ts"));
  ok("hand-written AI rule registered", bettingAiRuleOf(366) === "betting-void-menreiki.ts" && !!E.KIT.ruleSkill, String(bettingAiRuleOf(366)));
  const p: any = M7_PATCHES;
  ok("patches: status slots condition-only, 366_03 timeline removed, enemy targeting",
    JSON.stringify(p["366_02"]?.patch?.statusRefConditionOnly) === "[0,1,2,3]" && JSON.stringify(p["366_03"]?.patch?.statusRefConditionOnly) === "[0,1]"
    && Array.isArray(p["366_03"]?.patch?.timeline) && p["366_03"].patch.timeline.length === 0 && p["366_03"].patch.targeting?.[0] === "敌方目标");
  const { b, s, installed } = await match([unit(366, 20000), unit(306, 20000)], [weak(306, 30000)]);
  ok("installed once for Void Menreiki", installed.length === 1 && installed[0].entityId === s.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:366:lethal:" + s.id));
  ok("IR: 366_01 125% indirect kept, 366_03 cost 3 no timeline, 366_02 cost 0",
    sk(s, "366_01").ir.damage[0].ratioMax === 125 && sk(s, "366_03").cost === 3 && (sk(s, "366_03").ir.timeline ?? []).length === 0 && sk(s, "366_02").cost === 0);
}

sec("[1] Faceless: deaths, cap 7, DEF ignore");
{
  const { b, s, allies, foes } = await match([unit(366, 900000), unit(306, 900000)], [weak(241, 9e6), weak(201, 50), weak(241, 50)]);
  ok("start: 0 Faceless", E.faceless(s) === 0);
  await kill(b, allies[1], foes[1]);
  ok("enemy death ⇒ +1", E.faceless(s) === 1, String(E.faceless(s)));
  await kill(b, foes[0], allies[1]);
  ok("ally death ⇒ +1 (both sides count)", E.faceless(s) === 2, String(E.faceless(s)));
  setFaceless(b, s, 9);
  ok("cap 7", E.faceless(s) === 7);
  setFaceless(b, s, 0);
  let m = b.trace.length;
  await cast(b, s, "366_01", foes[0]);
  const d0 = dmgBy(b, m, s)[0]?.final;
  setFaceless(b, s, 4);
  m = b.trace.length;
  await cast(b, s, "366_01", foes[0]);
  const d4 = dmgBy(b, m, s)[0]?.final;
  ok("4 Faceless: 200 DEF ignored (×(300/500)/(300/700))", near(d4 / d0, defMul(200) / defMul(400), 0.005), (d4 / d0).toFixed(4));
  ok("basic 125% indirect", near(d0, 3000 * 1.25 * defMul(400) * (1 + foes[0].prop("dmgTakenD")) * (1 + foes[0].prop("dmgTakenB")), 0.005) && dmgBy(b, m, s)[0]?.type === "INDIRECT", String(d0));
  s.addStatus(sealDef(), foes[0].id, 1, 3, [], 1);
  await kill(b, allies[1].alive ? allies[1] : foes[0], foes[2]);
  ok("passive sealed ⇒ no Faceless gain", E.faceless(s) === 4, String(E.faceless(s)));
}

sec("[2] Dream Void Realm: Thread Eye, bar, grudge L2/L3/L4");
{
  const { b, s, allies, foes } = await match([unit(366, 900000), unit(306, 900000)], [weak(241, 900000), weak(201, 800000)]);
  const pool = b.teams[0].orbs;
  pool.pay(pool.current, "orb", "COST");
  await cast(b, s, "366_03", foes[0], 0);
  ok("onibi short ⇒ falls back to basic, no Thread Eye", !eyeOn(foes[0]) && E.eyeBearer(b, s) === null);
  const m = b.trace.length;
  await cast(b, s, "366_03", foes[0]);
  ok("Thread Eye on the target only", !!eyeOn(foes[0]) && !eyeOn(foes[1]) && !allies.some(eyeOn) && E.eyeBearer(b, s)?.id === foes[0].id);
  ok("−20% DEF", near(foes[0].prop("def"), 320, 0.001), String(foes[0].prop("def")));
  ok("+25% bar to every ally", allies.every(a => since(b, m).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === a.id && t.percent === 0.25)));
  ok("grudge 0, 3 bearer turns", E.grudgeOf(s) === 0 && E.eyeTurnsLeft(s) === 3);
  await ev(b, EV.TURN_START, s);
  ok("L2 her turn start +131% ATK", near(E.grudgeOf(s), 3000 * 1.31, 0.001), String(E.grudgeOf(s)));
  await ev(b, EV.ACTION_END, s);
  const g1 = E.grudgeOf(s);
  const r = await hit(b, allies[1], foes[1], 1000);
  ok("L3 +20% of ally damage on an enemy", near(E.grudgeOf(s) - g1, r.final * 0.2, 0.001), (E.grudgeOf(s) - g1).toFixed(1));
  const g2 = E.grudgeOf(s);
  const t = await hit(b, foes[1], s, 1000);
  const full = 1000 * defMul(400);
  ok("L4 damage taken −30% and recorded", near(t.final, full * 0.7, 0.001) && near(E.grudgeOf(s) - g2, full * 0.3, 0.001), t.final.toFixed(1));
  const cap = 40 * (kbBaseAtk(allies[0]) + kbBaseAtk(allies[1]));
  E.addGrudge(b, s, 1e12, "test");
  ok("grudge cap 40 × Σ base ATK", near(E.grudgeOf(s), cap, 0.001), String(E.grudgeOf(s)));
  // Recast on the same target: ignite (mark's −20% DEF still applies), re-possess, L5 seal.
  (s as any).notes = (s as any).notes.filter((n: string) => !n.startsWith("366:grudge="));
  E.addGrudge(b, s, 10000, "test");
  const hp0 = foes[0].hp;
  const m2 = b.trace.length;
  await cast(b, s, "366_03", foes[0]);
  const ig = dmgBy(b, m2, s)[0];
  ok("recast ignites: 10000 indirect × DEF 320", ig?.type === "INDIRECT" && near(ig.final, 10000 * defMul(320), 0.005) && near(hp0 - foes[0].hp, ig.final, 0.001), String(ig?.final));
  ok("ignition not recorded by L3; re-possessed with grudge 0", E.grudgeOf(s) === 0 && !!eyeOn(foes[0]) && E.eyeTurnsLeft(s) === 3);
  ok("L5 same target ⇒ passives sealed, undispellable", !!sealOn(foes[0]) && sealOn(foes[0]).def.suppressPassive && !sealOn(foes[0]).def.dispellable);
  await ev(b, EV.TURN_END, s);
  ok("seal (out-of-turn cast) ends at her next turn end", !sealOn(foes[0]));
  await cast(b, s, "366_03", foes[1]);
  ok("recast on another enemy: eye moves, no seal", !!eyeOn(foes[1]) && !eyeOn(foes[0]) && !sealOn(foes[1]));
  await ev(b, EV.TURN_END, foes[1]); await ev(b, EV.TURN_END, foes[1]);
  ok("2 bearer turns: still there", !!eyeOn(foes[1]) && E.eyeTurnsLeft(s) === 1);
  E.addGrudge(b, s, 5000, "test");
  const m3 = b.trace.length;
  await ev(b, EV.TURN_END, foes[1]);
  ok("3rd bearer turn end ⇒ auto ignite + removed", !eyeOn(foes[1]) && near(dmgBy(b, m3, s)[0]?.final ?? 0, 5000 * defMul(320), 0.005) && E.eyeBearer(b, s) === null);
  const g0 = E.grudgeOf(s);
  await hit(b, foes[1], s, 1000);
  ok("no eye ⇒ no L4 cut, no grudge", g0 === 0 && E.grudgeOf(s) === 0);
}

sec("[3] Two Faces cast: gate, ignite, Black Light, L5 new turn, L2 SPD");
{
  const { b, s, allies, foes } = await match([unit(366, 100000), unit(306, 100000)], [weak(306, 900000), weak(220, 900000)]);
  ok("gate: < 4 Faceless", E.KIT.gate!(b, s, sk(s, "366_02")) === "FACELESS_BELOW_4");
  setFaceless(b, s, 4);
  ok("gate: 4 Faceless ⇒ allowed", E.KIT.gate!(b, s, sk(s, "366_02")) === null);
  await cast(b, s, "366_03", foes[0]);
  E.addGrudge(b, s, 8000, "test");
  s.hp = s.maxHp * 0.3;
  s.addStatus(debuffDef(), foes[0].id, 1, 3, [], 1);
  clearExtraTurns(b);
  const spd0 = allies[1].prop("spd");
  const m = b.trace.length;
  await cast(b, s, "366_02", foes[1]);
  ok("ignites the Thread Eye (on its bearer)", near(dmgBy(b, m, s).find((d: any) => d.dst === foes[0].id)?.final ?? 0, 8000 * defMul(320), 0.005) && !eyeOn(foes[0]));
  ok("Black Light: 100% HP, debuff removed", E.inBlackLight(s) && near(s.hp, s.maxHp, 0.0001) && !s.statuses.some((x: any) => x.def.id === "t26h:debuff"));
  ok("skill table: Dream Void Realm ⇒ Breath of Samsara", !sk(s, "366_03") && sk(s, E.BREATH_ID)?.cost === 3);
  ok("L5 new turn granted", pendingExtraTurns(b) === 1);
  ok("L2 every ally +5 SPD per Faceless", near(allies[1].prop("spd") - spd0, 20, 0.001), String(allies[1].prop("spd") - spd0));
  setFaceless(b, s, 6);
  ok("L2 follows the Faceless count", near(allies[1].prop("spd") - spd0, 30, 0.001));
  ok("gate: in Black Light", E.KIT.gate!(b, s, sk(s, "366_02")) === "IN_BLACK_LIGHT");
  await kill(b, foes[0], s);
  await kill(b, foes[0], s);
  ok("second lethal hit in Black Light ⇒ dies, SPD aura gone", !s.alive && near(allies[1].prop("spd"), spd0, 0.001));
}

sec("[4] Lethal damage ⇒ Black Light");
{
  const { b, s, foes } = await match([unit(366, 100000), unit(306, 100000)], [weak(306, 900000), weak(220, 900000)]);
  await cast(b, s, "366_03", foes[0]);
  E.addGrudge(b, s, 8000, "test");
  s.addStatus(debuffDef(), foes[0].id, 1, 3, [], 1);
  const m = b.trace.length;
  await kill(b, foes[1], s);
  ok("prevented: alive at 100% HP in Black Light", s.alive && near(s.hp, s.maxHp, 0.0001) && E.inBlackLight(s));
  ok("Thread Eye removed without ignition, debuff removed", !eyeOn(foes[0]) && dmgBy(b, m, s).length === 0 && !s.statuses.some((x: any) => x.def.id === "t26h:debuff"));
  ok("no new turn on the lethal path", pendingExtraTurns(b) === 0);
  const { b: b2, s: s2, foes: f2 } = await match([unit(366, 100000), unit(306, 100000)], [weak(306, 900000)]);
  s2.addStatus(sealDef(), f2[0].id, 1, 3, [], 1);
  await kill(b2, f2[0], s2);
  ok("passive sealed ⇒ dies", !s2.alive && !E.inBlackLight(s2));
}

sec("[5] Breath of Samsara");
{
  const { b, s, foes } = await match([unit(366, 900000), unit(306, 900000)], [weak(306, 900000), weak(220, 600000), weak(328, 700000)]);
  setFaceless(b, s, 3);
  E.enterBlackLight(b, s, "test");
  const br = sk(s, E.BREATH_ID);
  ok("AI target: lowest max HP enemy", br.pickTarget(b, s, foes).id === foes[1].id);
  s.hp = s.maxHp * 0.5;
  const hp0 = s.hp;
  let m = b.trace.length;
  await cast(b, s, E.BREATH_ID, foes[1]);
  const ds = dmgBy(b, m, s);
  const one = 3000 * 0.63 * defMul(400 - 350);
  ok("(1 + 3 Faceless) = 4 hits of 63% indirect, 350 DEF ignored", ds.length === 4 && ds.every((d: any) => d.type === "INDIRECT" && d.dst === foes[1].id && near(d.final, one, 0.005)), ds.map((d: any) => Math.round(d.final)).join(","));
  ok("15% lifesteal", near(s.hp - hp0, ds.reduce((a: number, d: any) => a + d.applied, 0) * 0.15, 0.01), (s.hp - hp0).toFixed(1));
  foes[1].hp = one * 1.5;
  m = b.trace.length;
  await cast(b, s, E.BREATH_ID, foes[1]);
  const d2 = dmgBy(b, m, s);
  ok("target dies ⇒ remaining hits on the lowest-HP enemy", !foes[1].alive && d2.length === 4 && d2.filter((d: any) => d.dst === foes[1].id).length === 2
    && d2.slice(2).every((d: any) => d.dst === foes[2].id), d2.map((d: any) => d.dst).join(","));
}

sec("[6] L4 Faceless window");
{
  const { b, s, allies, foes } = await match([unit(366, 900000), unit(306, 900000)], [weak(306, 900000), weak(220, 50)]);
  await ev(b, EV.TURN_START, s);
  await ev(b, EV.TURN_END, s);
  ok("first turn: nothing gained since battle start ⇒ +1 at turn end", E.faceless(s) === 1);
  await ev(b, EV.TURN_START, s);
  await ev(b, EV.TURN_END, s);
  ok("no gain between turns ⇒ +1 again", E.faceless(s) === 2);
  await kill(b, allies[1], foes[1]);
  await ev(b, EV.TURN_START, s);
  await ev(b, EV.TURN_END, s);
  ok("a death in the window ⇒ no L4 gain", E.faceless(s) === 3, String(E.faceless(s)));
}

sec("[7] AI rule + targets");
{
  const { b, s, allies, foes } = await match([unit(366, 900000), unit(306, 900000)], [weak(306, 500000), weak(220, 800000)]);
  const pick = (costOf: (x: any) => number) => E.KIT.ruleSkill!(b, s, costOf)?.skill?.ir?.id;
  const free = () => 0, broke = (x: any) => (Number(x?.cost) > 0 ? 99 : 0);
  ok("≥ 2 alive + onibi ⇒ Dream Void Realm", pick(free) === "366_03");
  ok("≥ 2 alive, no onibi ⇒ basic", pick(broke) === "366_01");
  await kill(b, foes[0], allies[1]);
  ok("alone, < 4 Faceless ⇒ basic", E.faceless(s) < 4 && pick(free) === "366_01", String(E.faceless(s)));
  setFaceless(b, s, 4);
  ok("alone, ≥ 4 Faceless ⇒ Two Faces", pick(free) === "366_02");
  E.enterBlackLight(b, s, "test");
  ok("Black Light ⇒ Breath of Samsara / basic when short", pick(free) === E.BREATH_ID && pick(broke) === "366_01");
  const tg = E.KIT.target!(s, { id: "366_03" }, foes);
  ok("Dream Void Realm target: highest current HP enemy", tg?.target?.id === foes[1].id, String(tg?.target?.id));
  ok("other skills: no override", E.KIT.target!(s, { id: "366_01" }, foes) === null);
}

sec("[8] Full battle");
{
  const { b, s } = await match([unit(366, 30000, { spd: 150, def: 100 }), unit(306, 30000), unit(220, 30000)],
    [unit(220, 30000, { atk: 6000 }), unit(306, 30000, { atk: 6000 }), unit(328, 30000, { atk: 6000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === s.id);
  ok("AI decisions from the hand-written rule", dec.length > 0 && dec.every((d: any) => d.reason === "BETTING_RULE" && /空相面灵气/.test(d.rule)), JSON.stringify(dec[0] ?? null).slice(0, 160));
  ok("Thread Eye applied to enemies only", tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.EYE_ID)
    && tr.filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.EYE_ID).every((t: any) => t.dst >= 200));
  ok("grudge recorded", tr.some((t: any) => t.t === "GRUDGE" && t.actor === s.id));
  ok("Faceless gained or Black Light reached", tr.some((t: any) => t.t === "STACKS" && t.status === E.FACELESS_ID) || tr.some((t: any) => t.t === "STATE_SWITCH" && t.id === s.id));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, s, installed, foes } = await match([unit(366, 900000)], [weak(306, 900000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:366:lethal:" + s.id) && !b.bus.hasHandler("betting:366:death"));
  ok("BASE: hooks inert", E.KIT.ruleSkill!(b, s, () => 0) === null && E.KIT.gate!(b, s, sk(s, "366_02")) === null && E.KIT.target!(s, { id: "366_03" }, foes) === null);
  const m = b.trace.length;
  await cast(b, s, "366_01", foes[0]);
  ok("BASE: one hit, no kit trace", dmgBy(b, m, s).length === 1 && !since(b, m).some((t: any) => t.t === "GRUDGE" || t.t === "STACKS"));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26h: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
