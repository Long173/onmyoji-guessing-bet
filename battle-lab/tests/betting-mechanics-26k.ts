// tests/betting-mechanics-26k.ts — pool kit 紧那罗 353 Kinnara (betting-kinnara.ts), MAX (betting) mode:
//   wiring / IR, melody offer + per-round played set + hand-written KB AI, the five melodies (Gong damage + Isolation,
//   Shang 5 random hits, Jue bar + Crit DMG, Zhi heal + DEF, Yu onibi + dispel), Development riders (L2 bar, L3 crit cut
//   conversion and round reset, L4 Melody Protection), Prelude / Allegro L5 carried melodies, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26k.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef, applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const E = await import(R + "compile/betting-kinnara.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, tol = 0.01) => Math.abs(a / b - 1) < tol;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26k" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKinnara(e));
  return { b, k, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos ?? 0);
const orbs = (b: any) => Number(b.teams[0].orbs.current);
const setOrbs = (b: any, n: number) => { b.teams[0].orbs.orb = n; };
const nextRound = (b: any) => { b.environment.round = Number(b.environment.round ?? 0) + 1; };
const debuffDef = () => markDef({ id: "t26k_debuff", name: "测试减益", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "t26k" }, StatusBook);
const ctrlDef = () => markDef({ id: "t26k_ctrl", name: "测试控制", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, preventsAction: true, desc: "t26k control" }, StatusBook);
// 九命猫 207: no damage-taken passive (only crit stacks on its own attacks) — a clean damage target.
const FOE = 207;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["353_01", "353_02", "353_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kinnara.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(353) === "betting-kinnara.ts", String(bettingAiRuleOf(353)));
  const p: any = M7_PATCHES;
  ok("patch: 353_02 aimed at an enemy", JSON.stringify(p["353_02"]?.patch?.targeting) === JSON.stringify(["敌方目标"]));
  const { b, k, installed } = await match([unit(353, 20000), unit(FOE, 20000)], [unit(FOE, 30000)]);
  ok("installed once for Kinnara", installed.length === 1 && installed[0].entityId === k.id);
  ok("IR: Prelude 115%, Allegro 5 x 60% (3 onibi), Development 0 onibi",
    sk(k, "353_01").ir.damage[0].ratioMax === 115 && sk(k, "353_03").ir.damage[0].ratioMax === 60 && sk(k, "353_03").ir.hits === 5
    && bettingCostOf(b, k, sk(k, "353_03")) === 3 && bettingCostOf(b, k, sk(k, "353_02")) === 0);
  ok("install idempotent (execute wrapped once)", (E.KIT.install!(b, b.allEntities()), (sk(k, "353_02") as any).__kinnara === true));
  ok("other units are not Kinnara", !E.isKinnara(b.teams[1].members[0]));
}

