// tests/betting-mechanics-31y.ts — pool kit 小袖之手 302 Kosodenote (betting-kosode302.ts), MAX (betting) mode:
//   wiring + IR patch, basic 125%, Thread (panel, cap, link, removal), damage / control conduction (60%, 70%, no reactions,
//   exclusions), 302_03 (125% + 125%, +30%, refund), gate, target rules, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31y.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, EV, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook, BANISH_STATUS } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingGate } = await import(R + "compile/betting-mechanics.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-kosode302.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(302, 600000, extra), unit(202, 30000), unit(203, 30000)];
const FOES = () => [unit(203, 700000, { atk: 1, spd: 50 }), unit(205, 900000, { atk: 1, spd: 50, def: 500 }), unit(202, 800000, { atk: 1, spd: 50 })];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31y" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, k: b.teams[0].members.find((e: any) => M.isKosode(e)), foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, c: number, eps = 1) => Math.abs(a - c) <= eps;
const threadOf = (b: any) => b.teams[0].summons.find((s: any) => s.alive && M.isThread(s));
/** Forces every probability roll. */
const force = (b: any, hit: boolean) => { const orig = b.rng.testHit.bind(b.rng); b.rng.testHit = (p: number) => { orig(p); return hit; }; return () => { b.rng.testHit = orig; }; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares the skills", ["302_01", "302_02", "302_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kosode302.ts"));
  ok("skill choice is the compiled KB row", bettingAiRuleOf(302) === null && !M.KIT.ruleSkill);
  const { b, k, installed, foes } = await match();
  const n = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: 125% / 2 onibi / 3 onibi, flat refund off", sk(k, "302_01").ir.damage[0].ratioMax === 125 && sk(k, "302_02").ir.orb.cost === 2 && sk(k, "302_03").ir.orb.cost === 3 && sk(k, "302_03").ir.orb.gain === 0);
  const hp = foes[0].hp;
  await cast(b, k, "302_01", foes[0]);
  ok("basic 125% ATK", near(hp - foes[0].hp, k.prop("atk") * 1.25 * 300 / (300 + foes[0].prop("def"))));
}

sec("[1] Thread");
{
  const { b, k, foes } = await match();
  setOrbs(b, k, 4);
  await cast(b, k, "302_02", foes[1]);
  const t = threadOf(b), ids = M.linkIds(t);
  ok("on her side, 2 onibi paid", !!t && t.teamId === 0 && b.teams[0].orbs.current === 2);
  ok("links the target and another enemy", ids[0] === foes[1].id && ids[1] !== foes[1].id && foes.some(f => f.id === ids[1]));
  ok("60% max HP, 80% DEF", near(t.maxHp, foes[1].maxHp * 0.6) && near(t.prop("def"), foes[1].base.def * 0.8), t.maxHp + " / " + t.prop("def"));
  ok("cannot act, targetable, not counted for victory", b.timeline.get(t.id) == null && b.enemiesOf(1).includes(t) && b.teams[0].victoryCount() === 3);
  ok("gate while it stands", /针线在场/.test(String(bettingGate(b, k, sk(k, "302_02")))));
  await b.damage(foes[0], t, 9e9, DamageType.NORMAL, 1, null);
  ok("destroyed: skill usable again", !threadOf(b) && bettingGate(b, k, sk(k, "302_02")) === null);
  const seen = new Set<number>();
  for (let i = 0; i < 40; i++) { setOrbs(b, k, 4); await cast(b, k, "302_02", foes[1]); const s = threadOf(b); seen.add(M.linkIds(s)[1]); await b.damage(foes[0], s, 9e9, DamageType.NORMAL, 1, null); }
  ok("other end is random", seen.size === 2);
}
{
  const { b, k, foes } = await match([unit(302, 20000), unit(202, 30000)]);
  const t = M.summonThread(b, k, foes[1], foes[0]);
  ok("HP capped at 300% of her max HP", near(t.maxHp, k.maxHp * 3), t.maxHp + " / " + k.maxHp);
  foes[0].hp = 1;
  const stop = force(b, false);
  await b.damage(k, foes[0], 5000, DamageType.NORMAL, 1, null);
  stop();
  ok("linked enemy defeated: Thread gone", foes[0].dead && !threadOf(b));
  foes[2].hp = 1; await b.damage(k, foes[2], 5000, DamageType.NORMAL, 1, null);
  ok("one enemy left: 302_02 refused", /不足2/.test(String(bettingGate(b, k, sk(k, "302_02")))));
}

