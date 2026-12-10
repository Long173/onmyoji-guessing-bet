// tests/betting-mechanics-27f.ts — pool kit 粉婆婆 384 Oshiroibaba (betting-oshiroibaba.ts), MAX (betting) mode:
//   Cheek Color: Snow (100%, L5 +1 Powdered Makeup), Eye Color: Rouge (passive: +1 stack per heal / bar increase,
//   <= 2 per action; -5% damage to her per stack), Lip Color: Crimson (3 stacks on every enemy, 45% ATK per stack at
//   the bearer's turn start, L3 >= 4 stacks ignore 30 DEF, 7 stacks => L4 heal 8%, -5 stacks, soul seal; L2 hit by a
//   basic attack => -1 stack on every enemy), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-27f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { healTarget, dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { markDef, shiftBar, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const { flushBarReactions } = await import(R + "compile/betting-bar.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-oshiroibaba.ts");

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
const OSH = (extra: any = {}) => unit(384, 40000, { efh: 100, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t27f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isOshiroibaba(e));
  return { b, k, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
async function castSkill(b: any, k: any, x: any, target: any, orbs = 8) {
  b.teams[k.teamId].orbs.orb = orbs;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + x.name, type: "SKILL" }, () => x.execute(b, k, target));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: x, target, type: "NORMAL" }, k);
  return since(b, mk);
}
const cast = (b: any, k: any, id: string, target: any, orbs = 8) => castSkill(b, k, sk(k, id), target, orbs);
const turnStart = (b: any, a: any) => dispatch(b, EV.TURN_START, { battle: b, actor: a, type: "NORMAL", turn: b.turn }, a);
const turnEnd = (b: any, a: any, type = "NORMAL") => dispatch(b, EV.TURN_END, { actor: a, type }, a);
const actionStart = (b: any, a: any) => dispatch(b, EV.ACTION_START, { battle: b, actor: a, type: "NORMAL" }, a);
const statusOn = (e: any, id: string) => e.statuses.find((x: any) => x.def.id === id);
const powder = (v: any) => E.powderOn(v);
const setPowder = (k: any, v: any, n: number) => setStackedStatus(v, E.powderDef(), n, 7, k.id, [], 2);
const ALLIES = () => [OSH(), unit(237, 40000), unit(201, 40000)];
const FOES = () => [unit(243, 40000), unit(210, 40000), unit(201, 40000)];
const sealDefT = markDef({ id: "t27f:seal", name: "压制(test)", category: "DEBUFF_STATE" as any, suppressPassive: true, desc: "test seal" }, StatusBook);
const tickRows = (tr: any[], k: any, v: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === k.id && t.dst === v.id && t.type === "INDIRECT");
/** Expected tick: stacks x 45% ATK through the 300 / (300 + DEF) multiplier (DEF lowered by `ignore`). */
const tickExpect = (k: any, v: any, n: number, ignore = 0) => k.prop("atk") * 0.45 * n * 300 / (300 + Math.max(0, v.prop("def") - ignore));

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["384_01", "384_02", "384_03"].every(id => bettingKitSkillOf(id)?.module === "betting-oshiroibaba.ts"));
  ok("no hand-written AI rule (compiled KB rule kept)", bettingAiRuleOf(384) === null && !E.KIT.ruleSkill);
  const { b, k, installed } = await match(ALLIES(), FOES());
  ok("installed once for Oshiroibaba", installed.length === 1 && installed[0].entityId === k.id);
  E.KIT.install!(b, b.allEntities());
  ok("second install keeps the handlers (idempotent)", ["betting:384:tick", "betting:384:full", "betting:384:defignore", "betting:384:cut:" + k.id, "betting:384:heal:" + k.id, "betting:384:hit:" + k.id].every(id => b.bus.hasHandler(id)));
  ok("Cheek Color: Snow compiled 100% kept", sk(k, "384_01").ir.damage?.[0]?.ratioMax === 100);
  const x3 = sk(k, "384_03").ir;
  ok("Lip Color: Crimson costs 2, compiled purge removed, both 3843_1 slots condition-only",
    x3.orb?.cost === 2 && x3.purge.length === 0 && [0, 1].every(i => (x3.statusRefConditionOnly ?? []).includes(i)));
  ok("Eye Color: Rouge slots condition-only", [0, 1, 2, 3].every(i => (sk(k, "384_02").ir.statusRefConditionOnly ?? []).includes(i)));
}

