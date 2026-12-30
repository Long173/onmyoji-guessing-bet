// tests/betting-mechanics-25e.ts — pool kit 百目鬼 293 Dodomeki (betting-dodomeki.ts), MAX (betting) mode:
//   Eye Flame 120% + Gaze State extension, Demon Eyes 80% per enemy crit (5 ⇒ free Eyes of Curse), Eyes of Curse
//   (2 onibi, 100% base Gaze State on every enemy, 1 bearer turn), Gaze State ⇒ own-turn action replaced by Evil Light
//   (3 onibi; she deals 244% ATK + 8% max HP per gazed enemy, cap 600% ATK, indirect; short ⇒ action lost), hand-written KB AI, patches, full
//   battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-25e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook, GHOST_EYE_ID } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-dodomeki.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t25e" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const d = b.teams[0].members.find((e: any) => E.isDodomeki(e));
  return { b, d, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const gaze = (e: any) => E.gazeOf(e);
const hit = async (b: any, src: any, dst: any, base: number, type = DamageType.NORMAL) => {
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type });
  await b.drainEvents();
  return r;
};
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const sealDef = () => markDef({ id: "t25e:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["293_01", "293_02", "293_03"].every(id => bettingKitSkillOf(id)?.module === "betting-dodomeki.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(293) === "betting-dodomeki.ts", String(bettingAiRuleOf(293)));
  const p: any = M7_PATCHES;
  ok("patches: 293_01 / 293_03 status slot neutralised, 293_03 no onibi gain",
    p["293_01"]?.patch?.statusRefConditionOnly?.[0] === 0 && p["293_03"]?.patch?.statusRefConditionOnly?.[0] === 0 && p["293_03"]?.patch?.orb?.gain === 0);
  const { d, installed } = await match([unit(293, 20000)], [unit(220, 30000)]);
  ok("installed once for Dodomeki", installed.length === 1 && installed[0].entityId === d.id);
  ok("IR: 293_01 120%, 293_03 cost 2 gain 0, compiled Demon Eyes counter removed",
    sk(d, "293_01").ir.damage[0].ratioMax === 120 && sk(d, "293_03").cost === 2 && sk(d, "293_03").ir.orb.gain === 0
    && sk(d, "293_02").ir.counterCast === null);
  ok("Gaze State: dispellable debuff counted on the bearer's turns", (() => {
    const g: any = E.gazeDef();
    return g.id === "2933_1" && g.durationPolicy === "TARGET_TURN" && g.dispellable === true && String(g.category).startsWith("DEBUFF");
  })());
}

sec("[1] Eyes of Curse (AI cast): 2 onibi, Gaze State on every enemy for 1 bearer turn");
{
  const { b, d, foes } = await match([unit(293, 20000, { spd: 300 })], [unit(220, 30000), unit(306, 30000)]);
  b.teams[0].orbs.orb = 8;
  const m = b.trace.length;
  await b.runTurn(d, "NORMAL");
  const tr = since(b, m);
  ok("AI chose Eyes of Curse (hand-written rule)", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === d.id && t.reason === "BETTING_RULE" && t.chosen === sk(d, "293_03").name));
  ok("2 onibi paid, no onibi gained", b.teams[0].orbs.current === 6, String(b.teams[0].orbs.current));
  ok("every enemy gazed", foes.every((f: any) => !!gaze(f)));
  ok("duration 1, not ticked by Dodomeki's own turn end", foes.every((f: any) => gaze(f)?.remaining === 1), foes.map((f: any) => gaze(f)?.remaining).join(","));
}

sec("[2] Effect RES contest");
{
  const { b, d, foes } = await match([unit(293, 20000)], [unit(220, 30000, { efr: 100000 })], 2);
  b.teams[0].orbs.orb = 8;
  await sk(d, "293_03").execute(b, d, foes[0]);
  await b.drainEvents();
  ok("a huge-RES enemy resists Gaze State", !gaze(foes[0]));
}

