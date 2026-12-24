// tests/betting-mechanics-29j.ts — pool kit 海忍 329 Kainin (betting-kainin329.ts), MAX (betting) mode:
//   wiring + IR patches, basic (100%, 40% DEF ignored, Weakness, burst), follow-up chain, turn-end Weakness, Stealth + guard +
//   ambush, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29j.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-kainin329.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t29j" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKainin(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
/** Scripted rolls: `rolls(tag)` decides the kit's own checks, everything else stays random. */
function script(b: any, rolls: (tag: string) => boolean | undefined) {
  const rng = b.rng, expect = rng.expect.bind(rng), testHit = rng.testHit.bind(rng);
  let tag = "";
  rng.expect = (t: string) => { tag = t; return expect(t); };
  rng.testHit = (p: number) => { const r = rolls(tag); const real = testHit(p); return r === undefined ? real : r; };
}
const never = (t: string) => (t.startsWith("kainin329") ? false : undefined);
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const amount = (rows: any[]) => rows.reduce((s, t) => s + Number(t.final), 0);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const status = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const weakSet = (v: any, k: any, n: number) => setStackedStatus(v, StatusBook.get(M.WEAK_ID)!, n, 3, k.id, []);
const DEFM = (def: number) => 300 / (300 + def);
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(329, 60000, extra), unit(202, 30000), unit(203, 30000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["329_01", "329_02", "329_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kainin329.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(329) === "betting-kainin329.ts" && !!M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 329_01 one 100% slot", sk(k, "329_01").ir.damage.length === 1 && sk(k, "329_01").ir.damage[0].ratioMax === 100);
  ok("IR: 329_03 no compiled hit / control, 0 onibi", sk(k, "329_03").ir.damage.length === 0 && sk(k, "329_03").ir.controlRefs.length === 0 && sk(k, "329_03").cost === 0);
}

sec("[1] Basic: 100% ATK, 40% DEF ignored, Weakness, burst");
{
  const { b, k, foes } = await match(RED(), FOES3());
  script(b, never);
  for (let i = 1; i <= 3; i++) {
    const mk = b.trace.length;
    await cast(b, k, "329_01", foes[0]);
    const tr = since(b, mk), hit = amount(dmgOn(tr, k, foes[0]));
    ok(`attack ${i}: one target, 100% with 40% DEF ignored, Weakness ${i}`, near(hit, k.prop("atk") * DEFM(foes[0].prop("def") * 0.6), 1)
      && dmgOn(tr, k, foes[1]).length === 0 && M.weaknessOn(foes[0], k) === i, `${hit} stacks ${M.weaknessOn(foes[0], k)}`);
  }
  const mk = b.trace.length;
  await cast(b, k, "329_01", foes[0]);
  const tr = since(b, mk);
  ok("4th attack: 120% on every enemy, DEF not ignored", foes.every((f: any) => dmgOn(tr, k, f).some((t: any) => near(Number(t.final), k.prop("atk") * 1.2 * DEFM(f.prop("def")), 1))));
  ok("Weakness consumed", M.weaknessOn(foes[0], k) === 0);
  const free = foes.slice(1).filter((f: any) => dmgOn(tr, k, f).length === 2);
  ok("then one normal attack on another enemy (+1 Weakness there)", free.length === 1 && dmgOn(tr, k, foes[0]).length === 1 && M.weaknessOn(free[0], k) === 1);
  // enemy passives and souls are silent during the burst only
  weakSet(foes[0], k, 3);
  let seen = 0;
  b.bus.register({ id: "t29j:passive", ownerId: foes[1].id, code: "AFTER_DAMAGE", range: "ALL", priority: 0, passive: true, source: "PASSIVE", fn: async (c: any) => { if (c?.input?.target?.id === foes[1].id) seen++; } });
  foes[2].alive = false;
  await cast(b, k, "329_01", foes[0]);
  ok("burst triggers no enemy passive, the free normal attack does", seen === 1, String(seen));
  // alone: no "other" enemy
  foes[1].alive = false;
  weakSet(foes[0], k, 3);
  const mk2 = b.trace.length;
  await cast(b, k, "329_01", foes[0]);
  ok("last enemy: burst, no free attack", dmgOn(since(b, mk2), k, foes[0]).length === 1);
}