sec("[1] Lip Color: Crimson: 3 stacks on every enemy, no immediate damage, cap 7");
{
  const { b, k, foes } = await match(ALLIES(), FOES());
  const tr = await cast(b, k, "384_03", foes[0]);
  ok("every enemy carries 3 stacks", foes.every(v => powder(v) === 3), foes.map(powder).join(","));
  ok("2 bearer turns", foes.every(v => statusOn(v, E.POWDER_ID)?.remaining === 2));
  ok("no direct damage on the cast", !tr.some((t: any) => t.t === "DAMAGE" && t.src === k.id));
  ok("2 onibi paid", b.teams[0].orbs.current === 6, String(b.teams[0].orbs.current));
  ok("KB 3843_1 not applied", foes.every(v => !statusOn(v, "3843_1")));
  await cast(b, k, "384_03", foes[0]);
  ok("recast => 6 stacks", foes.every(v => powder(v) === 6));
  await cast(b, k, "384_03", foes[0]);
  ok("third cast => capped at 7", foes.every(v => powder(v) === 7));
}
{
  const { b, k, foes } = await match(ALLIES(), FOES());
  const tr = await cast(b, k, "384_03", foes[0], 1);
  ok("onibi short => fallback basic: only the target gets 1 stack (L5)", powder(foes[0]) === 1 && powder(foes[1]) === 0 && powder(foes[2]) === 0, foes.map(powder).join(","));
  ok("fallback traced", tr.some((t: any) => t.t === "SKILL_FALLBACK" || t.t === "DAMAGE"));
}

sec("[2] Cheek Color: Snow L5");
{
  const { b, k, foes } = await match(ALLIES(), FOES());
  const tr = await cast(b, k, "384_01", foes[1]);
  const hit = tr.find((t: any) => t.t === "DAMAGE" && t.src === k.id && t.dst === foes[1].id);
  ok("basic attack 100% ATK", !!hit && near(hit.final, k.prop("atk") * 300 / (300 + foes[1].prop("def"))), String(hit?.final));
  ok("target gets 1 stack", powder(foes[1]) === 1 && powder(foes[0]) === 0);
  setPowder(k, foes[0], 3);
  await cast(b, k, "384_01", foes[0]);
  ok("existing 3 stacks => 4", powder(foes[0]) === 4);
}

sec("[3] Powdered Makeup tick at the bearer's turn start (L3 DEF ignore)");
{
  const { b, k, foes } = await match(ALLIES(), FOES());
  const v = foes[1];
  setPowder(k, v, 3);
  let mk = b.trace.length;
  await turnStart(b, v);
  let rows = tickRows(since(b, mk), k, v);
  ok("3 stacks => one indirect hit of 3 x 45% ATK", rows.length === 1 && near(rows[0].final, tickExpect(k, v, 3)), rows.map((r: any) => r.final).join(",") + " vs " + tickExpect(k, v, 3).toFixed(0));
  setPowder(k, v, 4);
  mk = b.trace.length;
  await turnStart(b, v);
  rows = tickRows(since(b, mk), k, v);
  ok("4 stacks => 4 x 45%, 30 DEF ignored (L3)", rows.length === 1 && near(rows[0].final, tickExpect(k, v, 4, 30), 0.002) && !near(rows[0].final, tickExpect(k, v, 4), 0.002),
    rows.map((r: any) => r.final).join(",") + " vs " + tickExpect(k, v, 4, 30).toFixed(0));
  mk = b.trace.length;
  await turnStart(b, foes[0]);
  ok("no Powdered Makeup => no tick", tickRows(since(b, mk), k, foes[0]).length === 0);
  mk = b.trace.length;
  await dispatch(b, EV.TURN_START, { battle: b, actor: v, type: "COUNTER" }, v);
  ok("pseudo turn => no tick", tickRows(since(b, mk), k, v).length === 0);
}

