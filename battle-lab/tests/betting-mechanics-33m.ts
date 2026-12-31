// tests/betting-mechanics-33m.ts — pool kit 市加美 600 Shinigami (betting-shinigami600.ts), MAX (betting) mode:
//   wiring + IR patches, blades (RES / DEF / crit), Flower Purge and Phantom Flower, Obsession on out-of-turn actions and by
//   the cast (-35% damage), Haze (-85% damage, +3 onibi, 2 turns), 寂灭现前 before / after the unlock, DEF ignored, AI, unique
//   effect, one Shinigami per side, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33m.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-shinigami600.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33m" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isShinigami(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(600, 40000, extra), unit(200, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [unit(203, 900000, extra), unit(205, 800000, extra), unit(200, 700000, extra), unit(215, 600000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const seq = (tr: any[], k: any, v: any) => hitsOn(tr, k, v).map(t => pct(t, k)).join();
/** Damage of one plain 1000-base hit. */
const probe = async (b: any, src: any, dst: any, type = "NORMAL") => {
  dst.hp = dst.maxHp;
  return Number((await b.damage(src, dst, 1000, type, 1, null)).final);
};
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const left = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id)?.remaining ?? 0;
/** The paid active skill of a filler. */
const jutsuOf = (e: any) => e.skills.find((s: any) => s.cost > 0);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["600_01", "600_02", "600_03"].every(id => bettingKitSkillOf(id)?.module === "betting-shinigami600.ts"));
  ok("coverage: hand-written AI rule", bettingAiRuleOf(600) === "betting-shinigami600.ts", String(bettingAiRuleOf(600)));
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("compiled heal and status slots removed", sk(k, "600_03").ir.heal.length === 0 && sk(k, "600_03").ir.statusRefConditionOnly?.length === 1 && sk(k, "600_02").ir.statusRefConditionOnly?.length === 3);
  ok("600_02 aims at an enemy", sk(k, "600_02").ir.targeting.join() === "敌方目标");
}

sec("[1] Battle start: Mercy blade +60% effect RES, +450 DEF; 先机 3 Flower Purge");
{
  const { k } = await match(RED(), FOES());
  ok("+60% RES", near(k.prop("efr"), 0.6), String(k.prop("efr")));
  ok("+450 DEF", near(k.prop("def"), 850), String(k.prop("def")));
  ok("no crit yet", near(k.prop("cri"), 0));
  ok("3 Flower Purge, 0 Phantom Flower", M.purge(k) === 3 && M.phantom(k) === 0, M.purge(k) + "/" + M.phantom(k));
}

sec("[2] Out-of-turn action: 1 Flower Purge used, 1 Phantom Flower gained, Obsession for that action, -35% damage");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const base = await probe(b, foes[0], allies[1]);
  const tr = await act(b, foes[0], "203_01", allies[1]);
  ok("purge 3 -> 2, phantom 0 -> 1", M.purge(k) === 2 && M.phantom(k) === 1);
  ok("Obsession placed, gone after the action", tr.some(t => t.t === "STATUS_APPLY" && t.status === M.TRAP_ID && t.dst === foes[0].id) && !has(foes[0], M.TRAP_ID));
  const hit = hitsOn(tr, foes[0], allies[1])[0];
  ok("the action's damage is x0.65", near(Number(hit.final) / (hit.breakdown.base / 1000 * base), 0.65, 0.01), JSON.stringify(hit).slice(0, 220));
  ok("a basic attack does not lead to Haze", !has(foes[0], M.HAZE_ID));
  await act(b, foes[0], "203_01", allies[1], "NORMAL");
  ok("own turn: nothing used", M.purge(k) === 2 && M.phantom(k) === 1);
  await act(b, allies[1], "200_01", foes[0]);
  ok("an ally outside its turn: nothing used", M.purge(k) === 2);
  foes[1].addStatus(StatusBook.get("stun")!, k.id, 1, 9, [], 1);
  await act(b, foes[1], "205_01", allies[1]);
  ok("an enemy that cannot act: nothing used", M.purge(k) === 2 && !has(foes[1], M.TRAP_ID));
  await act(b, foes[0], "203_01", allies[1]); await act(b, foes[0], "203_01", allies[1]);
  ok("purge used up", M.purge(k) === 0 && M.phantom(k) === 3);
  await act(b, foes[0], "203_01", allies[1]);
  ok("no Flower Purge: no Phantom Flower", M.phantom(k) === 3);
}