sec("[2] Follow-ups");
{
  const { b, k, foes } = await match(RED(), FOES3());
  script(b, t => (t === "kainin329_repeat" ? true : never(t)));
  let mk = b.trace.length;
  await cast(b, k, "329_01", foes[0]);
  let tr = since(b, mk);
  // 1st + 2 repeats = 3 stacks, 3rd repeat bursts, then other enemies: chain goes on (3 attacks + burst each) until the safety stop
  ok("all rolls succeed: chain crosses to other enemies", foes.every((f: any) => dmgOn(tr, k, f).length > 3));
  const steps = tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.skill === "影回");
  ok("at most 3 repeats per target, chain is bounded", steps.length <= 60 && steps.every((t: any) => t.repeats <= 3), String(steps.length));
  // marks off: limit is 3 repeats
  const r1 = await match(RED(), [weak(203, 900000)]);
  script(r1.b, t => (t === "kainin329_repeat" ? true : never(t)));
  mk = r1.b.trace.length;
  await cast(r1.b, r1.k, "329_01", r1.foes[0]);
  ok("single enemy: 1 + 3 attacks", dmgOn(since(r1.b, mk), r1.k, r1.foes[0]).length === 4);
  // real rate
  const r2 = await match(RED(), [weak(203, 90000000)]);
  let procs = 0;
  for (let i = 0; i < 600; i++) {
    weakSet(r2.foes[0], r2.k, 0);
    mk = r2.b.trace.length;
    await cast(r2.b, r2.k, "329_01", r2.foes[0]);
    if (dmgOn(since(r2.b, mk), r2.k, r2.foes[0]).length > 1) procs++;
  }
  ok("repeat rate about 30%", procs / 600 > 0.24 && procs / 600 < 0.36, String(procs / 600));
  // passive suppression
  const r3 = await match(RED(), FOES3());
  script(r3.b, t => (t.startsWith("kainin329") ? true : undefined));
  const seal = markDef({ id: "t29j:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  r3.k.addStatus(seal, r3.foes[0].id, 1, 50, [], 1);
  weakSet(r3.foes[0], r3.k, 3);
  mk = r3.b.trace.length;
  await cast(r3.b, r3.k, "329_01", r3.foes[0]);
  ok("sealed: burst still works, no follow-up", r3.foes.every((f: any) => dmgOn(since(r3.b, mk), r3.k, f).length === 1));
  await r3.b.runTurn(r3.foes[1], "NORMAL");
  ok("sealed: no turn-end Weakness", M.weaknessOn(r3.foes[1], r3.k) === 0);
}

sec("[3] Turn-end Weakness");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  script(b, t => (t === "kainin329_turn_weakness" ? true : never(t)));
  for (let i = 0; i < 4; i++) await b.runTurn(foes[1], "NORMAL");
  ok("enemy turns: +1 each, capped at 3", M.weaknessOn(foes[1], k) === 3 && M.weaknessOn(foes[0], k) === 0);
  await b.runTurn(allies[1], "NORMAL");
  ok("ally turn: nothing", foes.every((f: any) => f === foes[1] || M.weaknessOn(f, k) === 0) && !allies.some((a: any) => M.weaknessOn(a, k)));
  await cast(b, foes[0], "203_01", allies[1]);
  ok("pseudo turn: nothing", M.weaknessOn(foes[0], k) === 0);
}