sec("[4] 7 stacks at the bearer's turn end: L4 heal 8%, -5 stacks, soul seal");
{
  const { b, k, foes } = await match(ALLIES(), FOES());
  const v = foes[0];
  setPowder(k, v, 6);
  await turnEnd(b, v);
  ok("6 stacks => nothing", powder(v) === 6 && !statusOn(v, E.SEAL_ID));
  setPowder(k, v, 7);
  k.hp = k.maxHp * 0.5;
  const before = k.hp;
  const mk = b.trace.length;
  await turnEnd(b, v);
  ok("7 stacks => 2 left", powder(v) === 2, String(powder(v)));
  const seal = statusOn(v, E.SEAL_ID);
  ok("soul seal applied (suppressSoul), lasts through the bearer's next turn", !!seal && seal.def.suppressSoul === true && seal.remaining === 2);
  ok("L4: she recovers 8% of her max HP", near(k.hp - before, k.maxHp * 0.08), (k.hp - before).toFixed(0) + " vs " + (k.maxHp * 0.08).toFixed(0));
  ok("recovery traced (RECOVER)", since(b, mk).some((t: any) => t.t === "RECOVER" && t.dst === k.id));
}

sec("[5] Eye Color: Rouge: +1 stack per heal / bar increase (<= 2 per action), -5% damage per stack");
{
  const { b, k, foes, team } = await match(ALLIES(), FOES());
  const v = foes[0], w = foes[1];
  setPowder(k, v, 2);
  await actionStart(b, v);
  await healTarget(b, v, v, 100); await b.drainEvents();
  ok("heal on a bearer => +1", powder(v) === 3, String(powder(v)));
  await healTarget(b, v, v, 100); await b.drainEvents();
  await healTarget(b, v, v, 100); await b.drainEvents();
  ok("at most 2 per action", powder(v) === 4, String(powder(v)));
  await actionStart(b, v);
  shiftBar(b, v, 0.3, "test pull");
  await flushBarReactions(b);
  ok("new action: bar increase => +1", powder(v) === 5, String(powder(v)));
  await healTarget(b, w, w, 100); await b.drainEvents();
  ok("heal on a unit without Powdered Makeup => nothing", powder(w) === 0);
  await healTarget(b, team[1], team[1], 100); await b.drainEvents();
  ok("ally heal => nothing", powder(team[1]) === 0);
  k.addStatus(sealDefT, 0, 1, 99, [], 1);
  await actionStart(b, v);
  await healTarget(b, v, v, 100); await b.drainEvents();
  ok("passive sealed => no extra stack", powder(v) === 5);
  k.expireStatus(statusOn(k, "t27f:seal"));

  // Damage cut: 4 stacks => -20% damage dealt to her.
  setPowder(k, v, 0);
  const plain = await dealDamage(b, { source: v, target: k, base: 5000, rate: 1, type: DamageType.NORMAL, skillTag: "t27f" } as any);
  setPowder(k, v, 4);
  const cut = await dealDamage(b, { source: v, target: k, base: 5000, rate: 1, type: DamageType.NORMAL, skillTag: "t27f" } as any);
  ok("4 stacks => damage to her -20%", near(cut.final, plain.final * 0.8, 0.002), cut.final.toFixed(0) + " vs " + plain.final.toFixed(0));
  const other = await dealDamage(b, { source: v, target: team[1], base: 5000, rate: 1, type: DamageType.NORMAL, skillTag: "t27f" } as any);
  const otherPlain = 5000 * 300 / (300 + team[1].prop("def"));
  ok("damage to her allies not cut", near(other.final, otherPlain * (1 + team[1].prop("dmgTakenB")) * (1 + team[1].prop("dmgTakenD")) * (1 + v.prop("dmgDealtB")), 0.01), other.final.toFixed(0));
}

