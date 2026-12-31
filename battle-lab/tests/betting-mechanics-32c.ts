// tests/betting-mechanics-32c.ts — pool kit 云间不见岳 586 Lavaforged Fukengaku (betting-mizugaku586.ts), MAX (betting) mode:
//   wiring + IR patches, DEF-based basic, Divine Fire Realm (opening, Scorch per action, +25% spells, onibi discount, 3 turns,
//   death), Scorch (+16%, extra damage, cap), The Way Home, Molten Core, 崩山炙落, hit cap, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs, stacksOn } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-mizugaku586.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
// Red: 586, 216 Kodokushi (not fire), 205 Zashiki Warashi (fire). Blue: 203, 216, 215 (none fire).
const RED = (extra: any = {}) => [unit(586, 60000, extra), unit(216, 60000), unit(205, 60000)];
const BLUE = () => [weak(203, 900000), weak(216, 900000), weak(215, 900000)];
async function match(red: any[] = RED(), blue: any[] = BLUE(), startup = true, seed = 1) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, f: b.allEntities().find((e: any) => M.isLava(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));
const dmg = (tr: any[], src: number, dst: number) => tr.filter(t => t.t === "DAMAGE" && t.src === src && t.dst === dst).map(t => Number(t.breakdown.final));
const scorch = (e: any) => stacksOn(e, M.SCORCH_ID);
const cores = (e: any) => stacksOn(e, M.CORE_ID);
const setStacks = (e: any, id: string, n: number) => { const s = e.statuses.find((x: any) => x.def.id === id); if (!s) return; if (n) s.stacks = n; else e.expireStatus(s); };
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const red = (e: any) => 300 / (300 + e.prop("def"));
const clean = (es: any[]) => es.forEach(e => setStacks(e, M.SCORCH_ID, 0));
const L = M.LAVA;

sec("[0] Wiring");
{
  ok("in POOL_KITS, coverage, AI rule", POOL_KITS.includes(M.KIT) && ["586_01", "586_02", "586_03"].every(i => bettingKitSkillOf(i)?.module === "betting-mizugaku586.ts") && bettingAiRuleOf(586) === "betting-mizugaku586.ts");
  const { b, f, installed } = await match();
  const n = (b.bus as any).handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR patched", sk(f, "586_01").ir.damage[0].base === "def" && sk(f, "586_03").ir.heal.length === 0);
  ok("fire roster: 29 units, 379 / 216 not in it", M.FIRE_SHIKIGAMI.size === 29 && !M.FIRE_SHIKIGAMI.has(379) && !M.FIRE_SHIKIGAMI.has(216));
}

sec("[1] 先机 + realm");
{
  const { b, f, foes, allies } = await match();
  ok("battle start: realm up, 3 Scorch on every enemy, free", M.realmOwner(b, 0) === f && foes.every(e => scorch(e) === 3) && allies.every(e => scorch(e) === 0));
  await cast(b, foes[0], "203_01", f, "NORMAL");
  await cast(b, allies[1], "216_01", foes[0], "NORMAL");
  ok("own action: +1 Scorch on both sides", scorch(foes[0]) === 4 && scorch(allies[1]) === 1, scorch(foes[0]) + "," + scorch(allies[1]));
  await cast(b, allies[1], "216_01", foes[0]);
  ok("pseudo turn: no Scorch", scorch(allies[1]) === 1);
  for (let i = 0; i < 4; i++) await cast(b, foes[0], "203_01", f, "NORMAL");
  ok("Scorch cap 5", scorch(foes[0]) === 5);
  ok("onibi: fire ally -1, others full, basic 0", bettingCostOf(b, f, sk(f, "586_03")) === 1 && M.KIT.cost!(b, allies[1], sk(allies[1], "216_03"), 3) === 3 && M.KIT.cost!(b, allies[2], {}, 3) === 2 && bettingCostOf(b, f, sk(f, "586_01")) === 0);
  await cast(b, f, "586_01", foes[0], "NORMAL");
  await cast(b, f, "586_01", foes[0], "NORMAL");
  ok("still up in his 2nd turn", M.realmOwner(b, 0) === f);
  await cast(b, f, "586_01", foes[0], "NORMAL");
  ok("closed at the start of his 3rd turn", M.realmOwner(b, 0) === null);
  ok("no realm: no discount", bettingCostOf(b, f, sk(f, "586_03")) === 2);
  setOrbs(b, f, 8);
  clean([...foes, ...allies]);
  const paid = (await cast(b, f, "586_02", foes[0], "NORMAL")).filter(t => t.t === "ORB_PAY").map(t => t.amount).join();
  ok("cast: 3 onibi, realm, 3 Scorch", paid === "3" && M.realmOwner(b, 0) === f && foes.every(e => scorch(e) === 3), paid);
  ok("opening cast is not 'in the realm'", !st(f, M.SPELL_ID) && scorch(f) === 0 && cores(f) === 0);
  await cast(b, f, "586_01", foes[0], "NORMAL");
  ok("next own action: 1 Scorch", scorch(f) === 1);
  f.hp = 0; f.hpZero = true;
  await b.resolveLethal(f, foes[0].id);
  ok("closes on his death", !f.alive && M.realmOwner(b, 0) === null);
}