sec("[3] Haze: a 妖术 cast by an Obsession bearer; -85% damage, +3 onibi on skills, 2 turns");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const v = foes[0], j = jutsuOf(v), id = j.ir.id, cost0 = bettingCostOf(b, v, j);
  const base = await probe(b, v, allies[1]);
  await act(b, k, "600_02", v);
  ok("cast: Obsession on the target", has(v, M.TRAP_ID));
  ok("x0.65 while trapped", near(await probe(b, v, allies[1]) / base, 0.65, 1e-6));
  ok("fixed damage is not reduced", near(await probe(b, v, allies[1], "FIXED"), 1000, 1));
  setOrbs(b, v, 8);
  await act(b, v, id, allies[1], "NORMAL");
  ok("own turn, 妖术: Haze, Obsession gone", has(v, M.HAZE_ID) && !has(v, M.TRAP_ID));
  ok("2 turns left after that turn", left(v, M.HAZE_ID) === 2, String(left(v, M.HAZE_ID)));
  ok("x0.15", near(await probe(b, v, allies[1]) / base, 0.15, 1e-6));
  ok("+3 onibi on the skill, 0 on the basic", bettingCostOf(b, v, j) === cost0 + 3 && bettingCostOf(b, v, sk(v, "203_01")) === 0, bettingCostOf(b, v, j) + " vs " + cost0);
  await act(b, v, "203_01", allies[1]);
  ok("a pseudo turn does not shorten it", left(v, M.HAZE_ID) === 2);
  await act(b, v, "203_01", allies[1], "NORMAL"); await act(b, v, "203_01", allies[1], "NORMAL");
  ok("gone after 2 bearer turns", !has(v, M.HAZE_ID) && bettingCostOf(b, v, j) === cost0);

  await act(b, k, "600_02", v);
  setOrbs(b, v, 0);
  await act(b, v, id, allies[1], "NORMAL");
  ok("onibi-short (basic instead): no Haze", !has(v, M.HAZE_ID) && !has(v, M.TRAP_ID));
  setOrbs(b, v, 8);
  await b.runPseudoTurn(v, "PSEUDO_TURN", { skill: j, target: allies[1], free: true });
  ok("free 妖术 outside the turn: Haze, 2 turns", left(v, M.HAZE_ID) === 2, String(left(v, M.HAZE_ID)));
}

sec("[4] 爱见舍离: +3 Flower Purge (cap 5), +1 Phantom Flower, +100 SPD for 2 turns, one cast mark at a time");
{
  const { b, k, foes } = await match(RED(), FOES());
  await act(b, k, "600_02", foes[0], "NORMAL");
  ok("purge capped at 5, phantom 1", M.purge(k) === 5 && M.phantom(k) === 1, M.purge(k) + "/" + M.phantom(k));
  ok("+100 SPD, 2 turns left", near(k.prop("spd"), 200) && left(k, M.HASTE_ID) === 2, k.prop("spd") + "/" + left(k, M.HASTE_ID));
  await act(b, k, "600_02", foes[1], "NORMAL");
  ok("the cast mark moves", !has(foes[0], M.TRAP_ID) && has(foes[1], M.TRAP_ID));
  ok("SPD does not add up", near(k.prop("spd"), 200) && left(k, M.HASTE_ID) === 2);
  await act(b, k, "600_01", foes[0], "NORMAL"); await act(b, k, "600_01", foes[0], "NORMAL");
  ok("SPD gone after 2 turns", near(k.prop("spd"), 100));
}

sec("[5] 是身如幻: 120% ATK, +1 Flower Purge");
{
  const { b, k, foes } = await match(RED(), FOES());
  const tr = await act(b, k, "600_01", foes[0]);
  ok("1 hit of 120%", seq(tr, k, foes[0]) === "120", seq(tr, k, foes[0]));
  ok("purge 3 -> 4", M.purge(k) === 4);
}

