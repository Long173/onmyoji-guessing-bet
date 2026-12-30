// tests/betting-mechanics-30g.ts — pool kit 纸舞 340 Kamimai (betting-kamimai340.ts), MAX (betting) mode:
//   wiring, Paper Blade (end-of-turn damage, detonation, Silence, L5 154% + reset), Falling Paper (stacks, DEF ignore,
//   discount, turn-start dispel, seal), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const K = await import(R + "compile/betting-kamimai340.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = () => [unit(340, 60000), unit(202, 60000), unit(203, 60000)];
const FOES = () => [210, 205, 202].map(id => unit(id, 9000000, { atk: 1, spd: 50 }));
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = K.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, k: b.teams[0].members.find((e: any) => K.isKamimai(e)), installed, foes: b.teams[1].members as any[] };
}
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps * Math.max(1, Math.abs(b));
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const skillOf = (e: any) => e.skills.find((s: any) => s.cost > 0);
const basicOf = (e: any) => e.skills.find((s: any) => s.cost === 0);
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const silenced = (v: any) => v.statuses.find((s: any) => s.def.id === "silence");
/** Runs one action and returns its trace rows; `type` NORMAL = a real turn. */
async function act(b: any, e: any, skill: any, target: any, type = "PSEUDO_TURN") {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill, target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
}
const hits = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** Expected damage of one hit: ratio of her ATK against the DEF left after `ignore`. */
const expected = (k: any, v: any, ratio: number, ignore = 0) => k.prop("atk") * ratio * 300 / (300 + Math.max(0, v.prop("def") - ignore));

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(K.KIT));
  ok("coverage declares all three skills", ["340_01", "340_02", "340_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kamimai340.ts"));
  ok("no hand-written AI rule", bettingAiRuleOf(340) === null && !K.KIT.ruleSkill);
  const { b, k, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", K.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR numbers match the kit", sk(k, "340_01").ir.damage[0].ratioMax === K.KAMIMAI.basicRatio
    && near(sk(k, "340_03").ir.damage[0].ratioMax, K.KAMIMAI.bladeRatio * 100) && sk(k, "340_03").ir.orb.cost === 3);
}

sec("[1] Dance of Paper Blades and the end-of-turn damage");
{
  const { b, k, foes } = await match();
  setOrbs(b, k, 8);
  let tr = await act(b, k, sk(k, "340_03"), foes[0]);
  ok("first cast: a blade on every enemy for 2 turns", foes.every(v => K.bladesOn(v).length === 1 && K.bladesOn(v)[0].remaining === 2));
  ok("first cast: no damage, no Silence, 3 onibi", foes.every(v => hits(tr, k, v).length === 0 && !silenced(v)) && orbs(b, k) === 5);
  const blade = K.bladesOn(foes[0])[0];
  ok("dispellable debuff status", blade.def.dispellable && blade.def.category === StatusCategory.DEBUFF_STATE);
  tr = await act(b, foes[0], basicOf(foes[0]), k, "NORMAL");
  let h = hits(tr, k, foes[0]);
  ok("bearer's turn with a basic: 114% indirect at its end, blade stays", h.length === 1 && h[0].type === "INDIRECT" && near(h[0].breakdown.final, expected(k, foes[0], 1.14))
    && K.bladesOn(foes[0])[0]?.remaining === 1, String(h[0]?.breakdown.final));
  tr = await act(b, foes[0], basicOf(foes[0]), k);
  ok("a pseudo turn ticks nothing", hits(tr, k, foes[0]).length === 0 && K.bladesOn(foes[0])[0]?.remaining === 1);
  tr = await act(b, k, sk(k, "340_03"), foes[0]);
  h = hits(tr, k, foes[0]);
  ok("recast on a blade: 154% indirect, duration back to 2", h.length === 1 && h[0].type === "INDIRECT" && near(h[0].breakdown.final, expected(k, foes[0], 1.54))
    && K.bladesOn(foes[0]).length === 1 && K.bladesOn(foes[0])[0].remaining === 2, String(h[0]?.breakdown.final));
  await act(b, foes[0], basicOf(foes[0]), k, "NORMAL");
  tr = await act(b, foes[0], basicOf(foes[0]), k, "NORMAL");
  ok("2 turns: second tick, then gone", hits(tr, k, foes[0]).length === 1 && K.bladesOn(foes[0]).length === 0);
  k.hp = 0; k.hpZero = true; await b.resolveLethal(k, foes[0].id);
  tr = await act(b, foes[1], basicOf(foes[1]), b.teams[0].members[1], "NORMAL");
  ok("blades outlive her", !k.alive && hits(tr, k, foes[1]).length === 1);
}

