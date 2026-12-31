// tests/betting-mechanics-32y.ts — pool kit 妙主九命猫 590 Meowlord Kyuumei Neko (betting-meowlord-kyuumeineko590.ts), MAX
//   (betting) mode: wiring + IR patches, King Form numbers, cats (awakening, order, duration, 4-cat bonus), Swift Guard and the
//   four cat effects, self cleanse, 4-debuff rule, Cat's Revenge hits, both lethal saves, unique effect, suppression, AI,
//   full battles (one and both sides); BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32y.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, shiftBar, controlsOn } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-meowlord-kyuumeineko590.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32y" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isMeowlord(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(590, 40000, { efh: 10000, efr: 139, ...extra }), unit(200, 40000), unit(203, 40000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(200, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
/** One empty own turn of `e` (its statuses tick) in which `during` runs before the action ends. */
const idle = (name: string, during?: () => void) => ({ name, cost: 0, ir: { id: "t", damage: [] }, execute: async () => { during?.(); } });
const turn = async (b: any, e: any, during?: () => void) => {
  const mark = b.trace.length;
  b.turn++;
  await b.runPseudoTurn(e, "NORMAL", { skill: idle("t32y", during), target: e });
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const pcts = (tr: any[], k: any, v: any) => hitsOn(tr, k, v).map(t => pct(t, k)).join();
const mods = (t: any) => Number(t.breakdown.modifiers.product);
const stun = (src: any, v: any) => v.addStatus(bearerTurnControl("stun"), src.id, 1, 2, [], 1);
const debuff = (n: number) => markDef({ id: "t32y:d" + n, name: "d" + n, category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "test " + n } as any, StatusBook);
const curse = (src: any, v: any, n: number) => v.addStatus(debuff(n), src.id, 1, 99, [], 1);
const guard = (k: any, n: number, turns = 9) => { for (let i = 0; i < n; i++) M.awakenCat(k, i, turns); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["590_01", "590_02", "590_03"].every(id => bettingKitSkillOf(id)?.module === "betting-meowlord-kyuumeineko590.ts"));
  ok("hand-written AI declared", bettingAiRuleOf(590) !== null && !!M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("costs 0 / 1 / 3", sk(k, "590_02").ir.orb.cost === 1 && sk(k, "590_03").ir.orb.cost === 3);
  ok("compiled purge and slots off", sk(k, "590_02").ir.purge.length === 0 && sk(k, "590_02").ir.statusRefConditionOnly.length === 2);
}

sec("[1] King Form: Upper Hand, -40% damage, crit damage = effect RES (max +300%), 4 turns");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const base = k.base.crid;
  ok("King Form at battle start", M.inKingForm(k) && near(k.prop("dmgTakenD"), -0.4), String(k.prop("dmgTakenD")));
  ok("139% RES => +139% crit damage", near(k.prop("crid"), base + k.prop("efr")) && near(k.prop("efr"), 1.39), k.prop("crid") + "/" + k.prop("efr"));
  const over = await match(RED({ efr: 420 }), FOES3());
  ok("cap +300%", near(over.k.prop("crid"), over.k.base.crid + 3), String(over.k.prop("crid")));
  for (let i = 0; i < 3; i++) await turn(b, k);
  ok("still on during the 4th turn", M.inKingForm(k));
  await turn(b, k);
  ok("gone after 4 own turns, crit damage back", !M.inKingForm(k) && near(k.prop("crid"), base) && near(k.prop("dmgTakenD"), 0));
  setOrbs(b, k, 1);
  b.turn++;
  await b.runPseudoTurn(k, "NORMAL", { skill: sk(k, "590_02"), target: k });
  ok("cast: 1 onibi", b.teams[0].orbs.current === 0 || b.trace.some((t: any) => t.t === "ORB_PAY" && t.actor === k.id && t.amount === 1));
  for (let i = 0; i < 3; i++) await turn(b, k);
  ok("cast in the own turn: 3 full turns later still on", M.inKingForm(k));
  await turn(b, k);
  ok("then gone", !M.inKingForm(k));
  ok("no compiled King Form", !b.trace.some((t: any) => t.t === "STATUS_APPLY" && t.status === "5901_1"));
  const before = b.trace.length;
  await turn(b, foes[0], () => stun(foes[0], b.teams[0].members[1]));
  ok("without King Form a controlled ally wakes no cat", M.catsOf(k).length === 0 && !b.trace.slice(before).some((t: any) => t.t === "SKILL_CAST" && t.skill === M.SWIFT_GUARD));
}

