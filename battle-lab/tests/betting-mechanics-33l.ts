// tests/betting-mechanics-33l.ts — pool kit 灼华桃花妖 598 Shakubana Momo no Sei (betting-shakubana-momo598.ts), MAX (betting) mode:
//   wiring + IR patches, 携芳意 heal / crit heal, New Bud, Full Bloom, lethal immunity, revive effects, -35% damage, free casts, AI,
//   full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33l.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-shakubana-momo598.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t33l" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isMomo598(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
/** Lowest HP: ally 1. Allies 1..3 have ATK 1000, 5000, 4000. */
const RED = (extra: any = {}) => [unit(598, 60000, extra), unit(203, 20000, { atk: 1000 }), unit(205, 30000, { atk: 5000 }), unit(215, 40000, { atk: 4000 })];
const FOES = (extra: any = {}) => [203, 205, 215].map(id => weak(id, 900000, extra));
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const pos = (b: any, e: any): number => b.timeline.get(e.id).pos;
const zero = (b: any, e: any) => { b.timeline.get(e.id).pos = 0; };
const kill = async (b: any, src: any, v: any) => { await b.damage(src, v, 1e9, "NORMAL", 1, null); await b.drainEvents(); };
const seal = () => markDef({ id: "t33l:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
const curse = () => markDef({ id: "t33l:curse", name: "无法复活", category: StatusCategory.DEBUFF_MARK, blocksRevive: true, desc: "test" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["598_01", "598_02", "598_03"].every(id => bettingKitSkillOf(id)?.module === "betting-shakubana-momo598.ts"));
  ok("coverage declares the AI rule", !!bettingAiRuleOf(598));
  const { b, m, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("not mixed up with Momo 200", !M.isMomo598((await match([unit(200, 30000), unit(203, 30000)], FOES())).allies[0]));
}

sec("[1] Battle start: New Bud on the ally with the lowest HP");
{
  const { b, m, allies } = await match(RED(), FOES());
  ok("ally 1 only, 3 triggers", M.budOn(allies[1]) === 3 && allies.filter(a => M.budOn(a) > 0).length === 1);
  ok("no Full Bloom yet", allies.every(a => !a.hasStatus(M.BLOOM_ID)) && m.alive && !!b);
}

sec("[2] 携芳意: 15% of the target's max HP + New Bud; crit heals one more ally");
{
  const { b, m, allies } = await match(RED(), FOES());
  allies.forEach(a => { a.hp = 1000; });
  allies[3].hp = 500;
  setOrbs(b, m, 2);
  await act(b, m, "598_02", allies[2]);
  ok("no crit: 15% of the target's max HP, 2 onibi", near(allies[2].hp, 1000 + allies[2].maxHp * 0.15) && b.teams[0].orbs.current === 0, String(allies[2].hp));
  ok("nobody else healed, New Bud on the target", allies[3].hp === 500 && allies[1].hp === 1000 && M.budOn(allies[2]) === 3);
}
{
  const { b, m, allies } = await match(RED({ cri: 100, crid: 200 }), FOES());
  allies.forEach(a => { a.hp = 1000; });
  allies[3].hp = 500;
  setOrbs(b, m, 2);
  await act(b, m, "598_02", allies[2]);
  ok("crit: x2 on the target", near(allies[2].hp, 1000 + allies[2].maxHp * 0.3), String(allies[2].hp));
  ok("crit: the ally with the lowest HP ratio too, no New Bud", near(allies[3].hp, 500 + allies[3].maxHp * 0.3) && M.budOn(allies[3]) === 0 && allies[1].hp === 1000, String(allies[3].hp));
}

sec("[3] New Bud: 10% of Momo's max HP at the bearer's turn start, 3 times, then Full Bloom 3 turns and +30% bar");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  const v = allies[1];
  zero(b, m);
  for (let i = 1; i <= 2; i++) {
    v.hp = 1000;
    await act(b, v, "203_01", foes[0], "NORMAL");
    ok(`trigger ${i}`, near(v.hp, 1000 + m.maxHp * 0.1) && M.budOn(v) === 3 - i, v.hp + "/" + M.budOn(v));
  }
  await act(b, v, "203_01", foes[0], "PSEUDO_TURN");
  ok("a pseudo turn does not trigger it", M.budOn(v) === 1);
  ok("Momo's bar unchanged so far", pos(b, m) === 0);
  await act(b, v, "203_01", foes[0], "NORMAL");
  ok("third trigger: removed, Full Bloom +50% ATK / DEF / SPD, Momo +30% bar", M.budOn(v) === 0 && near(v.prop("atk"), 1500) && near(v.prop("def"), 600) && near(v.speed, 150) && near(pos(b, m), 3000), [v.prop("atk"), v.prop("def"), v.speed, pos(b, m)].join());
  for (let i = 0; i < 2; i++) await act(b, v, "203_01", foes[0], "NORMAL");
  ok("still up after 2 more turns", v.hasStatus(M.BLOOM_ID));
  await act(b, v, "203_01", foes[0], "NORMAL");
  ok("gone after the 3rd", !v.hasStatus(M.BLOOM_ID) && near(v.prop("atk"), 1000));
  const r = await match(RED({ cri: 100, crid: 200 }), FOES());
  r.allies.forEach(a => { a.hp = 1000; });
  await act(r.b, r.allies[1], "203_01", r.foes[0], "NORMAL");
  ok("crit: every ally healed 20%", r.allies.every(a => near(a.hp, Math.min(a.maxHp, 1000 + r.m.maxHp * 0.2))), r.allies.map(a => a.hp).join());
}

sec("[4] Lethal damage on Momo while an ally bears New Bud");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  setOrbs(b, m, 2);
  await act(b, m, "598_02", allies[2]);
  m.hp = 5000; zero(b, m);
  await kill(b, foes[0], m);
  ok("damage nullified (HP kept), both New Buds removed, +30% bar each", m.alive && m.hp === 5000 && allies.every(a => M.budOn(a) === 0) && near(pos(b, m), 6000), m.hp + "/" + pos(b, m));
  await kill(b, foes[0], m);
  ok("no New Bud left: defeated", m.dead);
  const r = await match(RED(), FOES());
  await kill(r.b, r.foes[0], r.allies[1]);
  ok("a defeated bearer loses it", M.budOn(r.allies[1]) === 0);
  const s = await match(RED(), FOES());
  s.m.addStatus(seal(), s.foes[0].id, 1, 99, [], 1);
  await kill(s.b, s.foes[0], s.m);
  ok("passives sealed: defeated", s.m.dead);
}

sec("[5] 醒时花: revive, 10% of Momo's max HP, Full Bloom 3 turns, New Bud, +50% bar");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  const v = allies[2];
  await kill(b, m, v);
  setOrbs(b, m, 3);
  await act(b, m, "598_03", v);
  ok("revived at 1 + 10% of Momo's max HP", v.alive && near(v.hp, 1 + m.maxHp * 0.1), String(v.hp));
  ok("Full Bloom, New Bud, +50% bar, 3 onibi", v.hasStatus(M.BLOOM_ID) && near(v.speed, 150) && M.budOn(v) === 3 && near(pos(b, v), 5000) && b.teams[0].orbs.current === 0, [v.speed, M.budOn(v), pos(b, v)].join());
  for (let i = 0; i < 2; i++) await act(b, v, "205_01", foes[0], "NORMAL");
  ok("Full Bloom: up after 2 turns", v.hasStatus(M.BLOOM_ID));
  await kill(b, m, allies[3]);
  await b.revive(allies[3], 1);
  ok("revived by something else: 10% heal and Full Bloom, no New Bud, no bar", near(allies[3].hp, 1 + m.maxHp * 0.1) && allies[3].hasStatus(M.BLOOM_ID) && M.budOn(allies[3]) === 0 && pos(b, allies[3]) === 0);
  await kill(b, m, foes[0]);
  await b.revive(foes[0], 1);
  ok("revived enemy: nothing", foes[0].hp === 1 && !foes[0].hasStatus(M.BLOOM_ID));
}