sec("[1] Offer, played set per round, KB AI");
{
  const { b, k, allies } = await match([unit(353, 20000), unit(FOE, 20000)], [unit(FOE, 300000)]);
  const offer = E.offerOf(b, k);
  ok("2 distinct melodies offered, priority order", offer.length === 2 && offer[0] !== offer[1] && E.MELODIES.indexOf(offer[0]) < E.MELODIES.indexOf(offer[1]), offer.join(","));
  ok("offer stable within the turn", E.offerOf(b, k).join() === offer.join());
  E.setOffer(b, k, ["SHANG", "YU"]);
  setOrbs(b, 3);
  let r = E.KIT.ruleSkill!(b, k, costOf(b, k));
  ok("unplayed offered melody ⇒ Development (Shang first: priority)", r?.skill === sk(k, "353_02") && /商·山吹/.test(r!.rule), r?.rule);
  await E.playDevelopment(b, k, b.teams[1].members[0]);
  ok("Shang marked played this round; last = Shang", E.playedOf(b, k).join() === "SHANG" && E.lastMelodyOf(k) === "SHANG");
  r = E.KIT.ruleSkill!(b, k, costOf(b, k));
  ok("then the other offered melody (Yu)", r?.skill === sk(k, "353_02") && /羽·澈/.test(r!.rule), r?.rule);
  await E.playDevelopment(b, k, b.teams[1].members[0]);
  setOrbs(b, 3);
  r = E.KIT.ruleSkill!(b, k, costOf(b, k));
  ok("both offered played, 3 onibi ⇒ Allegro", r?.skill === sk(k, "353_03"), r?.rule);
  setOrbs(b, 2);
  r = E.KIT.ruleSkill!(b, k, costOf(b, k));
  ok("both played, 2 onibi ⇒ Development replaying Shang (0 onibi)", r?.skill === sk(k, "353_02") && /商·山吹/.test(r!.rule), r?.rule);
  nextRound(b);
  ok("referee round passes ⇒ played set empty", E.playedOf(b, k).length === 0 && E.roundKey(b) === "r" + b.environment.round);
  r = E.KIT.ruleSkill!(b, k, costOf(b, k));
  ok("new round: Development again", r?.skill === sk(k, "353_02") && /商·山吹/.test(r!.rule));
  b.turn = Number(b.turn ?? 0) + 1;
  const o2 = E.offerOf(b, k);
  ok("new turn: offer re-rolled (2 distinct)", o2.length === 2 && o2[0] !== o2[1]);
  ok("not this kit for others", E.KIT.ruleSkill!(b, allies[1], costOf(b, k)) === null);
  const saved = b.policies.endgame;
  b.policies.endgame = { ...saved, mode: "NONE" };
  ok("no referee rounds ⇒ whole battle is one round", E.roundKey(b) === "all");
  b.policies.endgame = saved;
}

sec("[2] Melodies");
{
  const { b, k, foes } = await match([unit(353, 20000, { efh: 300 }), unit(FOE, 20000), unit(FOE, 20000)],
    [unit(FOE, 300000), unit(FOE, 300000)]);
  const [f1, f2] = foes;
  // Prelude reference: 115% on f1.
  let a = f1.hp;
  await E.KIT.damageHook!(sk(k, "353_01").ir)!.run(b, k, [], f1);
  const pre = a - f1.hp;
  a = f1.hp;
  await E.playMelody(b, k, "GONG", f1, [], false);
  ok("Gong: 100% ATK (= Prelude / 1.15)", near(a - f1.hp, pre / 1.15), (a - f1.hp) + " vs " + pre);
  const iso = st(f1, E.ISOLATE_ID);
  ok("Gong: Isolation on the target, bearer's turns, 2 turns", !!iso && iso.def.durationPolicy === "TARGET_TURN" && iso.remaining === 2);
  await E.playMelody(b, k, "GONG", f2, [], false);
  ok("Isolation moves (at most 1 isolated enemy)", !!st(f2, E.ISOLATE_ID) && !st(f1, E.ISOLATE_ID));
  const h1 = f1.hp, h2 = f2.hp;
  const mark = b.trace.length;
  await E.playMelody(b, k, "SHANG", f1, [], false);
  const tot = (h1 - f1.hp) + (h2 - f2.hp);
  ok("Shang: 5 hits x 90% ATK on random enemies", near(tot, 5 * 0.9 * pre / 1.15, 0.01), String(tot));
  const [, m1, m2] = b.teams[0].members;
  const p1 = pos(b, m1), c1 = m1.prop("crid"), c0 = k.prop("crid");
  await E.playMelody(b, k, "JUE", undefined, [], false);
  ok("Jue: allies +10% bar", near(pos(b, m1) - p1, 0.1 * GOAL, 0.02) || pos(b, m1) >= GOAL, (pos(b, m1) - p1).toFixed(0));
  ok("Jue: allies +40% Crit DMG, 2 turns", near(m1.prop("crid") - c1, 0.4, 0.001) && near(k.prop("crid") - c0, 0.4, 0.001) && st(m2, E.JUE_ID)?.remaining === 2);
  m1.hp = 10000;
  const d1 = m1.prop("def");
  await E.playMelody(b, k, "ZHI", undefined, [], false);
  ok("Zhi: heals 80% of her ATK", near(m1.hp - 10000, 0.8 * k.prop("atk"), 0.01), String(m1.hp - 10000));
  ok("Zhi: +40% DEF, 2 turns", near(m1.prop("def") / d1, 1.4, 0.01) && st(m1, E.ZHI_ID)?.remaining === 2);
  // Yu: 2 allies carry a dispellable debuff + 1 a control ⇒ 3 dispelled ⇒ +1 onibi only.
  setOrbs(b, 0);
  m1.addStatus(debuffDef(), f1.id, 1, 3, [], 1);
  m2.addStatus(debuffDef(), f1.id, 1, 3, [], 1);
  k.addStatus(ctrlDef(), f1.id, 1, 3, [], 1);
  await E.playMelody(b, k, "YU", undefined, [], false);
  ok("Yu: 3 dispelled (control first) ⇒ +1 onibi", orbs(b) === 1 && !st(m1, "t26k_debuff") && !st(m2, "t26k_debuff") && !st(k, "t26k_ctrl"), "orbs " + orbs(b));
  setOrbs(b, 0);
  m1.addStatus(debuffDef(), f1.id, 1, 3, [], 1);
  await E.playMelody(b, k, "YU", undefined, [], false);
  ok("Yu: 1 dispelled (< 3) ⇒ +2 onibi", orbs(b) === 2 && !st(m1, "t26k_debuff"), "orbs " + orbs(b));
}