sec("[2] Enemy controls an ally: 1 cat (in order) + Swift Guard on the source, once per turn");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  let tr = await turn(b, foes[0], () => stun(foes[0], allies[1]));
  ok("one cat: Seimei", M.catsOf(k).join() === "0", M.catsOf(k).join());
  ok("Swift Guard: 27% x 2 (herself, Seimei)", pcts(tr, k, foes[0]) === "27,27", pcts(tr, k, foes[0]));
  ok("Seimei: +30% damage taken, through the source's next turn", near(foes[0].prop("dmgTakenD"), 0.3));
  await turn(b, foes[0]);
  ok("... then gone", near(foes[0].prop("dmgTakenD"), 0));
  tr = await turn(b, foes[1], () => stun(foes[1], allies[1]));
  ok("second turn: Hiromasa, 29% x (1+1+3)", M.catsOf(k).join() === "0,1" && pcts(tr, k, foes[1]) === "29,29,29,29,29", pcts(tr, k, foes[1]));
  tr = await turn(b, foes[2], () => stun(foes[2], allies[1]));
  ok("third: Kagura, 31% x 6, Neko -30% damage taken", M.catsOf(k).join() === "0,1,2" && pcts(tr, k, foes[2]) === Array(6).fill(31).join() && near(k.prop("dmgTakenD"), -0.7), k.prop("dmgTakenD") + " " + pcts(tr, k, foes[2]));
  await turn(b, k);
  ok("cats last until the end of her next turn", M.catsOf(k).length === 0);
  ok("Kagura's reduction too", near(k.prop("dmgTakenD"), -0.4), String(k.prop("dmgTakenD")));
  tr = await turn(b, foes[0], () => stun(allies[2], allies[1]));
  ok("a control from her own side does nothing", M.catsOf(k).length === 0);
  tr = await turn(b, foes[0], () => { stun(foes[1], allies[1]); stun(foes[2], allies[2]); foes[2].hp = foes[2].maxHp * 0.3; });
  ok("the 4th control is also the 4th debuff: 2 cats", M.catsOf(k).length === 2);
  const once = await match(RED(), FOES3());
  const t3 = await turn(once.b, once.foes[0], () => { for (const f of once.foes) stun(f, once.allies[1]); });
  ok("three controls in one turn: 1 cat, 2 hits", M.catsOf(once.k).length === 1 && t3.filter((t: any) => t.t === "DAMAGE" && t.src === once.k.id).length === 2);
  ok("two sources: the lower HP one", hitsOn(tr, k, foes[2]).length > 0 && hitsOn(tr, k, foes[1]).length === 0);
}

sec("[3] Yaobikuni dispels 2; 4 cats: +150 SPD, no push; no souls");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const spd = k.prop("spd");
  guard(k, 3);
  allies.forEach(a => { curse(k, a, 1); curse(k, a, 2); curse(k, a, 3); });
  await b.drainEvents();
  const tr = await turn(b, foes[0], () => stun(foes[0], allies[1]));
  ok("4th cat: Yaobikuni, 33% x 7", M.catsOf(k).length === 4 && pcts(tr, k, foes[0]) === Array(7).fill(33).join(), pcts(tr, k, foes[0]));
  const left = allies.map(a => a.statuses.filter((s: any) => String(s.def.id).startsWith("t32y:")).length).sort().join();
  ok("2 debuffs dispelled on one random ally", left === "1,3,3", left);
  ok("+150 SPD", near(k.prop("spd"), spd + 150), String(k.prop("spd")));
  b.timeline.shift(k.id, 0.5);
  const pos = b.timeline.get(k.id).pos;
  shiftBar(b, k, -0.3, "test");
  ok("push ignored", b.timeline.get(k.id).pos === pos);
  shiftBar(b, k, 0.1, "test");
  ok("pull works", b.timeline.get(k.id).pos > pos);
  shiftBar(b, foes[1], 0.5, "test");
  const fp = b.timeline.get(foes[1].id).pos;
  shiftBar(b, foes[1], -0.3, "test");
  ok("others can be pushed", b.timeline.get(foes[1].id).pos < fp);
  let seen = 0, souls = 0;
  b.bus.register({ id: "t32y:soul", ownerId: 0, code: "AFTER_DAMAGE", range: "ALL", priority: 0, passive: false, fn: async (c: any) => { if (c.input.source.id === k.id) { seen++; if (c.result.triggersSoul) souls++; } } });
  await turn(b, foes[1], () => stun(foes[1], allies[2]));
  ok("Swift Guard triggers no souls; no 5th cat", seen === 7 && souls === 0 && M.catsOf(k).length === 4, seen + "/" + souls);
  k.statuses.filter((s: any) => String(s.def.id) === M.CAT_IDS[0]).forEach((s: any) => k.expireStatus(s));
  await turn(b, foes[1]);
  ok("3 cats: SPD back, push works", near(k.prop("spd"), spd));
}