sec("[6] 寂灭现前 with the Mercy blade: 2 onibi, +30% RES to allies for 2 turns, 130% ATK heal on the 3 lowest, no attack");
{
  const { b, k, foes, allies } = await match([...RED(), unit(205, 30000), unit(215, 30000)], FOES());
  ok("costs 2 before the unlock", bettingCostOf(b, k, sk(k, "600_03")) === 2);
  const ratios = [0.3, 0.9, 0.5, 0.2, 0.8];
  allies.forEach((a, i) => { a.hp = a.maxHp * ratios[i]; });
  const before = allies.map(a => a.hp);
  setOrbs(b, k, 4);
  const tr = await act(b, k, "600_03", foes[0], "NORMAL");
  ok("2 onibi paid", tr.some(t => t.t === "ORB_PAY" && t.actor === k.id && t.amount === 2));
  const gained = allies.map((a, i) => Math.round(a.hp - before[i]));
  ok("3 lowest healed for 130% ATK (3900), no one else", gained.join() === "3900,0,3900,3900,0", gained.join());
  ok("+30% RES on every ally", allies.slice(1).every(a => near(a.prop("efr"), 0.3)) && near(k.prop("efr"), 0.9));
  ok("2 turns", left(k, M.GRACE_ID) === 2 && left(allies[1], M.GRACE_ID) === 2);
  ok("no attack", foes.every(f => hitsOn(tr, k, f).length === 0));
  ok("+2 Phantom Flower, +1 Flower Purge", M.phantom(k) === 2 && M.purge(k) === 4);
  setOrbs(b, k, 4);
  await act(b, k, "600_03", foes[0], "NORMAL");
  ok("recast: RES does not add up", near(allies[1].prop("efr"), 0.3));
}

sec("[7] Judgment blade: unlocked at 5 Phantom Flowers, +50% crit, -350 DEF, 339% on the target and the 2 lowest others");
{
  const { b, k, foes } = await match(RED(), FOES());
  for (let i = 0; i < 3; i++) await act(b, k, "600_02", foes[0]);
  ok("3 Phantom Flowers: not yet", M.phantom(k) === 3 && !M.isJudging(k) && near(k.prop("cri"), 0));
  setOrbs(b, k, 6);
  foes[1].hp = foes[1].maxHp * 0.9; foes[2].hp = foes[2].maxHp * 0.2; foes[3].hp = foes[3].maxHp * 0.4;
  const tr = await act(b, k, "600_03", foes[0]);
  ok("this cast unlocks it (2 onibi paid) and attacks", M.isJudging(k) && tr.some(t => t.t === "ORB_PAY" && t.amount === 2));
  ok("339% once on the target and the 2 lowest others, in that order", foes.map(f => seq(tr, k, f)).join("|") === "339||339|339"
    && tr.filter(t => t.t === "DAMAGE" && t.src === k.id).map(t => t.dst).join() === [foes[0], foes[2], foes[3]].map(f => f.id).join(), foes.map(f => seq(tr, k, f)).join("|"));
  ok("Mercy effects stay, +50% crit", near(k.prop("cri"), 0.5) && k.prop("efr") >= 0.6 - 1e-9 && near(k.prop("def"), 850));
  ok("costs 3 from now on", bettingCostOf(b, k, sk(k, "600_03")) === 3);
  k.base.cri = -1;   // no crit: exact numbers
  const plain = hitsOn(await act(b, k, "600_01", foes[0]), k, foes[0])[0];
  ok("basic: 350 DEF ignored", near(Number(plain.final), 3600 * 300 / (300 + 50), 2), JSON.stringify(plain).slice(0, 200));
  foes[0].addStatus(StatusBook.get(M.HAZE_ID)!, k.id, 1, 9, [], 1);
  setOrbs(b, k, 3);
  const hz = await act(b, k, "600_03", foes[0]);
  const h = hitsOn(hz, k, foes[0])[0];
  ok("Haze: 369% and 450 DEF ignored (0 left)", pct(h, k) === 369 && near(Number(h.final), 3000 * 3.69, 3), JSON.stringify(h).slice(0, 200));
  ok("others stay at 339%", seq(hz, k, foes[2]) === "339");
  foes.slice(1).forEach(f => { f.alive = false; f.dead = true; f.hp = 0; });
  setOrbs(b, k, 3);
  ok("one enemy left: 1 hit", hitsOn(await act(b, k, "600_03", foes[0]), k, foes[0]).length === 1);
}

