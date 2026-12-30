// tests/betting-mechanics-24d.ts — pool kit 言灵 399 Kotodama (betting-kotodama.ts), MAX (betting) mode:
//   Righteous Flame (infect, first +1, cap 5, shortfall hit + Silence, bar cap, paid first, turn-end damage,
//   Deceptive Silence, L3 Silence / L5 damage cut on mixed casts), Ink Spirit (Upper Hand, enemy turn ends, >3 onibi
//   gains, RES / DR, Spoken Manifest + Word Shield, blocked while unable to act, sealed passive), Silence immunity,
//   真言奥秘 after-cast (flame + allies' normal-attack ATK), 言动 L5 Silence roll, patches, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-24d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { applyContested } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-kotodama.ts");
const { MISCHIEF_ID, mischiefDef } = await import(R + "compile/betting-koroka274.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t24d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKotodama(e));
  return { b, k, installed, foes: b.teams[1].members as any[], pool: b.teams[1].orbs };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const ref = async (b: any, src: any, dst: any) => {
  const hp = dst.hp;
  const r = await dealDamage(b, { source: src, target: dst, base: src.prop("atk"), rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  dst.hp = hp;
  return r.final;
};
const dmgRows = (tr: any[], src: number, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
const setRf = (pool: any, rf: number, orb: number) => { pool.righteousFire = rf; pool.orb = orb; };
const setInk = (b: any, k: any, n: number) => {
  for (const st of k.statuses.filter((s: any) => s.def.id === E.INK_ID)) k.expireStatus(st);
  if (n > 0) E.inkGain(b, k, n, "test");
  b.pendingEvents = [];
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["399_01", "399_02", "399_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kotodama.ts"));
  ok("no hand-written AI rule (KB: cast skill 3)", !bettingAiRuleOf(399));
  ok("patches: 399_02 '+3 onibi' and status slot removed, 399_03 status slot removed",
    (M7_PATCHES as any)["399_02"]?.patch?.orb?.gain === 0 && (M7_PATCHES as any)["399_03"]?.patch?.statusRefConditionOnly?.[0] === 0);
}

sec("[1] 语罪 L3 Upper Hand: +3 Ink Spirit, +8% RES / 6% DR each");
{
  const { b, k, installed } = await match([unit(399, 30000)], [unit(328, 30000)]);
  ok("installed once for Kotodama", installed.length === 1 && installed[0].entityId === k.id);
  ok("3 Ink Spirit after the battle start", E.inkStacks(k) === 3, String(E.inkStacks(k)));
  ok("RES +24%", near(k.prop("efr"), 0.24), String(k.prop("efr")));
  ok("damage taken −18% (dmgTakenD)", near(k.prop("dmgTakenD"), -0.18), String(k.prop("dmgTakenD")));
  ok("compiled passive gives no onibi", b.teams[0].orbs.orb === b.teams[0].orbs.policy.initialOrb, String(b.teams[0].orbs.orb));
}

sec("[2] Righteous Flame: infect, first +1, cap 5, shortfall hit + Silence");
{
  const { b, k, foes, pool } = await match([unit(399, 30000)], [unit(328, 30000), unit(328, 30000)]);
  setRf(pool, 0, 4);
  let mk = b.trace.length;
  await E.giveRf(b, k, 2, "test");
  ok("first gift: 2 + 1 = 3 points, all infected", pool.righteousFire === 3 && pool.orb === 1, `rf ${pool.righteousFire} orb ${pool.orb}`);
  ok("no shortfall hit while onibi covers it", dmgRows(since(b, mk), k.id).length === 0);
  b.timeline.get(foes[0].id).pos = 10; b.timeline.get(foes[1].id).pos = 90;
  mk = b.trace.length;
  await E.giveRf(b, k, 2, "test");
  const tr = since(b, mk);
  ok("second gift: +2 (no bonus), 1 infected, cap 5", pool.righteousFire === 5 && pool.orb === 0, `rf ${pool.righteousFire} orb ${pool.orb}`);
  const row = tr.find((t: any) => t.t === "RF_GAIN");
  ok("trace: requested 2, added 2, infected 1", row?.requested === 2 && row?.added === 2 && row?.infected === 1, JSON.stringify(row));
  const d = dmgRows(tr, k.id);
  ok("shortfall: one hit on the enemy closest to acting", d.length === 1 && d[0].dst === foes[1].id, JSON.stringify(d.map((t: any) => t.dst)));
  const sil = foes[1].statuses.find((s: any) => s.def.id === "silence");
  ok("shortfall: Silence 1 turn on the bearer's turns", !!sil && sil.remaining === 1 && sil.def.durationPolicy === "TARGET_TURN");
  const r = await ref(b, k, foes[0]);
  ok("shortfall hit = 80% ATK", near(Number(d[0]?.final), 0.8 * r), `${JSON.stringify(d[0]).slice(0, 160)} ref ${r}`);
  mk = b.trace.length;
  await E.giveRf(b, k, 2, "test");
  ok("at 5 points nothing more is added (no hit)", pool.righteousFire === 5 && dmgRows(since(b, mk), k.id).length === 0);
}

sec("[3] Righteous Flame on the bar: paid first, cap shared with onibi, >3 gain ⇒ +2 Ink Spirit");
{
  const { b, k, pool } = await match([unit(399, 30000)], [unit(328, 30000)]);
  setRf(pool, 2, 3);
  ok("canPay counts flame + onibi", pool.canPay(5) && !pool.canPay(6));
  ok("cost paid with flame first", pool.pay(4, "orb", "COST") && pool.righteousFire === 0 && pool.orb === 1, `rf ${pool.righteousFire} orb ${pool.orb}`);
  setRf(pool, 2, 3);
  pool.pay(1, "orb", "DEDUCT");
  ok("a deduction (not a cost) takes real onibi only", pool.righteousFire === 2 && pool.orb === 2);
  setRf(pool, 3, 5);
  setInk(b, k, 0);
  const g = pool.gain(3);
  ok("bar cap: onibi + flame ≤ 8", pool.orb === 5 && g.gained === 0 && g.overflow === 3, JSON.stringify(g));
  ok("no Ink Spirit for a capped gain", E.inkStacks(k) === 0);
  setRf(pool, 0, 2);
  pool.gain(4);
  ok("enemy gains 4 (> 3) ⇒ +2 Ink Spirit", E.inkStacks(k) === 2, String(E.inkStacks(k)));
  setRf(pool, 0, 2);
  pool.gain(3);
  ok("enemy gains exactly 3 ⇒ nothing", E.inkStacks(k) === 2);
  const own = b.teams[0].orbs;
  own.orb = 2; own.gain(4);
  ok("Kotodama's own team gains do not count", E.inkStacks(k) === 2);
}

sec("[4] 诳默 Deceptive Silence and mixed casts (L3 Silence, L5 −30% per point)");
{
  const cast = async (rf: number, orb: number) => {
    const { b, k, foes, pool } = await match([unit(399, 60000)], [unit(328, 30000, { atk: 4000 })]);
    const foe = foes[0];
    const ult = foe.skills.find((s: any) => s.cost > 0 && String(s.ir?.id ?? "").endsWith("_03")) ?? foe.skills.find((s: any) => s.cost > 0);
    setRf(pool, rf, orb);
    const mk = b.trace.length;
    await b.withinResolution({ id: "SKILL:t", type: "SKILL" }, () => ult.execute(b, foe, k));
    await b.drainEvents();
    return { b, k, foe, pool, ult, tr: since(b, mk) };
  };
  const base = await cast(0, 5);
  const d0 = dmgRows(base.tr, base.foe.id).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
  ok("baseline cast deals damage", d0 > 0, String(d0));
  const cost = Number(base.ult.cost);
  const ds = await cast(cost, 0);
  ok("whole cost in flame ⇒ 诳默 (no damage)", dmgRows(ds.tr, ds.foe.id).length === 0 && ds.tr.some((t: any) => t.t === "SKILL_CAST" && t.skill === "诳默" && t.replaces === ds.ult.name));
  ok("诳默 spends the flame", ds.pool.righteousFire === 0 && ds.pool.orb === 0, `rf ${ds.pool.righteousFire}`);
  ok("诳默 triggers no L3 Silence", !ds.foe.statuses.some((s: any) => s.def.id === "silence") && !ds.tr.some((t: any) => String(t.skill ?? "").includes("L3")));
  const mix = await cast(1, 5);
  const d1 = dmgRows(mix.tr, mix.foe.id).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
  ok("mixed cast: 1 flame + onibi paid", mix.pool.righteousFire === 0 && mix.pool.orb === 5 - (cost - 1), `orb ${mix.pool.orb}`);
  ok("mixed cast: damage −30% for 1 point", near(d1, 0.7 * d0), `${d1} vs ${d0}`);
  ok("mixed cast: one L3 Silence roll (40% base)", mix.tr.some((t: any) => String(t.t).startsWith("STATUS_") && String(t.skill ?? "").includes("L3")),
    JSON.stringify(mix.tr.filter((t: any) => String(t.skill ?? "").includes("L3")).map((t: any) => t.t)));
  ok("damage cut note cleared after the cast", !(mix.foe.notes ?? []).some((n: string) => n.startsWith("399:rfCut:")));
}

sec("[5] Enemy turn end: 30% × flame on that enemy, +1 Ink Spirit (non-summon enemies only)");
{
  const { b, k, foes, pool } = await match([unit(399, 30000), unit(328, 30000)], [unit(328, 30000)]);
  const foe = foes[0], ally = b.teams[0].members[1];
  setInk(b, k, 0);
  setRf(pool, 2, 0);
  let mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: foe, type: "NORMAL" }, foe);
  const d = dmgRows(since(b, mk), k.id, foe.id);
  const r = await ref(b, k, foe);
  ok("one hit of 60% ATK (2 points)", d.length === 1 && near(Number(d[0].final), 0.6 * r), `${d[0]?.final} ref ${r}`);
  ok("+1 Ink Spirit", E.inkStacks(k) === 1);
  setRf(pool, 0, 0);
  mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: foe, type: "NORMAL" }, foe);
  ok("no flame ⇒ no hit, Ink Spirit still +1", dmgRows(since(b, mk), k.id).length === 0 && E.inkStacks(k) === 2);
  setRf(pool, 2, 0);
  mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: ally, type: "NORMAL" }, ally);
  ok("an ally's turn end: nothing", dmgRows(since(b, mk), k.id).length === 0 && E.inkStacks(k) === 2);
}