sec("[4] Neko controlled: 2 cats given up, every control removed, no cat, no Swift Guard");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  guard(k, 3);
  let tr = await turn(b, foes[0], () => { stun(foes[0], allies[1]); stun(foes[0], k); });
  ok("3 -> 1 cat, controls gone", M.catsOf(k).join() === "0" && controlsOn(k).length === 0, M.catsOf(k).join());
  ok("no Swift Guard that turn", hitsOn(tr, k, foes[0]).length === 0 && controlsOn(allies[1]).length === 1);
  tr = await turn(b, foes[1], () => stun(foes[1], k));
  ok("1 cat is not enough: the control stays", controlsOn(k).length === 1 && M.catsOf(k).length === 1);
}

sec("[5] Every 4 enemy debuffs: 1 cat + Swift Guard on the one that cast the 4th");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  await turn(b, foes[0], () => { curse(foes[0], allies[1], 1); curse(foes[0], allies[2], 1); curse(foes[0], k, 1); });
  ok("3 debuffs: nothing", M.catsOf(k).length === 0);
  let tr = await turn(b, foes[1], () => { curse(foes[1], allies[1], 2); curse(foes[1], allies[2], 2); });
  ok("the 4th: 1 cat, Swift Guard on its source", M.catsOf(k).length === 1 && pcts(tr, k, foes[1]) === "27,27", pcts(tr, k, foes[1]));
  tr = await turn(b, foes[2], () => { for (const n of [3, 4, 5]) curse(foes[2], allies[1], n); });
  ok("the 5th counted on: 4 more = the next cat", M.catsOf(k).length === 2 && hitsOn(tr, k, foes[2]).length === 5);
}

sec("[6] King's cast extends the cats by 1 turn");
{
  const { b, k } = await match(RED(), FOES3());
  guard(k, 2, 1);
  setOrbs(b, k, 1);
  b.turn++;
  await b.runPseudoTurn(k, "NORMAL", { skill: sk(k, "590_02"), target: k });
  ok("still on guard after that turn", M.catsOf(k).length === 2);
  await turn(b, k);
  ok("gone after the next", M.catsOf(k).length === 0);
}

sec("[7] Cat's Revenge: 2 x 70% + 135% per attacker");
{
  const { b, k, foes } = await match(RED(), FOES3());
  setOrbs(b, k, 6);
  ok("no cat: 70,70,135", pcts(await act(b, k, "590_03", foes[0]), k, foes[0]) === "70,70,135");
  guard(k, 3);
  const tr = await act(b, k, "590_03", foes[0]);
  ok("3 cats: 70,70,135 x 4", pcts(tr, k, foes[0]) === "70,70,135,135,135,135", pcts(tr, k, foes[0]));
  ok("single target, no cat effect", hitsOn(tr, k, foes[1]).length === 0 && near(foes[0].prop("dmgTakenD"), 0));
  ok("6 onibi paid", b.teams[0].orbs.current === 0);
  ok("onibi-short: basic 125%", pcts(await act(b, k, "590_03", foes[0]), k, foes[0]) === "125");
}