sec("[4] Stealth, guard, ambush");
{
  const { b, k, foes, allies } = await match(RED({ efh: 10000 }), FOES3());
  script(b, never);
  const spd = k.prop("spd"), efr = k.prop("efr");
  allies[2].hp = allies[2].maxHp * 0.1;
  await b.runTurn(k, "NORMAL");
  ok("AI without Stealth: 潜影 on the ally below 20% HP", !!status(allies[2], M.GUARD_ID) && M.hasStealth(k));
  ok("+30 SPD, +30% effect RES", near(k.prop("spd") - spd, 30) && near(k.prop("efr") - efr, 30));
  ok("repeat chance 80%", near(M.repeatChance(k), 0.8));
  // attack on another ally: nothing
  await cast(b, foes[0], "203_01", allies[1]);
  ok("other ally attacked: guard stays", !!status(allies[2], M.GUARD_ID));
  k.hp = 1000; setPos(b, k, GOAL * 0.1);
  let mk = b.trace.length;
  b.skillSelector = () => sk(foes[0], "203_01");
  const pick = foes[0].skills[0].pickTarget;
  sk(foes[0], "203_01").pickTarget = () => allies[2];
  await b.runTurn(foes[0], "NORMAL");
  let tr = since(b, mk);
  const hit = amount(dmgOn(tr, k, foes[0]));
  ok("ambush: 100% ATK, full DEF", near(hit, k.prop("atk") * DEFM(foes[0].prop("def")), 1), String(hit));
  ok("restores the damage dealt", near(k.hp, 1000 + hit, 1), String(k.hp));
  ok("+50% bar", near(pos(b, k), GOAL * 0.6, 1e-6), String(pos(b, k) / GOAL));
  ok("attacker confused through its next turn", status(foes[0], "confuse")?.remaining === 1, String(status(foes[0], "confuse")?.remaining));
  ok("ambush adds no Weakness, uses up the +50%", M.weaknessOn(foes[0], k) === 0 && near(M.repeatChance(k), 0.3) && M.hasStealth(k));
  ok("guard spent: second attack does nothing", !status(allies[2], M.GUARD_ID));
  mk = b.trace.length;
  await b.runTurn(foes[0], "NORMAL");
  ok("no second ambush, Confusion gone after the bearer's turn", dmgOn(since(b, mk), k, foes[0]).length === 0 && !status(foes[0], "confuse"));
  sk(foes[0], "203_01").pickTarget = pick;

  const r = await match(RED(), FOES3());
  script(r.b, never);
  await r.b.runTurn(r.k, "NORMAL");
  ok("AI with Stealth: 影出", M.KIT.ruleSkill!(r.b, r.k, () => 0)!.skill.ir.id === "329_01");
  const guarded = r.allies.find((a: any) => status(a, M.GUARD_ID));
  mk = r.b.trace.length;
  await r.b.runTurn(r.k, "NORMAL");
  ok("next own turn: 影出 under Stealth, bonus spent", since(r.b, mk).some((t: any) => t.t === "SKILL_CAST" && t.skill === "影出") && near(M.repeatChance(r.k), 0.3));
  ok("Stealth and guard end with that turn", !M.hasStealth(r.k) && !status(guarded, M.GUARD_ID));
  // controlled Kainin: no ambush
  await r.b.runTurn(r.k, "NORMAL");
  const g2 = r.allies.find((a: any) => status(a, M.GUARD_ID));
  r.k.addStatus(bearerTurnControl("stun"), r.foes[0].id, 1, 5, [], 1);
  mk = r.b.trace.length;
  await cast(r.b, r.foes[0], "203_01", g2);
  ok("stunned: guard spent, no ambush", !status(g2, M.GUARD_ID) && dmgOn(since(r.b, mk), r.k, r.foes[0]).length === 0);
}

sec("[5] Full battle");
{
  const { b, k } = await match([unit(329, 60000, { spd: 130, efh: 100 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const chosen = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id).map((x: any) => x.chosen);
  ok("AI alternates 潜影 / 影出", chosen[0] === "潜影" && chosen.includes("影出"), chosen.join(","));
  ok("KB target rules compiled for both skills", ["影出", "潜影"].every(n => tr.some((x: any) => x.t === "AI_TARGET" && x.actor === k.id && x.skill === n && x.rule === "优先选择血量低于20%的单位" && x.applied)));
  ok("Weakness and follow-ups appear", tr.some((x: any) => x.t === "STACKS" && x.status === M.WEAK_ID) && tr.some((x: any) => x.t === "PASSIVE_PROC" && x.skill === "影回"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:329:follow:" + k.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "329_01").ir) === null && M.KIT.ruleSkill!(b, k, () => 0) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29j: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
