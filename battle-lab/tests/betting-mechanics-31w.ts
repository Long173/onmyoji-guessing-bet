// tests/betting-mechanics-31w.ts — pool kit 卑弥呼 583 Himiko (betting-himiko583.ts), MAX (betting) mode:
//   wiring + IR patches, damage delay, Time Radiance, time rift, Time Seam, 日耀时辉 numbers and its free cast, cooldown,
//   hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31w.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, shiftBar } = await import(R + "compile/betting-shared.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const M = await import(R + "compile/betting-himiko583.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t31w" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[];
  return { b, h: allies.find((e: any) => M.isHimiko(e)), installed, allies, foes: b.teams[1].members as any[] };
}
const RED = (o: any = {}, a: any = {}) => [unit(583, 40000, { atk: 2000, ...o }), unit(200, 40000, { atk: 5000, ...a }), unit(203, 40000)];
const BLUE = () => [unit(203, 300000, { atk: 1 }), unit(205, 400000, { atk: 1 }), unit(200, 200000, { atk: 1 })];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { const n = b.trace.length; await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); return b.trace.slice(n) as any[]; };
const turn = async (b: any, e: any) => { const n = b.trace.length; await b.runTurn(e, "NORMAL"); await b.drainEvents(); return b.trace.slice(n) as any[]; };
const rifts = (tr: any[], e: any) => tr.filter(t => t.t === "TURN_TYPE" && t.actor === e.id && t.type === "ACTION_ONLY").length;
const clearRadiance = (allies: any[]) => { for (const e of allies) for (const s of e.statuses.filter((x: any) => x.def.id === M.RADIANCE_ID)) e.expireStatus(s); };
const DEF = 300 / 700;