{
  const { b, k, foes } = await match();
  const turn = async (e: any) => { await b.runTurn(e, "NORMAL"); await b.drainEvents(); };
  M.summonThread(b, k, foes[1], foes[0]);
  await turn(foes[0]); await turn(foes[2]); await turn(foes[1]);
  ok("still there after 1 turn of the target", !!threadOf(b));
  await turn(foes[1]);
  ok("gone after 2 turns of the target, no unit lost", !threadOf(b) && foes.every((f: any) => f.alive) && bettingGate(b, k, sk(k, "302_02")) === null);
}

sec("[2] Damage conduction");
{
  const { b, k, foes, allies } = await match();
  M.summonThread(b, k, foes[1], foes[0]);
  k.addModifier({ prop: "dmgDealtB", value: 0.5, mode: "FIXED", source: "t31y" });
  foes[0].addModifier({ prop: "dmgTakenD", value: 0.3, mode: "FIXED", source: "t31y" });
  let reacted = 0;
  b.bus.register({ id: "t31y:passive", ownerId: foes[0].id, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: true, source: "PASSIVE", fn: async (c: any) => { if (c.input.target === foes[0]) reacted++; } });
  let stop = force(b, true);
  let a0 = foes[1].hp, b0 = foes[0].hp; const c0 = foes[2].hp;
  await b.damage(allies[1], foes[1], 5000, DamageType.NORMAL, 1, null);
  let lost = a0 - foes[1].hp, got = b0 - foes[0].hp;
  ok("70% to the other end only, never back", lost > 0 && near(got, lost * 0.7) && foes[2].hp === c0, lost + " -> " + got);
  const row = b.trace.filter((t: any) => t.t === "DAMAGE").pop();
  ok("conduction damage, hers, no crit, no passive reaction", row.type === "CONDUCTION" && row.src === k.id && !row.crit && reacted === 0);
  a0 = foes[1].hp; b0 = foes[0].hp;
  await b.damage(allies[1], foes[0], 5000, DamageType.NORMAL, 1, null);
  lost = b0 - foes[0].hp; got = a0 - foes[1].hp;
  ok("works from the other end, passives answer again", near(got, lost * 0.7) && reacted === 1, lost + " -> " + got);
  a0 = foes[1].hp; await b.damage(allies[1], foes[2], 5000, DamageType.NORMAL, 1, null);
  ok("an unlinked enemy conducts nothing", foes[1].hp === a0);
  stop();
  let n = 0; const N = 400;
  for (let i = 0; i < N; i++) { const h = foes[0].hp; await b.damage(allies[1], foes[1], 100, DamageType.NORMAL, 1, null); if (foes[0].hp < h) n++; }
  ok("about 60%", n / N > 0.53 && n / N < 0.67, String(n / N));
  stop = force(b, true);
  foes[0].hp = 5;
  await b.damage(allies[1], foes[1], 5000, DamageType.NORMAL, 1, null);
  stop();
  ok("conduction can kill, Thread gone", foes[0].dead && !threadOf(b));
}

