// tests/betting-mechanics-32q.ts — pool kit 时曜泷夜叉姬 584 Glorious Takiyashahime (betting-glorious-takiyasha584.ts), MAX mode:
//   wiring + IR patches, Rewind (3 at the start / per cast, 1 per 25% HP lost, DR + SPD, full heal, control immunity), time rift of
//   skill 2, skill 3 numbers in and out of a rift, Silent Moment, Himiko interplay, unique effect, seal, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32q.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, TurnType } = await import(R + "kernel/types.ts");
const { StatusBook, BANISH_STATUS } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { applyContested, markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const H = await import(R + "compile/betting-himiko583.ts");
const M = await import(R + "compile/betting-glorious-takiyasha584.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32q" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isGlorious(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(584, 40000, extra), unit(202, 900000), unit(203, 900000)];
const FOES = (extra: any = {}) => [unit(203, 900000, extra), unit(205, 800000, extra), unit(202, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const since = async (b: any, run: () => Promise<unknown>) => { const m = b.trace.length; await run(); await b.drainEvents(); return (b.trace as any[]).slice(m); };
const act = (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => since(b, () => b.runPseudoTurn(e, type, { skill: sk(e, id), target }));
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base * t.breakdown.rate / k.prop("atk") * 100000) / 1000;
const seq = (tr: any[], k: any, v: any) => hitsOn(tr, k, v).map(t => pct(t, k)).join();
const loseShare = async (b: any, k: any, share: number) => { b.lose(k, k.maxHp * share); await b.drainEvents(); };
const chosen = (tr: any[], k: any) => tr.filter(t => t.t === "AI_DECISION" && t.actor === k.id).map(t => t.chosen);
const silent = (e: any) => e.hasStatus(M.SILENT_ID);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["584_01", "584_02", "584_03"].every(id => bettingKitSkillOf(id)?.module === "betting-glorious-takiyasha584.ts"));
  ok("AI rule declared", bettingAiRuleOf(584) !== null);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length, run = b.runPseudoTurn;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n && b.runPseudoTurn === run);
  ok("costs 0 / 0 / 3", sk(k, "584_01").cost === 0 && sk(k, "584_02").ir.orb.cost === 0 && sk(k, "584_03").ir.orb.cost === 3);
  const tr = await act(b, k, "584_01", b.teams[1].members[0]);
  ok("basic 125%", seq(tr, k, b.teams[1].members[0]) === "125", seq(tr, k, b.teams[1].members[0]));
}

sec("[1] Rewind: 3 at battle start, 1 per 25% HP lost in total, -25% damage and +25 SPD each, full heal at 3 used");
{
  const { b, k, foes } = await match(RED(), FOES());
  const spd = k.prop("spd");
  ok("3 stacks at battle start", M.rewind(k) === 3);
  await loseShare(b, k, 0.2);
  ok("20% lost: nothing", M.rewind(k) === 3 && M.guard(k) === 0);
  await loseShare(b, k, 0.06);
  ok("26% in total: 1 used", M.rewind(k) === 2 && near(k.prop("dmgTakenD"), -0.25) && k.prop("spd") === spd + 25, k.prop("dmgTakenD") + "/" + k.prop("spd"));
  await loseShare(b, k, 0.23);
  ok("49%: still 1", M.rewind(k) === 2);
  await b.damage(foes[0], k, k.maxHp * 0.02 / 0.75 * 700 / 300, "NORMAL", 1, null);
  await b.drainEvents();
  ok("damage counts too (51%): 2 used, -50%, +50 SPD", M.rewind(k) === 1 && near(k.prop("dmgTakenD"), -0.5) && k.prop("spd") === spd + 50, String(k.hp / k.maxHp));
  await loseShare(b, k, 0.25);
  ok("3 used: -75%, +75 SPD, all HP back", M.rewind(k) === 0 && near(k.prop("dmgTakenD"), -0.75) && k.prop("spd") === spd + 75 && k.hp === k.maxHp, String(k.hp / k.maxHp));
  await loseShare(b, k, 0.6);
  ok("no stack left: nothing more happens", M.rewind(k) === 0 && M.guard(k) === 3 && near(k.hp / k.maxHp, 0.4, 1e-3));
  const r = await match(RED(), FOES());
  await loseShare(r.b, r.k, 0.8);
  ok("80% at once: 3 used, full HP", M.rewind(r.k) === 0 && M.guard(r.k) === 3 && r.k.hp === r.k.maxHp);
  const s = await match(RED(), FOES());
  s.k.addShield({ value: 1e6, sourceId: s.k.id });
  await s.b.damage(s.foes[0], s.k, s.k.maxHp, "NORMAL", 1, null);
  ok("damage absorbed by a shield is not HP lost", M.rewind(s.k) === 3);
  const d = await match(RED(), FOES());
  await d.b.damage(d.foes[0], d.k, 1e9, "NORMAL", 1, null);
  ok("a lethal hit still defeats", d.k.dead);
}

sec("[2] The damage reduction / SPD last until the end of the next own turn");
{
  const { b, k, allies } = await match(RED(), FOES());
  await loseShare(b, k, 0.3);
  await b.runTurn(allies[1], "NORMAL");
  await act(b, k, "584_01", b.teams[1].members[0]);
  ok("kept through an ally's turn and an own pseudo turn", M.guard(k) === 1);
  setOrbs(b, k, 0);
  await b.runTurn(k, "NORMAL");
  ok("gone after the own turn", M.guard(k) === 0 && near(k.prop("dmgTakenD"), 0));
  setOrbs(b, k, 8);
  await b.runTurn(k, "NORMAL");
  ok("used in the rift of the own turn: kept", M.guard(k) === 1 && M.rewind(k) === 2);
  setOrbs(b, k, 0);
  await b.runTurn(k, "NORMAL");
  ok("... until the end of the next one", M.guard(k) === 0 && M.rewind(k) === 3);
}

sec("[3] 3 stacks: immune to control and banish");
{
  const { b, k, foes } = await match(RED(), FOES({ efh: 1e6 }));
  const put = (id: string) => applyContested(b, foes[0], k, id === "banish" ? BANISH_STATUS : StatusBook.get(id)!, null, 1, [], { skill: "t" });
  ok("3 stacks: stun and banish blocked", !(await put("stun")) && !(await put("banish")) && !k.hasStatus("stun"));
  await loseShare(b, k, 0.3);
  ok("2 stacks: stun lands", await put("stun"));
  await act(b, k, "584_02", k);
  ok("controlled: no cast", M.rewind(k) === 2);
}

sec("[4] Skill 2: +3 stacks and a time rift, skill 3 there: 45% more, Silent Moment");
{
  const { b, k, foes } = await match(RED(), FOES());
  await loseShare(b, k, 0.3);
  setOrbs(b, k, 5);
  const gauge = b.turn;
  const tr = await since(b, () => b.runTurn(k, "NORMAL"));
  ok("turn: skill 2, then skill 3 in the rift", chosen(tr, k).join() === "曜时之旅,烬时之斩", chosen(tr, k).join());
  ok("one ACTION_ONLY action", tr.filter(t => t.t === "TURN_TYPE" && t.type === TurnType.ACTION_ONLY).length === 1 && b.turn === gauge);
  ok("highest HP enemy: 3 x 82% then 12/24/186%, x1.45", seq(tr, k, foes[0]) === "118.9,118.9,118.9,17.4,34.8,269.7", seq(tr, k, foes[0]));
  ok("others: 12/24/186% x1.45", seq(tr, k, foes[1]) === "17.4,34.8,269.7" && seq(tr, k, foes[2]) === "17.4,34.8,269.7", seq(tr, k, foes[1]));
  ok("stacks back to 3, then 1 used", M.rewind(k) === 2);
  ok("3 onibi paid", b.teams[0].orbs.current === 2, String(b.teams[0].orbs.current));
  ok("Silent Moment put on all five others and ended", tr.filter(t => t.t === "STATUS_APPLY" && t.status === M.SILENT_ID).length === 5 && !b.allEntities().some(silent));
  setOrbs(b, k, 0);
  const poor = await since(b, () => b.runTurn(k, "NORMAL"));
  ok("no onibi: skill 2, basic in the rift, no Silent Moment", chosen(poor, k).join() === "曜时之旅,岁痕之断" && !poor.some(t => t.status === M.SILENT_ID), chosen(poor, k).join());
}

sec("[5] Skill 3 outside a rift; without a stack; a target that falls early");
{
  const { b, k, foes } = await match(RED(), FOES());
  setOrbs(b, k, 8);
  const tr = await act(b, k, "584_03", foes[1]);
  ok("no bonus, no Silent Moment", seq(tr, k, foes[1]) === "82,82,82,12,24,186" && seq(tr, k, foes[0]) === "12,24,186" && !tr.some(t => t.status === M.SILENT_ID), seq(tr, k, foes[1]));
  await act(b, k, "584_03", foes[1]);
  k.hp = k.maxHp * 0.9;
  setOrbs(b, k, 8);
  await act(b, k, "584_03", foes[1]);
  ok("third stack used by skill 3: full HP", M.rewind(k) === 0 && k.hp === k.maxHp);
  setOrbs(b, k, 8);
  const none = await act(b, k, "584_03", foes[1]);
  ok("no stack: only the 3 single hits", seq(none, k, foes[1]) === "82,82,82" && hitsOn(none, k, foes[0]).length === 0);
  const r = await match(RED(), FOES());
  setOrbs(r.b, r.k, 8);
  r.foes[1].hp = 10;
  const dead = await act(r.b, r.k, "584_03", r.foes[1]);
  ok("the target falls on hit 1: the all-enemy part still comes", hitsOn(dead, r.k, r.foes[1]).length === 1 && seq(dead, r.k, r.foes[0]) === "12,24,186");
  setOrbs(r.b, r.k, 0);
  const left = M.rewind(r.k);
  const fb = await act(r.b, r.k, "584_03", r.foes[0]);
  ok("onibi-short: basic, no stack used", seq(fb, r.k, r.foes[0]) === "125" && M.rewind(r.k) === left);
}

sec("[6] Silent Moment: no action, no damage, souls off, not a control, allies too");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const seen: any = { soul: 0, counter: null, dmg: null, all: null, control: null };
  b.bus.register({ id: "t:soul", ownerId: foes[0].id, code: "AFTER_DAMAGE", range: "ALL", priority: 0, source: "SOUL", passive: false, fn: async () => { seen.soul++; } });
  let once = false;
  b.bus.register({ id: "t:probe", ownerId: 0, code: "AFTER_DAMAGE", range: "ALL", priority: 0, passive: false, fn: async (ctx: any) => {
    if (once || ctx.input.source.id !== k.id) return;
    once = true;
    seen.all = [...foes, ...allies.filter((a: any) => a !== k)].every(silent) && !silent(k);
    const st = foes[0].statuses.find((s: any) => s.def.id === M.SILENT_ID);
    seen.control = String(st.def.category).startsWith("DEBUFF") || st.def.dispellable || st.def.removable;
    seen.counter = await b.counterAttack(foes[0], k.id);
    const hp = k.hp;
    await b.damage(foes[1], k, 50000, "NORMAL", 1, null);
    seen.dmg = hp - k.hp;
  } });
  setOrbs(b, k, 8);
  await b.runTurn(k, "NORMAL");
  ok("everybody else is in it during the cast", seen.all === true);
  ok("undispellable, not a control effect", seen.control === false);
  ok("no counterattack", seen.counter === false);
  ok("no damage dealt", seen.dmg === 0);
  ok("souls do not trigger", seen.soul === 0, String(seen.soul));
  await act(b, k, "584_01", foes[0], "PSEUDO_TURN");
  ok("souls work again afterwards", seen.soul === 1);
  ok("counterattacks too", await b.counterAttack(foes[0], k.id));
}

