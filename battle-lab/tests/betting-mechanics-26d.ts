// tests/betting-mechanics-26d.ts — pool kit 山童 243 Yamawaro (betting-yamawaro.ts), MAX (betting) mode:
//   Rock Crusher 120% and Mountain Breaker 3 × 43% (compiled, kept), Monstrous Strength = 8% base Stun 1 bearer turn
//   per hit (contested, no re-roll while stunned by him, sealed by passive suppression, never on indirect / off-skill
//   damage), compiled KB AI (cast Mountain Breaker whenever affordable), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-yamawaro.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const y = b.teams[0].members.find((e: any) => E.isYamawaro(e));
  return { b, y, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgTo = (b: any, mark: number, src: any, dst: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** Records every Stun roll (tag + chance) and forces its outcome (null = real draw). */
function rig(b: any, force: boolean | null) {
  const rolls: Array<{ tag: string; p: number }> = [];
  const expect = b.rng.expect.bind(b.rng), testHit = b.rng.testHit.bind(b.rng);
  let last = "";
  b.rng.expect = (tag: string) => { last = String(tag); return expect(tag); };
  b.rng.testHit = (p: number) => {
    if (!last.startsWith("status_prob:stun:")) return testHit(p);
    rolls.push({ tag: last, p });
    const real = testHit(p);
    return force === null ? real : force;
  };
  return rolls;
}
const stunOf = (v: any, y: any) => v.statuses.find((s: any) => s.def.id === "stun" && s.sourceId === y.id);
const clearStun = (v: any) => { for (const s of [...v.statuses]) if (s.def.id === "stun") v.expireStatus(s); };
const sealDef = () => markDef({ id: "t26d:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["243_01", "243_02", "243_03"].every(id => bettingKitSkillOf(id)?.module === "betting-yamawaro.ts"));
  ok("no hand-written AI rule (compiled KB AI kept)", bettingAiRuleOf(243) === null && !E.KIT.ruleSkill, String(bettingAiRuleOf(243)));
  const p: any = M7_PATCHES;
  ok("patch: 243_02 compiled control slot removed", Array.isArray(p["243_02"]?.patch?.controlRefs) && p["243_02"].patch.controlRefs.length === 0);
  const { b, y, installed } = await match([unit(243, 20000), unit(220, 20000)], [weak(220, 30000)]);
  ok("installed once for Yamawaro", installed.length === 1 && installed[0].entityId === y.id);
  ok("install idempotent (handler registered once)", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:243:" + EV.AFTER_DAMAGE + ":" + y.id));
  ok("IR: 243_01 120%, 243_03 3 × 43% cost 3, 243_02 no control slot",
    sk(y, "243_01").ir.damage[0].ratioMax === 120 && sk(y, "243_03").ir.damage[0].ratioMax === 43 && sk(y, "243_03").ir.hits === 3
    && sk(y, "243_03").cost === 3 && (sk(y, "243_02").ir.controlRefs ?? []).length === 0);
}

sec("[1] Rock Crusher: 120% ATK, one Stun roll at 8%");
{
  const { b, y, foes } = await match([unit(243, 20000)], [weak(220, 900000)]);
  const v = foes[0];
  const rolls = rig(b, false);
  const m = b.trace.length;
  await cast(b, y, "243_01", v);
  const d = dmgTo(b, m, y, v);
  ok("one hit", d.length === 1 && d[0].final > 0, String(d[0]?.final));
  ok("one Stun roll at base 8% (no effect hit / RES)", rolls.length === 1 && near(rolls[0].p, 0.08), JSON.stringify(rolls));
  ok("miss ⇒ no Stun, STATUS_MISS traced", !stunOf(v, y) && since(b, m).some((t: any) => t.t === "STATUS_MISS" && t.status === "stun" && t.src === y.id));
}
{
  const { b, y, foes } = await match([unit(243, 20000)], [weak(220, 900000)]);
  const v = foes[0];
  rig(b, true);
  await cast(b, y, "243_01", v);
  const st = stunOf(v, y);
  ok("land ⇒ Stun 1 turn, counted on the bearer's turns", !!st && st.remaining === 1 && st.def.durationPolicy === "TARGET_TURN" && st.def.preventsAction,
    JSON.stringify({ rem: st?.remaining, pol: st?.def?.durationPolicy }));
}
{
  // Effect hit raises the chance (betting resist policy).
  const { b, y, foes } = await match([unit(243, 20000, { efh: 100 })], [weak(220, 900000)]);
  const rolls = rig(b, false);
  await cast(b, y, "243_01", foes[0]);
  ok("effect hit 100% ⇒ chance above 8%", rolls.length === 1 && rolls[0].p > 0.08, String(rolls[0]?.p));
}

sec("[2] Mountain Breaker: every enemy 3 × 43%, one roll per hit");
{
  const { b, y, foes } = await match([unit(243, 20000)], [weak(220, 900000), weak(220, 900000)]);
  b.teams[0].orbs.gain(8);
  const rolls = rig(b, false);
  const m = b.trace.length;
  await cast(b, y, "243_03", foes[0]);
  const d0 = dmgTo(b, m, y, foes[0]), d1 = dmgTo(b, m, y, foes[1]);
  ok("3 hits on each enemy", d0.length === 3 && d1.length === 3, d0.length + "/" + d1.length);
  ok("6 Stun rolls (one per hit)", rolls.length === 6, String(rolls.length));
  const basicM = b.trace.length;
  await cast(b, y, "243_01", foes[0]);
  const basic = dmgTo(b, basicM, y, foes[0])[0]?.final ?? 0;
  ok("hit ratio 43% vs 120% basic", near(d0[0].final / basic, 43 / 120, 0.02), (d0[0].final / basic).toFixed(4));
}
{
  const { b, y, foes } = await match([unit(243, 20000)], [weak(220, 900000), weak(220, 900000)]);
  b.teams[0].orbs.gain(8);
  const rolls = rig(b, true);
  await cast(b, y, "243_03", foes[0]);
  ok("landed on the first hit ⇒ no re-roll on the later hits (2 rolls, both stunned once)",
    rolls.length === 2 && foes.every((v: any) => v.statuses.filter((s: any) => s.def.id === "stun").length === 1), String(rolls.length));
}

sec("[3] What does not roll");
{
  const { b, y, allies, foes } = await match([unit(243, 20000), unit(220, 20000)], [weak(220, 900000)]);
  const v = foes[0];
  const rolls = rig(b, true);
  await dealDamage(b, { source: y, target: v, base: 1000, rate: 1, type: DamageType.INDIRECT, skillTag: "t26d" } as any);
  await b.drainEvents();
  ok("indirect damage outside a skill ⇒ no roll", rolls.length === 0 && !stunOf(v, y));
  await dealDamage(b, { source: y, target: v, base: 1000, rate: 1, type: DamageType.NORMAL, skillTag: "t26d" } as any);
  await b.drainEvents();
  ok("normal damage outside one of his skills ⇒ no roll", rolls.length === 0 && !stunOf(v, y));
  await dealDamage(b, { source: y, target: allies[1], base: 10, rate: 1, type: DamageType.NORMAL } as any);
  await b.drainEvents();
  ok("damage to an ally ⇒ no roll", rolls.length === 0);
  y.addStatus(sealDef(), v.id, 1, 2, [], 1);
  await cast(b, y, "243_01", v);
  ok("passive suppression ⇒ no roll", rolls.length === 0 && !stunOf(v, y), String(rolls.length));
  for (const s of [...y.statuses]) if (s.def.id === "t26d:seal") y.expireStatus(s);
  await cast(b, y, "243_01", v);
  ok("seal gone ⇒ rolls again", rolls.length === 1 && !!stunOf(v, y));
  clearStun(v);
}
{
  const { b, y, foes } = await match([unit(243, 20000, { atk: 1e6 })], [weak(220, 1000)]);
  const rolls = rig(b, true);
  await cast(b, y, "243_01", foes[0]);
  ok("killed target ⇒ no roll", !foes[0].alive && rolls.length === 0, foes[0].alive + " hp " + foes[0].hp + " rolls " + rolls.length);
}

sec("[4] Stun landing during the bearer's own turn lasts one more turn");
{
  const { b, y, foes } = await match([unit(243, 20000)], [weak(220, 900000)]);
  const v = foes[0];
  rig(b, true);
  await b.bus.dispatch(EV.TURN_START, { actor: v, type: "NORMAL" }, v.id, v.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
  await cast(b, y, "243_01", v);
  ok("counter-like hit in the bearer's own turn ⇒ Stun 2 turns", stunOf(v, y)?.remaining === 2, String(stunOf(v, y)?.remaining));
}

sec("[5] Full battle (compiled KB AI: Mountain Breaker whenever affordable)");
{
  const { b, y } = await match([unit(243, 30000, { spd: 150, efh: 100 }), unit(220, 30000), unit(306, 30000)],
    [unit(220, 30000), unit(306, 30000), unit(328, 30000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Mountain Breaker cast", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === y.id && t.skill === sk(y, "243_03").name));
  ok("Rock Crusher cast", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === y.id && t.skill === sk(y, "243_01").name));
  const rolls = tr.filter((t: any) => (t.t === "STATUS_MISS" || t.t === "STATUS_APPLY" || t.t === "STATUS_RESIST") && t.src === y.id && t.status === "stun");
  ok("Monstrous Strength rolled during the battle", rolls.length > 0, String(rolls.length));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === y.id);
  ok("AI decisions traced for Yamawaro", dec.length > 0, JSON.stringify(dec[0] ?? null).slice(0, 200));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, y, installed, foes } = await match([unit(243, 20000)], [weak(220, 900000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no Yamawaro handler", !b.bus.hasHandler("betting:243:" + EV.AFTER_DAMAGE + ":" + y.id));
  const rolls = rig(b, true);
  await cast(b, y, "243_01", foes[0]);
  ok("BASE: no Stun roll", rolls.length === 0 && !stunOf(foes[0], y));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