sec("[6] Ink Spirit at 8 ⇒ 言现 Spoken Manifest (+ Word Shield, 115% AoE, 2 flame); blocked while unable to act");
{
  const { b, k, foes, pool } = await match([unit(399, 30000)], [unit(328, 40000), unit(328, 40000)]);
  setInk(b, k, 7);
  setRf(pool, 0, 4);
  const r = await ref(b, k, foes[0]);
  let mk = b.trace.length;
  E.inkGain(b, k, 1, "test");
  await b.drainEvents();
  let tr = since(b, mk);
  ok("言现 cast out of turn", tr.some((t: any) => t.t === "SKILL_CAST" && t.skill === "言现" && t.outOfTurn));
  ok("Ink Spirit consumed", E.inkStacks(k) === 0 && !has(k, E.INK_ID));
  const d = dmgRows(tr, k.id);
  ok("115% on every enemy", d.length === 2 && d.every((t: any) => near(Number(t.final), 1.15 * r)), JSON.stringify(d.map((t: any) => Math.round(t.final))) + " ref " + Math.round(r));
  const sh = tr.find((t: any) => t.t === "SHIELD_APPLY" && t.dst === k.id);
  ok("Word Shield 14% max HP, 2 turns, undispellable", !!sh && near(Number(sh.value), 0.14 * k.maxHp) && sh.duration === 2
    && (k.shields ?? []).some((s: any) => !s.broken && s.dispellable === false), JSON.stringify(sh));
  ok("2 flame given (first gift +1)", pool.righteousFire === 3, String(pool.righteousFire));
  setInk(b, k, 7);
  k.addStatus(StatusBook.get("stun"), foes[0].id, 1, 1, [], 1);
  mk = b.trace.length;
  E.inkGain(b, k, 1, "test");
  await b.drainEvents();
  tr = since(b, mk);
  ok("stunned: no cast, 8 stacks kept", !tr.some((t: any) => t.skill === "言现" && t.t === "SKILL_CAST") && E.inkStacks(k) === 8 && tr.some((t: any) => t.t === "PASSIVE_BLOCKED"));
  for (const st of k.statuses.filter((s: any) => s.def.id === "stun")) k.expireStatus(st);
  mk = b.trace.length;
  E.inkGain(b, k, 1, "test");
  await b.drainEvents();
  ok("next gain once free ⇒ 言现", since(b, mk).some((t: any) => t.t === "SKILL_CAST" && t.skill === "言现") && E.inkStacks(k) === 0);
  setInk(b, k, 0);
  const sealDef = { ...StatusBook.get("silence"), id: "t24d_suppress", name: "压制", suppressPassive: true, preventsSkill: false };
  k.addStatus(sealDef, foes[0].id, 1, 1, [], 1);
  E.inkGain(b, k, 2, "test");
  ok("passive sealed ⇒ no Ink Spirit gain", E.inkStacks(k) === 0);
}

