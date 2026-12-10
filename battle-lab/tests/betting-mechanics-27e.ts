// tests/betting-mechanics-27e.ts — pool kit 福悦座敷童子 565 Fortunegiver Zashiki (betting-fortunegiver-zashiki.ts), MAX
//   (betting) mode: wiring + IR patches, Soul Fire Calamity Cleansing (min(3) onibi, +2 Good Fortune per onibi, Guard,
//   turn-end extra Playful Gacha + 3 onibi), Accumulated Fortune (ally onibi, sealed by passive suppression), Good
//   Fortune thresholds / cap / control skip, the Daruma effects, Guard numbers, Great Fortune resist bar, basic L5,
//   KB AI (compiled), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-27e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const Z = await import(R + "compile/betting-fortunegiver-zashiki.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t27e" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = Z.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const z = b.teams[0].members.find((e: any) => Z.isFortunegiver(e));
  return { b, z, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const fx = (e: any, id: string, prop: string) => (st(e, id)?.effects ?? []).filter((x: any) => x.prop === prop).reduce((s: number, x: any) => s + x.value, 0);
const gachas = (tr: any[]) => tr.filter((t: any) => t.t === "SUBCAST" && t.skill === "童趣扭蛋");
const fixRng = (b: any, v: number) => { const old = b.rng.next.bind(b.rng); b.rng.next = () => v; return () => { b.rng.next = old; }; };
// Plain units (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(565, 60000, extra), unit(202, 30000), unit(203, 30000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(Z.KIT));
  ok("coverage declares all three skills", ["565_01", "565_02", "565_03"].every(id => bettingKitSkillOf(id)?.module === "betting-fortunegiver-zashiki.ts"));
  const { b, z, installed } = await match(RED(), FOES3());
  ok("installed once for Fortunegiver", installed.length === 1 && installed[0].entityId === z.id);
  const nHandlers = (b.bus as any).handlers.length;
  ok("install idempotent", Z.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === nHandlers);
  ok("IR: 565_01 125% (compiled, kept)", sk(z, "565_01").ir.damage[0].ratioMax === 125);
  ok("IR: 565_02 no +1 onibi", sk(z, "565_02").ir.orb.gain === 0);
  ok("IR: 565_03 orb 0/0, compiled statuses condition-only", sk(z, "565_03").ir.orb.gain === 0 && sk(z, "565_03").ir.orb.cost === 0
    && JSON.stringify(sk(z, "565_03").ir.statusRefConditionOnly) === "[0,1]");
  ok("no AI hand-written rule (compiled KB row kept)", !Z.KIT.ruleSkill);
}

