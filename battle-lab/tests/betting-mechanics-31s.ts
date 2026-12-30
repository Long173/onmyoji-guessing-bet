// tests/betting-mechanics-31s.ts — pool kit 兔丸 289 Usagi (betting-usagimaru289.ts), MAX (betting) mode:
//   wiring + IR patches, Carrots (battle start, turn start, damage taken, cap, effect RES, seal), Guarding Heart (cleanse, bar,
//   doubled on controlled allies, Carrot use, gate), hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31s.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-usagimaru289.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = [unit(289, 60000), unit(202, 60000), unit(203, 60000), unit(205, 60000), unit(207, 60000)];
const BLUE = [203, 205, 202].map(id => unit(id, 900000, { atk: 1, spd: 50 }));
async function match(red: any[] = RED, blue: any[] = BLUE, seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31s" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[];
  return { b, u: allies.find((e: any) => M.isUsagi(e)), installed, allies, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos) / GOAL;
const zeroBars = (b: any, es: any[]) => { for (const e of es) b.timeline.get(e.id).pos = 0; };
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const control = (e: any, src: any, id: string) => e.addStatus(bearerTurnControl(id), src.id, 1, 2, [], 1);
const setCarrots = (u: any, n: number) => {
  const st = u.statuses.find((s: any) => s.def.id === M.CARROT_ID);
  if (n === 0) { if (st) u.expireStatus(st); return; }
  st.stacks = n;
};
/** Forces every probability roll; pick() keeps drawing real numbers. */
const force = (b: any, hit: (n: number) => boolean) => { let n = 0; b.rng.testHit = () => { b.rng.next(); return hit(n++); }; };
const unforce = (b: any) => { delete b.rng.testHit; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["289_01", "289_02", "289_03"].every(id => bettingKitSkillOf(id)?.module === "betting-usagimaru289.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(289) === "betting-usagimaru289.ts");
  const { b, u, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === u.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: basic 125%", sk(u, "289_01").ir.damage[0].ratioMax === 125);
  ok("IR: 289_03 cost 2, no compiled bar / purge", sk(u, "289_03").cost === 2 && !sk(u, "289_03").ir.timeline.length && !sk(u, "289_03").ir.purge.length);
}

sec("[1] Carrots");
{
  const { b, u, foes } = await match();
  ok("battle start: 1 Carrot, +40% effect RES", M.carrotsOn(u) === 1 && near(u.prop("efr"), 0.4), String(u.prop("efr")));
  setOrbs(b, u, 0);
  await b.runTurn(u, "NORMAL");
  ok("own turn start: +2", M.carrotsOn(u) === 3 && near(u.prop("efr"), 1.2), M.carrotsOn(u) + " / " + u.prop("efr"));
  await b.runTurn(u, "NORMAL");
  ok("cap 4 (+160%)", M.carrotsOn(u) === 4 && near(u.prop("efr"), 1.6), String(u.prop("efr")));
  ok("no duration, not dispellable", !u.dispel(M.CARROT_ID) && M.carrotsOn(u) === 4);
  const before = M.carrotsOn(foes[0]);
  await b.runTurn(foes[0], "NORMAL");
  ok("another unit's turn gives nothing to it", before === 0 && M.carrotsOn(foes[0]) === 0);

  const hit = (type: any) => b.damage(foes[0], u, 100, type, 1, null);
  setCarrots(u, 1);
  force(b, () => true);
  await hit(DamageType.CONDUCTION);
  ok("conduction damage: nothing", M.carrotsOn(u) === 1);
  await hit(DamageType.INDIRECT);
  ok("indirect damage: +1", M.carrotsOn(u) === 2);
  await b.withinResolution({ id: "SKILL:x", type: "SKILL" }, async () => { await hit(DamageType.NORMAL); await hit(DamageType.NORMAL); await hit(DamageType.NORMAL); });
  ok("three hits of one attack: +1 only", M.carrotsOn(u) === 3, String(M.carrotsOn(u)));
  await b.withinResolution({ id: "SKILL:x", type: "SKILL" }, () => hit(DamageType.NORMAL));
  ok("next attack of the same skill: +1", M.carrotsOn(u) === 4);
  setCarrots(u, 1);
  force(b, () => false);
  await hit(DamageType.NORMAL);
  ok("failed roll: nothing", M.carrotsOn(u) === 1);
  unforce(b);
  let wins = 0;
  const N = 1500;
  for (let i = 0; i < N; i++) { setCarrots(u, 1); u.hp = u.maxHp; await hit(DamageType.NORMAL); if (M.carrotsOn(u) === 2) wins++; }
  ok("chance is 60%", Math.abs(wins / N - 0.6) < 0.05, (wins / N).toFixed(3));

  setCarrots(u, 1);
  const seal = markDef({ id: "t31s:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  u.addStatus(seal, foes[1].id, 1, 9, [], 1);
  force(b, () => true);
  await hit(DamageType.NORMAL);
  await b.bus.dispatch("TURN_START", { actor: u, type: "NORMAL" }, u.id, u.teamId, (id: number) => b.teamOf(id));
  ok("passive suppression: no Carrot from damage or turn start", M.carrotsOn(u) === 1, String(M.carrotsOn(u)));
}

sec("[2] Guarding Heart: bar increases");
{
  const { b, u, allies, foes } = await match();
  setOrbs(b, u, 8);
  setCarrots(u, 4);
  zeroBars(b, allies);
  await cast(b, u, "289_03", u);
  ok("4 Carrots: all 5 allies +30% once", allies.every(e => near(pos(b, e), 0.3)), allies.map(e => pos(b, e)).join(","));
  ok("Carrots used up, 2 onibi paid", M.carrotsOn(u) === 0 && near(u.prop("efr"), 0) && b.teams[0].orbs.current === 6);
  ok("enemies not moved", foes.every(e => pos(b, e) === 0 || !b.trace.some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === e.id)));

  const seen = new Set<number>();
  let isAlwaysTwo = true;
  for (let i = 0; i < 40; i++) {
    const r = await match(RED, BLUE, i + 1);
    setOrbs(r.b, r.u, 8);
    zeroBars(r.b, r.allies);
    await cast(r.b, r.u, "289_03", r.u);
    const moved = r.allies.filter(e => near(pos(r.b, e), 0.3));
    if (moved.length !== 2) isAlwaysTwo = false;
    moved.forEach(e => seen.add(e.id));
  }
  ok("1 Carrot: two different allies +30%", isAlwaysTwo);
  ok("picks are random over the whole team, herself included", seen.size === 5, [...seen].join(","));
}

sec("[3] Guarding Heart: cleanse and doubling");
{
  const solo = [unit(289, 60000), unit(202, 60000)];
  const run = async (id: string, seed: number) => {
    const r = await match(solo, BLUE, seed);
    const v = r.allies.find(e => e !== r.u);
    control(v, r.foes[0], id);
    setOrbs(r.b, r.u, 8);
    zeroBars(r.b, r.allies);
    const mark = r.b.trace.length;
    await cast(r.b, r.u, "289_03", r.u);
    const first = r.b.trace.slice(mark).find((t: any) => t.t === "TIMELINE_SHIFT")?.id;
    return { ...r, v, isFirst: first === v.id };
  };
  const both = async (id: string) => {
    let asFirst: any = null, asExtra: any = null;
    for (let s = 1; s < 60 && !(asFirst && asExtra); s++) { const r = await run(id, s); if (r.isFirst) asFirst ??= r; else asExtra ??= r; }
    return { asFirst, asExtra };
  };
  for (const id of ["freeze", "sleep", "morph", "stun", "deepFreeze"]) {
    const { asFirst } = await both(id);
    ok(id + ": first ally freed and +60%", !has(asFirst.v, id) && near(pos(asFirst.b, asFirst.v), 0.6), String(pos(asFirst.b, asFirst.v)));
  }
  const stun = await both("stun");
  ok("extra ally: +60%, still stunned", has(stun.asExtra.v, "stun") && near(pos(stun.asExtra.b, stun.asExtra.v), 0.6));
  ok("uncontrolled ally of the same cast +30%", near(pos(stun.asFirst.b, stun.asFirst.u), 0.3));
  for (const id of ["silence", "frost"]) {
    const { asFirst } = await both(id);
    ok(id + ": not removed, bar still doubled", has(asFirst.v, id) && near(pos(asFirst.b, asFirst.v), 0.6));
  }
}

sec("[4] Gate, onibi-short, AI");
{
  const { b, u, allies, foes } = await match();
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? s?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, u, costOf)!.skill.ir.id;
  setOrbs(b, u, 8);
  setCarrots(u, 3);
  ok("3 Carrots, nobody controlled => basic", pick() === "289_01");
  setCarrots(u, 4);
  ok("4 Carrots => Guarding Heart", pick() === "289_03");
  setOrbs(b, u, 1);
  ok("1 onibi => basic", pick() === "289_01");
  zeroBars(b, allies);
  await cast(b, u, "289_03", foes[0]);
  ok("onibi-short cast: no bar change, Carrots kept", allies.every(e => pos(b, e) === 0) && M.carrotsOn(u) === 4);
  setOrbs(b, u, 2);
  setCarrots(u, 1);
  control(allies[1], foes[0], "stun");
  ok("1 Carrot, an ally controlled => Guarding Heart", pick() === "289_03");
  ok("gate open with a Carrot", M.KIT.gate!(b, u, sk(u, "289_03")) === null);
  setCarrots(u, 0);
  ok("no Carrot => basic, gate closed", pick() === "289_01" && M.KIT.gate!(b, u, sk(u, "289_03")) === "NO_CARROT");
}

sec("[5] Full battle");
{
  const { b, u } = await match([unit(289, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [203, 205, 202].map(id => unit(id, 60000)), 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const chosen = tr.filter(t => t.t === "AI_DECISION" && t.actor === u.id).map(t => t.chosen);
  ok("both skills chosen", chosen.includes("守护之心") && chosen.includes("萌动"), [...new Set(chosen)].join(","));
  ok("first turn = basic (3 Carrots)", chosen[0] === "萌动", String(chosen[0]));
  ok("basic target rule compiled", tr.some(t => t.t === "AI_TARGET" && t.actor === u.id && t.rule === "优先选择血量低于20%的单位"));
  ok("bar increases happened", tr.some(t => t.t === "TIMELINE_SHIFT" && t.skill === "守护之心" && t.percent === 0.3));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, u, installed } = await match();
  ok("BASE: nothing installed, no Carrot", installed.length === 0 && M.carrotsOn(u) === 0 && !b.bus.hasHandler("betting:289:damaged:" + u.id));
  ok("BASE: hooks inert", M.KIT.ruleSkill!(b, u, () => 0) === null && M.KIT.gate!(b, u, sk(u, "289_03")) === null && (await M.KIT.afterCast!(b, u, sk(u, "289_03").ir)) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31s: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