sec("[7] 语罪: immune to Silence");
{
  const { b, k, foes } = await match([unit(399, 30000)], [unit(328, 30000, { efh: 5 })]);
  const mk = b.trace.length;
  await applyContested(b, foes[0], k, StatusBook.get("silence"), 1, 1, [], { skill: "test" });
  await b.drainEvents();
  ok("Silence removed at once", !has(k, "silence"));
  ok("IMMUNE traced (语罪)", since(b, mk).some((t: any) => t.t === "IMMUNE" && t.dst === k.id && t.by === "语罪"));
  // Koroka's Mischief silences under its own id.
  await applyContested(b, foes[0], k, mischiefDef(), 1, 2, [], { skill: "test" });
  await b.drainEvents();
  ok("Mischief (Koroka 274) removed at once", !has(k, MISCHIEF_ID));
}

sec("[8] 真言奥秘 after-cast: 2 flame, allies' normal attacks +30% ATK (2 of her turns)");
{
  const { b, k, foes, pool } = await match([unit(399, 30000), unit(328, 30000)], [unit(328, 30000)]);
  const ally = b.teams[0].members[1];
  setRf(pool, 0, 5);
  const handled = await E.KIT.afterCast!(b, k, sk(k, "399_03").ir);
  ok("after-cast handled", handled === true);
  ok("first gift: 3 flame", pool.righteousFire === 3 && pool.orb === 2, `rf ${pool.righteousFire} orb ${pool.orb}`);
  ok("buff on Kotodama and the ally, 2 turns (her turns)", [k, ally].every((e: any) => e.statuses.some((s: any) => s.def.id === E.BASIC_ATK_ID && s.remaining === 2 && s.def.durationPolicy === "SOURCE_TURN")));
  const atk0 = ally.prop("atk");
  await dispatch(b, EV.SKILL_START, { battle: b, actor: ally, skill: sk(ally, "328_01"), target: foes[0], type: "NORMAL" }, ally);
  const atk1 = ally.prop("atk");
  ok("normal attack: ATK +30% (3000 base ⇒ +900)", near(atk1 - atk0, 900, 0.02), `${atk0} → ${atk1}`);
  await dispatch(b, EV.ACTION_END, { actor: ally, type: "NORMAL" }, ally);
  ok("bonus gone at the action end", ally.prop("atk") === atk0);
  const skill3 = ally.skills.find((s: any) => s.cost > 0);
  await dispatch(b, EV.SKILL_START, { battle: b, actor: ally, skill: skill3, target: foes[0], type: "NORMAL" }, ally);
  ok("a non-basic skill gets nothing", ally.prop("atk") === atk0);
  await dispatch(b, EV.ACTION_END, { actor: ally, type: "NORMAL" }, ally);
}

