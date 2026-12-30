// tests/betting-mechanics-31d.ts — pool kit 卖药郎 305 Medicine Seller (betting-kusuriuri305.ts), MAX (betting) mode:
//   wiring + IR patches, Scales (50% at enemy turn ends, max 3, +33% each), Insight thresholds and duration, both branches of
//   退魔, KB AI targets, passive seal, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs, setStackedStatus, markDef, registerOwnerHandler, PERSIST } = await import(R + "compile/betting-shared.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const M = await import(R + "compile/betting-kusuriuri305.ts");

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
const FOES3 = () => [weak(203, 40000), weak(205, 40000), weak(202, 40000)];
const RED = () => [unit(305, 60000, { spd: 200 }), unit(202, 60000)];
async function match(red: any[] = RED(), blue: any[] = FOES3(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKusuriuri305(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** A cast in a real turn of `e` (turn end included). */
const turnOf = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target }); await b.drainEvents(); };
/** A cast that ends no turn. */
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const def = (id: string) => StatusBook.get(id);
const setScales = (v: any, k: any, n: number) => setStackedStatus(v, def(M.SCALE_ID), n, 3, k.id, []);
const setInsight = (v: any, k: any, turns = 2) => setStackedStatus(v, def(M.INSIGHT_ID), 1, 1, k.id, [], turns);
const insightOf = (v: any) => v.statuses.find((s: any) => s.def.id === M.INSIGHT_ID);
const strip = (v: any) => { for (const st of [...v.statuses]) if ([M.SCALE_ID, M.INSIGHT_ID].includes(st.def.id)) v.expireStatus(st); };
const hitsOf = (b: any, mark: number, src: any, dst: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const DEF = 300 / 700;   // 400 DEF
/** Registers both mark definitions in the status book. */
{
  const { b, k, foes } = await match();
  setOrbs(b, k, 3);
  await cast(b, k, "305_03", foes[0]);
  foes[0].hp = foes[0].maxHp * 0.2;
  await cast(b, k, "305_01", foes[0]);
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS once", POOL_KITS.filter((x: any) => x === M.KIT).length === 1);
  ok("coverage declares all three skills", ["305_01", "305_02", "305_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kusuriuri305.ts"));
  const { b, k, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: basic 125%", sk(k, "305_01").ir.damage[0].ratioMax === 125);
  const s3 = sk(k, "305_03").ir;
  ok("IR: 退魔 328.75%, one slot, cost 3", s3.damage.length === 1 && s3.damage[0].ratioMax === 328.75 && s3.orb.cost === 3);
  ok("a team without him installs nothing", (await match([unit(202, 60000)], FOES3())).installed.length === 0);
}

sec("[1] Scales");
{
  const { b, k, foes, allies } = await match(RED(), FOES3(), 7);
  let got = 0;
  const N = 600;
  for (let i = 0; i < N; i++) {
    strip(foes[0]);
    await turnOf(b, foes[0], "203_01", allies[1]);
    got += M.scalesOn(foes[0]);
  }
  ok("50% per enemy turn end (awakened)", Math.abs(got / N - 0.5) < 0.06, (got / N).toFixed(3));
  strip(foes[0]);
  for (let i = 0; i < 30; i++) await turnOf(b, foes[0], "203_01", allies[1]);
  ok("max 3", M.scalesOn(foes[0]) === 3);
  strip(foes[0]);
  for (let i = 0; i < 30; i++) await cast(b, foes[0], "203_01", allies[1]);
  ok("pseudo turns give none", M.scalesOn(foes[0]) === 0);
  for (let i = 0; i < 20; i++) await turnOf(b, allies[1], "202_01", foes[1]);
  ok("allied turns give none", allies.every((a: any) => M.scalesOn(a) === 0) && M.scalesOn(foes[1]) === 0);
}
{
  const { b, k, foes, allies } = await match();
  for (const n of [0, 1, 2, 3]) {
    foes[0].hp = foes[0].maxHp;
    strip(foes[0]);
    setScales(foes[0], k, n);
    const mk = b.trace.length;
    await cast(b, k, "305_01", foes[0]);
    const d = hitsOf(b, mk, k, foes[0]);
    ok(`basic with ${n} Scales: x${(1 + 0.33 * n).toFixed(2)}`, d.length === 1 && near(d[0].applied, k.prop("atk") * 1.25 * DEF * (1 + 0.33 * n), 0.01), String(d[0]?.applied));
  }
  foes[0].hp = foes[0].maxHp;
  const mk = b.trace.length;
  await cast(b, allies[1], "202_01", foes[0]);
  ok("no bonus for his allies", !since(b, mk).some((t: any) => t.t === "DAMAGE_BOOST"));
  const mk2 = b.trace.length;
  await dealDamage(b, { source: k, target: foes[0], base: 100, rate: 1, type: DamageType.NORMAL, skillTag: "soul:test" } as any);
  ok("no bonus outside his skills", !since(b, mk2).some((t: any) => t.t === "DAMAGE_BOOST"));
}

sec("[2] Insight");
{
  const { b, k, foes } = await match();
  const v = foes[0];
  const tryAt = async (n: number, hp: number) => {
    strip(v);
    v.hp = v.maxHp * hp + 10;
    setScales(v, k, n);
    b.lose(v, 20);
    await b.drainEvents();
    return !!insightOf(v) && M.scalesOn(v) === 0;
  };
  ok("1 Scale: below 30%", await tryAt(1, 0.3) && !(await tryAt(1, 0.31)) && M.scalesOn(v) === 1);
  ok("2 Scales: below 40%", await tryAt(2, 0.4) && !(await tryAt(2, 0.41)));
  ok("3 Scales: below 60%", await tryAt(3, 0.6) && !(await tryAt(3, 0.61)));
  ok("no Scale: never", !(await tryAt(0, 0.1)));
}
{
  const { b, k, foes, allies } = await match();
  const v = foes[0];
  setScales(v, k, 3);
  v.hp = v.maxHp * 0.6 + 10;
  await cast(b, allies[1], "202_01", v);
  ok("an ally's damage converts too: 2 turns", insightOf(v)?.remaining === 2);
  await turnOf(b, allies[1], "202_01", foes[1]);
  ok("other units' turns do not count", insightOf(v)?.remaining === 2);
  b.rng.testHit = () => false;
  await turnOf(b, v, "203_01", allies[1]);
  ok("1 left after the bearer's turn", insightOf(v)?.remaining === 1);
  await turnOf(b, v, "203_01", allies[1]);
  ok("gone after its second turn", !insightOf(v));
}
{
  const { b, k, foes, allies } = await match();
  const v = foes[0];
  v.hp = v.maxHp * 0.2;
  b.rng.testHit = () => true;
  await turnOf(b, v, "203_01", allies[1]);
  ok("Scale at the bearer's turn end below 30% => Insight with 2 full turns left", insightOf(v)?.remaining === 2 && M.scalesOn(v) === 0);
}

sec("[3] 退魔");
{
  const { b, k, foes } = await match();
  const v = foes[0];
  setOrbs(b, k, 3);
  let mk = b.trace.length;
  await cast(b, k, "305_03", v);
  let d = hitsOf(b, mk, k, v);
  ok("one hit of 328.75% ATK", d.length === 1 && near(d[0].applied, k.prop("atk") * 3.2875 * DEF, 0.01), String(d[0]?.applied));
  ok("then 1 Scale, 3 onibi paid, no Insight on himself", M.scalesOn(v) === 1 && b.teams[0].orbs.current === 0 && !k.statuses.some((s: any) => s.def.name === "看破"));
  setOrbs(b, k, 2);
  mk = b.trace.length;
  await cast(b, k, "305_03", v);
  ok("onibi short: basic attack, no Scale", since(b, mk).some((t: any) => t.t === "SKILL_FALLBACK") && M.scalesOn(v) === 1 && near(hitsOf(b, mk, k, v)[0].applied, k.prop("atk") * 1.25 * DEF * 1.33, 0.01));

  strip(v);
  v.hp = v.maxHp;
  setInsight(v, k);
  setOrbs(b, k, 3);
  let suppressed: any = null, otherSuppressed: any = null, shared: any = null;
  registerOwnerHandler(b, "test:probe", 0, EV.DAMAGE, (ctx: any) => {
    if (ctx.input.source !== k) return;
    suppressed = b.bus.suppressProvider(v.id); otherSuppressed = b.bus.suppressProvider(foes[1].id); shared = ctx.result.canBeShared;
  }, "ALL", { passive: false });
  let victimProcs = 0;
  registerOwnerHandler(b, "test:victim", v.id, EV.AFTER_DAMAGE, () => { victimProcs++; }, "ALL");
  v.addShield({ value: 5000, sourceId: v.id, dispellable: true, tag: "test" });
  mk = b.trace.length;
  await cast(b, k, "305_03", v);
  d = hitsOf(b, mk, k, v);
  ok("Insight: capped at 600% ATK", d.length === 1 && near(d[0].applied, k.prop("atk") * 6 * DEF, 0.01), String(d[0]?.applied));
  ok("the shield is ignored and intact", d[0].absorbed === 0 && v.shields.some((s: any) => !s.broken && s.value === 5000));
  ok("not shared; souls and passives of the target alone are off", shared === false && suppressed?.passive && suppressed?.soul && !otherSuppressed?.passive && victimProcs === 0);
  ok("Insight stays, no Scale added", !!insightOf(v) && M.scalesOn(v) === 0);
  await cast(b, k, "305_01", v);
  ok("the next hit meets the shield and the passives again", victimProcs === 1 && v.shields.some((s: any) => s.value < 5000));
  v.hp = 1000;
  setOrbs(b, k, 3);
  mk = b.trace.length;
  await cast(b, k, "305_03", v);
  d = hitsOf(b, mk, k, v);
  ok("300% of the current HP", near(d[0].breakdown.atkPortion, 3000) && !v.alive, String(d[0]?.breakdown.atkPortion));
}

sec("[4] AI");
{
  const { b, k, foes } = await match(RED(), FOES3(), 3);
  const pick = (id: string) => sk(k, id).pickTarget(b, k, foes);
  foes[1].hp = foes[1].maxHp * 0.5;
  foes[2].hp = foes[2].maxHp * 0.65;
  ok("lowest HP ratio", pick("305_01") === foes[1] && pick("305_03") === foes[1]);
  setScales(foes[2], k, 1);
  ok("basic: Scales count as -20%", pick("305_01") === foes[2] && pick("305_03") === foes[1]);
  strip(foes[2]);
  setInsight(foes[2], k);
  ok("退魔: Insight counts as -20%", pick("305_01") === foes[1] && pick("305_03") === foes[2]);
  foes[2].hp = foes[2].maxHp * 0.75;
  ok("not more than 20 points", pick("305_03") === foes[1]);
  const choice = async (orbs: number) => {
    setOrbs(b, k, orbs);
    const mk = b.trace.length;
    await b.runPseudoTurn(k, "NORMAL", {});
    return since(b, mk).find((t: any) => t.t === "SKILL_CAST" && t.actor === k.id)?.skill;
  };
  ok("3 onibi => 退魔, 2 => 释物之形", await choice(3) === "退魔" && await choice(2) === "释物之形");
}

sec("[5] Passive sealed");
{
  const { b, k, foes, allies } = await match();
  const seal = markDef({ id: "test:seal305", name: "封印", category: "DEBUFF_STATE" as any, suppressPassive: true, desc: "test" }, StatusBook);
  k.addStatus(seal, foes[0].id, 1, PERSIST, [], 1);
  for (let i = 0; i < 20; i++) await turnOf(b, foes[0], "203_01", allies[1]);
  ok("no Scale at turn ends", M.scalesOn(foes[0]) === 0);
  setScales(foes[0], k, 3);
  foes[0].hp = foes[0].maxHp * 0.3;
  const mk = b.trace.length;
  await cast(b, k, "305_01", foes[0]);
  ok("no bonus, no Insight", near(hitsOf(b, mk, k, foes[0])[0].applied, k.prop("atk") * 1.25 * DEF, 0.01) && !insightOf(foes[0]));
}

sec("[6] Full battle");
{
  let insight = 0, exorcisms = 0, ended = true;
  for (const seed of [11, 12, 13, 14]) {
    const { b } = await match(RED(), [unit(203, 40000), unit(205, 40000), unit(305, 40000)], seed, false);
    const r = await b.run();
    ended &&= r.reason !== "UNKNOWN" && r.turns > 0;
    insight += b.trace.filter((t: any) => t.t === "STATUS_APPLY" && t.status === M.INSIGHT_ID).length;
    exorcisms += b.trace.filter((t: any) => t.t === "PASSIVE_PROC" && t.skill === "退魔").length;
  }
  ok("battles end", ended);
  ok("Insight and the Insight hit occur in play", insight > 0 && exorcisms > 0, `${insight} / ${exorcisms}`);
}

sec("[7] BASE mode");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, foes, allies } = await match();
  ok("nothing installed, hooks refuse", installed.length === 0 && M.KIT.target!(k, { id: "305_01" }, foes) === null && M.KIT.damageHook!({ id: "305_03" }) === null);
  for (let i = 0; i < 20; i++) await turnOf(b, foes[0], "203_01", allies[1]);
  setOrbs(b, k, 3);
  await cast(b, k, "305_03", foes[0]);
  ok("no kit effect", foes.every((f: any) => M.scalesOn(f) === 0 && !insightOf(f)));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
