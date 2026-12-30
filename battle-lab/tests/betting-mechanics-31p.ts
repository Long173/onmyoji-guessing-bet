// tests/betting-mechanics-31p.ts — pool kit 荒骷髅 585 Odokuro (betting-gashadokuro585.ts), MAX (betting) mode:
//   wiring + IR patches, flower at battle start / transfer, 50% share as HP loss, Iron Wall, lethal ward, time rift,
//   Underworld Banner numbers, max HP growth, hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31p.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const M = await import(R + "compile/betting-gashadokuro585.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31p" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[];
  return { b, o: allies.find((e: any) => M.isOdokuro(e)), installed, allies, foes: b.teams[1].members as any[] };
}
const RED = (o: any = {}, a: any = {}) => [unit(585, 40000, { atk: 2000, ...o }), unit(202, 40000, { atk: 5000, ...a }), unit(203, 40000)];
const BLUE = () => [unit(203, 300000, { atk: 1 }), unit(205, 400000, { atk: 1 }), unit(202, 200000, { atk: 1 })];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const turn = async (b: any, e: any) => { await b.runTurn(e, "NORMAL"); await b.drainEvents(); };
const since = (b: any, n: number) => (b.trace as any[]).slice(n);
const hit = (b: any, s: any, d: any, amount: number, type: any = DamageType.TRUE) => b.damage(s, d, amount, type);
const seal = () => markDef({ id: "t31p:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
const rifts = (tr: any[], o: any) => tr.filter(t => t.t === "TURN_TYPE" && t.actor === o.id && t.type === "ACTION_ONLY").length;

sec("[0] Wiring");
{
  ok("in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage: 3 skills + AI rule", ["585_01", "585_02", "585_03"].every(id => bettingKitSkillOf(id)?.module === "betting-gashadokuro585.ts") && bettingAiRuleOf(585) === "betting-gashadokuro585.ts");
  const { b, o, installed, allies } = await match(RED(), BLUE());
  const n = b.bus.handlers.length;
  ok("install once and idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: basic 125%, flower on an ally, banner on an enemy", sk(o, "585_01").ir.damage[0].ratioMax === 125
    && sk(o, "585_02").ir.targeting[0] === "友方目标" && sk(o, "585_03").ir.targeting[0] === "敌方目标");
  ok("battle start: flower on the highest-ATK ally only", M.hasFlower(allies[1]) && !M.hasFlower(o) && !M.hasFlower(allies[2]));
  const self = await match(RED({ atk: 9000 }), BLUE());
  ok("he carries it himself when he has the highest ATK", M.hasFlower(self.o));
}

sec("[1] Share, survival and Iron Wall");
{
  const { b, o, allies, foes } = await match(RED(), BLUE());
  const max = o.maxHp, v = allies[1];
  let hv = v.hp;
  await hit(b, foes[0], v, 20000);
  ok("bearer takes half, he loses half", near(hv - v.hp, 10000) && near(max - o.hp, 10000), `${hv - v.hp} / ${max - o.hp}`);
  ok("lost HP stored in his Iron Wall", near(M.wallValue(o), 10000));
  v.addShield({ value: 4000, sourceId: v.id, tag: "t" });
  hv = v.hp;
  await hit(b, foes[0], v, 20000);
  ok("split before the bearer's shield", near(hv - v.hp, 6000) && near(max - o.hp, 20000));
  hv = v.hp;
  await hit(b, foes[0], v, 20000, DamageType.INDIRECT);
  ok("indirect damage not shared", near(max - o.hp, 20000) && hv - v.hp > 0);
  const other = o.hp;
  await hit(b, foes[0], allies[2], 20000);
  ok("no share for an ally without the flower", o.hp === other);
  b.lose(o, max * 0.4);
  ok("wall capped at 50% of the initial max HP", near(M.wallValue(o), max * 0.5), String(M.wallValue(o)));
  b.lose(o, max * 5);
  ok("HP loss stops at 1 HP, alive", o.hp === 1 && o.alive && !o.hpZero);
  hv = v.hp;
  await hit(b, foes[0], v, 20000);
  ok("at 1 HP: nothing shared, still alive", near(hv - v.hp, 20000) && o.hp === 1 && o.alive);
  await hit(b, foes[0], o, max * 0.3);
  ok("the wall absorbs damage", o.hp === 1 && near(M.wallValue(o), max * 0.2));
  await hit(b, foes[0], o, max);
  ok("damage (not loss) kills him", o.dead);
  hv = v.hp;
  await hit(b, foes[0], v, 2000);
  ok("dead: nothing shared", near(hv - v.hp, 2000));

  const s = await match(RED(), BLUE());
  s.o.addStatus(seal(), s.foes[0].id, 1, 9, [], 1);
  await hit(s.b, s.foes[0], s.allies[1], 2000);
  ok("sealed: shares but stores nothing", near(s.o.maxHp - s.o.hp, 1000) && M.wallValue(s.o) === 0);
  s.o.hp = 100;
  await hit(s.b, s.foes[0], s.allies[1], 2000);
  ok("sealed: HP loss can kill him", s.o.dead);

  // Kits that replace mutateHp for one write delete it afterwards.
  const p = await match(RED(), BLUE());
  p.o.mutateHp = () => ({}); delete p.o.mutateHp;
  p.b.lose(p.o, p.o.maxHp * 2);
  ok("the loss rule survives a deleted instance override", p.o.hp === 1);
}

sec("[2] Lethal ward");
{
  const { b, o, allies, foes } = await match(RED(), BLUE());
  const v = allies[1];
  await hit(b, foes[0], v, 20000);
  const hv = v.hp;
  await hit(b, foes[0], v, v.maxHp * 2.5);
  ok("first lethal damage negated, HP unchanged", v.alive && near(v.hp, hv), `${hv} -> ${v.hp}`);
  const lost = M.totalLost(o);
  ok("bearer gets an Iron Wall = total lost HP (cap 50%)", near(M.wallValue(v), Math.min(lost, o.base.hp * 0.5)) && M.wallValue(v) > 0, `${M.wallValue(v)} lost ${lost}`);
  ok("flower stays", M.hasFlower(v));
  setOrbs(b, o, 8);
  await cast(b, o, "585_02", allies[2]);
  ok("cast moves the flower", M.hasFlower(allies[2]) && !M.hasFlower(v) && allies[2].hasStatus(M.WARD_ID));
  await cast(b, o, "585_02", v);
  ok("back on the first carrier: no second ward", M.hasFlower(v) && !v.hasStatus(M.WARD_ID) && !allies[2].hasStatus(M.WARD_ID));
  await hit(b, foes[0], v, v.maxHp * 5);
  ok("second lethal kills, flower gone", v.dead && !M.hasFlower(v));
  ok("AI: flower again on the highest-ATK living ally", M.KIT.ruleSkill!(b, o, () => 0)!.skill.ir.id === "585_02");
}

sec("[3] Time rift");
{
  const { b, o, allies } = await match(RED(), BLUE());
  let counters = 0;
  b.bus.register({ id: "t31p:counter", ownerId: 0, code: "AFTER_DAMAGE", range: "ALL", priority: 0, passive: false, fn: async (ctx: any) => {
    if (counters === 0 && ctx.input.source.id === o.id && ctx.input.target.teamId !== o.teamId && await b.counterAttack(ctx.input.target, o.id)) counters++;
  } });
  await turn(b, allies[1]);
  ok("an enemy can counterattack him in the rift", counters === 1);
}
{
  const { b, o, allies, foes } = await match(RED(), BLUE());
  setOrbs(b, o, 0);
  const hp0 = o.hp, foeHp = foes[1].hp;
  let n = b.trace.length;
  await turn(b, allies[1]);
  const orbPay = since(b, n).filter(t => t.t === "ORB_PAY" && t.actor === o.id);
  ok("bearer's turn end: banner on the highest-HP foe, 0 onibi", rifts(since(b, n), o) === 1 && orbPay.length === 0 && foes[1].hp < foeHp && o.hp < hp0);
  n = b.trace.length;
  await turn(b, allies[1]);
  ok("once until his next own turn", rifts(since(b, n), o) === 0);
  ok("cost back to 2 outside the rift", bettingCostOf(b, o, sk(o, "585_03").ir) === 2);
  setOrbs(b, o, 0);
  await turn(b, o);
  n = b.trace.length;
  await turn(b, allies[2]);
  ok("another ally's turn end: nothing", rifts(since(b, n), o) === 0);
  await turn(b, allies[1]);
  ok("rearmed by his own turn", rifts(since(b, n), o) === 1);
  await turn(b, o);
  o.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  n = b.trace.length;
  await turn(b, allies[1]);
  ok("sealed: no rift", rifts(since(b, n), o) === 0);
}

sec("[4] Underworld Banner");
{
  const { b, o, foes } = await match(RED({ atk: 2500 }), BLUE());
  setOrbs(b, o, 8);
  const max = o.maxHp, n = b.trace.length;
  await cast(b, o, "585_03", foes[0]);
  const d = since(b, n).filter(t => t.t === "DAMAGE" && t.src === o.id);
  ok("loses 30% max HP into the wall", near(o.hp, max * 0.7, 1) && near(M.wallValue(o), max * 0.3, 1));
  ok("2 true hits: 8% / 30% of the missing HP", d.length === 2 && d.every(t => t.type === "TRUE" && t.dst === foes[0].id)
    && near(d[0].final, max * 0.3 * 0.08, 1) && near(d[1].final, max * 0.3 * 0.3, 1), JSON.stringify(d.map(t => t.final)));
  o.hp = 1;
  ok("cap 1200% initial ATK", M.bannerDamage(o, 0.3) === Math.min((max - 1) * 0.3, 30000) && M.bannerDamage({ ...o, base: { atk: 100 }, maxHp: max, hp: 1 } as any, 0.3) === 1200);
  await cast(b, o, "585_03", foes[0]);
  ok("castable at 1 HP", o.hp === 1 && o.alive);
  const inc = 14924.52 * 2.42 * 0.35;
  await hit(b, o, foes[2], 1e9);
  ok("enemy death: max HP +35% base, as much recovered", near(o.maxHp, max + inc) && near(o.hp, 1 + inc), `${o.maxHp - max}`);
  setOrbs(b, o, 1);
  const before = o.hp;
  await cast(b, o, "585_03", foes[0]);
  ok("onibi-short: basic attack, no HP cost", o.hp === before);
}

sec("[5] AI");
{
  const { b, o, allies, foes } = await match(RED(), BLUE());
  const costOf = (s: any) => bettingCostOf(b, o, s.ir);
  setOrbs(b, o, 2);
  ok("flower on the highest ATK => banner", M.KIT.ruleSkill!(b, o, costOf)!.skill.ir.id === "585_03");
  ok("banner target: most HP", M.KIT.target!(o, sk(o, "585_03").ir, foes)!.target === foes[1]);
  setOrbs(b, o, 1);
  ok("1 onibi => basic", M.KIT.ruleSkill!(b, o, costOf)!.skill.ir.id === "585_01");
  setOrbs(b, o, 4);
  await cast(b, o, "585_02", allies[2]);
  ok("highest ATK without it => flower on it", M.KIT.ruleSkill!(b, o, costOf)!.skill.ir.id === "585_02"
    && M.KIT.target!(o, sk(o, "585_02").ir, [allies[1], allies[2]])!.target === allies[1]);
}

sec("[6] Full battle");
{
  // The flower bearer comes first in the lineup, so that it is attacked while he still has HP to lose.
  const [odokuro, bearer, other] = RED({ spd: 118 });
  const { b, o } = await match([bearer, odokuro, other], [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner === 0 || b.winner === 1, String(b.winner));
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === o.id);
  ok("AI rows hand-written, banner chosen", dec.length > 0 && dec.every(t => String(t.rule).startsWith("荒骷髅")) && dec.some(t => t.chosen === "黄泉战旗"));
  ok("banner always aimed at an enemy", tr.filter(t => t.t === "SKILL_CAST" && t.actor === o.id && t.skill === "黄泉战旗").every(t => t.target > 200));
  ok("shares and rifts happen", tr.some(t => t.t === "DAMAGE_SHARED" && t.to === o.id) && rifts(tr, o) > 0);
  ok("no event overflow", !tr.some(t => t.t === "EVENT_OVERFLOW"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, o, installed, allies } = await match(RED(), BLUE());
  ok("nothing installed, no flower", installed.length === 0 && !allies.some(M.hasFlower) && !b.bus.hasHandler("betting:585:share:" + o.id));
  ok("hooks inert", M.KIT.damageHook!(sk(o, "585_03").ir) === null && M.KIT.ruleSkill!(b, o, () => 0) === null
    && M.KIT.cost!(b, o, sk(o, "585_03").ir, 2) === 2 && M.KIT.target!(o, sk(o, "585_03").ir, b.teams[1].members) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31p: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
