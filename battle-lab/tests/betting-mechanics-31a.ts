// tests/betting-mechanics-31a.ts — pool kit 书翁 291 Bukkuman (betting-shoou291.ts), MAX (betting) mode:
//   wiring + IR patches, 先机 Flawless, 云游 (heal, control removal, Flawless, L5 second ally, L3 free 万象之书), 万象之书 (Mind
//   Strike record / settlement / cap / re-application / dispel / defeat, L5 second enemy, L3 free 云游), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-shoou291.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(291, 40000, { efh: 10000, ...extra }), unit(200, 40000), unit(203, 40000)];
const FOES = (extra: any = {}) => [unit(203, 900000, extra), unit(205, 800000, extra), unit(200, 700000, extra)];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => M.isShoou(e));
  return { b, s, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const turn = async (b: any, e: any, id: string, target: any, type = "NORMAL") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const has = (e: any, id: string) => e.statuses.find((x: any) => x.def.id === id);
/** 300 / (300 + DEF) of a unit. */
const mit = (e: any) => 300 / (300 + e.prop("def"));

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["291_01", "291_02", "291_03"].every(id => bettingKitSkillOf(id)?.module === "betting-shoou291.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(291) === "betting-shoou291.ts" && !!M.KIT.ruleSkill);
  const { b, s, installed } = await match();
  ok("installed once for him", installed.length === 1 && installed[0].entityId === s.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: basic 125%, both skills cost 2", sk(s, "291_01").ir.damage[0].ratioMax === 125 && sk(s, "291_02").ir.orb.cost === 2 && sk(s, "291_03").ir.orb.cost === 2);
  ok("IR: compiled heal / purge of 云游 removed", sk(s, "291_02").ir.heal.length === 0 && sk(s, "291_02").ir.purge.length === 0);
}

sec("[1] 先机 Flawless, 9% limit");
{
  const { b, s, foes, allies } = await match();
  ok("he starts with Flawless, allies do not", !!has(s, M.FLAWLESS_ID) && !has(allies[1], M.FLAWLESS_ID));
  let hp = s.hp;
  await b.damage(foes[0], s, 500000, DamageType.NORMAL);
  ok("a big hit deals 9% max HP", near(hp - s.hp, s.maxHp * 0.09), String((hp - s.hp) / s.maxHp));
  hp = s.hp;
  await b.damage(foes[0], s, 1000, DamageType.NORMAL);
  ok("a small hit is unchanged", near(hp - s.hp, 1000 * mit(s)), String(hp - s.hp));
  hp = s.hp;
  await b.damage(foes[0], s, 30000, DamageType.CONDUCTION);
  ok("transferred damage is not limited", hp - s.hp > s.maxHp * 0.09, String((hp - s.hp) / s.maxHp));
  setOrbs(b, s, 0);
  await turn(b, s, "291_01", foes[0]);
  ok("it ends with his first turn", !has(s, M.FLAWLESS_ID));
}

sec("[2] 云游");
{
  const { b, s, foes, allies } = await match();
  const [, a1, a2] = allies;
  a1.hp = a1.maxHp * 0.2; a2.hp = a2.maxHp * 0.5; foes[1].hp = foes[1].maxHp * 0.5;
  a1.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 3, [], 1);
  a1.addStatus(bearerTurnControl("sleep"), foes[0].id, 1, 3, [], 1);
  a2.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 3, [], 1);
  const buff = markDef({ id: "t31a:buff", name: "t31a", category: StatusCategory.BUFF_STATE, dispellable: true, removable: true, desc: "test buff" } as any, StatusBook);
  a2.addStatus(buff, a2.id, 1, 50, [], 1);
  setOrbs(b, s, 4);
  const h1 = a1.hp, h2 = a2.hp, mk = b.trace.length;
  await turn(b, s, "291_02", a1);
  ok("target healed 8% of his max HP", near(a1.hp - h1, s.maxHp * 0.08), String(a1.hp - h1));
  ok("another lowest ally healed 8% (L5)", near(a2.hp - h2, s.maxHp * 0.08), String(a2.hp - h2));
  ok("one control removed from the target only", !has(a1, "silence") && !!has(a1, "sleep") && !!has(a2, "silence"));
  ok("no ally buff dispelled", !!has(a2, "t31a:buff"));
  ok("Flawless on both, not on him", !!has(a1, M.FLAWLESS_ID) && !!has(a2, M.FLAWLESS_ID) && !has(s, M.FLAWLESS_ID));
  const hits = dmgOn(since(b, mk), s.id, foes[1].id);
  ok("L3: free 万象之书 80% on the lowest enemy, 2 onibi paid in all", hits.length === 1 && near(Number(hits[0].applied), 3000 * 0.8 * mit(foes[1])) && b.teams[0].orbs.current === 2,
    JSON.stringify({ n: hits.length, applied: hits[0]?.applied, orbs: b.teams[0].orbs.current }));
  const rec = M.strikeRecord(foes[1], s.id);
  ok("its Mind Strike is at 50% and holds its own hit", rec?.ratio === 0.5 && near(rec.taken, 3000 * 0.8 * mit(foes[1])), JSON.stringify(rec));
  setOrbs(b, s, 0);
  await turn(b, foes[0], "203_01", s);
  ok("Flawless lasts through the enemy turns", !!has(a1, M.FLAWLESS_ID));
  await turn(b, s, "291_01", foes[0]);
  ok("and ends with his next turn", !has(a1, M.FLAWLESS_ID) && !has(a2, M.FLAWLESS_ID));
}