sec("[3] Evil Light: gazed enemy's own turn = 3 onibi + indirect 244% ATK + 8% max HP per gazed enemy (cap 600% ATK)");
{
  const { b, d, foes } = await match([unit(293, 20000, { atk: 5000 })], [unit(220, 300000)]);
  b.teams[0].orbs.orb = 8;
  await sk(d, "293_03").execute(b, d, foes[0]);
  await b.drainEvents();
  const v = foes[0];
  b.teams[1].orbs.orb = 5;
  const hp0 = v.hp, dHp0 = d.hp;
  const m = b.trace.length;
  await b.runTurn(v, "NORMAL");
  const tr = since(b, m);
  ok("own skill replaced by Evil Light", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === v.id && t.skill === E.EVIL_LIGHT && t.target === v.id)
    && !tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === v.id && t.skill !== E.EVIL_LIGHT));
  ok("3 onibi paid", b.teams[1].orbs.current === 2, String(b.teams[1].orbs.current));
  ok("Dodomeki untouched", d.hp === dHp0);
  // reference: same hit through the kernel on a twin battle
  const twin = await match([unit(293, 20000, { atk: 5000 })], [unit(220, 300000)]);
  const ref = await hit(twin.b, twin.d, twin.foes[0], E.evilLightBase(twin.d.prop("atk"), twin.foes[0].maxHp, 1), DamageType.INDIRECT);
  ok("indirect hit of Dodomeki, here at the 600% ATK cap", twin.foes[0].maxHp * 0.08 > 5000 * 3.56 && near(hp0 - v.hp, ref.final), `${hp0 - v.hp} vs ${ref.final}`);
  ok("Gaze State gone after Evil Light", !gaze(v));
}

sec("[4] Evil Light short of onibi / unable to act");
{
  const { b, d, foes } = await match([unit(293, 20000)], [unit(220, 300000)]);
  b.teams[0].orbs.orb = 8;
  await sk(d, "293_03").execute(b, d, foes[0]);
  await b.drainEvents();
  const v = foes[0];
  b.teams[1].orbs.orb = 2;
  const hp0 = v.hp, dHp0 = d.hp;
  const m = b.trace.length;
  await b.runTurn(v, "NORMAL");
  const tr = since(b, m);
  ok("2 onibi: action lost (fallback none), nothing paid, no damage", tr.some((t: any) => t.t === "SKILL_FALLBACK" && t.actor === v.id && t.skill === E.EVIL_LIGHT && t.fallback === null)
    && b.teams[1].orbs.current === 2 && v.hp === hp0 && d.hp === dHp0);

  const s = await match([unit(293, 20000)], [unit(220, 300000)]);
  s.b.teams[0].orbs.orb = 8;
  await sk(s.d, "293_03").execute(s.b, s.d, s.foes[0]);
  await s.b.drainEvents();
  s.foes[0].addStatus(StatusBook.get("stun"), s.d.id, 1, 2, [], 1);
  s.b.teams[1].orbs.orb = 5;
  const m2 = s.b.trace.length;
  await s.b.runTurn(s.foes[0], "NORMAL");
  const tr2 = since(s.b, m2);
  ok("stunned: no Evil Light, onibi kept", tr2.some((t: any) => t.t === "ACTION_PREVENTED") && !tr2.some((t: any) => t.skill === E.EVIL_LIGHT) && s.b.teams[1].orbs.current === 5);
}

sec("[5] Eye Flame: all enemies gazed ⇒ basic attack (AI), target's Gaze State +1 turn");
{
  const { b, d, foes } = await match([unit(293, 20000, { spd: 300 })], [unit(220, 300000)]);
  b.teams[0].orbs.orb = 8;
  await sk(d, "293_03").execute(b, d, foes[0]);
  await b.drainEvents();
  const m = b.trace.length;
  await b.runTurn(d, "NORMAL");
  const tr = since(b, m);
  ok("AI chose Eye Flame (all gazed)", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === d.id && t.reason === "BETTING_RULE" && t.chosen === sk(d, "293_01").name));
  ok("Gaze State extended to 2", gaze(foes[0])?.remaining === 2 && tr.some((t: any) => t.t === "STATUS_EXTEND" && t.dst === foes[0].id), String(gaze(foes[0])?.remaining));
  b.teams[1].orbs.orb = 0;
  await b.runTurn(foes[0], "NORMAL");
  ok("still gazed after one bearer turn", gaze(foes[0])?.remaining === 1);
}

sec("[6] AI rule (direct)");
{
  const { b, d, foes } = await match([unit(293, 20000)], [unit(220, 30000), unit(306, 30000)]);
  const rs = (o: number) => { b.teams[0].orbs.orb = o; return E.KIT.ruleSkill!(b, d, costOf(b, d)); };
  ok("no enemy gazed, 2 onibi ⇒ Eyes of Curse", rs(2)?.skill === sk(d, "293_03"));
  ok("1 onibi ⇒ Eye Flame", rs(1)?.skill === sk(d, "293_01"));
  foes[0].addStatus(E.gazeDef(), d.id, 1, 1, [], 1);
  ok("one enemy still free ⇒ Eyes of Curse", rs(5)?.skill === sk(d, "293_03"));
  foes[1].addStatus(E.gazeDef(), d.id, 1, 1, [], 1);
  ok("all enemies gazed ⇒ Eye Flame", rs(5)?.skill === sk(d, "293_01"));
  ok("not another unit", E.KIT.ruleSkill!(b, foes[0], costOf(b, foes[0])) === null);
}