sec("[3] Development riders: L2 bar, L3 crit cut / Crit DMG, L4 Melody Protection");
{
  const { b, k, foes } = await match([unit(353, 200000), unit(FOE, 20000)], [unit(203, 300000, { cri: 100, crid: 200 })]);
  const [f1] = foes;
  ok("round start: crit cut 50%, no conversion", E.critCutOf(b, k) === 0.5 && E.conversionsOf(k) === 0);
  const hit = async () => { const a = k.hp; await b.withinResolution({ id: "HIT:t", type: "HIT" }, () => b.damage(f1, k, 3000, DamageType.NORMAL, 1, null)); return a - k.hp; };
  const full = await hit();
  E.setOffer(b, k, ["SHANG", "YU"]);  // no DEF buff on her (Zhi would change the damage taken)
  const p0 = pos(b, k), c0 = k.prop("crid");
  await E.playDevelopment(b, k, f1);
  ok("L2: +35% own action bar", near(pos(b, k) - p0, 0.35 * GOAL, 0.01), (pos(b, k) - p0).toFixed(0));
  ok("L3: 1 conversion: cut 40%, Crit DMG +20%", E.conversionsOf(k) === 1 && near(E.critCutOf(b, k), 0.4, 1e-9) && near(k.prop("crid") - c0, 0.2, 1e-6));
  const pr = st(k, E.PROTECT_ID);
  ok("L4: Melody Protection (blocks control, 1 turn outside her turn)", !!pr && pr.remaining === 1 && (pr.def.immuneTo ?? []).includes("CONTROL") && pr.def.consumeOnImmune === true);
  const landed = await applyContested(b, f1, k, bearerTurnControl("stun"), 1, 1, [], { skill: "t26k" });
  ok("Melody Protection blocks one control", !landed && !st(k, "stun"));
  for (let i = 0; i < 5; i++) await E.playDevelopment(b, k, f1);
  ok("conversions cap at 5: cut 0%, Crit DMG +100%", E.conversionsOf(k) === 5 && E.critCutOf(b, k) === 0 && near(k.prop("crid") - c0, 1.0, 1e-6));
  const none = await hit();
  ok("crit damage taken: 50% cut at round start vs 0% after 5 conversions", near(full / none, 0.5, 0.01), (full / none).toFixed(3));
  nextRound(b);
  ok("next round: conversion reset (cut 50%, Crit DMG back)", E.critCutOf(b, k) === 0.5 && E.conversionsOf(k) === 0 && near(k.prop("crid"), c0, 1e-6));
  ok("afterCast: 353_02 handled, 353_01 not", (await E.KIT.afterCast!(b, k, sk(k, "353_02").ir)) === true && (await E.KIT.afterCast!(b, k, sk(k, "353_01").ir)) === false);
}

