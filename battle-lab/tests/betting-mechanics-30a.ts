// tests/betting-mechanics-30a.ts — pool kit 神乐&定春 500 Kagura & Sadaharu (betting-kagura-sadaharu500.ts), MAX (betting) mode:
//   wiring + IR patches, basic (40% + 85%, both debuffs, tick, dispel), Umbrella Shield (value, turns, indirect cut, refill,
//   self shield), assist, counterattack (max 4 per turn), bar gain on the marked enemy, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const K = await import(R + "compile/betting-kagura-sadaharu500.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t30a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = K.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => K.isKagura(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type: string) => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const cast = (b: any, e: any, id: string, target: any) => act(b, e, id, target, "PSEUDO_TURN");
const turn = (b: any, e: any, id: string, target: any) => act(b, e, id, target, "NORMAL");
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const rows = (tr: any[], t: string, f: (x: any) => boolean = () => true) => tr.filter((x: any) => x.t === t && f(x));
const dmgOn = (tr: any[], src: any, dst: any) => rows(tr, "DAMAGE", x => x.src === src.id && x.dst === dst.id);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const stOf = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const umb = (e: any) => K.umbrellaOf(e);
const defMul = (def: number) => 300 / (300 + def);
const buff = () => markDef({ id: "t30a:buff", name: "测试增益", category: StatusCategory.BUFF_STATE, dispellable: true, removable: true, desc: "test buff" } as any, StatusBook);
const mark = () => markDef({ id: "t30a:mark", name: "测试印记", category: StatusCategory.BUFF_MARK, dispellable: true, removable: true, desc: "test mark" } as any, StatusBook);
const debuff = (i: number) => markDef({ id: "t30a:debuff" + i, name: "测试减益" + i, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: "test debuff" + i } as any, StatusBook);
const seal = () => markDef({ id: "t30a:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
// Plain units (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(500, 60000, extra), unit(202, 60000), unit(203, 60000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(K.KIT));
  ok("coverage declares all three skills", ["500_01", "500_02", "500_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kagura-sadaharu500.ts"));
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", K.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 500_03 cost 2, no compiled shield / bar", sk(k, "500_03").cost === 2 && !sk(k, "500_03").ir.shield.length && !sk(k, "500_03").ir.timeline.length);
  ok("IR: 500_02 no compiled bar / counter", !sk(k, "500_02").ir.timeline.length && !sk(k, "500_02").ir.counter);
}

sec("[1] Basic: 40% then 85%, Retort, Sadaharu Heavy Strike, dispel");
{
  const { b, k, foes } = await match(RED({ efh: 100000 }), FOES({ efr: 80 }));
  foes[0].addStatus(mark(), foes[0].id, 1, 9, [], 1);
  foes[0].addStatus(buff(), foes[0].id, 1, 9, [], 1);
  const res0 = foes[0].prop("efr");
  let mk = b.trace.length;
  await cast(b, k, "500_01", foes[0]);
  let d = dmgOn(since(b, mk), k, foes[0]);
  ok("hit 1 = 40% ATK at full DEF", near(d[0].applied, 3000 * 0.4 * defMul(400), 1e-3), String(d[0].applied));
  ok("hit 2 = 85% ATK at -20% DEF", d.length === 2 && near(d[1].applied, 3000 * 0.85 * defMul(320), 1e-3), String(d[1]?.applied));
  ok("-50% effect RES", near(foes[0].prop("efr"), res0 - 0.5), `${res0} -> ${foes[0].prop("efr")}`);
  ok("both debuffs 2 turns", stOf(foes[0], K.RETORT_ID)?.remaining === 2 && stOf(foes[0], K.STRIKE_ID)?.remaining === 2);
  ok("one buff status dispelled, the mark stays", !stOf(foes[0], "t30a:buff") && !!stOf(foes[0], "t30a:mark"));
  await cast(b, k, "500_01", foes[0]);
  ok("Retort does not add up", near(foes[0].prop("efr"), res0 - 0.5) && near(foes[0].prop("def"), 320));
  for (let i = 0; i < 3; i++) await cast(b, k, "500_01", foes[0]);
  ok("Heavy Strike capped at 3 stacks", stOf(foes[0], K.STRIKE_ID)?.stacks === 3);
  mk = b.trace.length;
  await turn(b, foes[0], "203_01", k);
  d = rows(since(b, mk), "DAMAGE", x => x.dst === foes[0].id && x.type === DamageType.INDIRECT);
  ok("tick before its turn: 3 x 33% ATK, indirect", d.length === 1 && near(d[0].applied, 3000 * 0.99 * defMul(320), 1e-3), JSON.stringify(d.map((x: any) => x.applied)));
  await turn(b, foes[0], "203_01", k);
  ok("gone after 2 of its turns", !stOf(foes[0], K.RETORT_ID) && !stOf(foes[0], K.STRIKE_ID) && near(foes[0].prop("def"), 400));
  const r2 = await match(RED(), FOES({ efr: 1000000 }));
  await cast(r2.b, r2.k, "500_01", r2.foes[0]);
  ok("resisted by effect RES", !stOf(r2.foes[0], K.RETORT_ID) && !stOf(r2.foes[0], K.STRIKE_ID));
}

