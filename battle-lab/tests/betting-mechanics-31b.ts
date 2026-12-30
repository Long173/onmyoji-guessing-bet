// tests/betting-mechanics-31b.ts — pool kit Ichigo Kurosaki 337 (betting-ichigo337.ts), MAX (betting) mode:
//   wiring, bar gain, Pressure / Hollow forms, both counters, final skill (immunity, new turn, 600%, own defeat), AI, full
//   battles; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook, findImmuneStatus } = await import(R + "kernel/status.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-ichigo337.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const RED = (extra: any = {}) => [unit(337, 40000, extra), unit(202, 40000), unit(203, 40000), unit(205, 40000)];
async function match(red: any[], blue: any[], seed = 1) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isIchigo(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: (b.teams[0].members as any[]).filter(e => e !== k) };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mk = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  return (b.trace as any[]).slice(mk);
};
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const finalOf = (tr: any[], src: any, dst: any) => hits(tr, src, dst).reduce((s: number, t: any) => s + t.breakdown.final, 0);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
/** Raw damage outside any turn: base before DEF. */
const hurt = async (b: any, src: any, dst: any, base: number) => { const mk = b.trace.length; await dealDamage(b, { source: src, target: dst, base, rate: 1, type: "NORMAL" }); return (b.trace as any[]).slice(mk); };
const ownTurn = async (b: any, k: any, orbs = 0) => { setOrbs(b, k, orbs); b.turn++; const mk = b.trace.length; await b.runTurn(k, "NORMAL"); return (b.trace as any[]).slice(mk); };
const seal = () => markDef({ id: "t31b:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "t" } as any, StatusBook);
const BASIC = 3000 * 3 / 7;   // 100% ATK against DEF 400

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage: 3 skills, normal turns on the KB AI", ["337_01", "337_02", "337_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ichigo337.ts") && bettingAiRuleOf(337) === null);
  const { b, k, installed } = await match(RED(), FOES());
  const n = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: 100% / 315% at max level, no compiled pull", sk(k, "337_01").ir.damage[0].ratioMax === 100 && sk(k, "337_03").ir.damage[0].ratioMax === 315 && sk(k, "337_01").ir.timeline.length === 0);
}

sec("[1] Damage ratios and bar gain");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  setOrbs(b, k, 8);
  b.timeline.get(k.id).pos = GOAL * 0.2;
  ok("basic 100% ATK", near(finalOf(await cast(b, k, "337_01", foes[0]), k, foes[0]), BASIC));
  ok("337_03 315% ATK, 3 onibi", near(finalOf(await cast(b, k, "337_03", foes[0]), k, foes[0]), BASIC * 3.15) && b.teams[0].orbs.current === 5);
  ok("no bar from his own casts", near(pos(b, k), GOAL * 0.2));
  await cast(b, foes[0], "203_01", k, "NORMAL");
  ok("enemy turn end: +8%", near(pos(b, k), GOAL * 0.28), String(pos(b, k) / GOAL));
  await cast(b, foes[0], "203_01", k);
  await cast(b, allies[0], "202_01", foes[0], "NORMAL");
  ok("enemy pseudo turn / ally turn: nothing", near(pos(b, k), GOAL * 0.28), String(pos(b, k) / GOAL));
  k.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  await cast(b, foes[0], "203_01", k, "NORMAL");
  ok("passive suppression seals it", near(pos(b, k), GOAL * 0.28));
}

sec("[2] Pressure and Hollow form");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  await ownTurn(b, k);
  ok("turn start: 1 Pressure", M.pressureOf(k) === 1);
  allies[0].hp = allies[0].maxHp * 0.39;
  allies[1].hp = allies[1].maxHp * 0.4;
  await ownTurn(b, k);
  ok("+1 per ally below 40% (exactly 40% not counted)", M.pressureOf(k) === 3, String(M.pressureOf(k)));
  k.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  await ownTurn(b, k);
  ok("unable to act: none", M.pressureOf(k) === 3 && !k.hasStatus("stun"));
  const tr = await ownTurn(b, k);
  ok("4 Pressure: Hollow, Pressure used up", M.hollowStage(k) === 1 && M.pressureOf(k) === 0);
  const hit = tr.find((t: any) => t.t === "DAMAGE" && t.src === k.id);
  ok("Hollow: +100% damage in the same turn", near(hit?.breakdown.final, BASIC * 2), JSON.stringify(hit?.breakdown.final));
  k.hp = k.maxHp;
  ok("Hollow: -40% taken", near(finalOf(await hurt(b, foes[0], k, 7000), foes[0], k), 3000 * 0.6));
  await ownTurn(b, k);
  ok("no Pressure while Hollow", M.pressureOf(k) === 0 && M.hollowStage(k) === 1);
}

