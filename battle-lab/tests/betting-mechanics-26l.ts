// tests/betting-mechanics-26l.ts — pool kit 鸦天狗 218 Karasu Tengu (betting-karasu-tengu.ts), MAX (betting) mode:
//   Thrust of Justice (100% + 50% Challenge of the highest-initial-ATK other ally), Dance of the Crows (every enemy in
//   HP-ratio order, 143% × (1 + 20% per fallen enemy), 50% Challenge per hit, himself included), Feather Purge (ally
//   basic → his bar +5%, turn-start cleanse self + L5 random ally, L4 cleanse on Challenge, sealed by passive
//   suppression), KB AI (compiled), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26l.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-karasu-tengu.ts");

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
// Allies: Karasu Tengu (3000 ATK), 203 Chochin Obake (5000 ATK, highest), 205 Zashiki Warashi (4000 ATK).
const TEAM = (kAtk = 3000) => [unit(218, 900000, { atk: kAtk }), unit(203, 900000, { atk: 5000 }), unit(205, 900000, { atk: 4000 })];
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 900000), weak(202, 900000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26l" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKarasuTengu(e));
  return { b, k, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, orbs = 0) => {
  if (orbs > 0) gainOrbs(b, e, e.teamId, orbs, "test");
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id) ?? e.skills.find((s: any) => s.cost === 0), target });
  await b.drainEvents();
};
const dmg = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const amount = (t: any) => Number(t.final ?? t.applied ?? 0);
const ev = async (b: any, code: string, actor: any) => {
  await b.bus.dispatch(code, { actor, type: "NORMAL" }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const kill = async (b: any, src: any, dst: any) => { await dealDamage(b, { source: src, target: dst, base: 1e9, rate: 1, type: DamageType.NORMAL } as any); await b.drainEvents(); };
const defMul = (def: number) => 300 / (300 + Math.max(0, def));
const challenges = (b: any, mark: number) => since(b, mark).filter((t: any) => t.t === "CHALLENGE");
const pulls = (b: any, mark: number, k: any) => since(b, mark).filter((t: any) => t.t === "TIMELINE_SHIFT" && t.id === k.id && t.skill === "羽清");
/** Forces the Challenge rolls (records their chances); other draws stay real. */
function rig(b: any, force: boolean) {
  const rolls: number[] = [];
  const expect = b.rng.expect.bind(b.rng), testHit = b.rng.testHit.bind(b.rng);
  let last = "";
  b.rng.expect = (tag: string) => { last = String(tag); return expect(tag); };
  b.rng.testHit = (p: number) => {
    if (last !== "karasu218_challenge") return testHit(p);
    rolls.push(p); testHit(p);
    return force;
  };
  return rolls;
}
const put = (v: any, id: string, turns = 2) => v.addStatus(StatusBook.get(id), 999, 1, turns, [], 1);
const has = (v: any, id: string) => v.statuses.some((s: any) => s.def.id === id);
const sealDef = () => markDef({ id: "t26l:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["218_01", "218_02", "218_03"].every(id => bettingKitSkillOf(id)?.module === "betting-karasu-tengu.ts"));
  ok("no hand-written AI rule (compiled KB AI kept)", bettingAiRuleOf(218) === null && !E.KIT.ruleSkill);
  const p: any = M7_PATCHES;
  ok("patch: 218_02 compiled bar pull / purge removed", Array.isArray(p["218_02"]?.patch?.timeline) && p["218_02"].patch.timeline.length === 0
    && Array.isArray(p["218_02"].patch.purge) && p["218_02"].patch.purge.length === 0);
  const { b, k, installed } = await match(TEAM(), FOES());
  ok("installed once for Karasu Tengu", installed.length === 1 && installed[0].entityId === k.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1
    && b.bus.hasHandler("betting:218:turn-start:" + k.id) && b.bus.hasHandler("betting:218:ally-basic:" + k.id));
  ok("IR: 218_01 100%, 218_03 143% cost 3, 218_02 no timeline / purge",
    sk(k, "218_01").ir.damage[0].ratioMax === 100 && sk(k, "218_03").ir.damage[0].ratioMax === 143 && sk(k, "218_03").cost === 3
    && (sk(k, "218_02").ir.timeline ?? []).length === 0 && (sk(k, "218_02").ir.purge ?? []).length === 0);
}

sec("[1] Thrust of Justice: 100% + 50% Challenge (highest initial ATK, not himself)");
{
  const { b, k, allies, foes } = await match(TEAM(), FOES());
  let rolls = rig(b, true);
  let m = b.trace.length;
  await cast(b, k, "218_01", foes[0]);
  const d = dmg(b, m, k);
  ok("one 100% hit on the target", d.length === 1 && d[0].dst === foes[0].id && near(amount(d[0]), 3000 * defMul(400)), d.map(amount).join(","));
  ok("Challenge rolled at 50%", rolls.length === 1 && rolls[0] === 0.5, JSON.stringify(rolls));
  const c = challenges(b, m);
  ok("Challenge: the 5000-ATK ally basic-attacks the same target", c.length === 1 && c[0].actor === allies[1].id && c[0].target === foes[0].id
    && dmg(b, m, allies[1]).length >= 1 && dmg(b, m, allies[1]).every((t: any) => t.dst === foes[0].id));
  const r2 = await match(TEAM(), FOES());
  rolls = rig(r2.b, false);
  m = r2.b.trace.length;
  await cast(r2.b, r2.k, "218_01", r2.foes[0]);
  ok("failed roll: no Challenge", challenges(r2.b, m).length === 0 && dmg(r2.b, m, r2.allies[1]).length === 0);
  const r3 = await match(TEAM(9000), FOES());
  rig(r3.b, true);
  m = r3.b.trace.length;
  await cast(r3.b, r3.k, "218_01", r3.foes[1]);
  const c3 = challenges(r3.b, m);
  ok("himself highest ATK: the next ally is Challenged, never himself", c3.length === 1 && c3[0].actor === r3.allies[1].id, JSON.stringify(c3.map((t: any) => t.actor)));
}

sec("[2] Dance of the Crows: every enemy in HP-ratio order, +20% per fallen enemy, Challenge per hit");
{
  const { b, k, allies, foes } = await match(TEAM(), [...FOES(), weak(206, 900000)]);
  rig(b, false);
  foes[0].hp = foes[0].maxHp * 0.9; foes[1].hp = foes[1].maxHp * 0.3; foes[2].hp = foes[2].maxHp * 0.6;
  let m = b.trace.length;
  await cast(b, k, "218_03", foes[0], 8);
  let d = dmg(b, m, k);
  ok("one hit per enemy, lowest HP ratio first", d.map((t: any) => t.dst).join(",") === [foes[1], foes[2], foes[0], foes[3]].map((e: any) => e.id).join(","),
    d.map((t: any) => t.dst).join(","));
  ok("each hit 143% ATK (no enemy fallen)", d.every((t: any) => near(amount(t), 3000 * 1.43 * defMul(400))), d.map(amount).join(","));
  ok("danceMul 1.0 at full strength", near(E.danceMul(b, k), 1));
  await kill(b, allies[1], foes[3]);
  await kill(b, allies[1], foes[2]);
  m = b.trace.length;
  await cast(b, k, "218_03", foes[0], 8);
  d = dmg(b, m, k);
  ok("two enemies fallen: 2 hits at 143% × 1.4", d.length === 2 && d.every((t: any) => near(amount(t), 3000 * 1.43 * 1.4 * defMul(400))), d.map(amount).join(","));
  const r2 = await match(TEAM(), FOES());
  const rolls = rig(r2.b, true);
  m = r2.b.trace.length;
  await cast(r2.b, r2.k, "218_03", r2.foes[0], 8);
  const c = challenges(r2.b, m);
  ok("a Challenge roll (50%) after every hit", rolls.length === 3 && rolls.every(p => p === 0.5), JSON.stringify(rolls));
  ok("each hit enemy is basic-attacked by the 5000-ATK ally", c.length === 3 && c.every((t: any) => t.actor === r2.allies[1].id)
    && new Set(c.map((t: any) => t.target)).size === 3);
  const r3 = await match(TEAM(9000), FOES());
  rig(r3.b, true);
  m = r3.b.trace.length;
  await cast(r3.b, r3.k, "218_03", r3.foes[0], 8);
  const c3 = challenges(r3.b, m).filter((t: any) => t.skill === "群鸦乱舞");
  ok("himself highest ATK: he is the one Challenged (basic on that enemy)", c3.length === 3 && c3.every((t: any) => t.actor === r3.k.id)
    && dmg(r3.b, m, r3.k).length >= 6, String(dmg(r3.b, m, r3.k).length));
}

sec("[3] Feather Purge: ally basic → his bar +5%");
{
  const { b, k, allies, foes } = await match(TEAM(), FOES());
  rig(b, false);
  let m = b.trace.length;
  await cast(b, allies[1], "203_01", foes[0]);
  const p = pulls(b, m, k);
  ok("ally basic attack: his bar +5%", p.length === 1 && p[0].percent === 0.05 && p[0].direction === "pull", JSON.stringify(p));
  m = b.trace.length;
  await cast(b, k, "218_01", foes[0]);
  ok("his own basic: no pull", pulls(b, m, k).length === 0);
  m = b.trace.length;
  await cast(b, foes[0], "203_01", allies[1]);
  ok("enemy basic: no pull", pulls(b, m, k).length === 0);
  m = b.trace.length;
  await cast(b, allies[1], "203_03", foes[0], 8);
  ok("ally non-basic skill: no pull", pulls(b, m, k).length === 0);
  k.addStatus(sealDef(), foes[0].id, 1, 3, [], 1);
  m = b.trace.length;
  await cast(b, allies[1], "203_01", foes[0]);
  ok("passive sealed: no pull", pulls(b, m, k).length === 0);
}

sec("[4] Feather Purge: turn-start cleanse (self 100%, L5 random ally) and L4 cleanse on Challenge");
{
  const { b, k, allies, foes } = await match(TEAM(), FOES());
  put(k, "stun"); put(k, "freeze");
  await ev(b, EV.TURN_START, k);
  ok("turn start: exactly 1 control removed from himself", [has(k, "stun"), has(k, "freeze")].filter(Boolean).length === 1);
  await ev(b, EV.TURN_START, k);
  ok("next turn start: the other one too", !has(k, "stun") && !has(k, "freeze"));
  put(k, "frost");
  await ev(b, EV.TURN_START, k);
  ok("Frostbite is never cleansed", has(k, "frost"));
  for (const s of [...k.statuses]) if (s.def.id === "frost") k.expireStatus(s);
  put(allies[2], "stun"); put(allies[2], "sleep");
  await ev(b, EV.TURN_START, k);
  ok("L5: 1 control removed from the one ally carrying controls", [has(allies[2], "stun"), has(allies[2], "sleep")].filter(Boolean).length === 1);
  put(allies[1], "stun");
  await ev(b, EV.TURN_START, allies[1]);
  ok("another unit's turn start: nothing", has(allies[1], "stun"));
  for (const s of [...allies[1].statuses]) if (s.def.id === "stun") allies[1].expireStatus(s);
  k.addStatus(sealDef(), foes[0].id, 1, 3, [], 1);
  put(k, "stun");
  await ev(b, EV.TURN_START, k);
  ok("passive sealed: no turn-start cleanse", has(k, "stun"));

  const r = await match(TEAM(), FOES());
  rig(r.b, true);
  put(r.allies[1], "stun"); put(r.allies[1], "freeze");
  let m = r.b.trace.length;
  await cast(r.b, r.k, "218_01", r.foes[0]);
  ok("L4: the Challenged ally loses all its controls, then attacks", !has(r.allies[1], "stun") && !has(r.allies[1], "freeze")
    && challenges(r.b, m).length === 1 && dmg(r.b, m, r.allies[1]).length >= 1);
  put(r.allies[1], "frost");
  m = r.b.trace.length;
  await cast(r.b, r.k, "218_01", r.foes[0]);
  ok("Frostbitten ally: not cleansed, no Challenge attack", has(r.allies[1], "frost") && challenges(r.b, m).length === 0 && dmg(r.b, m, r.allies[1]).length === 0);
}

sec("[5] KB AI (compiled) and a full battle");
{
  const one = await match([unit(218, 30000, { spd: 200 })], [weak(203, 900000)], 3, false);
  one.b.rules.maxTurns = 12;
  await one.b.run();
  const d1 = (one.b.trace as any[]).filter((t: any) => t.t === "AI_DECISION" && t.actor === one.k.id);
  ok("1 enemy: Dance only with > 5 onibi, else Thrust", d1.length > 0 && d1.every((d: any) => (d.chosen === "群鸦乱舞") === (d.orbs > 5))
    && d1.some((d: any) => d.chosen === "正义之刺"), d1.map((d: any) => d.chosen + "@" + d.orbs).join(","));
  const { b, k } = await match([unit(218, 30000, { spd: 150 }), unit(203, 30000), unit(205, 30000)],
    [unit(203, 30000, { atk: 4000 }), unit(205, 30000, { atk: 4000 }), unit(202, 30000, { atk: 4000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
  ok("AI: Dance when affordable (≥ 2 enemies), else Thrust", dec.length > 0 && dec.every((d: any) => d.chosen === "群鸦乱舞" || d.chosen === "正义之刺")
    && dec.some((d: any) => d.chosen === "群鸦乱舞"), dec.map((d: any) => d.chosen).join(","));
  const cast0 = tr.findIndex((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "群鸦乱舞");
  const next = tr.findIndex((t: any, i: number) => i > cast0 && t.t === "AI_DECISION");   // Challenge basics are forced (no AI_DECISION)
  const hits = tr.slice(cast0, next < 0 ? undefined : next).filter((t: any) => t.t === "DAMAGE" && t.src === k.id && t.breakdown?.atkPortion > 4000);
  ok("in battle: a Dance hits every enemy once", cast0 >= 0 && new Set(hits.map((t: any) => t.dst)).size === 3, String(hits.length));
  ok("in battle: ally basics pull his bar", tr.some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === k.id && t.skill === "羽清"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, allies, foes } = await match(TEAM(), FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:218:turn-start:" + k.id) && !b.bus.hasHandler("betting:218:ally-basic:" + k.id));
  ok("BASE: damage hooks inert", E.KIT.damageHook!({ id: "218_01" }) === null && E.KIT.damageHook!({ id: "218_03" }) === null);
  const m = b.trace.length;
  await cast(b, allies[1], "203_01", foes[0]);
  ok("BASE: no pull, no Challenge", pulls(b, m, k).length === 0 && challenges(b, m).length === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26l: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