sec("[8] Lethal damage: saved once, then once more with 3+ cats");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const kill = async (src: any, alsoStun = false) => {
    const mark = b.trace.length;
    b.turn++;
    const strike = { name: "t32y-kill", cost: 0, ir: { id: "t", damage: [{ ratio: 1 }] }, execute: async () => {
      if (alsoStun) stun(src, k);
      await b.damage(src, k, 1e9, "NORMAL", 1, null);
      await b.damage(src, k, 1e9, "NORMAL", 1, null);
    } };
    await b.runPseudoTurn(src, "NORMAL", { skill: strike, target: k });
    return b.trace.slice(mark);
  };
  setOrbs(b, k, 0);
  const tr = await kill(foes[0], true);
  ok("alive at 50% HP, second hit immune", k.alive && near(k.hp, k.maxHp / 2, 1) && tr.some((t: any) => t.t === "IMMUNE" && t.dst === k.id), k.hp + "/" + k.maxHp);
  ok("controls removed, free Cat's Revenge on the source", controlsOn(k).length === 0 && pcts(tr, k, foes[0]) === "70,70,135", pcts(tr, k, foes[0]));
  ok("the immunity ends with it", !k.hasStatus(M.REVENGE_ID));
  guard(k, 3);
  const again = await kill(foes[1]);
  ok("second time with 3 cats: saved, 6 hits, cats gone", k.alive && pcts(again, k, foes[1]) === "70,70,135,135,135,135" && M.catsOf(k).length === 0, pcts(again, k, foes[1]));
  guard(k, 4);
  await kill(foes[0]);
  ok("third time, even with 4 cats: defeated", k.dead);
  const few = await match(RED(), FOES3());
  few.b.turn++;
  await few.b.damage(few.foes[0], few.k, 1e9, "NORMAL", 1, null);
  few.k.statuses.filter((s: any) => s.def.id === M.REVENGE_ID).forEach((s: any) => few.k.expireStatus(s));
  await few.b.damage(few.foes[0], few.k, 1e9, "NORMAL", 1, null);
  ok("second time without 3 cats: defeated", few.k.dead);
}

sec("[9] Unique effect, passive suppression");
{
  const { b, allies, foes } = await match([unit(590, 40000), unit(590, 40000), unit(200, 40000)], FOES3());
  const [a, c, ally] = allies;
  ok("only the first copy has King Form", M.inKingForm(a) && !M.inKingForm(c));
  ok("the second cannot pick the skill", M.KIT.gate!(b, c, sk(c, "590_02")) !== null && M.KIT.gate!(b, a, sk(a, "590_02")) === null);
  await turn(b, foes[0], () => stun(foes[0], ally));
  ok("only the first gets a cat", M.catsOf(a).length === 1 && M.catsOf(c).length === 0);
  const seal = markDef({ id: "t32y:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const s = await match(RED(), FOES3());
  s.k.addStatus(seal, s.foes[1].id, 1, 99, [], 1);
  await turn(s.b, s.foes[0], () => stun(s.foes[0], s.allies[1]));
  ok("sealed: no cat", M.catsOf(s.k).length === 0);
  await s.b.damage(s.foes[1], s.k, 1e9, "NORMAL", 1, null);
  ok("sealed: no save", s.k.dead);
}

sec("[10] AI and full battles");
{
  const decide = async (orbs: number, form: boolean) => {
    const { b, k, foes } = await match(RED(), FOES3());
    if (!form) k.statuses.filter((s: any) => s.def.id === M.KING_ID).forEach((s: any) => k.expireStatus(s));
    foes[0].hp = foes[0].maxHp * 0.2;
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    return { tr: b.trace.slice(mark) as any[], k, foes };
  };
  const cast = (r: any) => r.tr.find((t: any) => t.t === "AI_DECISION" && t.actor === r.k.id)?.chosen;
  ok("no King Form => 国王驾到", cast(await decide(4, false)) === "国王驾到");
  const ult = await decide(4, true);
  ok("King Form => 猫的报仇 on the highest HP enemy", cast(ult) === "猫的报仇" && hitsOn(ult.tr, ult.k, ult.foes[1]).length === 3, JSON.stringify(ult.tr.find((t: any) => t.t === "AI_TARGET") ?? {}).slice(0, 200));
  const short = await decide(1, true);
  ok("King Form, 1 onibi => basic", cast(short) === "毛呼毛呼", String(cast(short)));

  for (const both of [false, true]) {
    const { b, k } = await match([unit(590, 30000, { spd: 130, efr: 139, cri: 60 }), unit(200, 30000), unit(203, 30000)],
      [both ? unit(590, 30000, { spd: 128, efr: 139, cri: 60 }) : unit(215, 30000), unit(205, 30000), unit(203, 30000)], 3, false);
    await b.run();
    ok((both ? "mirror" : "one side") + ": battle finishes", b.winner !== undefined && b.winner !== null, b.winner + " in " + b.turn);
    ok("  Cat's Revenge cast", b.trace.some((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "猫的报仇"));
  }
}

sec("[11] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:590:")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "590_03").ir) === null && M.KIT.ruleSkill!(b, k, () => 0) === null && M.KIT.gate!(b, k, sk(k, "590_02")) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32y: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