sec("[7] Himiko: +40% in an allied rift, rift granted by Himiko's skill 2");
{
  const { b, k, foes, allies } = await match([unit(584, 40000), unit(583, 900000, { atk: 100 }), unit(203, 900000)], FOES());
  for (const a of allies) for (const st of a.statuses.filter((s: any) => s.def.id === H.RADIANCE_ID)) a.expireStatus(st);
  setOrbs(b, k, 8);
  const own = await since(b, () => b.runTurn(k, "NORMAL"));
  ok("own rift: x1.45 on the ratio and +40% damage dealt", seq(own, k, foes[0]).startsWith("118.9") && hitsOn(own, k, foes[0]).every(t => near(t.breakdown.modifiers.dmgDealtB, 1.4)));
  setOrbs(b, k, 8);
  const h = allies[1];
  const granted = await since(b, () => b.runPseudoTurn(h, "PSEUDO_TURN", { skill: sk(h, "583_02"), target: k }));
  ok("Himiko's rift: skill 3 with x1.45, +40% and Silent Moment", chosen(granted, k).join() === "烬时之斩" && seq(granted, k, foes[0]).startsWith("118.9,118.9")
    && hitsOn(granted, k, foes[0]).every(t => near(t.breakdown.modifiers.dmgDealtB, 1.4)) && granted.some(t => t.t === "STATUS_APPLY" && t.status === M.SILENT_ID), chosen(granted, k).join());
  ok("nobody stays silent", !b.allEntities().some(silent));
}

