// tests/betting-mechanics-31x.ts — pool kit 夜溟彼岸花 358 Nightveil Higanbana (betting-higanbana358.ts), MAX (betting) mode:
//   wiring + IR patch, Crimson Wither (HP loss, 6 seeds, Deep Slumber, Upper Hand), seed damage and the immune / shield
//   blossom, awakening (blossom cap, heal, ATK), seeds cleared, Path of Glowing Fire, 358_03 debuff / SPD, AI, full battle; BASE.
// Run: node battle-lab/tests/betting-mechanics-31x.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook, findImmuneStatus } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-higanbana358.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31x" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, h: b.teams[0].members.find((e: any) => M.isNightveil(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, type: string, id: string, target: any) => { await b.runPseudoTurn(e, type, { skill: sk(e, id), target }); await b.drainEvents(); };
const cast = (b: any, e: any, id: string, target: any) => act(b, e, "PSEUDO_TURN", id, target);
const turn = (b: any, e: any, id: string, target: any) => act(b, e, "NORMAL", id, target);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const hits = (tr: any[], src: number, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const total = (foes: any[], h: any) => foes.reduce((s: number, v: any) => s + M.seedsOn(v, h), 0);
const FOES5 = (extra: any = {}) => [203, 205, 202, 203, 205].map(id => weak(id, 900000, extra));
const RED = (extra: any = {}) => [unit(358, 60000, extra), unit(202, 30000), unit(203, 30000)];
const DEF = 300 / 700;   // DEF 400

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["358_01", "358_02", "358_03"].every(id => bettingKitSkillOf(id)?.module === "betting-higanbana358.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(358) === "betting-higanbana358.ts");
  const { b, h, installed } = await match(RED(), FOES5());
  ok("installed once", installed.length === 1 && installed[0].entityId === h.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 125% / 140% all, 3 onibi", sk(h, "358_01").ir.damage[0].ratioMax === 125 && sk(h, "358_03").ir.damage[0].ratioMax === 140 && sk(h, "358_03").ir.orb.cost === 3);
}

sec("[1] Upper Hand: Crimson Wither, Deep Slumber");
{
  const { b, h, foes } = await match(RED(), FOES5());
  ok("lost 40% of current HP", near(h.hp / h.maxHp, 0.6), String(h.hp / h.maxHp));
  const spread = foes.map((v: any) => M.seedsOn(v, h)).sort().join(",");
  ok("6 seeds: 1,1,1,1,2", spread === "1,1,1,1,2", spread);
  ok("no seed / blossom on herself", M.seedsOn(h, h) === 0 && M.blossomsOf(h) === 0 && !h.statuses.some((s: any) => ["3582_1", "3581_1"].includes(s.def.id)));
  ok("asleep", M.isAsleep(h));
  const hp = h.hp;
  await b.damage(foes[0], h, 50000, "NORMAL", 1, null);
  ok("immune to damage", h.hp === hp);
  ok("immune to control / debuffs / banishment", !!findImmuneStatus(h, bearerTurnControl("stun"), true) && !!findImmuneStatus(h, StatusBook.get("banish"), true));
  const mk = b.trace.length;
  await cast(b, h, "358_01", foes[0]);
  ok("cannot act (counter, assist)", hits(since(b, mk), h.id).length === 0);
}

sec("[2] Seeds: 100% ATK each at the end of the bearer's turn; immune / absorbed => blossom");
{
  const { b, h, foes, allies } = await match(RED(), FOES5());
  const two = foes.find((v: any) => M.seedsOn(v, h) === 2), one = foes.find((v: any) => M.seedsOn(v, h) === 1);
  let mk = b.trace.length;
  await turn(b, two, two.skills[0].ir.id, allies[1]);
  const t = hits(since(b, mk), h.id, two.id);
  ok("2 seeds => 2 hits of 100% ATK", t.length === 2 && t.every((x: any) => near(Number(x.applied), h.prop("atk") * DEF, 1e-3)), JSON.stringify(t.map((x: any) => x.applied)));
  ok("nobody else hit, no blossom", hits(since(b, mk), h.id).length === 2 && M.blossomsOf(h) === 0);
  mk = b.trace.length;
  await cast(b, one, one.skills[0].ir.id, allies[1]);
  ok("a pseudo turn does not trigger seeds", hits(since(b, mk), h.id).length === 0);
  one.addShield({ value: 1e7, sourceId: one.id, dispellable: true, tag: "t31x" });
  const hp = h.hp;
  await turn(b, one, one.skills[0].ir.id, allies[1]);
  ok("fully absorbed => +1 blossom and 10% max HP", M.blossomsOf(h) === 1 && near(h.hp - hp, h.maxHp * 0.1, 1e-3), String((h.hp - hp) / h.maxHp));
  const immune = markDef({ id: "t31x:immune", name: "t31x", category: StatusCategory.BUFF_STATE, immuneTo: ["DAMAGE"], desc: "test" } as any, StatusBook);
  two.addStatus(immune, two.id, 1, 9, [], 1);
  await turn(b, two, two.skills[0].ir.id, allies[1]);
  ok("immune, 2 seeds => +2 blossoms", M.blossomsOf(h) === 3);
}

sec("[3] Awakening: blossoms 3 / 4 / 5 / 6, heal, +10% ATK (max 3)");
{
  const { b, h, foes } = await match(RED(), FOES5());
  const atk0 = h.prop("atk");
  const caps: number[] = [], atks: number[] = [];
  for (let i = 0; i < 4; i++) {
    setOrbs(b, h, 0);
    const hp = h.hp, mk = b.trace.length;
    await turn(b, h, "358_01", foes[0]);
    const tr = since(b, mk);
    caps.push(Number(tr.find((x: any) => x.t === "STACKS" && x.status === M.BLOSSOM_ID)?.stacks));
    atks.push(h.prop("atk") / atk0);
    if (i === 0) {
      ok("seeds back, awake, attacked in the same turn", total(foes, h) === 0 && !M.isAsleep(h) && hits(tr, h.id).length > 0);
      ok("3 blossoms heal 30% max HP", near(h.hp - hp, h.maxHp * 0.3, 1e-3), String((h.hp - hp) / h.maxHp));
    }
    h.hp = h.maxHp;
    await cast(b, h, "358_02", h);
    ok("cast " + (i + 1) + ": asleep again, 6 seeds", M.isAsleep(h) && total(foes, h) === 6 && near(h.hp / h.maxHp, 0.6));
  }
  ok("blossoms recovered 3, 4, 5, 6", caps.join(",") === "3,4,5,6", caps.join(","));
  ok("ATK +10 / 20 / 30 / 30%", [1.1, 1.2, 1.3, 1.3].every((v, i) => near(atks[i], v, 1e-6)), atks.join(","));
}

sec("[4] Path of Glowing Fire");
{
  const { b, h, foes } = await match(RED(), FOES5());
  setPos(b, h, GOAL * 0.2);
  const mk = b.trace.length;
  await turn(b, h, "358_01", foes[0]);
  const tr = since(b, mk);
  const atk = h.prop("atk") * DEF;
  const on0 = hits(tr, h.id, foes[0].id).map((x: any) => Number(x.applied));
  ok("target: 125% then 3 x 80%", on0.length === 4 && near(on0[0], atk * 1.25, 1e-2) && on0.slice(1).every((x: number) => near(x, atk * 0.8, 1e-2)), JSON.stringify(on0));
  ok("0 + 1 + 2 random extra targets", hits(tr, h.id).length === 1 + 3 + 3, String(hits(tr, h.id).length));
  ok("no blossom left, +25% bar", M.blossomsOf(h) === 0 && near(pos(b, h), GOAL * 0.45, 1e-6), String(pos(b, h) / GOAL));
  const mk2 = b.trace.length;
  await cast(b, h, "358_01", foes[0]);
  ok("without blossoms: the basic only", hits(since(b, mk2), h.id).length === 1);
  await M.gainBlossoms(b, h, 30, "test");
  ok("blossom cap 10", M.blossomsOf(h) === 10);
  ok("blocked with blossoms", M.KIT.gate!(b, h, sk(h, "358_02")) === "CARRIES_DARK_BLOSSOMS");
  M.wither(b, h, "test");
  ok("blocked cast does nothing", !M.isAsleep(h) && total(foes, h) === 0);
}

sec("[5] Every seed cleared => blossoms gone, awake");
{
  const { b, h, foes } = await match(RED(), FOES5());
  await M.gainBlossoms(b, h, 2, "test");
  for (const v of foes.slice(1)) for (const s of v.statuses.filter((x: any) => x.def.id === M.SEED_ID)) v.expireStatus(s);
  await cast(b, foes[1], foes[1].skills[0].ir.id, h);
  ok("one bearer left: still asleep", M.isAsleep(h) && M.blossomsOf(h) === 2);
  foes[0].hp = 1;
  await b.damage(foes[1], foes[0], 1e6, "NORMAL", 1, null);
  ok("last bearer falls => awake, no blossom, +10% ATK", !foes[0].alive && !M.isAsleep(h) && M.blossomsOf(h) === 0 && M.wakesOf(h) === 1);
}

sec("[6] 358_03: 140% all, total ATK -30%, +50 SPD");
{
  const { b, h, foes } = await match(RED({ efh: 10000 }), FOES5());
  await turn(b, h, "358_01", foes[0]);
  const buff = markDef({ id: "t31x:atk", name: "t31x", category: StatusCategory.BUFF_STATE, desc: "test" } as any, StatusBook);
  foes[0].addStatus(buff, foes[0].id, 1, 99, [{ prop: "atk", value: 0.5, mode: "ADD_RATE" }], 1);
  const before = foes.map((v: any) => v.prop("atk")), spd = h.prop("spd");
  setOrbs(b, h, 8);
  const mk = b.trace.length;
  await turn(b, h, "358_03", foes[0]);
  const tr = since(b, mk);
  ok("140% on each enemy", foes.every((v: any) => hits(tr, h.id, v.id).length === 1 && near(Number(hits(tr, h.id, v.id)[0].applied), h.prop("atk") * DEF * 1.4, 1e-2)));
  ok("total ATK x 0.7 (buffed enemy too)", foes.every((v: any, i: number) => near(v.prop("atk"), before[i] * 0.7, 1e-6)));
  ok("+50 SPD after her turn", near(h.prop("spd"), spd + 50));
  setOrbs(b, h, 8);
  await cast(b, h, "358_03", foes[0]);
  ok("a second cast refreshes, no stacking", near(foes[0].prop("atk"), before[0] * 0.7, 1e-6) && near(h.prop("spd"), spd + 50));
  await turn(b, foes[1], foes[1].skills[0].ir.id, h);
  ok("ATK back after the enemy's turn", near(foes[1].prop("atk"), before[1], 1e-6) && near(foes[2].prop("atk"), before[2] * 0.7, 1e-6));
  setOrbs(b, h, 0);
  await turn(b, h, "358_01", foes[0]);
  ok("SPD gone after her next turn", near(h.prop("spd"), spd));
  const r = await match(RED(), FOES5({ efr: 1000000 }));
  await turn(r.b, r.h, "358_01", r.foes[0]);
  const a0 = r.foes[0].prop("atk");
  setOrbs(r.b, r.h, 8);
  await cast(r.b, r.h, "358_03", r.foes[0]);
  ok("RES resists the ATK reduction", near(r.foes[0].prop("atk"), a0));
  const s0 = await match(RED(), FOES5());
  await turn(s0.b, s0.h, "358_01", s0.foes[0]);
  const spd0 = s0.h.prop("spd");
  setOrbs(s0.b, s0.h, 0);
  await cast(s0.b, s0.h, "358_03", s0.foes[0]);
  ok("onibi short: basic, no SPD", near(s0.h.prop("spd"), spd0));
}

sec("[7] AI (KB row 358)");
{
  const { b, h, foes } = await match(RED(), FOES5());
  await turn(b, h, "358_01", foes[0]);
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, h, costOf)!.skill.ir.id;
  setOrbs(b, h, 3); h.hp = h.maxHp * 0.8;
  ok("above 40%, 3 onibi => 358_03", pick() === "358_03");
  setOrbs(b, h, 2);
  ok("2 onibi => basic", pick() === "358_01");
  setOrbs(b, h, 8); h.hp = h.maxHp * 0.39;
  ok("below 40% => Crimson Wither", pick() === "358_02");
  await M.gainBlossoms(b, h, 1, "test"); h.hp = h.maxHp * 0.2;
  ok("below 40% with blossoms => 358_03", pick() === "358_03");
}

sec("[8] Full battle");
{
  const { b, h } = await match([unit(358, 60000, { spd: 130, efh: 100, atk: 4000 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 90000, { atk: 8000 }), unit(205, 90000), unit(202, 90000, { atk: 8000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === h.id);
  ok("358_03 chosen by the hand-written rule", dec.some((x: any) => x.chosen === "殛尽黄泉" && String(x.rule ?? x.reason ?? "").includes("夜溟彼岸花")), [...new Set(dec.map((x: any) => x.chosen))].join(","));
  ok("Path of Glowing Fire cast", tr.some((x: any) => x.t === "SKILL_CAST" && x.actor === h.id && x.skill === "火照之路"));
  ok("seed damage dealt", tr.some((x: any) => x.t === "DAMAGE" && x.src === h.id && x.breakdown?.skill === "betting-tick:358"));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, h, installed } = await match(RED(), FOES5());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:358:senki:" + h.id) && !M.isAsleep(h));
  ok("BASE: hooks inert", M.KIT.ruleSkill!(b, h, () => 0) === null && M.KIT.gate!(b, h, sk(h, "358_02")) === null && await M.KIT.afterCast!(b, h, sk(h, "358_02").ir, h) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31x: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