sec("[1] Soul Fire Calamity Cleansing: min(3) onibi, +2 stacks each, Guard");
{
  const { b, z, allies, foes } = await match(RED(), FOES3());
  const costOf = (n: number) => { setOrbs(b, z, n); return Z.KIT.cost!(b, z, sk(z, "565_03"), 0); };
  ok("cost hook: 5 => 3, 2 => 2, 0 => 0 (skill and IR)", costOf(5) === 3 && costOf(2) === 2 && costOf(0) === 0
    && (setOrbs(b, z, 7), Z.KIT.cost!(b, z, sk(z, "565_03").ir, 0) === 3));
  ok("cost hook ignores her basic", Z.KIT.cost!(b, z, sk(z, "565_01"), 0) === 0);
  setOrbs(b, z, 5);
  let mk = b.trace.length;
  await cast(b, z, "565_03", allies[1]);
  ok("5 onibi: pays 3, +6 Good Fortune", orbs(b, z) === 2 && Z.fortuneOf(z) === 6, JSON.stringify({ orbs: orbs(b, z), f: Z.fortuneOf(z) }));
  ok("no compiled 5652_1 / 5653_1 on allies", !allies.some((a: any) => has(a, "5652_1") || has(a, "5653_1")));
  ok("Guard on every ally, +30% effect RES, SOURCE_TURN 2 (the test's pseudo-turn cast ticks nothing)", allies.every((a: any) => has(a, Z.GUARD_ID) && near(fx(a, Z.GUARD_ID, "efr"), 0.3)
    && st(a, Z.GUARD_ID).remaining === 2 && st(a, Z.GUARD_ID).def.durationPolicy === "SOURCE_TURN"));
  ok("no turn end in a pseudo turn => no extra gacha", gachas(since(b, mk)).length === 0);
  mk = b.trace.length;
  await cast(b, z, "565_03", allies[1]);
  ok("2 onibi: pays 2, +4", orbs(b, z) === 0 + 0 && Z.fortuneOf(z) === 10, JSON.stringify({ orbs: orbs(b, z), f: Z.fortuneOf(z) }));
  mk = b.trace.length;
  await cast(b, z, "565_03", allies[1]);
  const tr = since(b, mk);
  ok("0 onibi: castable (no fallback), no stacks", !tr.some((t: any) => t.t === "SKILL_FALLBACK") && tr.some((t: any) => t.t === "SKILL_CAST" && t.skill === "魂火除厄")
    && Z.fortuneOf(z) === 10);
  // Own turn: turn-end extra gacha + 3 onibi.
  setOrbs(b, z, 4);
  mk = b.trace.length;
  await cast(b, z, "565_03", allies[1], "NORMAL");
  const t2 = since(b, mk);
  const g = gachas(t2).filter((x: any) => x.clause !== "福运·15层");   // 10 + 6 also crosses 15
  ok("own turn end: one extra Playful Gacha", g.length === 1 && g[0].clause === "魂火除厄·回合结束", JSON.stringify(g.map((x: any) => x.clause)));
  ok("own turn end: +3 onibi through gainOrbs (4 - 3 + 3 = 4)", orbs(b, z) === 4 && t2.some((t: any) => t.t === "ORB_GAIN" && t.skill === "童趣扭蛋·L5" && t.requested === 3));
  ok("Guard ticked once at her turn end (1 left)", st(allies[1], Z.GUARD_ID)?.remaining === 1);
  const own = Z.BASE_DARUMA.map((k: string) => st(z, (Z.DARUMA_ID as any)[k])).find(Boolean);
  ok("Daruma granted at her own turn end keeps 2 of her turns after the tick", own?.remaining === 2, String(own?.remaining));
  await cast(b, foes[0], "203_01", allies[1], "NORMAL");
  ok("Guard survives an enemy turn", has(allies[1], Z.GUARD_ID));
  setOrbs(b, z, 0);
  await cast(b, z, "565_01", foes[0], "NORMAL");
  ok("Guard gone after her next turn (维持 1 turn)", !has(allies[1], Z.GUARD_ID));
  // Onibi cap respected by the turn-end gain.
  setOrbs(b, z, 8);
  await cast(b, z, "565_03", allies[1], "NORMAL");
  ok("8 onibi: 8 - 3 + 3 = 8 (cap 8)", orbs(b, z) === 8, String(orbs(b, z)));
  // Controlled at turn end: no extra gacha.
  const r2 = await match(RED(), FOES3());
  setOrbs(r2.b, r2.z, 3);
  await cast(r2.b, r2.z, "565_03", r2.allies[1]);
  r2.z.addStatus(bearerTurnControl("stun"), r2.foes[0].id, 1, 3, [], 1);
  const mk2 = r2.b.trace.length;
  await r2.b.bus.dispatch("TURN_END", { actor: r2.z, type: "NORMAL" }, r2.z.id, r2.z.teamId, (id: number) => r2.b.teamOf(id));
  ok("stunned at the end of the casting turn: no gacha, no onibi", gachas(since(r2.b, mk2)).length === 0 && orbs(r2.b, r2.z) === 0
    && since(r2.b, mk2).some((t: any) => t.t === "PASSIVE_SKIPPED"));
}