sec("[2] Basic, Scorch, hit cap");
{
  const { b, f, foes, allies } = await match();
  clean(foes);
  let d = dmg(await cast(b, f, "586_01", foes[0]), f.id, foes[0].id);
  const base = f.prop("def") * 4.8 * red(foes[0]);
  ok("480% DEF", d.length === 1 && near(d[0], base), d + " / " + base);
  M.addScorch(b, f, foes[0], 2, "test");
  d = dmg(await cast(b, f, "586_01", foes[0]), f.id, foes[0].id);
  ok("fire attack: x1.16, then 300% DEF, -1 stack", d.length === 2 && near(d[0], base * 1.16) && near(d[1], f.prop("def") * 3 * red(foes[0])) && scorch(foes[0]) === 1, String(d));
  let tr = await cast(b, allies[1], "216_01", foes[0]);
  ok("non-fire attack: nothing", scorch(foes[0]) === 1 && dmg(tr, f.id, foes[0].id).length === 0);
  tr = await cast(b, allies[2], "205_01", foes[0]);
  ok("other fire ally triggers it, his DEF used", scorch(foes[0]) === 0 && near(dmg(tr, f.id, foes[0].id)[0] ?? 0, f.prop("def") * 3 * red(foes[0])));
  f.base.atk = 10;
  d = dmg(await cast(b, f, "586_01", foes[0]), f.id, foes[0].id);
  ok("single damage capped at 20 x initial ATK", near(d[0], 200), String(d));
  // Scorch on his own side, hit by an enemy fire unit without an enemy 586
  const r = await match(RED(), [weak(205, 900000), weak(203, 900000), weak(216, 900000)]);
  M.addScorch(r.b, r.f, r.allies[1], 2, "test");
  tr = await cast(r.b, r.foes[0], "205_01", r.allies[1]);
  ok("no enemy 586: stack used, no extra damage", scorch(r.allies[1]) === 1 && tr.filter(t => t.t === "DAMAGE").length === 1);
}