sec("[9] 言动 L5: 20% base Silence roll on the target");
{
  let landed = 0, rolls = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { b, k, foes } = await match([unit(399, 30000)], [unit(328, 30000)], seed);
    const mk = b.trace.length;
    await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: sk(k, "399_01"), target: foes[0], type: "NORMAL" }, k);
    const tr = since(b, mk).filter((t: any) => String(t.skill ?? "") === "言动·L5");
    if (tr.length) rolls++;
    if (tr.some((t: any) => t.t === "STATUS_APPLY")) landed++;
  }
  ok("a roll every time", rolls === 12, String(rolls));
  ok("lands sometimes, not always", landed > 0 && landed < 12, String(landed));
}

sec("[10] Full battle");
{
  const { b, k } = await match([unit(399, 30000, { spd: 130 }), unit(220, 30000)], [unit(220, 30000), unit(306, 30000), unit(328, 30000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Kotodama casts 真言奥秘", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "真言奥秘"));
  ok("flame given", tr.some((t: any) => t.t === "RF_GAIN" && t.added > 0));
  ok("诳默 happens", tr.some((t: any) => t.t === "SKILL_CAST" && t.skill === "诳默"));
  ok("言现 happens", tr.some((t: any) => t.t === "SKILL_CAST" && t.skill === "言现" && t.actor === k.id));
  ok("bar never above 8", !tr.some((t: any) => t.t === "RF_GAIN" && Number(t.orbAfter) + Number(t.rf) > 8));
}

sec("[11] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed, pool } = await match([unit(399, 30000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: enemy pool not wrapped", !pool.__rf);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, b.teams[0].members[0], { id: "399_03" })) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-24d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
