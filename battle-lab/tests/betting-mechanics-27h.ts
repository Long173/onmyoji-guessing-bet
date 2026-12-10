// tests/betting-mechanics-27h.ts — engine rule: counterattacks and assists (pseudo turns) do not count down status
// durations ("phản đòn, đánh phối hợp ko trừ lượt hiệu ứng"). Only real turns (NORMAL, and NEW_TURN extra turns) tick
// TARGET_TURN / SOURCE_TURN / GLOBAL durations (kernel/battle.ts runTurnInner, gated on TurnFlags.countsAsTurn).
//   (a) a 2-turn TARGET_TURN debuff on a unit that counterattacks / assists in between still covers 2 of its real turns;
//       SOURCE_TURN and GLOBAL statuses do not lose a turn to pseudo turns either;
//   (b) a status applied during the bearer's own real turn still gets its +1 (inOwnTurn), not in its pseudo turns;
//   (c) extra / new turns (grantExtraTurn → NEW_TURN) still tick.
// Run: node battle-lab/tests/betting-mechanics-27h.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, StatusCategory, TurnType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { grantExtraTurn } = await import(R + "kernel/extra-turn.ts");
const { markDef, ensureGlobalHandler } = await import(R + "compile/betting-shared.ts");
const { installTurnTracker, inOwnTurn } = await import(R + "compile/betting-scope.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

// BASE skill levels: the rule is engine-level, so no betting kit takes part.
setSkillLevelMode("BASE");
const unit = (shikigamiId: number) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 100, hp: 1e7, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0 },
  soulIds: [],
});
async function match() {
  const A = await assembleGuessingMatch({ _meta: { title: "t27h" }, red: [unit(306), unit(328)], blue: [unit(306), unit(328)] } as any, { seed: 1, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  await b.runStartup();
  return { b, x: b.teams[0].members[0], ally: b.teams[0].members[1], foe: b.teams[1].members[0] };
}
const def = (policy: string, tag: string) =>
  markDef({ id: "t27h:" + tag, name: "测试" + tag, category: StatusCategory.DEBUFF_MARK, durationPolicy: policy, desc: "test " + tag } as any, StatusBook);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === "t27h:" + id) ?? null;
const rem = (e: any, id: string) => st(e, id)?.remaining ?? 0;
const basic = (e: any) => e.skills.find((s: any) => (Number(s.cost) || 0) === 0) ?? e.skills[0];

sec("[a] Counter / assist pseudo turns tick nothing");
{
  const { b, x, ally, foe } = await match();
  x.addStatus(def("TARGET_TURN", "tt"), foe.id, 1, 2, [], 1);    // 2 of X's turns
  ally.addStatus(def("SOURCE_TURN", "src"), x.id, 1, 2, [], 1);  // counted on X's turns (X = source)
  foe.addStatus(def("GLOBAL", "glob"), foe.id, 1, 3, [], 1);     // counted on every unit's turn
  const mk = b.trace.length;
  const countered = await b.counterAttack(x, foe.id);
  ok("X counterattacks (engine counter = pseudo turn)", countered && b.trace.slice(mk).some((t: any) => t.t === "TURN_TYPE" && t.actor === x.id && t.type === "PSEUDO_TURN"));
  await b.runPseudoTurn(x, TurnType.PSEUDO_TURN, { skill: basic(x), target: foe });   // assist
  await b.runPseudoTurn(x, TurnType.ACTION_ONLY, { skill: basic(x), target: foe });   // action-only resolution
  ok("TARGET_TURN debuff on X untouched by its counter + assist", rem(x, "tt") === 2, String(rem(x, "tt")));
  ok("SOURCE_TURN status sourced by X untouched", rem(ally, "src") === 2, String(rem(ally, "src")));
  ok("GLOBAL status untouched by pseudo turns", rem(foe, "glob") === 3, String(rem(foe, "glob")));
  ok("no STATUS_EXPIRE from pseudo turns", !b.trace.slice(mk).some((t: any) => t.t === "STATUS_EXPIRE" && String(t.status).startsWith("t27h:")));
  await b.runTurn(x, TurnType.NORMAL);
  ok("X's 1st real turn: debuff 2 → 1, SOURCE_TURN 2 → 1, GLOBAL 3 → 2", rem(x, "tt") === 1 && rem(ally, "src") === 1 && rem(foe, "glob") === 2,
    [rem(x, "tt"), rem(ally, "src"), rem(foe, "glob")].join(","));
  await b.counterAttack(x, foe.id);
  await b.runPseudoTurn(x, TurnType.PSEUDO_TURN, { skill: basic(x), target: foe });
  ok("still 1 after another counter + assist", rem(x, "tt") === 1 && rem(ally, "src") === 1 && rem(foe, "glob") === 2);
  await b.runTurn(x, TurnType.NORMAL);
  ok("X's 2nd real turn: the 2-turn debuff covered exactly 2 real turns, then expires", st(x, "tt") === null && st(ally, "src") === null);
  await b.runTurn(ally, TurnType.NORMAL);
  ok("GLOBAL counts every real turn (3 real turns ⇒ gone)", st(foe, "glob") === null);
}

sec("[b] Applied in the bearer's own real turn ⇒ +1; in its pseudo turn ⇒ no +1");
{
  const { b, x, foe } = await match();
  installTurnTracker(b);
  const own = def("TARGET_TURN", "own");
  const seen: boolean[] = [];
  // Repo convention (e.g. betting-mouba.ts): "1 bearer turn", +1 when it lands inside the bearer's own turn.
  ensureGlobalHandler(b, "t27h:apply", EV.SKILL_END, (ctx: any) => {
    if (ctx?.actor?.id !== x.id || st(x, "own")) return;
    const mine = inOwnTurn(b, x);
    seen.push(mine);
    x.addStatus(own, foe.id, 1, 1 + (mine ? 1 : 0), [], 1);
  });
  await b.runTurn(x, TurnType.NORMAL);
  ok("landed in X's own real turn: inOwnTurn true, 2 set, its TURN_END took 1", seen[0] === true && rem(x, "own") === 1, JSON.stringify({ seen, rem: rem(x, "own") }));
  await b.runTurn(x, TurnType.NORMAL);
  ok("…so it covered X's next real turn, then expired", st(x, "own") === null);
  await b.runTurn(foe, TurnType.NORMAL);   // foe's real turn: X counters inside it
  await b.counterAttack(x, foe.id);
  ok("landed in X's counter (someone else's turn): inOwnTurn false, 1 set, not ticked", seen[1] === false && rem(x, "own") === 1, JSON.stringify({ seen, rem: rem(x, "own") }));
  await b.runTurn(x, TurnType.NORMAL);
  ok("…covers X's next real turn exactly (expires at its end)", st(x, "own") === null);
}

sec("[c] Extra / new turns are real turns: they tick");
{
  const { b, x, foe } = await match();
  x.addStatus(def("TARGET_TURN", "nt"), foe.id, 1, 2, [], 1);
  await b.runTurn(x, TurnType.NORMAL);
  ok("normal turn ticks (2 → 1)", rem(x, "nt") === 1, String(rem(x, "nt")));
  grantExtraTurn(b, x, "t27h");
  const mk = b.trace.length;
  await b.runExtraTurns();
  ok("an extra turn ran as NEW_TURN", b.trace.slice(mk).some((t: any) => t.t === "EXTRA_TURN" && t.actor === x.id));
  ok("the extra turn ticked it (1 → expired)", st(x, "nt") === null);
  x.addStatus(def("TARGET_TURN", "nt2"), foe.id, 1, 2, [], 1);
  await b.runTurn(x, TurnType.NEW_TURN);
  ok("a NEW_TURN run directly ticks too (2 → 1)", rem(x, "nt2") === 1, String(rem(x, "nt2")));
}

setSkillLevelMode("MAX");
console.log(`\nbetting-mechanics-27h: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