sec("[3] Spells in the realm");
{
  const { b, f, foes, allies } = await match();
  clean(foes);
  const k = allies[1];
  setOrbs(b, k, 8);
  const atkSkill = k.skills.find((s: any) => s.cost > 0 && s.ir.damage?.length);
  const t1 = await cast(b, k, atkSkill.ir.id, foes[0]);
  const row = t1.find(t => t.t === "DAMAGE" && t.src === k.id);
  const b1 = row.breakdown;
  ok("first hit of the cast already +25%", near(b1.final, b1.raw * b1.defense.multiplier * 1.25), b1.final + " / " + b1.raw * b1.defense.multiplier);
  const rows = t1.filter(t => t.t === "DAMAGE" && t.src === k.id);
  ok("later hits +25% too, never twice", rows.every(t => near(t.breakdown.final, t.breakdown.raw * t.breakdown.defense.multiplier * 1.25)), String(rows.length));
  ok("buff 1 turn (pseudo turn), non-fire: no Core", st(k, M.SPELL_ID)?.remaining === 1 && near(k.prop("dmgDealtB"), 0.25) && cores(f) === 0);
  await cast(b, k, "216_01", foes[0], "NORMAL");
  ok("gone after its own turn", !st(k, M.SPELL_ID));
  setOrbs(b, k, 0);
  await cast(b, k, atkSkill.ir.id, foes[0]);
  ok("onibi-short fallback: no buff", !st(k, M.SPELL_ID));
  const z = allies[2], zs = z.skills.find((s: any) => s.cost > 0) ?? null;   // 205 may have no onibi skill
  if (zs) { setOrbs(b, z, 8); await cast(b, z, zs.ir.id, foes[0]); ok("fire ally's spell: +1 Molten Core", cores(f) === 1, zs.ir.id); }
  else {
    // 205 has no onibi skill: his own Way Home covers the fire case (section 4).
    ok("205 basic gives no Core", (await cast(b, z, "205_01", foes[0])).length > 0 && cores(f) === 0);
  }
}

sec("[4] The Way Home + Molten Core");
{
  const { b, f, foes, allies } = await match();
  setOrbs(b, f, 8);
  allies.forEach(a => { a.hp = a.maxHp * 0.5; });
  allies[1].hp = allies[1].maxHp * 0.2;
  const def = f.base.def, atk = allies[1].prop("atk"), d0 = allies[1].prop("def");
  const tr = await cast(b, f, "586_03", f);
  const heals = tr.filter(t => t.t === "HEAL" && t.src === f.id);
  const on = (e: any, k: number) => heals.filter(h => h.dst === e.id && near(h.amount, def * k, 1e-3)).length;
  ok("240% initial DEF on every ally", allies.every(a => on(a, 2.4) === 1), JSON.stringify(heals.map(h => [h.dst, h.amount])));
  ok("Core heal 200% on the lowest-HP% ally, once per gain (cast 2, realm 1)", on(allies[1], 2) === 2 && heals.length === 5);
  ok("2 + 1 Cores, 1 onibi paid", cores(f) === 3 && b.teams[0].orbs.current === 7, cores(f) + "," + b.teams[0].orbs.current);
  ok("DEF +25%, ATK +min(160% DEF, 25% ATK)", near(allies[1].prop("def") - d0, def * 0.25) && near(allies[1].prop("atk") - atk, Math.min(def * 1.6, allies[1].base.atk * 0.25)));
  ok("2 turns outside own turn", st(allies[1], M.HOME_ID).remaining === 2);
  await cast(b, f, "586_03", f, "NORMAL");
  ok("own turn: 2 more turns after it", st(f, M.HOME_ID).remaining === 2 && st(f, M.SPELL_ID).remaining === 1);
  // passive seal
  const seal = markDef({ id: "t32c:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test" } as any, StatusBook);
  f.addStatus(seal, foes[0].id, 1, 9, [], 1);
  const c0 = cores(f);
  setOrbs(b, f, 8);
  await cast(b, f, "586_03", f);
  ok("sealed: only the 2 Cores of the cast", (cores(f) || 8) - c0 === 2, c0 + "->" + cores(f));
}