sec("[2] Umbrella Shield");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const a = allies[1];
  setOrbs(b, k, 8);
  for (const e of allies) setPos(b, e, GOAL * 0.1);
  await cast(b, k, "500_03", a);
  ok("220% ATK, undispellable, 3 turns", near(umb(a)?.value, 6600) && umb(a).dispellable === false && umb(a).ttl === 3, JSON.stringify(umb(a)));
  ok("2 onibi paid", b.teams[0].orbs.current === 6, String(b.teams[0].orbs.current));
  ok("+30% bar for both, nobody else", near(pos(b, k), GOAL * 0.4) && near(pos(b, a), GOAL * 0.4) && near(pos(b, allies[2]), GOAL * 0.1));
  a.mutateHp("DAMAGE", 5000, "test");
  await cast(b, k, "500_03", a);
  ok("recast fills it up, no second shield", near(umb(a).value, 6600) && a.shields.filter((s: any) => !s.broken).length === 1);
  a.mutateHp("DAMAGE", 5000, "test");
  let mk = b.trace.length;
  await b.damage(foes[0], a, 1000, DamageType.INDIRECT);
  ok("indirect damage -60%", near(rows(since(b, mk), "DAMAGE")[0].absorbed, 1000 * defMul(400) * 0.4, 1e-3), String(rows(since(b, mk), "DAMAGE")[0].absorbed));
  const v0 = umb(a).value;
  umb(a).ttl = 1;
  mk = b.trace.length;
  await cast(b, k, "500_01", foes[1]);
  const dealt = dmgOn(since(b, mk), k, foes[1]).reduce((s: number, x: any) => s + x.applied, 0);
  ok("her damage refills 80% of it and renews 3 turns", near(umb(a).value, v0 + dealt * 0.8, 1e-3) && umb(a).ttl === 3, `${v0} + 0.8 x ${dealt} = ${umb(a).value}`);
  for (let i = 0; i < 4; i++) await cast(b, k, "500_01", foes[1]);
  ok("refill capped at 220% ATK", near(umb(a).value, 6600), String(umb(a).value));
  for (let i = 0; i < 2; i++) await turn(b, a, "202_01", a);
  ok("still there after 2 of the bearer's turns", !!umb(a), String(umb(a)?.ttl));
  await turn(b, a, "202_01", a);
  ok("gone after the 3rd", !umb(a));
  setOrbs(b, k, 0);
  await cast(b, k, "500_03", a);
  ok("onibi-short: no shield", !umb(a));
  const small = await match([unit(500, 60000), unit(202, 60000)], FOES());
  setOrbs(small.b, small.k, 8);
  small.allies[1].maxHp = 1000;
  await cast(small.b, small.k, "500_03", small.allies[1]);
  ok("capped at 200% of the bearer's max HP", near(umb(small.allies[1]).value, 2000));
}