sec("[8] Unique effect (one per side) and passive seal");
{
  const { b, foes } = await match([unit(584, 40000), unit(584, 40000), unit(203, 900000)], [unit(584, 900000), ...FOES().slice(1)]);
  const [a, c] = b.teams[0].members as any[];
  ok("only the first of the side starts with Rewind; the enemy one too", M.rewind(a) === 3 && M.rewind(c) === 0 && M.rewind(foes[0]) === 3);
  setOrbs(b, c, 8);
  const tr = await since(b, () => b.runTurn(c, "NORMAL"));
  ok("the second casts skill 3, no rift", chosen(tr, c).join() === "烬时之斩" && !tr.some(t => t.t === "TURN_TYPE" && t.type === TurnType.ACTION_ONLY), chosen(tr, c).join());
  await loseShare(b, c, 0.6);
  ok("the second has no Rewind effect", M.guard(c) === 0);
  const seal = markDef({ id: "t32q:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const r = await match(RED(), FOES());
  r.k.addStatus(seal, r.foes[0].id, 1, 99, [], 1);
  await loseShare(r.b, r.k, 0.6);
  ok("sealed: HP lost uses no stack", M.rewind(r.k) === 3 && M.guard(r.k) === 0);
}

sec("[9] AI targets and full battle");
{
  const { b, k, foes } = await match(RED(), FOES());
  setOrbs(b, k, 0);
  foes[2].hp = foes[2].maxHp * 0.15;
  const tr = await since(b, () => b.runTurn(k, "NORMAL"));
  ok("basic: below 20% HP first", hitsOn(tr, k, foes[2]).length === 1);
  foes[0].hp = foes[0].maxHp * 0.3;
  setOrbs(b, k, 8);
  const t3 = await since(b, () => b.runTurn(k, "NORMAL"));
  ok("skill 3: highest HP", hitsOn(t3, k, foes[1]).length === 6, foes.map(f => hitsOn(t3, k, f).length).join());

  const full = await match([unit(584, 30000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 50000), unit(202, 50000)], 3, false);
  await full.b.run();
  const all = chosen(full.b.trace, full.k);
  ok("battle finishes", full.b.winner !== undefined && full.b.winner !== null, String(full.b.winner));
  ok("skill 2 and skill 3 used", all.includes("曜时之旅") && all.includes("烬时之斩"), [...new Set(all)].join());
  ok("no compiled Rewind applied, nobody left silent", !full.b.trace.some((t: any) => t.t === "STATUS_APPLY" && t.status === "5842_1") && !full.b.allEntities().some(silent));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && M.rewind(k) === 0 && !b.bus.hasHandler("betting:584:silence"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "584_03").ir) === null && M.KIT.ruleSkill!(b, k, () => 0) === null && M.KIT.gate!(b, k, sk(k, "584_02")) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32q: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