sec("[3] First counter: basic, ally below 40%");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  let tr = await hurt(b, foes[0], allies[0], 700);
  ok("ally above 40%: no counter", hits(tr, k, foes[0]).length === 0);
  allies[0].hp = allies[0].maxHp * 0.3;
  tr = await hurt(b, foes[0], allies[0], 700);
  ok("ally below 40%: basic counter", near(finalOf(tr, k, foes[0]), BASIC));
  ok("once per turn", hits(await hurt(b, foes[1], allies[0], 700), k, foes[1]).length === 0);
  b.turn++;
  ok("again next turn", hits(await hurt(b, foes[1], allies[0], 700), k, foes[1]).length === 1);
  b.turn++;
  k.hp = k.maxHp * 0.3;
  ok("damage on himself: no counter", hits(await hurt(b, foes[0], k, 700), k, foes[0]).length === 0);
  k.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  ok("stunned: no counter", hits(await hurt(b, foes[0], allies[0], 700), k, foes[0]).length === 0);
  for (const st of [...k.statuses]) k.expireStatus(st);
  ok("a failed counter does not use the turn's trigger", hits(await hurt(b, foes[0], allies[0], 700), k, foes[0]).length === 1);
}

sec("[4] Second Hollow form");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  ok("337_02 locked before Hollow", !!M.KIT.gate!(b, k, sk(k, "337_02")));
  for (const a of allies) a.hp = a.maxHp * 0.3;
  await ownTurn(b, k);
  for (const a of allies) a.hp = a.maxHp;
  ok("1 + 3 low allies: Hollow at once", M.hollowStage(k) === 1 && M.KIT.gate!(b, k, sk(k, "337_02")) === null);
  await cast(b, k, "337_02", k);
  ok("cast: second form replaces the first", M.hollowStage(k) === 2 && k.statuses.length === 1);
  ok("+100% damage once, -80% taken", near(k.prop("dmgDealtB"), 1) && near(finalOf(await hurt(b, foes[0], k, 7000), foes[0], k), 600));
  ok("control immunity", !!findImmuneStatus(k, bearerTurnControl("stun"), true));
  setOrbs(b, k, 0);
  b.turn++;
  const tr = await hurt(b, foes[0], allies[0], 700);
  ok("counter: free 337_03 on a healthy ally's attacker", near(finalOf(tr, k, foes[0]), BASIC * 3.15 * 2) && b.teams[0].orbs.current === 0, String(finalOf(tr, k, foes[0])));
  await cast(b, k, "337_03", foes[0]);   // no onibi: falls back to the basic, one use
  await cast(b, k, "337_01", foes[0]);
  ok("3 uses: still on", M.hollowStage(k) === 2);
  ok("4th use has the bonus, then the form ends", near(finalOf(await cast(b, k, "337_01", foes[0]), k, foes[0]), BASIC * 2) && M.hollowStage(k) === 0 && near(k.prop("dmgDealtB"), 0));
}