sec("[0] Wiring");
{
  ok("in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage: 3 skills + AI rule", ["583_01", "583_02", "583_03"].every(id => bettingKitSkillOf(id)?.module === "betting-himiko583.ts") && bettingAiRuleOf(583) === "betting-himiko583.ts");
  const { b, h, installed, allies } = await match(RED(), BLUE());
  const n = b.bus.handlers.length, run = b.runTurn;
  ok("install once and idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n && b.runTurn === run);
  ok("IR: basic 125%, rift on an ally, costs 2 / 2", sk(h, "583_01").ir.damage[0].ratioMax === 125 && sk(h, "583_02").ir.targeting[0] === "友方目标"
    && bettingCostOf(b, h, sk(h, "583_02").ir) === 2 && bettingCostOf(b, h, sk(h, "583_03").ir) === 2);
  ok("battle start: 1 Radiance on the highest initial ATK", M.radianceOn(allies[1]) === 1 && M.radianceOn(h) === 0 && M.radianceOn(allies[2]) === 0);
}

sec("[1] Damage delay");
{
  const { b, h, foes } = await match(RED(), BLUE());
  await b.damage(foes[0], h, 10000, DamageType.TRUE);
  ok("60% now, 40% kept", near(h.maxHp - h.hp, 6000) && near(M.delayedDamage(h), 4000));
  h.addShield({ value: 3000, sourceId: h.id, tag: "t" });
  await b.damage(foes[0], h, 10000, DamageType.TRUE);
  ok("split before shields", near(h.maxHp - h.hp, 9000) && near(M.delayedDamage(h), 8000));
  setOrbs(b, h, 0);
  await turn(b, h);
  ok("settled before her turn", near(h.maxHp - h.hp, 17000) && M.delayedDamage(h) === 0, String(h.maxHp - h.hp));
  h.hp = 5000;
  await b.damage(foes[0], h, 8000, DamageType.TRUE);
  h.hp = 100;
  await turn(b, h);
  ok("settlement never defeats her", h.hp === 1 && h.alive);
  const seal = markDef({ id: "t31w:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  h.hp = h.maxHp;
  h.addStatus(seal, foes[0].id, 1, 9, [], 1);
  await b.damage(foes[0], h, 1000, DamageType.TRUE);
  ok("sealed: no delay", near(h.maxHp - h.hp, 1000));
}

sec("[2] Radiance turns a turn into a time rift");
{
  const { b, allies, foes } = await match(RED(), BLUE());
  const v = allies[1];
  const timer = markDef({ id: "t31w:timer", name: "timer", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", desc: "t" } as any, StatusBook);
  const st = v.addStatus(timer, v.id, 1, 3, [], 1);
  setOrbs(b, v, 0);
  const gauge = JSON.stringify(b.teams[0].orbs.snapshot());
  const total = () => foes.reduce((a: number, f: any) => a + f.hp, 0);
  let hp = total();
  const tr = await turn(b, v);
  const inRift = hp - total();
  ok("bearer's turn: rift, stack used, no duration tick, no gauge", rifts(tr, v) === 1 && M.radianceOn(v) === 0 && st.remaining === 3
    && JSON.stringify(b.teams[0].orbs.snapshot()) === gauge && !v.hasStatus(M.RIFT_ID));
  hp = total();
  await turn(b, v);
  ok("next turn is normal", st.remaining === 2);
  ok("+40% damage in the rift", hp - total() > 0 && near(inRift / (hp - total()), 1.4), `${inRift} / ${hp - total()}`);
}

sec("[3] 溯回时隙 on allies");
{
  const { b, h, allies } = await match(RED(), BLUE());
  clearRadiance(allies);
  M.giveRadiance(b, h, allies[2], 1);
  setOrbs(b, h, 2);
  let tr = await cast(b, h, "583_02", allies[1]);
  ok("ally: rift at once, 2 Radiance, one bearer per team", rifts(tr, allies[1]) === 1 && M.radianceOn(allies[1]) === 2 && M.radianceOn(allies[2]) === 0);
  M.giveRadiance(b, h, allies[1], 2);
  ok("at most 2 stacks", M.radianceOn(allies[1]) === 2);
  ok("not on cooldown after an ally", M.KIT.gate!(b, h, sk(h, "583_02")) === null);
  clearRadiance(allies);
  setOrbs(b, h, 6);
  tr = await cast(b, h, "583_02", h);
  const casts = tr.filter(t => t.t === "SKILL_CAST" && t.actor === h.id).map(t => t.skill);
  ok("herself: rift (日耀时辉), Radiance used, rift again (basic: cooldown)", rifts(tr, h) === 2 && M.radianceOn(h) === 0
    && casts.join() === "溯回时隙,日耀时辉,时汐之晷", casts.join());
  ok("cooldown", M.KIT.gate!(b, h, sk(h, "583_02")) === "COOLDOWN");
  setOrbs(b, h, 0);
  await turn(b, h);
  ok("still on cooldown during her next turn", M.KIT.gate!(b, h, sk(h, "583_02")) === "COOLDOWN");
  setOrbs(b, h, 2);
  tr = await turn(b, h);
  ok("ready on the turn after", tr.some(t => t.t === "SKILL_CAST" && t.actor === h.id && t.skill === "溯回时隙"));

  const s = await match(RED(), BLUE());
  clearRadiance(s.allies);
  setOrbs(s.b, s.h, 0);
  await cast(s.b, s.h, "583_02", s.allies[1]);
  ok("onibi-short: basic attack, no Radiance", M.radianceOn(s.allies[1]) === 0);
  M.giveRadiance(s.b, s.h, s.allies[1], 2);
  await s.b.damage(s.foes[0], s.allies[1], 1e7, DamageType.TRUE);
  ok("Radiance goes with its bearer", s.allies[1].dead && M.radianceOn(s.allies[1]) === 0);
}

sec("[4] 日耀时辉");
{
  const { b, h, allies, foes } = await match(RED(), BLUE());
  clearRadiance(allies);
  setOrbs(b, h, 2);
  const before = foes.map((f: any) => f.hp);
  await cast(b, h, "583_03", foes[0]);
  const want = h.prop("atk") * 1.2 * 2 * DEF;
  ok("2 x 120% ATK on every enemy", foes.every((f: any, i: number) => near(before[i] - f.hp, want, 1)), `${before[0] - foes[0].hp} want ${want}`);
  let soul = 0;
  b.bus.register({ id: "t31w:soul", ownerId: foes[0].id, code: "DAMAGE", range: "ALL", priority: 0, passive: false, source: "SOUL", fn: () => { soul++; } });
  setOrbs(b, h, 2);
  await cast(b, h, "583_03", foes[0]);
  const during = soul;
  await b.damage(h, foes[0], 10, DamageType.TRUE);
  ok("enemy souls silent during it only", during === 0 && soul === 1);
  M.giveRadiance(b, h, allies[1], 2);
  setOrbs(b, h, 2);
  const tr = await cast(b, h, "583_03", foes[0]);
  ok("then the bearer uses 1 Radiance for a rift", rifts(tr, allies[1]) === 1 && M.radianceOn(allies[1]) === 1);
}

sec("[5] Time Seam on an enemy");
{
  const { b, h, allies, foes } = await match(RED({ efh: 500 }), BLUE());
  clearRadiance(allies);
  const v = foes[0];
  setOrbs(b, h, 2);
  await cast(b, h, "583_02", v);
  ok("applied, no rift", v.hasStatus(M.SEAM_ID) && !h.hasStatus(M.RADIANCE_ID));
  const pos = b.timeline.get(v.id).pos;
  shiftBar(b, v, 0.3, "test");
  ok("action bar locked", b.timeline.get(v.id).pos === pos);
  const hp = h.hp;
  ok("no counterattack, no out-of-turn action", (await b.counterAttack(v, h.id)) === false
    && !(await cast(b, v, "203_01", h)).some(t => t.t === "SKILL_CAST") && h.hp === hp);
  setOrbs(b, h, 0);
  let tr = await turn(b, v);
  ok("acts in its own turn, seam still on after 1", tr.some(t => t.t === "SKILL_CAST" && t.actor === v.id) && v.hasStatus(M.SEAM_ID));
  const before = foes.map((f: any) => f.hp);
  tr = await turn(b, v);
  const want = h.prop("atk") * 1.2 * 0.7 * 2 * DEF;
  ok("gone after 2 of its turns => free 日耀时辉 at -30%", !v.hasStatus(M.SEAM_ID) && near(before[1] - foes[1].hp, want, 1)
    && !tr.some(t => t.t === "ORB_PAY" && t.actor === h.id), `${before[1] - foes[1].hp} want ${want}`);
}

sec("[6] AI");
{
  const { b, h, allies } = await match(RED(), BLUE());
  const pick = () => M.KIT.ruleSkill!(b, h, (s: any) => bettingCostOf(b, h, s.ir))!.skill.ir.id;
  setOrbs(b, h, 2);
  ok("Radiance on an ally => 日耀时辉", pick() === "583_03");
  setOrbs(b, h, 1);
  ok("1 onibi => basic", pick() === "583_01");
  clearRadiance(allies);
  setOrbs(b, h, 2);
  ok("no Radiance => 溯回时隙", pick() === "583_02");
  ok("aimed at the highest ATK", M.KIT.target!(h, sk(h, "583_02").ir, [allies[2], allies[1]])!.target === allies[1]);
  const self = await match(RED({ atk: 9000 }), BLUE());
  ok("herself when she has the highest ATK", M.KIT.target!(self.h, sk(self.h, "583_02").ir, self.allies.slice(1))!.target === self.h);
}

sec("[7] Full battle");
{
  const { b, h } = await match(RED({ spd: 118 }), [unit(203, 60000), unit(205, 60000), unit(200, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner === 0 || b.winner === 1, String(b.winner));
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === h.id);
  ok("AI rows hand-written, both skills chosen", dec.length > 0 && dec.every(t => String(t.rule).startsWith("卑弥呼"))
    && ["溯回时隙", "日耀时辉"].every(n => dec.some(t => t.chosen === n)));
  ok("溯回时隙 always on an ally", tr.filter(t => t.t === "SKILL_CAST" && t.actor === h.id && t.skill === "溯回时隙").every(t => b.teamOf(t.target) === 0));
  ok("rifts happen, no event overflow", tr.some(t => t.t === "TURN_TYPE" && t.type === "ACTION_ONLY") && !tr.some(t => t.t === "EVENT_OVERFLOW"));
}

sec("[8] With Odokuro: his own time rift gets the bonus");
{
  const { b, allies, foes } = await match([unit(583, 40000), unit(585, 40000, { atk: 2000 }), unit(200, 40000, { atk: 5000 })], BLUE());
  clearRadiance(allies);
  const o = allies[1];
  let bonus = 0;
  b.bus.register({ id: "t31w:probe", ownerId: 0, code: "DAMAGE", range: "ALL", priority: 0, passive: false, fn: (c: any) => { if (c.input.source.id === o.id) bonus = o.prop("dmgDealtB"); } });
  setOrbs(b, o, 0);
  await turn(b, allies[2]);
  ok("+40% while it lasts, removed after", near(bonus, 0.4) && o.prop("dmgDealtB") === 0 && foes.length === 3, String(bonus));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, h, installed, allies } = await match(RED(), BLUE());
  ok("nothing installed, no Radiance", installed.length === 0 && !allies.some((e: any) => M.radianceOn(e) > 0) && !Object.hasOwn(b, "runTurn"));
  ok("hooks inert", M.KIT.damageHook!(sk(h, "583_03").ir) === null && M.KIT.ruleSkill!(b, h, () => 0) === null && M.KIT.gate!(b, h, sk(h, "583_02")) === null
    && M.KIT.target!(h, sk(h, "583_02").ir, allies) === null && await M.KIT.afterCast!(b, h, sk(h, "583_03").ir, allies[1]) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31w: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