sec("[8] Seal, defeat, unique effect, one per side");
{
  const seal = markDef({ id: "t33m:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const { b, k, foes, allies } = await match(RED(), FOES());
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  await act(b, foes[0], "203_01", allies[1]);
  ok("passive seal does not stop an active skill's rule", M.purge(k) === 2);
  await b.damage(foes[1], k, 1e9, "NORMAL", 1, null);
  const tr = await act(b, foes[0], "203_01", allies[1]);
  ok("defeated: no more Obsession", k.dead && !tr.some(t => t.t === "STATUS_APPLY" && t.status === M.TRAP_ID));

  const two = await match([unit(600, 40000), unit(600, 40000), unit(203, 30000)], FOES());
  const [a1, a2] = two.allies;
  ok("second copy: no blade, no Flower Purge", near(a1.prop("efr"), 0.6) && near(a2.prop("efr"), 0) && M.purge(a2) === 0 && M.KIT.gate!(two.b, a2, sk(a2, "600_02")) === "UNIQUE_EFFECT");
  await act(two.b, two.foes[0], "203_01", a1);
  ok("one Flower Purge used in all", M.purge(a1) === 2 && M.purge(a2) === 0);

  const mir = await match(RED(), [unit(600, 40000), unit(203, 30000), unit(205, 30000)]);
  const e = mir.foes[0];
  await act(mir.b, mir.foes[1], "203_01", mir.allies[1]);
  ok("mirror: only the other side's stacks move", M.purge(mir.k) === 2 && M.purge(e) === 3 && M.phantom(e) === 0);
  await act(mir.b, e, "600_01", mir.allies[1]);
  ok("a Shinigami is not trapped", !mir.b.trace.some((t: any) => t.t === "STATUS_APPLY" && t.status === M.TRAP_ID && t.dst === e.id) && M.purge(mir.k) === 2);
}

sec("[9] AI and full battle");
{
  const own1 = (b: any, k: any, from = 0) => (b.trace as any[]).slice(from).filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  const { b, k, foes } = await match(RED(), FOES());
  const turn = async (orbs: number) => { setOrbs(b, k, orbs); const m = b.trace.length; await b.runTurn(k, "NORMAL"); return { d: own1(b, k, m)[0], tr: b.trace.slice(m) as any[] }; };
  const picks: string[] = [];
  for (const o of [3, 3, 3, 3]) picks.push((await turn(o)).d?.chosen);
  ok("no SPD buff => 爱见舍离, else 寂灭现前, again when it is over", picks.join() === "爱见舍离,寂灭现前,寂灭现前,爱见舍离", picks.join());
  foes[2].hp = foes[2].maxHp * 0.1;
  const low = await turn(0);
  ok("onibi-short: basic attack, below 20% HP first", low.d?.chosen === "是身如幻" && hitsOn(low.tr, k, foes[2]).length === 1, String(low.d?.chosen));

  const full = await match([unit(600, 40000, { spd: 130 }), unit(200, 30000), unit(203, 30000)], [unit(215, 30000), unit(203, 30000), unit(205, 30000)], 3, false);
  await full.b.run();
  const tr = full.b.trace as any[];
  ok("battle finishes", full.b.winner !== undefined && full.b.winner !== null, String(full.b.winner));
  ok("both skills used", ["爱见舍离", "寂灭现前"].every(s => own1(full.b, full.k).some(x => x.chosen === s)));
  ok("Obsession and Haze seen", tr.some(x => x.t === "STATUS_APPLY" && x.status === M.TRAP_ID) && tr.some(x => x.t === "STATUS_APPLY" && x.status === M.HAZE_ID));
  ok("no compiled status applied", !tr.some(x => x.t === "STATUS_APPLY" && ["6003_1", "6004_1", "6006_1"].includes(x.status)));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:600:")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "600_03").ir) === null && M.KIT.ruleSkill!(b, k, () => 0) === null && M.KIT.cost!(b, k, sk(k, "600_03"), 3) === 3
    && M.KIT.gate!(b, k, sk(k, "600_02")) === null && await M.KIT.afterCast!(b, k, sk(k, "600_02").ir, undefined) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33m: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
