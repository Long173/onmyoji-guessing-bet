// tests/betting-mechanics-28a.ts — pool kit 泷 561 Taki (betting-taki561.ts), MAX (betting) mode:
//   wiring + IR patches, Vigilance (opening 4, cast stacks, cap), Pact of Taki shield, crit-damage cut, Decisive Moment
//   (initial DEF true damage, stacks, souls / passives suppressed), Escort (cost, bar, no-onibi turn, one bearer, 2 turns),
//   hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-28a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-taki561.ts");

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
async function match(red: any[], blue: any[], o: { seed?: number; startup?: boolean; traceLevel?: string } = {}) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28a" }, red, blue } as any, { seed: o.seed ?? 1, traceLevel: (o.traceLevel ?? "FULL") as any });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (o.startup !== false) await b.runStartup();
  return { b, t: b.teams[0].members.find((e: any) => M.isTaki561(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const moments = (tr: any[]) => tr.filter((x: any) => x.t === "DAMAGE" && x.breakdown?.skill === "决荡时刻");
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const pacts = (e: any) => (e.shields ?? []).filter((s: any) => !s.broken && String(s.id).includes("bet561pact"));
const escort = (e: any) => e.statuses.find((s: any) => s.def.id === M.ESCORT_ID);
const setVig = (t: any, n: number) => setStackedStatus(t, StatusBook.get(M.VIGILANCE_ID), n, 4, t.id, []);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(561, 40000, { def: 900, cri: 48, ...extra }), unit(202, 30000), unit(203, 30000)];
const HIT = { atk: 3000, def: 400 };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["561_01", "561_02", "561_03"].every(id => bettingKitSkillOf(id)?.module === "betting-taki561.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(561) === "betting-taki561.ts" && !!M.KIT.ruleSkill);
  const { b, t, installed } = await match(RED(), FOES3());
  ok("installed once for Taki", installed.length === 1 && installed[0].entityId === t.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: 561_01 125% (compiled, kept)", sk(t, "561_01").ir.damage[0].ratioMax === 125);
  ok("IR: inert slots condition-only, both cost 2", sk(t, "561_02").ir.statusRefConditionOnly.length === 2
    && sk(t, "561_03").ir.statusRefConditionOnly.length === 1 && sk(t, "561_02").cost === 2 && sk(t, "561_03").cost === 2);
}

sec("[1] Vigilance and Pact of Taki");
{
  const { b, t, foes } = await match(RED(), FOES3());
  ok("battle start: 4 stacks, 1 spent on the Pact", M.vigilance(t) === 3 && pacts(t).length === 1, String(M.vigilance(t)));
  ok("Pact = 15% initial HP (96800)", near(pacts(t)[0].value, 96800 * 0.15), String(pacts(t)[0]?.value));
  await b.runPseudoTurn(foes[0], "NORMAL", { skill: sk(foes[0], "203_01"), target: t });
  ok("an unbroken Pact spends no more stacks", M.vigilance(t) === 3 && pacts(t).length === 1);
  const hit = (base: number) => dealDamage(b, { source: foes[0], target: t, base, rate: 1, type: DamageType.TRUE, skillTag: "t28a" } as any);
  const hp0 = t.hp, left = pacts(t)[0].value;
  await hit(left + 100);
  ok("broken Pact: excess reaches HP, next Pact opens", near(hp0 - t.hp, 100, 1e-3) && M.vigilance(t) === 2 && pacts(t).length === 1 && near(pacts(t)[0].value, 14520));
  await hit(14520); await hit(14520);
  ok("stacks run out", M.vigilance(t) === 0 && pacts(t).length === 1);
  await hit(14520);
  ok("no stack => no Pact", pacts(t).length === 0);
  ok("cast stacks: 0% => 1, 39% => 1, 40% => 2, 48% => 2, 88% => 3, 120% => 4, 128% => 4",
    [0, .39, .4, .48, .88, 1.2, 1.28].map(c => M.castStacks({ base: { cri: c } } as any)).join() === "1,1,2,2,3,4,4");
  setOrbs(b, t, 8);
  await act(b, t, "561_02", t);
  ok("cast at 48% Crit: +2, one opens the Pact, 2 onibi", M.vigilance(t) === 1 && pacts(t).length === 1 && b.teams[0].orbs.current === 6, String(M.vigilance(t)));
  await act(b, t, "561_02", t); await act(b, t, "561_02", t);
  ok("cap 4", M.vigilance(t) === 4, String(M.vigilance(t)));
  setVig(t, 0); setOrbs(b, t, 0);
  await act(b, t, "561_02", foes[0]);
  ok("onibi-short: no Vigilance", M.vigilance(t) === 0);
}

sec("[2] Vigilance: enemy crit damage on allies");
{
  ok("pure: 250% with 1 / 2 / 4 stacks (initial 250%) => 210 / 170 / 100",
    near(M.reducedCrit(2.5, 1, 2.5), 2.1) && near(M.reducedCrit(2.5, 2, 2.5), 1.7) && near(M.reducedCrit(2.5, 4, 2.5), 1));
  ok("pure: cap 80% of the initial crit damage (400% now, 150% initial, 4 stacks => 280%)", near(M.reducedCrit(4, 4, 1.5), 2.8));
  const { b, t, foes, allies } = await match(RED(), FOES3({ ...HIT, cri: 100, crid: 300 }));
  const hit = async (dst: any, src = foes[0], type = DamageType.NORMAL) => dealDamage(b, { source: src, target: dst, base: 1000, rate: 1, type, skillTag: "t28a" } as any);
  setVig(t, 0);
  const full = (await hit(allies[1])).final;
  setVig(t, 2);
  const cut = await hit(allies[1]);
  ok("ally: 300% => 220% with 2 stacks", near(cut.final / full, 2.2 / 3) && near(cut.critMultiplier, 2.2), (cut.final / full).toFixed(4));
  ok("stacks are not consumed by the cut", M.vigilance(t) === 2);
  ok("Taki himself protected too", near((await hit(t)).critMultiplier, 2.2));
  const mine = await hit(foes[1], foes[0]);
  ok("enemy hit by its own side: untouched", near(mine.critMultiplier, 3));
  ok("true damage (no crit) untouched", near((await hit(allies[1], foes[0], DamageType.TRUE)).final, 1000));
  t.alive = false;
  ok("Taki dead: no cut", near((await hit(allies[1])).critMultiplier, 3));
}

sec("[3] Decisive Moment");
{
  const { b, t, foes, allies } = await match(RED(), FOES3());
  setOrbs(b, t, 8);
  t.addModifier?.({ prop: "def", value: 5000, mode: "FIXED", source: "t28a" });
  let mk = b.trace.length;
  await act(b, t, "561_03", foes[0]);
  let d = moments(since(b, mk));
  ok("3 stacks: 900 x 450% true damage on every enemy once (initial DEF)", d.length === 3 && d.every((x: any) => x.type === "TRUE" && near(x.final, 4050, 1)), JSON.stringify(d.map((x: any) => x.final)));
  ok("no compiled ATK hit left", since(b, mk).filter((x: any) => x.t === "DAMAGE" && x.src === t.id).length === 3);
  ok("Escort on 1 ally other than Taki, 2 turns, TARGET_TURN", [allies[1], allies[2]].filter(escort).length === 1 && !escort(t)
    && [allies[1], allies[2]].map(escort).find(Boolean).remaining === 2 && StatusBook.get(M.ESCORT_ID).durationPolicy === "TARGET_TURN");
  setVig(t, 0); mk = b.trace.length;
  await act(b, t, "561_03", foes[0]);
  ok("0 stacks: 900 x 150%", moments(since(b, mk)).every((x: any) => near(x.final, 1350, 1)));
  // souls / passives of the enemies do not react, the ones of Taki's side do; triggersSoul off
  const seen: string[] = [];
  for (const [who, e] of [["foe", foes[0]], ["ally", allies[1]]] as any) for (const source of ["SOUL", "PASSIVE"])
    b.bus.register({ id: "t28a:" + who + source, ownerId: e.id, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: source === "PASSIVE", source, fn: async (c: any) => { seen.push(who + source + c.result.triggersSoul); } });
  await act(b, t, "561_03", foes[0]);
  ok("enemy souls and passives silent, own souls flagged off", !seen.some(s => s.startsWith("foe")) && seen.includes("allySOULfalse"), [...new Set(seen)].join());
  setOrbs(b, t, 8); seen.length = 0;
  await act(b, t, "561_01", foes[0]);
  ok("suppression ends with the cast", seen.includes("foeSOULtrue") && seen.includes("foePASSIVEtrue"));
  for (const a of allies) { const s = escort(a); if (s) a.expireStatus(s); }
  setOrbs(b, t, 0); mk = b.trace.length;
  await act(b, t, "561_03", foes[0]);
  ok("onibi-short: no Escort, no Decisive Moment", !allies.some(escort) && moments(since(b, mk)).length === 0);
}

sec("[4] Escort");
{
  const { b, t, foes, allies } = await match(RED(), FOES3());
  const [, a, c] = allies;   // 202 Kitsune, 203 Chochin Obake
  const paid = a.skills.find((s: any) => s.cost > 0 && s.ir.damage.length);
  const cost0 = bettingCostOf(b, a, paid);
  M.grantEscort(b, t, a);
  ok("cost -2 (min 0), basic stays 0, others unchanged", bettingCostOf(b, a, paid) === Math.max(0, cost0 - 2) && bettingCostOf(b, a, sk(a, "202_01")) === 0
    && M.KIT.cost!(b, a, null, 1) === 0 && M.KIT.cost!(b, a, null, 3) === 1 && M.KIT.cost!(b, c, null, 3) === 3, cost0 + " => " + bettingCostOf(b, a, paid));
  setPos(b, t, GOAL * 0.3); setOrbs(b, a, 8);
  await act(b, a, paid.ir.id, foes[0]);
  ok("bearer's skill => Taki +15% bar", near(pos(b, t), GOAL * 0.45, 1e-3), String(pos(b, t) / GOAL));
  setPos(b, t, GOAL * 0.3);
  await act(b, a, "202_01", foes[0]);
  ok("bearer's basic => nothing", near(pos(b, t), GOAL * 0.3));
  await act(b, c, "203_01", foes[0]);
  ok("pseudo turns never trigger the Decisive Moment", moments(b.trace).length === 0);

  let mk = b.trace.length;
  await act(b, a, "202_01", foes[0], "NORMAL");
  ok("bearer's turn without onibi => Decisive Moment once (3 stacks, 4050)", moments(since(b, mk)).length === 3 && moments(since(b, mk)).every((x: any) => near(x.final, 4050, 1)));
  ok("Escort 1 turn left", escort(a)?.remaining === 1);
  mk = b.trace.length;
  await act(b, c, "203_01", foes[0], "NORMAL");
  ok("another ally's turn => nothing", moments(since(b, mk)).length === 0 && escort(a)?.remaining === 1);
  b.teams[0].orbs.gain(8);
  mk = b.trace.length;
  const real = paid.cost; paid.ir.cost = 3; paid.cost = 3;   // 3 - 2 = 1 onibi really paid
  await act(b, a, paid.ir.id, foes[0], "NORMAL");
  const spent = since(b, mk).filter((x: any) => x.t === "ORB_PAY" && x.actor === a.id);
  paid.ir.cost = real; paid.cost = real;
  ok("1 onibi paid => no Decisive Moment; Escort still active on its last turn, then gone", spent.length === 1 && spent[0].amount === 1 && moments(since(b, mk)).length === 0 && !escort(a), JSON.stringify(spent));

  M.grantEscort(b, t, a); M.grantEscort(b, t, c);
  ok("at most 1 bearer", !escort(a) && !!escort(c));
  const stun = markDef({ id: "t28a:stun", name: "眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, dispellable: true, removable: true, desc: "t28a stun" } as any, StatusBook);
  t.addStatus(stun, foes[0].id, 1, 50, [], 1);
  mk = b.trace.length;
  await act(b, c, "203_01", foes[0], "NORMAL");
  ok("Taki controlled => nothing", moments(since(b, mk)).length === 0);
  t.expireStatus(t.statuses.find((s: any) => s.def.id === "t28a:stun"));
  M.grantEscort(b, t, c); c.addStatus(stun, foes[0].id, 1, 50, [], 1);
  mk = b.trace.length;
  await b.runPseudoTurn(c, "NORMAL"); await b.drainEvents();
  ok("bearer unable to act (no onibi used) => Decisive Moment", moments(since(b, mk)).length === 3);
}

sec("[5] Escort bar without a trace (win-rate runs)");
{
  const { b, t, foes, allies } = await match(RED(), FOES3(), { traceLevel: "NONE" });
  const a = allies[1], paid = a.skills.find((s: any) => s.cost > 0 && s.ir.damage.length), real = paid.cost;
  M.grantEscort(b, t, a);
  setPos(b, t, GOAL * 0.3); paid.ir.cost = 3; paid.cost = 3; setOrbs(b, a, 0);
  await act(b, a, paid.ir.id, foes[0]);
  ok("onibi-short fallback => no bar", near(pos(b, t), GOAL * 0.3), String(pos(b, t) / GOAL));
  setOrbs(b, a, 1);
  await act(b, a, paid.ir.id, foes[0]);
  ok("last onibi paid => +15%", near(pos(b, t), GOAL * 0.45, 1e-3), String(pos(b, t) / GOAL));
  paid.ir.cost = real; paid.cost = real;
}

sec("[6] AI (KB rows)");
{
  const { b, t } = await match(RED(), FOES3());
  const pick = () => M.KIT.ruleSkill!(b, t, (s: any) => s.cost)!.skill.ir.id;
  setOrbs(b, t, 4);
  setVig(t, 3); ok("3 stacks => skill 3", pick() === "561_03");
  setVig(t, 4); ok("4 stacks => skill 3", pick() === "561_03");
  setVig(t, 2); ok("2 stacks => skill 2", pick() === "561_02");
  setVig(t, 0); ok("0 stacks => skill 2", pick() === "561_02");
  setOrbs(b, t, 1); ok("onibi short => basic", pick() === "561_01");
  const got = new Set<number>();
  for (let i = 0; i < 20; i++) { setOrbs(b, t, 8); await act(b, t, "561_03", sk(t, "561_03").pickTarget(b, t, b.enemiesOf(0))); for (const m of b.teams[0].members) if (escort(m)) got.add(m.id); }
  ok("Escort target random among the other allies", got.size === 2 && !got.has(t.id), [...got].join());
}

sec("[7] Full battle");
{
  const { b, t } = await match([unit(561, 90000, { spd: 130, def: 900, cri: 48 }), unit(202, 30000, { atk: 4000 }), unit(203, 30000)],
    [unit(203, 60000, { cri: 60, atk: 15000 }), unit(205, 60000), unit(202, 60000, { cri: 60, atk: 15000 })], { seed: 3, startup: false });
  await b.run();
  const tr = b.trace as any[];
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === t.id);
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("AI uses both skills through the kit rule", ["涛泷之佑", "泷之决荡"].every(n => dec.some((x: any) => x.chosen === n && x.reason === "BETTING_RULE")), dec.map((x: any) => x.chosen).join());
  ok("first turn: skill 3 (3 stacks after the opening)", dec[0]?.chosen === "泷之决荡");
  ok("Escort-triggered Decisive Moment happens", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.skill === "决荡时刻"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, t, installed, allies } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:561")));
  ok("BASE: no Vigilance, no Pact", M.vigilance(t) === 0 && pacts(t).length === 0);
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(t, "561_03").ir) === null && M.KIT.ruleSkill!(b, t, () => 0) === null
    && M.KIT.afterCast!(b, t, sk(t, "561_02").ir) === false && M.KIT.cost!(b, allies[1], null, 3) === 3);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