sec("[2] Detonation");
{
  const { b, k, foes } = await match();
  setOrbs(b, k, 8); setOrbs(b, foes[0], 8);
  await act(b, k, sk(k, "340_03"), foes[0]);
  let tr = await act(b, foes[0], skillOf(foes[0]), k, "NORMAL");
  let h = hits(tr, k, foes[0]);
  ok("bearer casts a skill: one 114% hit ignoring 200 DEF, blade consumed, no tick", h.length === 1 && h[0].type === "INDIRECT"
    && near(h[0].breakdown.final, expected(k, foes[0], 1.14, 200)) && K.bladesOn(foes[0]).length === 0, h.length + " " + h[0]?.breakdown.final);
  ok("Silence covers its next turn", silenced(foes[0])?.remaining === 1);
  tr = await act(b, foes[0], null, null, "NORMAL");
  ok("silenced: forced to the basic attack, then free", tr.some((t: any) => t.t === "SKILL_FORCED" && t.by?.includes?.("silence")) && !silenced(foes[0]));
  ok("others keep their blade", K.bladesOn(foes[1]).length === 1);
  setOrbs(b, foes[2], 0);
  tr = await act(b, foes[2], skillOf(foes[2]), k, "NORMAL");
  ok("onibi-short fallback: no detonation, normal tick", K.bladesOn(foes[2]).length === 1 && !silenced(foes[2])
    && near(hits(tr, k, foes[2])[0].breakdown.final, expected(k, foes[2], 1.14, 30 * K.papersOf(k))));
  K.setPapers(b, k, 0, "test");
  tr = await act(b, k, sk(k, "340_01"), foes[2]);
  h = hits(tr, k, foes[2]);
  ok("basic attack: 100% ATK, then detonates", h.length === 2 && near(h[0].breakdown.final, expected(k, foes[2], 1)) && near(h[1].breakdown.final, expected(k, foes[2], 1.14, 200))
    && K.bladesOn(foes[2]).length === 0 && silenced(foes[2])?.remaining === 1);
  tr = await act(b, k, sk(k, "340_01"), foes[2]);
  ok("no blade: a plain basic attack", hits(tr, k, foes[2]).length === 1);
}