sec("[3] Control conduction");
{
  const { b, k, foes, allies } = await match();
  const t = M.summonThread(b, k, foes[1], foes[0]);
  let added = 0;
  b.bus.register({ id: "t31y:add", ownerId: foes[0].id, code: EV.STATUS_ADD, range: "SELF", priority: 0, passive: false, fn: async () => { added++; } });
  const stop = force(b, true);
  const put = async (def: any, turns = 1, eff: any[] = []) => { foes[1].addStatus(def, allies[1].id, 1, turns, eff, 1); await b.drainEvents(); };
  await put(bearerTurnControl("deepFreeze"), 2, [{ prop: "spd", value: -20, mode: "FIXED" }]);
  const c = foes[0].statuses.find((s: any) => s.def.id === "deepFreeze");
  ok("same control: source, turns and effects kept", !!c && c.sourceId === allies[1].id && c.remaining === 2 && near(foes[0].prop("spd"), foes[0].base.spd - 20, 1e-6));
  ok("raises no STATUS_ADD on the other end; third enemy untouched", added === 0 && !foes[2].hasStatus("deepFreeze"));
  await put(StatusBook.get("frost")); await put(BANISH_STATUS);
  ok("Frostbite and Banish are not conducted", !foes[0].hasStatus("frost") && !foes[0].hasStatus("banish"));
  await put(markDef({ id: "t31y:slow", name: "slow", category: StatusCategory.DEBUFF_STATE, desc: "t31y" }, StatusBook));
  ok("a plain debuff is not conducted", !foes[0].hasStatus("t31y:slow"));
  foes[0].addStatus(markDef({ id: "t31y:imm", name: "imm", category: StatusCategory.BUFF_STATE, immuneTo: ["CONTROL"], desc: "t31y" } as any, StatusBook), foes[0].id, 1, 99, [], 1);
  await put(bearerTurnControl("stun"));
  ok("control immunity respected", foes[1].hasStatus("stun") && !foes[0].hasStatus("stun"));
  stop();
  let n = 0; const N = 400;
  for (let i = 0; i < N; i++) {
    for (const f of foes) for (const s of [...f.statuses]) f.expireStatus(s);
    await put(bearerTurnControl("silence"));
    if (foes[0].hasStatus("silence")) n++;
  }
  ok("about 60% against 0 effect RES", n / N > 0.53 && n / N < 0.67 && t.alive, String(n / N));
}

sec("[4] Threading the Needle");
{
  const { b, k, foes } = await match();
  const raw = (f: any) => k.prop("atk") * 1.25 * 300 / (300 + f.prop("def"));
  const stop = force(b, false);
  setOrbs(b, k, 5);
  let h = foes.map(f => f.hp);
  await cast(b, k, "302_03", foes[2]);
  let d = foes.map((f, i) => h[i] - f.hp);
  ok("no Thread: 125% to all, twice on the target, no refund", near(d[0], raw(foes[0])) && near(d[1], raw(foes[1])) && near(d[2], 2 * raw(foes[2])) && b.teams[0].orbs.current === 2, d.join(" / "));
  M.summonThread(b, k, foes[1], foes[0]);
  setOrbs(b, k, 5);
  h = foes.map(f => f.hp);
  await cast(b, k, "302_03", foes[1]);
  d = foes.map((f, i) => h[i] - f.hp);
  ok("+30% on linked enemies, both hits", near(d[0], 1.3 * raw(foes[0])) && near(d[1], 2.6 * raw(foes[1])) && near(d[2], raw(foes[2])), d.join(" / "));
  ok("2 onibi back", b.teams[0].orbs.current === 4, String(b.teams[0].orbs.current));
  stop();
}

sec("[5] Targets");
{
  const { b, k, foes, allies } = await match();
  const pick = (self: any, id: string) => M.KIT.target!(self, { id }, b.enemiesOf(self.teamId))?.target;
  ok("302_02: highest current HP", pick(k, "302_02") === foes[1]);
  foes[1].hp = 1000;
  ok("current, not max HP; others keep their rules", pick(k, "302_02") === foes[2] && pick(k, "302_03") === undefined && pick(allies[1], "302_02") === undefined);
}

sec("[6] Full battle");
{
  const { b, k } = await match([unit(302, 60000, { spd: 130 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 60000), unit(205, 90000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === k.id);
  ok("AI: Thread first, then 302_03", dec[0]?.chosen === "丝缕相连" && dec.some(t => t.chosen === "穿针引线"), dec.map(t => t.chosen).join(","));
  const tgt = tr.filter(t => t.t === "AI_TARGET" && t.actor === k.id);
  console.log("  " + JSON.stringify(Object.fromEntries(tgt.map(t => [t.skill, t.rule]))));
  ok("target rule used", tgt.some(t => t.skill === "丝缕相连" && String(t.rule).includes("绝对血量")));
  ok("conduction happened", tr.some(t => t.t === "DAMAGE" && t.type === "CONDUCTION" && t.src === k.id));
  ok("Thread never refused", !tr.some(t => t.t === "SUMMON_SLOT_FULL"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, foes, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:302:damage"));
  ok("BASE: hooks inert", M.KIT.gate!(b, k, sk(k, "302_02")) === null && M.KIT.target!(k, { id: "302_02" }, foes) === null
    && await M.KIT.afterCast!(b, k, { id: "302_02" }, foes[0]) === false && M.KIT.damageHook!({ id: "302_03" }) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31y: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