sec("[5] 崩山炙落");
{
  const { b, f, foes, allies } = await match();
  clean(foes);
  await M.gainCores(b, f, 7, "test");
  ok("7 Cores: nothing", cores(f) === 7);
  let mark = b.trace.length;
  await M.gainCores(b, f, 1, "test");
  await b.drainEvents();
  let tr = b.trace.slice(mark);
  const want = f.prop("def") * 6 * red(foes[0]);
  ok("8 Cores: cleared, 3 x 600% DEF on every enemy", cores(f) === 0 && foes.every(e => { const d = dmg(tr, f.id, e.id); return d.length === 3 && d.every(x => near(x, f.prop("def") * 6 * red(e))); }), dmg(tr, f.id, foes[0].id) + " / " + want);
  ok("then 5 Scorch each, no onibi paid", foes.every(e => scorch(e) === 5) && !tr.some((t: any) => t.t === "ORB_PAY"));
  ok("first time: every ally +30% for good, no Core / realm buff from it", allies.every(a => near(a.prop("dmgDealtB"), 0.3)) && !st(f, M.SPELL_ID));
  mark = b.trace.length;
  await M.gainCores(b, f, 8, "test");
  await b.drainEvents();
  tr = b.trace.slice(mark);
  const d = dmg(tr, f.id, foes[0].id);
  ok("second time: +30% not repeated; 3 hits x1.16 Scorch, each with its 300% DEF extra", allies.every(a => near(a.prop("dmgDealtB"), 0.3)) && d.length === 6 && near(d[0], want * 1.3 * 1.16) && near(d[1], want / 2 * 1.3), String(d));
  const stun = markDef({ id: "t32c:stun", name: "眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, desc: "test" } as any, StatusBook);
  f.addStatus(stun, foes[0].id, 1, 99, [], 1);
  await M.gainCores(b, f, 8, "test");
  ok("cannot act: the 8 Cores wait", cores(f) === 8);
  f.expireStatus(st(f, "t32c:stun"));
  await cast(b, foes[0], "203_01", allies[1], "NORMAL");
  ok("goes off at the end of the next action", cores(f) === 0);
}

sec("[6] AI");
{
  const { b, f, foes } = await match();
  const cost = (s: any) => bettingCostOf(b, f, s);
  const pick = () => M.KIT.ruleSkill!(b, f, cost)!.skill.ir.id;
  setOrbs(b, f, 8);
  ok("realm up => The Way Home", pick() === "586_03");
  setOrbs(b, f, 0);
  ok("no onibi => basic", pick() === "586_01");
  for (let i = 0; i < 3; i++) await cast(b, f, "586_01", foes[0], "NORMAL");
  setOrbs(b, f, 3);
  ok("no realm, 3 onibi => Flame Cliff", pick() === "586_02");
  setOrbs(b, f, 2);
  ok("no realm, 2 onibi => The Way Home", pick() === "586_03");
}

sec("[7] Full battle, both sides carry him");
{
  const { b } = await match([unit(586, 30000, { spd: 130 }), unit(205, 30000), unit(216, 30000)], [unit(586, 30000, { spd: 120 }), unit(203, 30000), unit(216, 30000)], false, 3);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = new Set(tr.filter(x => x.t === "AI_DECISION" && M.isLava(b.allEntities().find((e: any) => e.id === x.actor))).map(x => x.chosen));
  ok("AI casts 炎崖 and 归山之路", dec.has("炎崖") && dec.has("归山之路"), [...dec].join(","));
  ok("崩山炙落 released", tr.some(x => x.t === "SKILL_CAST" && x.skill === M.ERUPTION));
  ok("no event overflow, Scorch never above 5", !tr.some(x => x.t === "EVENT_OVERFLOW") && !tr.some(x => x.t === "STACKS" && x.status === M.SCORCH_ID && x.stacks > L.scorchCap));
}

sec("[8] BASE mode");
{
  setSkillLevelMode("BASE");
  const { b, f, installed } = await match();
  ok("nothing installed, hooks inert", installed.length === 0 && !b.bus.hasHandler("betting:586:before") && M.KIT.ruleSkill!(b, f, () => 0) === null
    && M.KIT.damageHook!({ id: "586_01" } as any) === null && M.KIT.cost!(b, f, {}, 2) === 2 && await M.KIT.afterCast!(b, f, { id: "586_03" } as any, f) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