sec("[3] Falling Paper");
{
  const { b, k, foes } = await match();
  const def0 = k.prop("def");
  const c3 = () => Number(bettingCostOf(b, k, sk(k, "340_03")));
  setOrbs(b, foes[0], 8);
  await act(b, foes[0], basicOf(foes[0]), k);
  ok("an enemy basic attack gives nothing", K.papersOf(k) === 0 && c3() === 3);
  await act(b, foes[0], skillOf(foes[0]), k);
  ok("enemy skill: 1 stack, +10% DEF, cost 2", K.papersOf(k) === 1 && near(k.prop("def"), def0 * 1.1) && c3() === 2);
  setOrbs(b, b.teams[0].members[1], 8);
  await act(b, b.teams[0].members[1], skillOf(b.teams[0].members[1]), foes[0]);
  ok("an ally's skill gives nothing", K.papersOf(k) === 1);
  for (let i = 0; i < 3; i++) { setOrbs(b, foes[0], 8); await act(b, foes[0], skillOf(foes[0]), k); }
  ok("max 3 stacks, +30% DEF, cost 0", K.papersOf(k) === 3 && near(k.prop("def"), def0 * 1.3) && c3() === 0);
  let tr = await act(b, k, sk(k, "340_01"), foes[1]);
  ok("3 stacks ignore 90 DEF", near(hits(tr, k, foes[1])[0].breakdown.final, expected(k, foes[1], 1, 90)));
  setOrbs(b, k, 0);
  await act(b, k, sk(k, "340_03"), foes[0]);
  ok("free cast at 0 onibi, stacks not spent", K.bladesOn(foes[1]).length === 1 && K.papersOf(k) === 3);
  tr = await act(b, k, sk(k, "340_01"), foes[1]);
  ok("detonation: 200 + 90 DEF ignored", near(hits(tr, k, foes[1])[1].breakdown.final, expected(k, foes[1], 1.14, 290)));

  const slow = markDef({ id: "t30g:slow", name: "减速", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: "test" } as any, StatusBook);
  const mark = markDef({ id: "t30g:fixed", name: "印记", category: StatusCategory.DEBUFF_MARK, dispellable: false, desc: "test" } as any, StatusBook);
  for (const s of k.statuses.filter((x: any) => x.def.id !== K.PAPER_ID)) k.expireStatus(s);
  k.addStatus(mark, foes[0].id, 1, 9); k.addStatus(slow, foes[0].id, 1, 9);
  k.addStatus(bearerTurnControl("freeze"), foes[0].id, 1, 1);
  tr = await act(b, k, sk(k, "340_01"), foes[0], "NORMAL");
  ok("turn start: Freeze and debuff dispelled, she acts", !tr.some((t: any) => t.t === "ACTION_PREVENTED") && !k.hasStatus("freeze") && !k.hasStatus("t30g:slow") && hits(tr, k, foes[0]).length > 0);
  ok("undispellable mark stays, 2 stacks spent", k.hasStatus("t30g:fixed") && tr.some((t: any) => t.t === "STACKS" && t.before === 3 && t.stacks === 1));
  ok("stacks end with her turn", K.papersOf(k) === 0 && near(k.prop("def"), def0));

  K.setPapers(b, k, 1, "test");
  k.addStatus(slow, foes[0].id, 1, 9); k.addStatus(bearerTurnControl("freeze"), foes[0].id, 1, 1);
  await act(b, k, sk(k, "340_01"), foes[0], "NORMAL");
  ok("1 stack: only the control is dispelled", !k.hasStatus("freeze") && k.hasStatus("t30g:slow"));
  k.addStatus(bearerTurnControl("freeze"), foes[0].id, 1, 1);
  tr = await act(b, k, sk(k, "340_01"), foes[0], "NORMAL");
  ok("0 stacks: Freeze holds", tr.some((t: any) => t.t === "ACTION_PREVENTED"));

  K.setPapers(b, k, 1, "test");
  const seal = markDef({ id: "t30g:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  k.addStatus(seal, foes[1].id, 1, 50);
  setOrbs(b, foes[0], 8);
  await act(b, foes[0], skillOf(foes[0]), k);
  ok("sealed: no new stack, no discount", K.papersOf(k) === 1 && c3() === 3);
  await act(b, k, sk(k, "340_01"), foes[0], "NORMAL");
  ok("sealed: no dispel", k.hasStatus("t30g:seal"));
}

sec("[4] Effect RES");
{
  const { b, k, foes } = await match(RED(), [210, 205, 202].map(id => unit(id, 9000000, { atk: 1, spd: 50, efr: 100000 })));
  setOrbs(b, k, 8);
  await act(b, k, sk(k, "340_03"), foes[0]);
  ok("the blade can be resisted", foes.every(v => K.bladesOn(v).length === 0));
}

sec("[5] Full battle and AI");
{
  const { b, k } = await match([unit(340, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(210, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id);
  ok("AI: Dance of Paper Blades is used, always when 3 onibi are there", dec.some((x: any) => x.chosen === "纸刃翩跹") && dec.every((x: any) => x.orbs < 3 || x.chosen === "纸刃翩跹"));
  ok("AI: uses the discount (cast below 3 onibi)", dec.some((x: any) => x.chosen === "纸刃翩跹" && x.orbs < 3), JSON.stringify(dec.map((x: any) => x.orbs + x.chosen)));
  ok("no fallback of hers", !tr.some((x: any) => x.t === "SKILL_FALLBACK" && x.actor === k.id));
  ok("detonations and ticks happen", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.effect === "引爆纸刃") && tr.some((x: any) => x.t === "DAMAGE" && x.src === k.id && x.type === "INDIRECT" && x.breakdown.skill === "betting-tick:340"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, foes } = await match();
  ok("BASE: nothing installed, hooks inert", installed.length === 0 && K.KIT.damageHook!(sk(k, "340_03").ir) === null && K.KIT.cost!(b, k, sk(k, "340_03"), 3) === 3);
  setOrbs(b, k, 8);
  await act(b, k, sk(k, "340_03"), foes[0]);
  ok("BASE: no kit blade", foes.every(v => K.bladesOn(v).length === 0));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