sec("[3] End of her own turn: shield on herself");
{
  const { b, k, foes } = await match(RED(), FOES());
  await cast(b, k, "500_01", foes[0]);
  ok("pseudo turn: none", !umb(k));
  await turn(b, k, "500_01", foes[0]);
  ok("own turn: 220% ATK, 3 full turns left", near(umb(k)?.value, 6600) && umb(k).ttl === 3, String(umb(k)?.ttl));
  const r2 = await match(RED(), FOES());
  r2.k.addStatus(bearerTurnControl("stun"), r2.foes[0].id, 1, 1, [], 1);
  await turn(r2.b, r2.k, "500_01", r2.foes[0]);
  ok("unable to act: none", !umb(r2.k));
  const r3 = await match(RED(), FOES());
  r3.k.addStatus(seal(), r3.foes[0].id, 1, 9, [], 1);
  await turn(r3.b, r3.k, "500_01", r3.foes[0]);
  ok("passive suppression does not stop it (active skill line)", !!umb(r3.k));
}

sec("[4] Assist");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const a = allies[1];
  const assists = async (run: () => Promise<void>) => { const mk = b.trace.length; await run(); return rows(since(b, mk), "ASSIST", x => x.actor === k.id); };
  ok("no shield: none", (await assists(() => turn(b, a, "202_01", foes[1]))).length === 0);
  K.grantUmbrella(b, k, a, "test");
  const got = await assists(() => turn(b, a, "202_01", foes[1]));
  ok("umbrella ally attacks one enemy: basic on the same enemy", got.length === 1 && got[0].target === foes[1].id && !!stOf(foes[1], K.STRIKE_ID));
  ok("outside its turn: none", (await assists(() => cast(b, a, "202_01", foes[1]))).length === 0);
  K.grantUmbrella(b, k, k, "test");
  ok("her own attack: none", (await assists(() => turn(b, k, "500_01", foes[1]))).length === 0);
  k.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  ok("sealed by passive suppression", (await assists(() => turn(b, a, "202_01", foes[1]))).length === 0);
  k.dispel("t30a:seal");
  k.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  ok("stunned: none", (await assists(() => turn(b, a, "202_01", foes[1]))).length === 0);
}

sec("[5] Counterattack");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const a = allies[1];
  const counters = async (e: any, src: any, ids: number[]) => {
    const mk = b.trace.length;
    for (const i of ids) e.addStatus(debuff(i), src.id, 1, 9, [], 1);
    await b.drainEvents();
    return rows(since(b, mk), "COUNTER", x => x.actor === k.id);
  };
  ok("no shield: none", (await counters(a, foes[0], [0])).length === 0);
  K.grantUmbrella(b, k, a, "test");
  const got = await counters(a, foes[1], [1]);
  ok("debuff on an umbrella ally: counterattacks the source", got.length === 1 && got[0].target === foes[1].id);
  ok("debuff from an ally: none", (await counters(a, allies[2], [2])).length === 0);
  a.addStatus(buff(), foes[0].id, 1, 9, [], 1);
  const mk = b.trace.length;
  await b.drainEvents();
  ok("buff: none", rows(since(b, mk), "COUNTER").length === 0);
  ok("max 4 per turn (1 used, 5 more => 3)", (await counters(a, foes[1], [3, 4, 5, 6, 7])).length === 3);
  b.turn++;
  ok("next turn: again", (await counters(a, foes[1], [8])).length === 1);
  a.addStatus(bearerTurnControl("stun"), foes[2].id, 1, 1, [], 1);
  const mk2 = b.trace.length;
  await b.drainEvents();
  ok("control effect: counterattacks", rows(since(b, mk2), "COUNTER", x => x.target === foes[2].id).length === 1);
}