sec("[4] Prelude / Allegro L5: carried melodies");
{
  const { b, k, foes, allies } = await match([unit(353, 20000), unit(FOE, 20000)], [unit(FOE, 300000)]);
  const [f1] = foes;
  const pre = E.KIT.damageHook!(sk(k, "353_01").ir)!, ult = E.KIT.damageHook!(sk(k, "353_03").ir)!;
  ok("hooks for 353_01 / 353_03 only", !!pre && !!ult && E.KIT.damageHook!(sk(k, "353_02").ir) === null);
  let mark = b.trace.length, a = f1.hp;
  await pre.run(b, k, [], f1);
  const d0 = a - f1.hp;
  ok("no melody played yet: Prelude carries nothing", !since(b, mark).some((x: any) => x.t === "SUBCAST"));
  E.setOffer(b, k, ["ZHI", "YU"]);
  await E.playDevelopment(b, k, f1);
  const conv = E.conversionsOf(k), played = E.playedOf(b, k).join();
  allies[1].hp = 10000;
  mark = b.trace.length;
  await pre.run(b, k, [], f1);
  ok("Prelude carries the last melody (Zhi heal)", since(b, mark).some((x: any) => x.t === "SUBCAST" && x.skill === "徵·薰风" && /L5/.test(x.clause)) && allies[1].hp > 10000);
  ok("carried: no riders, not counted as played", E.conversionsOf(k) === conv && E.playedOf(b, k).join() === played);
  E.setOffer(b, k, ["GONG", "JUE"]);
  await E.playDevelopment(b, k, f1);
  for (const s of [...f1.statuses]) f1.expireStatus(s);
  mark = b.trace.length; a = f1.hp;
  await ult.run(b, k, [], f1);
  const subs = since(b, mark).filter((x: any) => x.t === "SUBCAST").map((x: any) => x.skill);
  ok("Allegro carries every melody played this round (priority order)", subs.join() === "宫·赤之霞,徵·薰风", subs.join());
  ok("Allegro: 5 x 60% + carried Gong 100% on the target", near(a - f1.hp, d0 * (3 + 1) / 1.15, 0.01) && !!st(f1, E.ISOLATE_ID), String(a - f1.hp));
}

sec("[5] Full battle");
{
  const { b, k } = await match([unit(353, 40000, { spd: 160, cri: 60 }), unit(FOE, 30000), unit(FOE, 30000)],
    [unit(FOE, 30000, { cri: 60 }), unit(FOE, 30000, { cri: 60 }), unit(FOE, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const casts = tr.filter((x: any) => x.t === "SKILL_CAST" && x.actor === k.id);
  ok("Development cast and melodies played", casts.some((x: any) => x.skill === sk(k, "353_02").name) && tr.some((x: any) => x.t === "SUBCAST" && x.actor === k.id && x.clause === "弹奏律音"));
  const decisions = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id);
  ok("decides through the hand-written rule", decisions.length > 0 && decisions.every((x: any) => x.reason === "BETTING_RULE"), String(decisions.length));
  ok("Melody Protection granted", tr.some((x: any) => x.t === "STATUS_APPLY" && x.dst === k.id && x.status === E.PROTECT_ID));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match([unit(353, 20000), unit(FOE, 20000)], [unit(FOE, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no afterCast / rule / hook", (await E.KIT.afterCast!(b, k, sk(k, "353_02").ir)) === false && E.KIT.ruleSkill!(b, k, costOf(b, k)) === null
    && E.KIT.damageHook!(sk(k, "353_01").ir) === null && E.KIT.damageHook!(sk(k, "353_03").ir) === null);
  ok("BASE: no handler, execute not wrapped", !b.bus.hasHandler("betting:353:crit-cut") && !(sk(k, "353_02") as any).__kinnara);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26k: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