sec("[7] Demon Eyes: 80% per enemy crit, 5 eyes ⇒ free Eyes of Curse, eyes closed");
{
  const { b, d, allies, foes } = await match([unit(293, 2000000), unit(306, 2000000)], [unit(220, 300000, { cri: 100 }), unit(328, 300000)], 5);
  const m = b.trace.length;
  b.teams[0].orbs.orb = 0;
  const N = 60;
  for (let i = 0; i < N; i++) await hit(b, foes[0], allies[1], 100);
  const tr = since(b, m);
  const stacks = tr.filter((t: any) => t.note === "COUNTER_STACK" && t.dst === d.id).length;
  const casts = tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === d.id && t.skill === sk(d, "293_03").name).length;
  ok("success rate ≈ 80%", stacks / N > 0.65 && stacks / N < 0.95, `${stacks}/${N}`);
  ok("one free cast per 5 eyes", casts === Math.floor(stacks / 5), `${casts} casts, ${stacks} eyes`);
  ok("free: no onibi paid", !tr.some((t: any) => t.t === "ORB_PAY" && t.actor === d.id));
  ok("free cast gazes the enemies", foes.every((f: any) => !!gaze(f)));
  const left = Number(d.statuses.find((s: any) => s.def.id === GHOST_EYE_ID)?.stacks ?? 0);
  ok("eyes left = successes mod 5", left === stacks % 5, `${left}`);

  const n = await match([unit(293, 2000000), unit(306, 2000000)], [unit(220, 300000)], 5);
  const m2 = n.b.trace.length;
  for (let i = 0; i < 10; i++) await hit(n.b, n.foes[0], n.allies[1], 100);
  ok("no crit ⇒ no eye", !since(n.b, m2).some((t: any) => t.note === "COUNTER_STACK"));

  const s = await match([unit(293, 2000000), unit(306, 2000000)], [unit(220, 300000, { cri: 100 })], 5);
  s.d.addStatus(sealDef(), s.foes[0].id, 1, 99, [], 1);
  const m3 = s.b.trace.length;
  for (let i = 0; i < 10; i++) await hit(s.b, s.foes[0], s.allies[1], 100);
  ok("sealed passive ⇒ no eye", !since(s.b, m3).some((t: any) => t.note === "COUNTER_STACK"));

  const c = await match([unit(293, 2000000), unit(306, 2000000)], [unit(220, 300000, { cri: 100 })], 7);
  c.d.addStatus(StatusBook.get("stun"), c.foes[0].id, 1, 5, [], 1);
  for (let i = 0; i < 30 && E.eyesOf(c.d) < 5; i++) await hit(c.b, c.foes[0], c.allies[1], 100);
  ok("stunned at 5 eyes: no cast, eyes stay open", E.eyesOf(c.d) === 5 && (c.b.trace as any[]).some((t: any) => t.t === "PASSIVE_BLOCKED" && t.actor === c.d.id) && !gaze(c.foes[0]));
  for (const st of [...c.d.statuses]) if (st.def.id === "stun") c.d.expireStatus(st);
  await hit(c.b, c.foes[0], c.allies[1], 100);
  ok("next enemy crit after the stun ⇒ the cast happens, eyes closed", E.eyesOf(c.d) === 0 && !!gaze(c.foes[0]));
}

sec("[8] Full battle");
{
  const { b, d } = await match([unit(293, 30000, { spd: 150 }), unit(220, 30000), unit(306, 30000)],
    [unit(220, 30000, { cri: 60 }), unit(306, 30000, { cri: 60 }), unit(328, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Eyes of Curse cast", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === d.id && t.skill === sk(d, "293_03").name));
  ok("Gaze State applied", tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === "2933_1" && t.src === d.id));
  ok("a gazed enemy turn becomes Evil Light (cast or lost)", tr.some((t: any) => t.t === "SKILL_REPLACED" && t.by === E.EVIL_LIGHT));
  ok("Dodomeki decides through the hand-written rule", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === d.id && t.reason === "BETTING_RULE"));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, d, foes, installed } = await match([unit(293, 20000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, d, { id: "293_03" })) === false);
  ok("BASE: no rule", E.KIT.ruleSkill!(b, d, costOf(b, d)) === null);
  ok("BASE: compiled IR kept (Demon Eyes 40%, +3 onibi misparse)", sk(d, "293_02").ir.counterCast?.probability === 40 && sk(d, "293_03").ir.orb.gain === 3);
  ok("BASE: no Evil Light handler", !b.bus.hasHandler("betting:293:evil-light") && !gaze(foes[0]));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25e: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
