// tests/betting-mechanics-30s.ts — pool kit 少羽大天狗 315 Jr Ootengu (betting-young-ootengu315.ts), MAX (betting) mode:
//   wiring, attack count and ramp, small hurricanes, L5 extra attacks, Wind Chaser (SPD, onibi discount), Cloud Piercer,
//   seal, onibi-short fallback, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30s.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const J = await import(R + "compile/betting-young-ootengu315.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = () => [unit(315, 60000), unit(202, 30000), unit(203, 30000)];
const FOES = (n = 3) => [203, 205, 202, 203, 205].slice(0, n).map(id => unit(id, 9000000, { atk: 1, spd: 50 }));
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30s" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = J.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, o: b.teams[0].members[0], installed, foes: b.teams[1].members as any[] };
}
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const setWind = (o: any, n: number) => setStackedStatus(o, StatusBook.get(J.WIND_ID), n, 80, o.id, [{ prop: "spd", value: 1, mode: "FIXED" }]);
async function cast(b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  const tr = (b.trace as any[]).slice(mark);
  const hits = tr.filter((t: any) => t.t === "DAMAGE" && t.src === e.id);
  return { tr, hits, on: (v: any) => hits.filter((h: any) => h.dst === v.id) };
}
/** Every hit on `v` follows 50% x (1 + 10% per earlier hit). */
const ramped = (hits: any[], atk: number) => hits.every((h, i) => near(h.breakdown.base, atk * 0.5 * (1 + 0.1 * i)));
const stunDef = () => StatusBook.get("stun") ?? [...StatusBook.values()].find((d: any) => d.preventsAction);
const seal = () => markDef({ id: "t30s:seal", name: "压制", category: StatusCategory.DEBUFF_MARK, suppressPassive: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(J.KIT));
  ok("coverage declares all three skills", ["315_01", "315_02", "315_03"].every(id => bettingKitSkillOf(id)?.module === "betting-young-ootengu315.ts"));
  ok("no hand-written skill choice", bettingAiRuleOf(315) === null && !J.KIT.ruleSkill);
  const { b, o, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === o.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", J.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  const ir = sk(o, "315_03").ir;
  ok("IR: one 50% slot, 5 hits, 3 onibi, no segments", ir.damage.length === 1 && ir.damage[0].ratio === 50 && ir.hits === 5 && ir.orb.cost === 3 && !ir.damageSegments);
}

sec("[1] Wind Wrap and Wind Chaser");
{
  const { b, o, foes } = await match(RED(), FOES());
  const spd = o.prop("spd");
  const c = await cast(b, o, "315_01", foes[0]);
  ok("1 hit of 125% ATK", c.hits.length === 1 && near(c.hits[0].breakdown.base, o.prop("atk") * J.JR_OOTENGU.basicRatio / 100));
  ok("1 stack, +1 SPD", J.windStacks(o) === 1 && near(o.prop("spd"), spd + 1));
  const hit = (skillTag: string) => dealDamage(b, { source: o, target: foes[0], base: 1000, rate: 1, type: "NORMAL", skillTag });
  await hit("soul:test"); await hit("reflect:test");
  ok("soul and reflected damage give no stack", J.windStacks(o) === 1, String(J.windStacks(o)));
}

sec("[2] Wind of Feather Blades");
{
  const { b, o, foes } = await match(RED(), FOES());
  const atk = o.prop("atk");
  setOrbs(b, o, 8);
  const c = await cast(b, o, "315_03", foes[0]);
  ok("3 enemies: 5 hits on the target + 10 on the others", c.on(foes[0]).length === 5 && c.on(foes[1]).length === 5 && c.on(foes[2]).length === 5, String(c.hits.length));
  ok("50% ATK, +10% per repeated damage, per target", foes.every(v => ramped(c.on(v), atk)));
  ok("15 stacks, +15 SPD, 3 onibi", J.windStacks(o) === 15 && orbs(b, o) === 5);
  const again = await cast(b, o, "315_03", foes[0]);
  ok("the ramp restarts with every cast", near(again.on(foes[0])[0].breakdown.base, atk * 0.5));

  const five = await match(RED(), FOES(5));
  setOrbs(five.b, five.o, 8);
  const c5 = await cast(five.b, five.o, "315_03", five.foes[0]);
  const others = c5.hits.filter((h: any) => h.dst !== five.foes[0].id);
  ok("5 enemies: still 2 hurricanes per attack, never on the target", c5.hits.length === 15 && others.length === 10);
  const order = c5.hits.map((h: any) => h.dst);
  ok("the two hurricanes of one attack hit different enemies", [0, 1, 2, 3, 4].every(i => order[3 * i] === five.foes[0].id && order[3 * i + 1] !== order[3 * i + 2]));
  ok("random targets", new Set(others.map((h: any) => h.dst)).size > 2);
}

sec("[3] Fewer enemies, extra attacks, target defeated half-way");
{
  const one = await match(RED(), FOES(1));
  setOrbs(one.b, one.o, 8);
  ok("a single enemy: 5 hits, no hurricane", (await cast(one.b, one.o, "315_03", one.foes[0])).hits.length === 5);
  const two = await match(RED(), FOES(2));
  setOrbs(two.b, two.o, 8);
  ok("2 enemies: 5 + 5", (await cast(two.b, two.o, "315_03", two.foes[0])).hits.length === 10);

  const { b, o, foes } = await match(RED(), FOES(5));
  setOrbs(b, o, 8);
  foes[0].hp = 1;
  const c = await cast(b, o, "315_03", foes[0]);
  ok("target dies on the first hit: all 10 hurricane hits remain", c.on(foes[0]).length === 1 && !foes[0].alive && c.hits.length === 11, String(c.hits.length));
  ok("1 defeated: 7 attacks", J.attackCount(b, o) === 7);
  setOrbs(b, o, 8);
  const c7 = await cast(b, o, "315_03", foes[1]);
  ok("7 + 14 hits, ramp up to +60%", c7.on(foes[1]).length === 7 && c7.hits.length === 21 && ramped(c7.on(foes[1]), o.prop("atk")));
  for (const v of [foes[2], foes[3]]) { v.hp = 1; await cast(b, o, "315_01", v); }
  ok("3 defeated: capped at 9 attacks", foes.filter(v => v.dead).length === 3 && J.attackCount(b, o) === 9);
}

sec("[4] Onibi discount");
{
  const { b, o, foes } = await match(RED(), FOES());
  await cast(b, o, "315_01", foes[0]);
  const paid = async (stacks: number, have = 8) => { setWind(o, stacks); setOrbs(b, o, have); const c = await cast(b, o, "315_03", foes[0]); return { paid: have - orbs(b, o), c }; };
  ok("39 stacks: 3 onibi", (await paid(39)).paid === 3);
  ok("40 stacks: 2 onibi", (await paid(40)).paid === 2);
  ok("80 stacks: 1 onibi, cap 80", (await paid(80)).paid === 1 && J.windStacks(o) === 80 && near(o.prop("spd"), o.base.spd + 80), String(o.prop("spd")));
  setWind(o, 20);
  const short = await paid(20, 2);
  ok("onibi short: basic attack only", short.c.hits.length === 1 && short.paid === 0 && near(short.c.hits[0].breakdown.base, o.prop("atk") * 1.25));
}

sec("[5] Cloud Piercer");
{
  const { b, o, foes } = await match(RED(), FOES());
  const spd = o.prop("spd");
  const cloud = () => o.statuses.find((s: any) => s.def.id === J.CLOUD_ID);
  o.addStatus(seal(), foes[0].id, 1, 1, [], 1);
  await b.drainEvents();
  for (const s of [...o.statuses]) if (s.def.id === "t30s:seal") o.expireStatus(s);
  ok("a debuff that is no control gives nothing", !cloud());
  o.addStatus(stunDef(), foes[0].id, 1, 1, [], 1);
  await b.drainEvents();
  ok("control lands: +100% SPD, 2 turns", near(o.prop("spd"), spd * 2) && cloud()?.remaining === 2, String(cloud()?.remaining));
  o.addStatus(stunDef(), foes[1].id, 1, 1, [], 1);
  await b.drainEvents();
  ok("a second control refreshes, no second +100%", near(o.prop("spd"), spd * 2));
  for (const s of [...o.statuses]) if (s.def.preventsAction) o.expireStatus(s);
  await cast(b, foes[0], foes[0].skills[0].ir.id, o, "NORMAL");
  ok("an enemy turn does not count", cloud()?.remaining === 2);
  await cast(b, o, "315_01", foes[0], "NORMAL");
  ok("1 turn left after his turn", cloud()?.remaining === 1);
  await cast(b, o, "315_01", foes[0], "NORMAL");
  ok("gone after his second turn", !cloud() && near(o.prop("spd"), spd + J.windStacks(o)));
}

sec("[6] Seal and negated hits");
{
  const { b, o, foes } = await match(RED(), FOES());
  await cast(b, o, "315_01", foes[0]);
  setWind(o, 80);
  o.addStatus(seal(), foes[1].id, 1, 50, [], 1);
  setOrbs(b, o, 8);
  const c = await cast(b, o, "315_03", foes[0]);
  ok("sealed: 15 flat 50% hits, full 3 onibi", c.hits.length === 15 && c.hits.every((h: any) => near(h.breakdown.base, o.prop("atk") * 0.5)) && orbs(b, o) === 5);
  o.addStatus(stunDef(), foes[0].id, 1, 1, [], 1);
  await b.drainEvents();
  ok("sealed: no Cloud Piercer, the stacks stay", !o.hasStatus(J.CLOUD_ID) && J.windStacks(o) === 80);

  const r = await match(RED(), FOES());
  let left = 1;
  r.b.bus.register({ id: "t30s:cancel", ownerId: 0, code: "BEFORE_DAMAGE", range: "ALL", priority: 0, passive: false, fn: async (ctx: any) => { if (ctx?.input?.source?.id === r.o.id && ctx.input.target.id === r.foes[0].id && left-- > 0) ctx.cancelled = true; } });
  setOrbs(r.b, r.o, 8);
  const n = await cast(r.b, r.o, "315_03", r.foes[0]);
  ok("a negated hit gives no stack and no ramp", J.windStacks(r.o) === 14 && ramped(n.on(r.foes[0]), r.o.prop("atk")));
}

sec("[7] AI and full battle");
{
  const { b, o, foes } = await match(RED(), FOES());
  foes[0].hp *= 0.5; foes[2].hp *= 0.6;
  const best = [...foes].sort((x, y) => y.hp - x.hp)[0];
  ok("Wind of Feather Blades: highest current HP", sk(o, "315_03").pickTarget(b, o, b.enemiesOf(o.teamId)).id === best.id);
  foes[2].hp = foes[2].maxHp * 0.2;
  ok("Wind Wrap: below 30% HP first", sk(o, "315_01").pickTarget(b, o, b.enemiesOf(o.teamId)).id === foes[2].id);

  const f = await match([unit(315, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== undefined && f.b.winner !== null, String(f.b.winner));
  const dec = tr.filter(x => x.t === "AI_DECISION" && x.actor === f.o.id);
  let wind = 0;
  const rule = tr.reduce((good: boolean, x: any) => {
    if (x.t === "STACKS" && x.id === f.o.id) wind = x.stacks;
    if (x.t !== "AI_DECISION" || x.actor !== f.o.id) return good;
    return good && (x.chosen === "羽刃之风") === (x.orbs >= 3 - Math.floor(wind / 40));
  }, true);
  ok("AI: cast exactly when the (discounted) cost is there", dec.length > 0 && rule);
  ok("discounted casts happen", tr.some(x => x.t === "ORB_PAY" && x.actor === f.o.id && x.amount < 3));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, o, installed, foes } = await match(RED(), FOES());
  ok("BASE: nothing installed, hooks inert", installed.length === 0 && J.KIT.damageHook!(sk(o, "315_03").ir) === null
    && J.KIT.cost!(b, o, sk(o, "315_03"), 3) === 3 && J.KIT.target!(o, sk(o, "315_03").ir, foes) === null);
  setOrbs(b, o, 8);
  const c = await cast(b, o, "315_03", foes[0]);
  ok("BASE: only the target is hit, no stack", c.hits.every((h: any) => h.dst === foes[0].id) && J.windStacks(o) === 0, String(c.hits.length));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30s: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