sec("[6] Initial crit 100%: damage taken -35%");
{
  const taken = async (cri: number, sealed = false) => {
    const { b, m, foes } = await match(RED({ cri }), FOES());
    if (sealed) m.addStatus(seal(), foes[0].id, 1, 99, [], 1);
    const hp = m.hp;
    await b.damage(foes[0], m, 7000, "NORMAL", 1, null);
    return hp - m.hp;
  };
  const full = await taken(99);
  ok("99%: full damage", near(full, 7000 * 300 / 700, 0.01), String(full));
  ok("100%: x0.65", near(await taken(100), full * 0.65, 0.01));
  ok("100%, passives sealed: full damage", near(await taken(100, true), full, 0.01));
}

sec("[7] Free 醒时花 after an enemy action that defeated an ally, 3 per battle");
{
  const strong = () => FOES({ atk: 3e7 });
  const { b, m, foes, allies } = await match(RED(), strong());
  setOrbs(b, m, 0);
  for (let i = 1; i <= 3; i++) {
    allies[2].statuses.filter(s => s.def.id === M.BUD_ID).forEach(s => allies[2].expireStatus(s));
    const tr = await act(b, foes[0], "203_01", allies[2], "NORMAL");
    ok(`free cast ${i}`, allies[2].alive && tr.some(t => t.t === "DEATH" && t.id === allies[2].id) && M.budOn(allies[2]) === 3 && b.teams[0].orbs.current === 0);
  }
  await act(b, foes[0], "203_01", allies[2], "NORMAL");
  ok("fourth: stays defeated", allies[2].dead);
  const r = await match(RED(), strong());
  await kill(r.b, r.foes[0], r.allies[2]);
  await act(r.b, r.allies[1], "203_01", r.foes[0], "NORMAL");
  ok("not after an ally's action", r.allies[2].dead);
  const s = await match(RED(), strong());
  s.m.addStatus(StatusBook.get("stun")!, s.foes[0].id, 1, 99, [], 1);
  await act(s.b, s.foes[0], "203_01", s.allies[2], "NORMAL");
  ok("Momo stunned: no free cast", s.allies[2].dead);
  const c = await match(RED(), strong());
  c.allies[2].addStatus(curse(), c.foes[0].id, 1, 99, [], 1);
  await act(c.b, c.foes[0], "203_01", c.allies[2], "NORMAL");
  ok("an ally that cannot be revived stays defeated", c.allies[2].dead);
}

