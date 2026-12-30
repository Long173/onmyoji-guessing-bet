// tests/betting-mechanics-29d.ts — pool kit 祸津神 570 Magatsuhi (betting-magatsuhi570.ts), MAX (betting) mode:
//   wiring + IR patches, 祷言 (shield, Veils, team damage, crit damage, immunity, free casts), Veil reflection, unlock,
//   祸咒 (max-HP damage, Corrosion, HP loss, counter), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-magatsuhi570.ts");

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
const RED = (extra: any = {}, ally: any = {}) => [unit(570, 40000, { efh: 10000, ...extra }), weak(202, 30000, ally), weak(203, 31000, ally)];
const BLUE = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
async function match(red: any[] = RED(), blue: any[] = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t29d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isMagatsuhi(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basicOf = (e: any) => e.skills.find((s: any) => Number(s.cost) === 0);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** Real turn with a forced action, inside a TURN event node like Battle.runTurn. */
const turn = async (b: any, e: any, skill: any, target: any) => {
  await b.bus.within("TURN", { actor: e }, e.id, e.teamId, (id: number) => b.teamOf(id), () => b.runTurnInner(e, "NORMAL", { skill, target }));
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const sumOn = (tr: any[], src: number, dst: number, type?: string) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst && (!type || t.type === type)).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
const lossOn = (tr: any[], dst: number) => tr.filter((t: any) => t.t === "HP_LOSS" && t.dst === dst).reduce((s: number, t: any) => s + Number(t.amount), 0);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const shieldOf = (e: any) => (e.shields as any[]).filter(s => !s.broken && String(s.id).includes(M.SHIELD_TAG));
const freeCasts = (tr: any[]) => tr.filter((t: any) => t.t === "SUBCAST" && t.ref === "570_02");
/** Plain damage outside any skill (counts as single-target). */
const hit = (b: any, s: any, d: any, n: number) => b.damage(s, d, n, DamageType.FIXED);
/** Removes every Veil through single hits too small for a free 祷言. */
const strip = async (b: any, m: any, foe: any) => { while (M.veilsOf(m) > 0) await hit(b, foe, m, 1); };
const seal = () => markDef({ id: "t29d:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", desc: "t", suppressPassive: true } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["570_01", "570_02", "570_03"].every(id => bettingKitSkillOf(id)?.module === "betting-magatsuhi570.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(570) === "betting-magatsuhi570.ts" && !!M.KIT.ruleSkill);
  const { b, m, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = (b.bus as any).handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  ok("IR: 125% basic, no compiled shield / heal", sk(m, "570_01").ir.damage[0].ratioMax === 125 && !sk(m, "570_02").ir.shield.length && !sk(m, "570_03").ir.heal.length);
  ok("7 Veils, no other veil copy", M.veilsOf(m) === 7 && m.statuses.filter((s: any) => s.def.name === "咒纱").length === 1);
}

sec("[1] 祷言 in her own turn: -2 Veils, 20% shield, team damage");
{
  const { b, m, allies, foes } = await match();
  const a = allies[1];
  setOrbs(b, m, 4);
  await turn(b, m, sk(m, "570_02"), a);
  ok("costs 2 onibi", b.teams[0].orbs.current === 2, String(b.teams[0].orbs.current));
  ok("7 -> 5 Veils", M.veilsOf(m) === 5);
  ok("20% max HP, undispellable, one shield in total", shieldOf(a).length === 1 && near(shieldOf(a)[0].value, m.maxHp * 0.2) && !shieldOf(a)[0].dispellable && a.shields.length === 1 && !m.shields.length);
  ok("every ally +40% damage", allies.every((u: any) => near(u.prop("dmgDealtB"), 0.4)));
  let mk = b.trace.length;
  await turn(b, m, sk(m, "570_01"), foes[0]);
  const boosted = sumOn(since(b, mk), m.id, foes[0].id);
  ok("basic 125% x 1.4", near(boosted, 3000 * 1.25 * 1.4 * 300 / 700, 1), String(boosted));
  await turn(b, m, sk(m, "570_01"), foes[0]);
  ok("her buff ends after 2 more own turns", near(m.prop("dmgDealtB"), 0));
  await turn(b, a, basicOf(a), foes[0]);
  ok("ally: shield and buff after 1 turn", shieldOf(a).length === 1 && near(a.prop("dmgDealtB"), 0.4));
  await turn(b, a, basicOf(a), foes[0]);
  ok("ally: both gone after 2 turns", shieldOf(a).length === 0 && near(a.prop("dmgDealtB"), 0));
  setOrbs(b, m, 0);
  await turn(b, m, sk(m, "570_02"), a);
  ok("onibi short: no shield, no Veil spent", shieldOf(a).length === 0 && M.veilsOf(m) === 5);
}

sec("[2] Veil: single-target hits reflected, all-enemy hits not");
{
  const { b, m, foes } = await match();
  let mk = b.trace.length;
  await hit(b, foes[1], m, 1000);
  ok("7 -> 6, 45% true damage on every enemy", M.veilsOf(m) === 6 && foes.every((f: any) => near(sumOn(since(b, mk), m.id, f.id, "TRUE"), 450, 1)));
  mk = b.trace.length;
  m.addShield({ value: 1000, sourceId: m.id });
  await hit(b, foes[1], m, 1000);
  ok("absorbed hit still reflected", M.veilsOf(m) === 5 && near(sumOn(since(b, mk), m.id, foes[0].id), 450, 1));
  mk = b.trace.length;
  b.lose(m, 500);
  await b.drainEvents();
  ok("HP loss: no reaction", M.veilsOf(m) === 5 && sumOn(since(b, mk), m.id, foes[0].id) === 0);
  // two Magatsuhis: a reflection never answers a reflection; her 祸咒 is an all-enemy hit
  const r = await match(RED(), [unit(570, 900000, { efh: 10000 }), weak(205, 800000), weak(202, 700000)]);
  await hit(r.b, r.foes[1], r.m, 1000);
  ok("mirror: one Veil each hit, no ping-pong", M.veilsOf(r.m) === 6 && M.veilsOf(r.foes[0]) === 7);
  await strip(r.b, r.foes[0], r.m);
  setOrbs(r.b, r.foes[0], 8);
  const v = M.veilsOf(r.m);
  await turn(r.b, r.foes[0], sk(r.foes[0], "570_03"), r.allies[1]);
  ok("all-enemy hit: no Veil lost to it", sumOn(r.b.trace, r.foes[0].id, r.m.id, "NORMAL") > 0 && freeCasts(r.b.trace).filter((t: any) => t.actor === r.m.id).length === v - M.veilsOf(r.m), v + " -> " + M.veilsOf(r.m));
}

sec("[3] L2 immunity, L4 crit damage");
{
  const { b, m, allies, foes } = await match(RED({ cri: 100 }));
  const stun = () => applyContested(b, foes[0], m, StatusBook.get("stun"), null, 1, [], { skill: "t" });
  foes[0].base.efh = 1000;
  ok("7 Veils: stun and banish blocked", !(await stun()) && !(await applyContested(b, foes[0], m, StatusBook.get("banish"), null, 1, [], { skill: "t" })));
  for (let i = 0; i < 3; i++) await hit(b, foes[0], m, 1);
  ok("4 Veils: still immune", M.veilsOf(m) === 4 && !(await stun()));
  let mk = b.trace.length;
  await b.runPseudoTurn(m, "PSEUDO_TURN", { skill: sk(m, "570_01"), target: foes[0] });
  const plain = sumOn(since(b, mk), m.id, foes[0].id);
  m.addShield({ value: 1e6, sourceId: m.id });
  mk = b.trace.length;
  await b.runPseudoTurn(m, "PSEUDO_TURN", { skill: sk(m, "570_01"), target: foes[0] });
  ok("shielded: crit 150% -> 177%", near(sumOn(since(b, mk), m.id, foes[0].id) / plain, 1.77 / 1.5, 1e-3), String(sumOn(since(b, mk), m.id, foes[0].id) / plain));
  await hit(b, foes[0], m, 1);
  ok("3 Veils: stun lands", M.veilsOf(m) === 3 && await stun());
  await strip(b, m, foes[0]);
  m.statuses.filter((s: any) => s.def.id === "stun").forEach((s: any) => m.expireStatus(s));
  mk = b.trace.length;
  await b.runPseudoTurn(m, "PSEUDO_TURN", { skill: sk(m, "570_01"), target: foes[0] });
  ok("no Veil: no crit bonus", near(sumOn(since(b, mk), m.id, foes[0].id), plain, 1));
  void allies;
}

sec("[4] L5 free 祷言: hits above 10% of max HP, once per action");
{
  const { b, m, allies, foes } = await match();
  const a = allies[1];
  setOrbs(b, m, 0);
  await hit(b, foes[0], a, a.maxHp * 0.1);
  ok("exactly 10%: none", freeCasts(b.trace).length === 0);
  await hit(b, foes[0], a, a.maxHp * 0.11);
  ok("11%: free cast, 10% shield, -1 Veil", freeCasts(b.trace).length === 1 && near(shieldOf(a)[0]?.value ?? 0, m.maxHp * 0.1) && M.veilsOf(m) === 6 && b.teams[0].orbs.current === 0);
  ok("free cast raises team damage too", near(m.prop("dmgDealtB"), 0.4));
  // one action of an enemy: two big hits, one cast
  const heavy: any = { name: "heavy", cost: 0, ir: { id: "t_01", damage: [], targeting: ["敌方目标"] }, execute: async (bb: any, s: any, t: any) => { await hit(bb, s, t, t.maxHp * 0.3); await hit(bb, s, allies[2], allies[2].maxHp * 0.2); } };
  let mk = b.trace.length;
  await turn(b, foes[0], heavy, a);
  ok("once per action", freeCasts(since(b, mk)).length === 1);
  mk = b.trace.length;
  await turn(b, foes[1], heavy, a);
  ok("next action: again, shield refreshed not stacked", freeCasts(since(b, mk)).length === 1 && shieldOf(a).length <= 1);
  m.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  mk = b.trace.length;
  await turn(b, foes[0], heavy, a);
  ok("passive suppressed: none", freeCasts(since(b, mk)).length === 0);
  const gone = await match();
  await strip(gone.b, gone.m, gone.foes[0]);
  const from = gone.b.trace.length;
  await hit(gone.b, gone.foes[0], gone.allies[1], gone.allies[1].maxHp * 0.11);
  ok("no Veil left: none", M.veilsOf(gone.m) === 0 && freeCasts(since(gone.b, from)).length === 0);
  // herself: reflection and free cast
  const r = await match();
  await hit(r.b, r.foes[0], r.m, r.m.maxHp * 0.2);
  ok("on herself: -1 (hit) -1 (cast), shielded", M.veilsOf(r.m) === 5 && shieldOf(r.m).length === 1);
}

sec("[5] Last Veil gone: unlock");
{
  const { b, m, foes } = await match();
  ok("locked before", !!M.KIT.gate!(b, m, sk(m, "570_03")));
  m.hp = 20000;
  b.timeline.get(m.id).pos = GOAL * 0.2;
  const efr = m.prop("efr");
  await strip(b, m, foes[0]);
  ok("+100% RES, +50% bar", near(m.prop("efr") - efr, 1) && near(pos(b, m), GOAL * 0.7), String(pos(b, m) / GOAL));
  ok("25% max HP recovered", near(m.hp, 20000 - 7 + m.maxHp * 0.25, 1), String(m.hp));
  ok("unlocked", M.isUnlocked(m) && M.KIT.gate!(b, m, sk(m, "570_03")) === null);
}

sec("[6] 祸咒: 20% max HP, Corrosion, 10% HP loss");
{
  const { b, m, foes, allies } = await match();
  await strip(b, m, foes[0]);
  setOrbs(b, m, 8);
  const undying = markDef({ id: "t29d:undying", name: "undying", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", desc: "t", preventsLethal: "ONE" } as any, StatusBook);
  allies[1].addStatus(undying, m.id, 1, 9, [], 1);
  allies[1].hp = 100;
  m.hp = 100;
  await turn(b, m, sk(m, "570_03"), foes[1]);
  ok("an undying ally keeps 1 HP and its status", allies[1].alive && near(allies[1].hp, 1) && !!has(allies[1], "t29d:undying"));
  ok("her own loss kills her", !m.alive);
}
{
  const { b, m, foes, allies } = await match();
  await strip(b, m, foes[0]);
  setOrbs(b, m, 8);
  allies[2].hp = 100;
  const mk = b.trace.length;
  await turn(b, m, sk(m, "570_03"), foes[1]);
  const tr = since(b, mk), dmg = m.maxHp * 0.2 * 300 / 700;
  ok("3 onibi", b.teams[0].orbs.current === 5);
  ok("20% of her max HP on every enemy", foes.every((f: any) => near(sumOn(tr, m.id, f.id, "NORMAL"), dmg, 1)), sumOn(tr, m.id, foes[0].id, "NORMAL") + " / " + dmg);
  const cap = 9 * m.base.atk;
  ok("every unit loses 10% max HP, cap 900% ATK", near(lossOn(tr, m.id), m.maxHp * 0.1, 1) && near(lossOn(tr, allies[1].id), allies[1].maxHp * 0.1, 1) && foes.every((f: any) => near(lossOn(tr, f.id), Math.min(cap, f.maxHp * 0.1), 1)));
  ok("HP loss kills an ally below 10%", !allies[2].alive && m.alive);
  ok("Corrosion on the target only; her own loss hits it", !!has(foes[1], M.CORROSION_ID) && !has(foes[0], M.CORROSION_ID) && near(sumOn(tr, m.id, foes[1].id, "TRUE"), m.maxHp * 0.1, 1) && sumOn(tr, m.id, foes[0].id, "TRUE") === 0);
  let mk2 = b.trace.length;
  await hit(b, foes[0], m, 2000);
  ok("damage on her => equal true damage on the bearer", near(sumOn(since(b, mk2), m.id, foes[1].id, "TRUE"), 2000, 1) && sumOn(since(b, mk2), m.id, foes[0].id) === 0);
  await turn(b, foes[1], basicOf(foes[1]), allies[1]);
  ok("bearer turns do not count", !!has(foes[1], M.CORROSION_ID));
  await turn(b, m, sk(m, "570_01"), foes[0]);
  ok("gone at the end of her next turn", !has(foes[1], M.CORROSION_ID));
}

sec("[7] L5 counter 祸咒");
{
  const { b, m, foes, allies } = await match();
  await turn(b, foes[0], basicOf(foes[0]), m);
  ok("locked: no counter", !b.trace.some((t: any) => t.t === "COUNTER" && t.actor === m.id));
  await strip(b, m, foes[0]);
  setOrbs(b, m, 0);
  let mk = b.trace.length;
  await turn(b, foes[2], basicOf(foes[2]), m);
  let tr = since(b, mk);
  ok("half ratio on every enemy, free", foes.every((f: any) => near(sumOn(tr, m.id, f.id, "NORMAL"), m.maxHp * 0.1 * 300 / 700, 1)) && b.teams[0].orbs.current === 0, String(sumOn(tr, m.id, foes[0].id, "NORMAL")));
  ok("attacker gets the Corrosion, HP loss applies", !!has(foes[2], M.CORROSION_ID) && !has(foes[0], M.CORROSION_ID) && lossOn(tr, m.id) > 0);
  mk = b.trace.length;
  await turn(b, foes[0], basicOf(foes[0]), m);
  ok("once until her turn", !since(b, mk).some((t: any) => t.t === "COUNTER" && t.actor === m.id));
  await turn(b, m, sk(m, "570_01"), foes[0]);
  ok("counter Corrosion ends with her next turn", !has(foes[2], M.CORROSION_ID));
  mk = b.trace.length;
  await turn(b, foes[0], basicOf(foes[0]), allies[1]);
  ok("attack on an ally: none", !since(b, mk).some((t: any) => t.t === "COUNTER" && t.actor === m.id));
  m.addStatus(StatusBook.get("stun"), foes[0].id, 1, 1, [], 1);
  await turn(b, foes[0], basicOf(foes[0]), m);
  ok("controlled: none", !since(b, mk).some((t: any) => t.t === "COUNTER" && t.actor === m.id));
  m.statuses.filter((s: any) => s.def.id === "stun").forEach((s: any) => m.expireStatus(s));
  await turn(b, foes[0], basicOf(foes[0]), m);
  ok("charge kept, fires again", since(b, mk).filter((t: any) => t.t === "COUNTER" && t.actor === m.id).length === 1);
}

sec("[8] AI");
{
  const { b, m, allies, foes } = await match();
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? s?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, m, costOf)!.skill.ir.id;
  setOrbs(b, m, 2);
  ok("locked, 2 onibi => 祷言", pick() === "570_02");
  setOrbs(b, m, 1);
  ok("locked, 1 onibi => 低语", pick() === "570_01");
  allies[2].hp = 5000;
  ok("祷言 on the lowest-HP ally", sk(m, "570_02").pickTarget(b, m, foes).id === allies[2].id);
  m.hp = 3000;
  ok("herself when she is the lowest", sk(m, "570_02").pickTarget(b, m, foes).id === m.id);
  await strip(b, m, foes[0]);
  setOrbs(b, m, 3);
  ok("unlocked, 3 onibi => 祸咒", pick() === "570_03");
  setOrbs(b, m, 2);
  ok("unlocked, 2 onibi => 低语", pick() === "570_01");
  foes[2].hp = 1000;
  ok("祸咒 on the low-HP enemy (KB rule)", sk(m, "570_03").pickTarget(b, m, foes).id === foes[2].id);
}

sec("[9] Full battle");
{
  const { b, m } = await match([unit(570, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 60000, { spd: 120 }), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id).map((x: any) => x.chosen);
  ok("AI: 祷言 first, 祸咒 after the unlock, never back", dec.includes("祷言") && dec.includes("祸咒") && dec.lastIndexOf("祷言") < dec.indexOf("祸咒"), dec.join(","));
  ok("counter fired", tr.some((x: any) => x.t === "COUNTER" && x.actor === m.id));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id);
  ok("KB target rules applied", tgt.some((x: any) => x.skill === "祷言" && x.applied) && tgt.some((x: any) => x.skill === "祸咒" && x.applied), [...new Set(tgt.map((x: any) => x.skill + ":" + x.rule + ":" + x.applied))].join(" | "));
  ok("no event overflow", !tr.some((x: any) => x.t === "EVENT_OVERFLOW"));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed, foes } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:570:veil:" + m.id));
  await turn(b, foes[0], basicOf(foes[0]), m);
  ok("BASE: no Veil, hooks inert", M.veilsOf(m) === 0 && M.KIT.ruleSkill!(b, m, () => 0) === null && M.KIT.gate!(b, m, sk(m, "570_03")) === null && M.KIT.damageHook!({ id: "570_03" }) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