sec("[5] Final skill");
{
  const { b, k, foes } = await match(RED(), FOES());
  await hurt(b, foes[0], k, 1e7);
  ok("no Pressure gained yet: plain defeat", k.dead);
}
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  await ownTurn(b, k);
  k.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 3, [], 1);
  k.hp = 5000;
  await hurt(b, foes[0], k, 1e7);
  ok("lethal negated, HP kept, statuses and marks removed", k.alive && near(k.hp, 5000) && k.statuses.length === 0 && M.finalPending(k));
  await hurt(b, foes[0], k, 1e7);
  ok("still immune while pending", k.alive && near(k.hp, 5000));
  foes[1].hp = foes[1].maxHp * 0.5; foes[0].hp = foes[0].maxHp * 0.9;
  const mk = b.trace.length;
  await (b as any).runExtraTurns();
  const tr = (b.trace as any[]).slice(mk);
  ok("one new turn", tr.filter((t: any) => t.t === "EXTRA_TURN" && t.actor === k.id).length === 1);
  ok("600% ATK on the highest HP ratio", near(finalOf(tr, k, foes[2]), BASIC * 6), JSON.stringify(tr.filter((t: any) => t.t === "DAMAGE").map((t: any) => [t.src, t.dst, t.final])));
  ok("then defeated, cannot be revived", k.dead && k.reviveBlocked && !(await b.revive(k, 1000)) && allies.every((a: any) => a.alive));
}
{
  const { b, k, foes } = await match(RED(), FOES());
  await ownTurn(b, k);
  let shared: unknown = null, seen: any = null;
  b.bus.register({ id: "t31b:spy", ownerId: 0, code: "BEFORE_DAMAGE", range: "ALL", priority: 0, passive: false, fn: async (ctx: any) => {
    if (ctx.input.source === k) { shared = ctx.result.canBeShared; seen = foes.map((f: any) => b.bus.suppressProvider(f.id)); } } });
  await hurt(b, foes[0], k, 1e7);
  await (b as any).runExtraTurns();
  ok("not shared; only the target's souls and passives silenced", shared === false && seen.filter((s: any) => s.soul && s.passive).length === 1, JSON.stringify([shared, seen]));
}
{
  const { b, k, foes } = await match(RED(), FOES());
  await ownTurn(b, k);
  k.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  await hurt(b, foes[0], k, 1e7);
  ok("passive suppression seals it", k.dead);
}
{
  const { b, k, foes } = await match(RED(), [weak(203, 900)]);
  k.notes.push("bet:337:unlocked:1");
  await hurt(b, foes[0], k, 1e7);
  await (b as any).runExtraTurns();
  ok("last enemy defeated: battle won, he stands", b.checkVictory() && b.winner === 0 && k.alive, String(b.winner));
}

sec("[6] AI");
{
  const { b, k, foes } = await match(RED(), FOES());
  foes[0].hp = foes[0].maxHp * 0.5;
  const tr = await ownTurn(b, k, 3);
  ok("onibi: 337_03 on the highest HP ratio", hits(tr, k, foes[1]).length === 1 && tr.some((t: any) => t.t === "AI_DECISION" && t.chosen === "月牙天冲"), JSON.stringify(tr.find((t: any) => t.t === "AI_DECISION")));
  ok("no onibi: basic", (await ownTurn(b, k, 0)).some((t: any) => t.t === "AI_DECISION" && t.chosen === "斩月"));
  const cands = foes.map((f: any) => { f.hp = f.maxHp * 0.3; return f; });
  ok("every enemy at 40% or less: no override", M.KIT.target!(k, sk(k, "337_03").ir, cands) === null);
}

sec("[7] Full battles");
{
  let finals = 0, hollow = 0, done = 0, bad = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const five = (hp: number, atk = 3000) => [202, 203, 205, 201].map(id => unit(id, hp, { atk }));
    const { b, k } = await match([unit(337, 8000, { spd: 120 }), ...five(30000)], [unit(207, 40000, { atk: 6000 }), ...five(40000, 6000)], seed);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== null) done++;
    if (tr.some(t => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "最后的月牙天冲")) finals++;
    if (tr.some(t => t.t === "STATUS_APPLY" && t.status === M.HOLLOW_ID)) hollow++;
    if (tr.some(t => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "虚化") || tr.some(t => t.t === "EVENT_OVERFLOW")) bad++;
  }
  ok("6 battles finish", done === 6, String(done));
  ok("Hollow form and final skill seen", hollow > 0 && finals > 0, hollow + "/" + finals);
  ok("337_02 never cast, no event overflow", bad === 0, String(bad));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:337:lethal:" + k.id));
  ok("BASE: hooks inert", M.KIT.ruleSkill!(b, k, () => 0) === null && M.KIT.gate!(b, k, sk(k, "337_02")) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