sec("[8] AI and full battle");
{
  const run = async (orbs: number, prep?: (r: any) => Promise<void> | void) => {
    const r = await match(RED(), FOES());
    await prep?.(r);
    setOrbs(r.b, r.m, orbs);
    const mark = r.b.trace.length;
    await r.b.runTurn(r.m, "NORMAL");
    const tr = r.b.trace.slice(mark) as any[];
    return { ...r, tr, chosen: tr.find(t => t.t === "AI_DECISION" && t.actor === r.m.id)?.chosen, aim: tr.find(t => t.t === "AI_TARGET" && t.actor === r.m.id)?.chosen };
  };
  const dead2 = async (r: any) => { await kill(r.b, r.m, r.allies[1]); await kill(r.b, r.m, r.allies[2]); };
  const a = await run(3, dead2);
  ok("fallen allies => 醒时花 on the highest ATK", a.chosen === "醒时花" && a.allies[2].alive && a.allies[1].dead, a.chosen + "/" + a.aim);
  ok("fallen ally, 2 onibi => 携芳意", (await run(2, dead2)).chosen === "携芳意");
  const c = await run(3, async r => { r.allies[1].addStatus(curse(), r.foes[0].id, 1, 99, [], 1); await kill(r.b, r.m, r.allies[1]); });
  ok("only an unrevivable fallen ally => 携芳意", c.chosen === "携芳意");
  const d = await run(8, r => { r.allies[3].hp = 100; });
  ok("nobody fallen => 携芳意 on the lowest HP ratio", d.chosen === "携芳意" && d.aim === d.allies[3].id);
  const e = await run(8, r => { r.m.hp = 100; });
  ok("Momo can be the lowest", e.aim === e.m.id);
  const f = await run(1, r => { r.foes[1].hp = r.foes[1].maxHp * 0.1; });
  ok("1 onibi => 回春舞, below 20% HP first", f.chosen === "回春舞" && f.aim === f.foes[1].id, f.chosen + "/" + f.aim);

  for (let seed = 1; seed <= 3; seed++) {
    const r = await match([...RED({ cri: 60 }), unit(200, 30000)], [203, 205, 215, 200, 203].map(id => unit(id, 30000, { atk: 4000, cri: 40 })), seed, false);
    await r.b.run();
    const tr = r.b.trace as any[];
    ok(`seed ${seed}: battle finishes`, r.b.winner !== undefined && r.b.winner !== null, String(r.b.winner));
    ok(`seed ${seed}: allies revived, at most 3 free casts`, tr.some(x => x.t === "REVIVE") && tr.filter(x => x.t === "SUBCAST" && x.actor === r.m.id).length <= 3);
  }
}

sec("[9] Two copies keep separate state");
{
  const { b, m, foes, allies } = await match(RED(), [weak(598, 900000), ...FOES().slice(1)]);
  ok("each side has its own New Bud", allies.filter(a => M.budOn(a) > 0).length === 1 && foes.filter(f => M.budOn(f) > 0).length === 1);
  zero(b, m); zero(b, foes[0]);
  await kill(b, foes[1], m);
  ok("only the own side's New Bud is spent", m.alive && allies.every(a => M.budOn(a) === 0) && foes.some(f => M.budOn(f) > 0) && pos(b, m) > 0 && pos(b, foes[0]) === 0);
  const t = await match([...RED(), unit(598, 60000)], FOES());
  await kill(t.b, t.m, t.allies[3]);
  await t.b.revive(t.allies[3], 1);
  ok("two in one team: the revive heal comes once", near(t.allies[3].hp, 1 + t.m.maxHp * 0.1) && t.allies.filter(a => M.budOn(a) > 0).length === 1);
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed, allies } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:598:revive") && allies.every(a => M.budOn(a) === 0));
  ok("BASE: hooks inert", M.KIT.ruleSkill!(b, m, () => 0) === null && M.KIT.gate!(b, m, sk(m, "598_03")) === null
    && await M.KIT.afterCast!(b, m, sk(m, "598_02").ir, m) === false && M.budOn(m) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33l: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