sec("[6] +5% bar on a marked enemy");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const gain = async (run: () => Promise<unknown>) => { setPos(b, k, GOAL * 0.2); await run(); return pos(b, k) / GOAL - 0.2; };
  ok("first basic (not marked yet): none", near(await gain(() => cast(b, k, "500_01", foes[0])), 0));
  ok("her basic on the marked enemy: +5% once for 2 hits", near(await gain(() => cast(b, k, "500_01", foes[0])), 0.05));
  ok("an ally's basic: +5%", near(await gain(() => cast(b, allies[1], "202_01", foes[0])), 0.05));
  ok("unmarked enemy: none", near(await gain(() => cast(b, allies[1], "202_01", foes[1])), 0));
  ok("indirect damage: none", near(await gain(() => b.damage(k, foes[0], 1000, DamageType.INDIRECT)), 0));
  setOrbs(b, k, 8);
  const aoe = await match([unit(500, 60000), unit(215, 60000)], FOES());
  await cast(aoe.b, aoe.k, "500_01", aoe.foes[0]);
  setOrbs(aoe.b, aoe.k, 8);
  setPos(aoe.b, aoe.k, GOAL * 0.2);
  await cast(aoe.b, aoe.allies[1], "215_03", aoe.foes[0]);
  ok("AoE damage: none", dmgOn(aoe.b.trace, aoe.allies[1], aoe.foes[0]).length === 1 && near(pos(aoe.b, aoe.k), GOAL * 0.2));
  setOrbs(aoe.b, aoe.k, 0);
  await cast(aoe.b, aoe.allies[1], "215_03", aoe.foes[0]);
  ok("AoE skill fallen back to the basic: +5%", near(pos(aoe.b, aoe.k), GOAL * 0.25), String(pos(aoe.b, aoe.k) / GOAL));
}

sec("[7] AI target");
{
  const { b, k, allies } = await match([...RED(), unit(205, 60000)], FOES());
  const pick = () => sk(k, "500_03").pickTarget(b, k, b.enemiesOf(0));
  const seen = new Set<number>();
  for (let i = 0; i < 60; i++) seen.add(pick().id);
  ok("random among the 3 allies", seen.size === 3 && !seen.has(k.id), [...seen].join(","));
  K.grantUmbrella(b, k, allies[1], "test");
  seen.clear();
  for (let i = 0; i < 60; i++) seen.add(pick().id);
  ok("never a shielded ally while another has none", seen.size === 2 && !seen.has(allies[1].id), [...seen].join(","));
  for (const e of allies) K.grantUmbrella(b, k, e, "test");
  ok("all shielded: still an ally", pick().teamId === 0);
}

sec("[8] Full battle");
{
  const { b, k } = await match([unit(500, 30000, { spd: 130, efh: 100 }), unit(202, 30000, { atk: 5000 }), unit(203, 30000)],
    [unit(203, 30000), unit(215, 30000, { efh: 200 }), unit(202, 30000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, `winner ${b.winner}, turn ${b.turn}`);
  ok("AI casts the shield skill by its KB rule", tr.some(x => x.t === "AI_DECISION" && x.actor === k.id && x.chosen === "全力以赴" && x.reason === "UNCONDITIONAL_RULE"));
  ok("target rule applied", tr.some(x => x.t === "AI_TARGET" && x.actor === k.id && x.skill === "全力以赴" && String(x.rule).startsWith("神乐&定春")));
  for (const t of ["ASSIST", "COUNTER"]) ok(t + " happened", rows(tr, t, x => x.actor === k.id).length > 0, String(rows(tr, t, x => x.actor === k.id).length));
  ok("bar gains, refills", rows(tr, "TIMELINE_SHIFT", x => x.id === k.id && x.skill === "守护必达").length > 0 && rows(tr, "SHIELD_REFRESH", x => x.src === k.id).length > 0);
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:500:assist:" + k.id));
  ok("hooks inert", K.KIT.damageHook!(sk(k, "500_01").ir) === null && !(await K.KIT.afterCast!(b, k, sk(k, "500_03").ir, k)) && K.KIT.target!(k, sk(k, "500_03").ir, [k]) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