sec("[3] 万象之书: two targets, settlement at the end of his next turn");
{
  const { b, s, foes, allies } = await match();
  foes[0].hp = foes[0].maxHp * 0.3; foes[2].hp = foes[2].maxHp * 0.6; allies[2].hp = allies[2].maxHp * 0.5;
  setOrbs(b, s, 2);
  const a2hp = allies[2].hp, mk = b.trace.length;
  await turn(b, s, "291_03", foes[0]);
  const tr = since(b, mk), hit = (f: any) => 3000 * 0.8 * mit(f);
  ok("80% on the target and on another lowest enemy (L5)", [foes[0], foes[2]].every(f => dmgOn(tr, s.id, f.id).length === 1 && near(Number(dmgOn(tr, s.id, f.id)[0].applied), hit(f)))
    && dmgOn(tr, s.id, foes[1].id).length === 0);
  ok("Mind Strike 100% on both; main hit recorded, second not", near(M.strikeRecord(foes[0], s.id).taken, hit(foes[0])) && M.strikeRecord(foes[0], s.id).ratio === 1
    && M.strikeRecord(foes[2], s.id)?.taken === 0, JSON.stringify([M.strikeRecord(foes[0], s.id), M.strikeRecord(foes[2], s.id)]));
  ok("L3: free level-1 云游 on the lowest ally", near(allies[2].hp - a2hp, s.maxHp * 0.08) && !!has(allies[2], M.FLAWLESS_L1_ID) && !has(allies[2], M.FLAWLESS_ID));
  const h = allies[2].hp;
  await b.damage(foes[1], allies[2], 500000, DamageType.NORMAL);
  ok("level-1 Flawless limits a hit to 15%", near(h - allies[2].hp, allies[2].maxHp * 0.15), String((h - allies[2].hp) / allies[2].maxHp));
  foes[2].addShield({ value: 500, sourceId: foes[2].id, dispellable: true, tag: "t31a" });
  await b.damage(allies[1], foes[2], 4000, DamageType.NORMAL);
  const taken = M.strikeRecord(foes[2], s.id).taken;
  ok("ally damage recorded, shield part included", near(taken, 4000 * mit(foes[2])), String(taken));
  setOrbs(b, s, 0);
  const mk2 = b.trace.length;
  await turn(b, s, "291_01", foes[1]);
  const settled = dmgOn(since(b, mk2), s.id, foes[2].id);
  ok("settles once at the end of his next turn: indirect, 100% of the record (DEF applies)", settled.length === 1 && settled[0].type === DamageType.INDIRECT
    && near(Number(settled[0].applied), taken * mit(foes[2])), JSON.stringify({ n: settled.length, applied: settled[0]?.applied }));
  ok("mark and record gone", !has(foes[2], M.STRIKE_ID) && M.strikeRecord(foes[2], s.id) === null && !has(foes[0], M.STRIKE_ID));
}