sec("[6] L2: hit by an enemy basic attack => -1 stack on every enemy");
{
  const { b, k, foes } = await match(ALLIES(), FOES());
  foes.forEach(v => setPowder(k, v, 3));
  const atk = foes[0];
  await actionStart(b, atk);
  await cast(b, atk, atk.skills.find((s: any) => Number(s.cost) === 0).ir.id, k);
  ok("basic attack on her => every enemy 2 stacks", foes.every(v => powder(v) === 2), foes.map(powder).join(","));
  await cast(b, atk, atk.skills.find((s: any) => Number(s.cost) === 0).ir.id, k);
  ok("same attacker, same action => once", foes.every(v => powder(v) === 2), foes.map(powder).join(","));
  await actionStart(b, atk);
  const big = atk.skills.find((s: any) => Number(s.cost) > 0 && (s.ir?.damage ?? []).length > 0);
  if (big) {
    await cast(b, atk, big.ir.id, k);
    ok("an onibi skill hitting her => no removal", foes.filter(v => v.alive).every(v => powder(v) === 2), foes.map(powder).join(","));
  } else ok("an onibi skill hitting her => no removal (no damage skill found, skipped)", true);
  await actionStart(b, atk);
  await cast(b, atk, atk.skills.find((s: any) => Number(s.cost) === 0).ir.id, k);
  await actionStart(b, atk);
  await cast(b, atk, atk.skills.find((s: any) => Number(s.cost) === 0).ir.id, k);
  ok("2 -> 0 removes the status", foes.every(v => !statusOn(v, E.POWDER_ID)));
}

sec("[7] Full battle");
{
  let finished = 0, crimsons = 0, basics = 0, ticks = 0, seals = 0, extras = 0, bad = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const { b, k } = await match([OSH({ spd: 130 }), unit(237, 40000), unit(201, 40000)],
      [unit(243, 40000), unit(210, 40000), unit(267, 40000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
    crimsons += dec.filter((t: any) => t.chosen === "唇之色·赤").length;
    basics += dec.filter((t: any) => t.chosen === "颊之色·雪").length;
    bad += dec.filter((t: any) => t.chosen === "唇之色·赤" ? !t.rules?.[0]?.affordable : t.rules?.[0]?.affordable).length;
    ticks += tr.filter((t: any) => t.t === "DAMAGE" && t.src === k.id && t.type === "INDIRECT").length;
    seals += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.SEAL_ID).length;
    extras += tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.actor === k.id && t.skill === "眸之色·嫣").length;
  }
  ok("battles finish", finished === 3, String(finished));
  ok("Lip Color: Crimson cast whenever affordable, else Cheek Color: Snow (KB AI)", crimsons > 0 && basics > 0 && bad === 0, `crimson ${crimsons} basic ${basics} bad ${bad}`);
  ok("Powdered Makeup ticks", ticks > 0, String(ticks));
  ok("Eye Color: Rouge adds stacks (enemy Sakura heals)", extras > 0, String(extras));
  ok("7-stack soul seals happen", seals > 0, String(seals));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(384, 30000), unit(237, 30000)], [unit(243, 20000)]);
  const k = b.teams[0].members[0];
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handlers", !b.bus.hasHandler("betting:384:tick") && !b.bus.hasHandler("betting:384:cut:" + k.id));
  ok("BASE: no damage hook", E.KIT.damageHook!({ id: "384_03" }) === null);
  ok("BASE: no coverage entry", bettingKitSkillOf("384_02") === null && bettingAiRuleOf(384) === null);
  ok("BASE: afterCast does nothing", (await E.KIT.afterCast!(b, k, { id: "384_01" })) === false);
  ok("BASE: compiled 384_03 keeps its KB slots (no patch)", (sk(k, "384_03").ir.purge ?? []).length > 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-27f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