sec("[2] Accumulated Fortune: other allies' onibi");
{
  const { b, z, allies, foes } = await match(RED(), FOES3());
  const ally = allies.find((a: any) => a !== z && a.skills.some((s: any) => s.cost > 0));
  const paid = ally.skills.find((s: any) => s.cost > 0);
  setOrbs(b, z, 8);
  await b.runPseudoTurn(ally, "PSEUDO_TURN", { skill: paid, target: foes[0] });
  await b.drainEvents();
  ok("ally pays " + paid.cost + " => +" + paid.cost + " Good Fortune", Z.fortuneOf(z) === paid.cost, String(Z.fortuneOf(z)));
  const f0 = Z.fortuneOf(z);
  const efoe = foes.find((f: any) => f.skills.some((s: any) => s.cost > 0));
  if (efoe) {
    gainOrbs(b, efoe, efoe.teamId, 8, "test");
    await b.runPseudoTurn(efoe, "PSEUDO_TURN", { skill: efoe.skills.find((s: any) => s.cost > 0), target: allies[1] });
    await b.drainEvents();
    ok("enemy spending => nothing", Z.fortuneOf(z) === f0);
  }
  setOrbs(b, z, 3);
  await cast(b, z, "565_03", allies[1]);
  ok("her own S3 payment counts only 2 per onibi (not +1 passive)", Z.fortuneOf(z) === f0 + 6, String(Z.fortuneOf(z)));
  const seal = markDef({ id: "t27e:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  z.addStatus(seal, foes[1].id, 1, 5, [], 1);
  const f1 = Z.fortuneOf(z);
  setOrbs(b, z, 8);
  await b.runPseudoTurn(ally, "PSEUDO_TURN", { skill: paid, target: foes[0] });
  await b.drainEvents();
  ok("passive suppression seals the ally gain", Z.fortuneOf(z) === f1);
  // Effective Exclusively: a second Fortunegiver (higher id) gains nothing.
  const m2 = await match([unit(565, 60000), unit(565, 60000), unit(202, 30000)], FOES3());
  const [za, zb] = m2.allies.filter((e: any) => Z.isFortunegiver(e)).sort((a: any, c: any) => a.id - c.id);
  setOrbs(m2.b, za, 8);
  await cast(m2.b, za, "565_03", m2.allies[2]);
  ok("duplicate: only the lowest-id one gains from the other's 3 onibi", Z.fortuneOf(za) === 6 && Z.fortuneOf(zb) === 3 * 0, JSON.stringify([Z.fortuneOf(za), Z.fortuneOf(zb)]));
  setOrbs(m2.b, zb, 8);
  await cast(m2.b, zb, "565_03", m2.allies[2]);
  ok("…and the other's payment feeds the lowest-id one", Z.fortuneOf(za) === 9 && Z.fortuneOf(zb) === 6, JSON.stringify([Z.fortuneOf(za), Z.fortuneOf(zb)]));
}

sec("[3] Good Fortune: every 15 => Playful Gacha, base pool, rare rolls, cap, control");
{
  const { b, z, allies, foes } = await match(RED(), FOES3());
  const undo = fixRng(b, 0.5);
  let mk = b.trace.length;
  await Z.addFortune(b, z, 14, "test");
  ok("14 stacks: no gacha", gachas(since(b, mk)).length === 0);
  await Z.addFortune(b, z, 1, "test");
  let g = gachas(since(b, mk));
  ok("15th stack: one gacha, initial RES 0 => Blessing Daruma (red) first", g.length === 1 && g[0].variant === "招福达摩", JSON.stringify(g.map((x: any) => x.variant)));
  ok("red: every ally -30% damage taken, 2 bearer turns", allies.every((a: any) => near(fx(a, Z.DARUMA_ID.red, "dmgTakenD"), -0.3) && st(a, Z.DARUMA_ID.red).remaining === 2
    && st(a, Z.DARUMA_ID.red).def.durationPolicy === "TARGET_TURN"));
  mk = b.trace.length;
  await Z.addFortune(b, z, 30, "test");
  g = gachas(since(b, mk));
  ok("+30 => two gachas, the other two base Darumas", g.length === 2 && new Set(g.map((x: any) => x.variant)).size === 2 && !g.some((x: any) => x.variant === "招福达摩"),
    JSON.stringify(g.map((x: any) => x.variant)));
  ok("white: +15% dealt / -15% taken; blue: +60% effect RES", allies.every((a: any) => near(fx(a, Z.DARUMA_ID.white, "dmgDealtB"), 0.15)
    && near(fx(a, Z.DARUMA_ID.white, "dmgTakenD"), -0.15) && near(fx(a, Z.DARUMA_ID.blue, "efr"), 0.6)));
  mk = b.trace.length;
  await Z.addFortune(b, z, 15, "test");
  ok("pool refilled after all three", gachas(since(b, mk)).length === 1 && Z.usedBase(z).length === 1);
  undo();
  // Rare rolls.
  let restore = fixRng(b, 0.05);
  mk = b.trace.length;
  ok("roll 0.05 => Procession Daruma", (await Z.playGacha(b, z, "test")) === "black");
  ok("Procession: all three base + 30% dealt on every ally", allies.every((a: any) => near(fx(a, Z.DARUMA_ID.black, "dmgDealtB"), 0.3)
    && has(a, Z.DARUMA_ID.red) && has(a, Z.DARUMA_ID.white) && has(a, Z.DARUMA_ID.blue)));
  ok("no Morph from Procession", !foes.some((f: any) => has(f, "morph")));
  restore();
  restore = fixRng(b, 0.005);
  ok("roll 0.005 => Fortune Daruma", (await Z.playGacha(b, z, "test")) === "fortune");
  restore();
  ok("Fortune Daruma: Morph (bearer turns, 2) on every enemy", foes.every((f: any) => has(f, "morph") && st(f, "morph").def.durationPolicy === "TARGET_TURN"
    && st(f, "morph").remaining === 2), JSON.stringify(foes.map((f: any) => st(f, "morph")?.remaining ?? null)));
  // Cap: 75 => Fortune Daruma and clear.
  const c = await match(RED(), FOES3({ efr: 0 }));
  const undo2 = fixRng(c.b, 0.5);
  await Z.addFortune(c.b, c.z, 60, "test");
  ok("60 stacks after 4 gachas, none capped", Z.fortuneOf(c.z) === 60);
  mk = c.b.trace.length;
  await Z.addFortune(c.b, c.z, 20, "test");
  g = gachas(since(c.b, mk));
  ok("reaching 75 => Fortune Daruma (L5) and stacks cleared", g.length === 1 && g[0].variant === "福运达摩" && g[0].capped === true && Z.fortuneOf(c.z) === 0,
    JSON.stringify({ g: g.map((x: any) => x.variant), f: Z.fortuneOf(c.z) }));
  mk = c.b.trace.length;
  await Z.addFortune(c.b, c.z, 15, "test");
  ok("count restarts after the clear (15 => gacha)", gachas(since(c.b, mk)).length === 1 && Z.fortuneOf(c.z) === 15);
  undo2();
  // Controlled: gacha skipped (lost), stacks kept.
  const d = await match(RED(), FOES3());
  d.z.addStatus(bearerTurnControl("stun"), d.foes[0].id, 1, 3, [], 1);
  mk = d.b.trace.length;
  await Z.addFortune(d.b, d.z, 15, "test");
  ok("stunned: no gacha, 15 stacks kept", gachas(since(d.b, mk)).length === 0 && Z.fortuneOf(d.z) === 15);
  for (const s of [...d.z.statuses]) if (s.def.id === "stun") d.z.expireStatus(s);
  mk = d.b.trace.length;
  await Z.addFortune(d.b, d.z, 14, "test");
  ok("the skipped gacha is not caught up (29: none)", gachas(since(d.b, mk)).length === 0);
  // Initial effect RES > 50% => Great Fortune first.
  const e = await match(RED({ efr: 60 }), FOES3());
  const undo3 = fixRng(e.b, 0.5);
  ok("initial effect RES 60% => Great Fortune Daruma first", Z.initialEfr(e.z) > 0.5 && (await Z.playGacha(e.b, e.z, "test")) === "blue");
  undo3();
}

sec("[4] Good Fortune: Guard and Great Fortune bar");
{
  const big = [unit(203, 900000, { atk: 60000, spd: 50 }), weak(205, 800000), weak(202, 700000)];
  const { b, z, allies, foes } = await match(RED(), big);
  const target = allies[2];
  let hp0 = target.hp;
  await cast(b, foes[0], "203_01", target);
  const plain = hp0 - target.hp;
  target.hp = target.maxHp;
  ok("test hit > 30% of the target's max HP", plain > 0.3 * target.maxHp, (plain / target.maxHp).toFixed(3));
  setOrbs(b, z, 0);
  await cast(b, z, "565_03", allies[1]);
  setPos(b, target, GOAL * 0.2);
  hp0 = target.hp;
  await cast(b, foes[0], "203_01", target);
  ok("Guard: that hit -35%", near(hp0 - target.hp, plain * 0.65, 1e-3), JSON.stringify({ got: hp0 - target.hp, want: plain * 0.65 }));
  ok("Guard consumed, bearer +30% bar", !has(target, Z.GUARD_ID) && near(pos(b, target), GOAL * 0.5, 1e-6), String(pos(b, target) / GOAL));
  // Small hit: Guard kept.
  const s = await match(RED(), FOES3());
  setOrbs(s.b, s.z, 0);
  await cast(s.b, s.z, "565_03", s.allies[1]);
  const t2 = s.allies[2];
  const h0 = t2.hp;
  await cast(s.b, s.foes[0], "203_01", t2);
  ok("small hit: no reduction, Guard kept", h0 - t2.hp > 0 && has(t2, Z.GUARD_ID));
  // Great Fortune: first resist => +30% bar once.
  const r = await match([unit(565, 60000), unit(202, 30000, { efr: 1000000 }), unit(203, 30000)], FOES3({ efh: 0 }));
  const ally = r.allies[1];
  ally.addStatus(StatusBook.get(Z.DARUMA_ID.blue), r.z.id, 1, 2, [{ prop: "efr", value: 0.6, mode: "FIXED" }], 1);
  setPos(r.b, ally, GOAL * 0.1);
  // A real contest: 1% base chance vs 1,000,000% effect RES, repeated until the kernel reports a resist.
  let landed = false, resisted = false;
  for (let i = 0; i < 400 && !resisted; i++) {
    landed = await applyContested(r.b, r.foes[0], ally, bearerTurnControl("silence"), 0.01, 1, [], { skill: "test" }) || landed;
    resisted = (r.b.trace as any[]).some((t: any) => t.t === "STATUS_RESIST" && t.dst === ally.id);
  }
  ok("resisted silence => +30% bar", !landed && resisted && near(pos(r.b, ally), GOAL * 0.4, 1e-6), JSON.stringify({ landed, resisted, pos: pos(r.b, ally) / GOAL }));
  let again = false;
  for (let i = 0; i < 400 && !again; i++) {
    const n0 = (r.b.trace as any[]).filter((t: any) => t.t === "STATUS_RESIST" && t.dst === ally.id).length;
    await applyContested(r.b, r.foes[0], ally, bearerTurnControl("silence"), 0.01, 1, [], { skill: "test" });
    again = (r.b.trace as any[]).filter((t: any) => t.t === "STATUS_RESIST" && t.dst === ally.id).length > n0;
  }
  ok("only once per Great Fortune buff", again && near(pos(r.b, ally), GOAL * 0.4, 1e-6), String(pos(r.b, ally) / GOAL));
}

sec("[5] Daruma Strike L5: +2 Good Fortune");
{
  const { b, z, foes } = await match(RED(), FOES3());
  setOrbs(b, z, 0);
  await cast(b, z, "565_01", foes[0]);
  ok("+2 after the basic", Z.fortuneOf(z) === 2);
}

sec("[6] Full battle");
{
  const { b, z } = await match([unit(565, 60000, { spd: 150 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === z.id);
  ok("AI: always Soul Fire Calamity Cleansing (KB row)", dec.length > 0 && dec.every((x: any) => x.chosen === "魂火除厄"), [...new Set(dec.map((x: any) => x.chosen))].join(","));
  ok("cost 3 shown to the AI when onibi >= 3", dec.some((x: any) => x.orbs >= 3 && x.rules?.[0]?.cost === 3));
  ok("Playful Gachas ran (turn end and 15-stack)", gachas(tr).some((x: any) => x.clause === "魂火除厄·回合结束") && gachas(tr).some((x: any) => x.clause === "福运·15层"));
  ok("onibi never above the cap", tr.filter((x: any) => x.t === "ORB_GAIN").every((x: any) => x.after <= 8));
  ok("no fallback for her skill 3", !tr.some((x: any) => x.t === "SKILL_FALLBACK" && x.actor === z.id));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, z, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:565:ally-onibi:" + z.id) && !b.bus.hasHandler("betting:565:guard"));
  ok("BASE: hooks inert", Z.KIT.cost!(b, z, sk(z, "565_03"), 0) === 0 && (await Z.KIT.afterCast!(b, z, sk(z, "565_03").ir)) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-27e: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