sec("[4] Cap, re-application, dispel, resist, defeat");
{
  const { b, s, foes } = await match();
  const cast = async (f: any) => { setOrbs(b, s, 2); await turn(b, s, "291_03", f, "PSEUDO_TURN"); };
  await cast(foes[0]);
  await b.damage(foes[1], foes[0], 100000, DamageType.TRUE);
  const old = M.strikeRecord(foes[0], s.id).taken;
  let mk = b.trace.length;
  await cast(foes[0]);
  const first = dmgOn(since(b, mk), s.id, foes[0].id)[0];
  ok("re-applied: the old record settles first, a new one starts", first?.type === DamageType.INDIRECT && near(Number(first.applied), old * mit(foes[0]), 1)
    && near(M.strikeRecord(foes[0], s.id).taken, 3000 * 0.8 * mit(foes[0])), JSON.stringify({ applied: first?.applied, rec: M.strikeRecord(foes[0], s.id) }));
  // cap: 1200% of his max HP
  s.maxHp = 1000; s.hp = 1000;
  await b.damage(foes[1], foes[0], 50000, DamageType.TRUE);
  mk = b.trace.length;
  await cast(foes[0]);
  const capped = dmgOn(since(b, mk), s.id, foes[0].id)[0];
  ok("settlement base limited to 1200% of his max HP", near(Number(capped?.applied), 12000 * mit(foes[0]), 1), String(capped?.applied));
  // dispel
  const st = has(foes[0], M.STRIKE_ID);
  foes[0].expireStatus(st);
  b.queueEvent(EV.STATUS_REMOVE, { battle: b, entity: foes[0], status: M.STRIKE_ID, by: "DISPEL" }, foes[0].id, foes[0].teamId);
  mk = b.trace.length;
  await b.drainEvents();
  ok("dispelled: record dropped, no damage", M.strikeRecord(foes[0], s.id) === null && dmgOn(since(b, mk), s.id, foes[0].id).length === 0);

  const r = await match(RED({ efh: 0 }), FOES({ efr: 1000000 }));
  setOrbs(r.b, r.s, 2);
  await turn(r.b, r.s, "291_03", r.foes[0]);
  ok("resisted: no Mind Strike, damage still dealt", r.foes.every(f => !has(f, M.STRIKE_ID)) && dmgOn(r.b.trace, r.s.id, r.foes[0].id).length === 1);

  const d = await match();
  setOrbs(d.b, d.s, 2);
  await turn(d.b, d.s, "291_03", d.foes[0]);
  const ally = d.allies.find((a: any) => has(a, M.FLAWLESS_L1_ID));
  mk = d.b.trace.length;
  while (has(d.s, M.FLAWLESS_ID)) d.s.expireStatus(has(d.s, M.FLAWLESS_ID));
  while (has(d.s, M.FLAWLESS_L1_ID)) d.s.expireStatus(has(d.s, M.FLAWLESS_L1_ID));
  await d.b.damage(d.foes[1], d.s, 1e7, DamageType.TRUE);
  await d.b.drainEvents();
  ok("defeated: Mind Strike settles at once, Flawless ends", !!ally && !d.s.alive && dmgOn(since(d.b, mk), d.s.id, d.foes[0].id).length === 1 && !has(d.foes[0], M.STRIKE_ID)
    && d.allies.every((a: any) => !has(a, M.FLAWLESS_L1_ID)));

  const f = await match();
  setOrbs(f.b, f.s, 0);
  await turn(f.b, f.s, "291_03", f.foes[0]);
  ok("onibi short: basic only, no Mind Strike, no free 云游", f.foes.every(x => !has(x, M.STRIKE_ID)) && !f.b.trace.some((t: any) => t.t === "SUBCAST" && t.actor === f.s.id));
}

sec("[5] AI");
{
  /** His next decision when `who` is at `ratio` HP. */
  const decide = async (who: number, ratio: number) => {
    const { b, s, foes, allies } = await match(RED({ spd: 300 }));
    setOrbs(b, s, 4);
    foes[1].hp = foes[1].maxHp * 0.4;
    allies[who].hp = allies[who].maxHp * ratio;
    const mk = b.trace.length;
    await b.runTurn(s, "NORMAL");
    const tr = since(b, mk);
    const dec = tr.find((t: any) => t.t === "AI_DECISION" && t.actor === s.id);
    const tgt = tr.find((t: any) => t.t === "AI_TARGET" && t.actor === s.id && t.skill === dec?.chosen);
    return { chosen: dec?.chosen, target: tgt?.chosen, foe: foes[1].id, ally: allies[who].id };
  };
  const calm = await decide(1, 0.5);
  ok("all allies above 30% => 万象之书 on the lowest HP ratio enemy", calm.chosen === "万象之书" && calm.target === calm.foe, JSON.stringify(calm));
  const hurt = await decide(1, 0.2);
  ok("an ally below 30% => 云游 on it", hurt.chosen === "云游" && hurt.target === hurt.ally, JSON.stringify(hurt));
  const { b, s } = await match();
  setOrbs(b, s, 1);
  ok("1 onibi => basic", M.KIT.ruleSkill!(b, s, () => 2)!.skill.ir.id === "291_01");
  const self = await decide(0, 0.2);
  ok("himself below 30% => 云游 on himself", self.chosen === "云游" && self.target === self.ally, JSON.stringify(self));
}

sec("[6] Full battle");
{
  const { b, s } = await match([unit(291, 20000, { spd: 130, efh: 100 }), unit(200, 15000, { atk: 5000 }), unit(203, 15000)],
    [unit(203, 20000, { atk: 5000 }), unit(205, 20000), unit(200, 20000, { atk: 5000 })], 3, false);
  await b.run();
  const dec = b.trace.filter((x: any) => x.t === "AI_DECISION" && x.actor === s.id).map((x: any) => x.chosen);
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("he casts 万象之书", dec.includes("万象之书"), [...new Set(dec)].join(","));
  ok("Mind Strike settled in play", b.trace.some((x: any) => x.t === "DAMAGE" && x.src === s.id && x.type === DamageType.INDIRECT));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, s, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:291:cap") && !has(s, M.FLAWLESS_ID));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(s, "291_03").ir) === null && M.KIT.target!(s, sk(s, "291_02").ir, [s]) === null
    && await M.KIT.afterCast!(b, s, sk(s, "291_02").ir, s) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
