// tests/betting-mechanics-26w.ts — pool kit 晨晖惠比寿 566 Returner Ebisu (betting-returner-ebisu.ts), MAX (betting) mode:
//   wiring + IR patches, Blessings Descend turn end (−15% bar, +2 onibi, Nap after Entrusted), Nap (Sleep 1 turn, L4
//   +1 onibi, early removal ⇒ allies recover 14%, natural end ⇒ nothing), L5 first-damage Nap, Entrusted (20% of the
//   target's max HP, soul lent 1 turn with his own sealed, ×1.4 cap, recast ⇒ controls cleared / new turn), target rule,
//   AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26w.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, TurnType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { pendingExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-returner-ebisu.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const SHADOW = [21, 21, 21, 21], REED = [64, 64, 64, 64], FORTUNE = [7, 7, 7, 7];
const unit = (shikigamiId: number, hp: number, extra: any = {}, soulIds: number[] = []) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds,
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26w" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const eb = b.teams[0].members.find((e: any) => E.isReturnerEbisu(e));
  return { b, eb, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbsOf = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const asleep = (e: any) => e.statuses.some((s: any) => s.def.id === "sleep");
const stunDef = () => markDef({ id: "t26w:stun", name: "测试眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, removable: true, desc: "test stun" } as any, StatusBook);
const sealDef = () => markDef({ id: "t26w:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
// Red: Ebisu (slow so that the tests drive the turns), 202 Kitsune (DPS, high ATK), 203.
const RED = (souls: number[] = SHADOW, dpsSouls: number[] = []) => [unit(566, 20000, { atk: 2000 }, souls), unit(202, 30000, { atk: 6000 }, dpsSouls), unit(203, 25000, { atk: 1000 })];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["566_01", "566_02", "566_03"].every(id => bettingKitSkillOf(id)?.module === "betting-returner-ebisu.ts"));
  ok("no hand-written AI rule (KB rule compiles)", bettingAiRuleOf(566) === null && !E.KIT.ruleSkill);
  const { b, eb, installed } = await match(RED(), FOES());
  ok("installed once for Ebisu", installed.length === 1 && installed[0].entityId === eb.id);
  const nHandlers = (b.bus as any).handlers.length;
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === nHandlers && b.bus.hasHandler("betting:566:cap-pre:" + eb.id));
  ok("IR: 566_01 125% (compiled, kept)", sk(eb, "566_01").ir.damage[0].ratioMax === 125);
  ok("IR: 566_02 compiled push removed", sk(eb, "566_02").ir.timeline.length === 0);
  ok("IR: 566_03 heal / purge removed", sk(eb, "566_03").ir.heal.length === 0 && sk(eb, "566_03").ir.purge.length === 0);
  ok("4-piece read from the factory note", E.fourPieceOf(eb)?.name === "破势" && E.fourPieceOf(eb)?.id === 21, JSON.stringify(E.fourPieceOf(eb)));
}

sec("[1] Blessings Descend: own turn end");
{
  const { b, eb, foes } = await match(RED(), FOES());
  setOrbs(b, eb, 0);
  const mk = b.trace.length;
  await b.runTurn(eb, "NORMAL");
  const tr = since(b, mk);
  ok("0 onibi: Etiquette", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === eb.id && t.skill === "礼教") || tr.some((t: any) => t.t === "AI_DECISION" && t.chosen === "礼教"));
  ok("turn end: +2 onibi", orbsOf(b, eb) === 2, String(orbsOf(b, eb)));
  const pushes = tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.skill === "洪福降临");
  ok("turn end: passive proc", pushes.length === 1);
  const shifts = tr.filter((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "洪福降临");
  ok("every enemy −15% bar", shifts.length === 3 && foes.every((f: any) => shifts.some((t: any) => t.id === f.id))
    && shifts.every((t: any) => near(Math.abs(Number(t.percent)), 0.15) && t.direction !== "pull"), JSON.stringify(shifts.map((t: any) => [t.id, t.direction, t.percent, t.posBefore, t.posAfter])));
  ok("no Nap without Entrusted", !asleep(eb) && E.napTurnsLeft(eb) === 0);
  // Sealed: nothing.
  eb.addStatus(sealDef(), foes[0].id, 1, 99999, [], 1);
  setOrbs(b, eb, 0);
  await b.runTurn(eb, "NORMAL");
  ok("passive sealed: no onibi", orbsOf(b, eb) === 0, String(orbsOf(b, eb)));
}

sec("[2] Entrusted: heal, transfer, Nap");
{
  const { b, eb, allies, foes } = await match(RED(), FOES());
  const dps = allies[1];
  dps.hp = dps.maxHp * 0.5;
  setOrbs(b, eb, 2);
  const mk = b.trace.length;
  await b.runTurn(eb, "NORMAL");
  const tr = since(b, mk);
  const dec = tr.find((t: any) => t.t === "AI_DECISION" && t.actor === eb.id);
  ok("AI: Entrusted with 2 onibi", dec?.chosen === "委以重任", JSON.stringify(dec));
  ok("target: highest-ATK ally (Kitsune), not himself", E.lendTargetOf(b, eb)?.id === dps.id);
  ok("recovered 20% of the target's max HP", near(dps.hp, dps.maxHp * 0.7, 1), dps.hp + " / " + dps.maxHp);
  ok("transfer on the target, Ebisu's soul sealed", E.transferActive(b, eb, dps) && eb.hasStatus(E.LENT_ID));
  ok("Ebisu suppression flag: soul", b.bus.suppressProvider(eb.id).soul === true);
  ok("turn end: Nap (Sleep), +2 +1 onibi", asleep(eb) && E.napTurnsLeft(eb) === 1 && orbsOf(b, eb) === 3, orbsOf(b, eb) + " nap=" + E.napTurnsLeft(eb));
  // Lent Shadow: Kitsune x1.4 on a target above 70% HP.
  const m2 = b.trace.length;
  await cast(b, dps, "202_01", foes[0]);
  const d = since(b, m2).filter((t: any) => t.t === "DAMAGE" && t.src === dps.id);
  ok("lent Shadow fires for the target", since(b, m2).some((t: any) => t.t === "SOUL_PROC" && t.src === dps.id && t.soul === "破势"), d.map((t: any) => t.value).join(","));
  // Ebisu's next turn: asleep (prevented), Nap ends naturally (no heal), transfer ends.
  allies[2].hp = allies[2].maxHp * 0.5;
  const m3 = b.trace.length;
  await b.runTurn(eb, "NORMAL");
  const tr3 = since(b, m3);
  ok("asleep turn: action prevented", tr3.some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === eb.id));
  ok("Nap ran out: awake, no recovery", !asleep(eb) && E.napTurnsLeft(eb) === 0 && near(allies[2].hp, allies[2].maxHp * 0.5, 1));
  ok("transfer over after 1 of his turns, his soul back", !E.transferActive(b, eb, dps) && !eb.hasStatus(E.LENT_ID) && E.lendTargetOf(b, eb) === null);
  ok("passive still ran in the lost turn (+2)", orbsOf(b, eb) === 5, String(orbsOf(b, eb)));
  const m4 = b.trace.length;
  await cast(b, dps, "202_01", foes[0]);
  ok("transfer over: Shadow no longer fires for Kitsune", !since(b, m4).some((t: any) => t.t === "SOUL_PROC" && t.src === dps.id));
}

sec("[3] Nap interrupted by damage ⇒ allies recover 14%");
{
  const { b, eb, allies, foes } = await match(RED(), FOES());
  setOrbs(b, eb, 2);
  await b.runTurn(eb, "NORMAL");
  ok("napping", asleep(eb) && E.napTurnsLeft(eb) === 1);
  for (const a of allies) a.hp = a.maxHp * 0.5;
  const hp0 = allies.map((a: any) => a.hp);
  await cast(b, foes[0], "202_01", eb);
  const woke = b.trace.filter((t: any) => t.t === "STATUS_REMOVE" && t.id === eb.id && t.by === "WAKE");
  ok("woke up, then L5 (first damage) started a new Nap", woke.length === 1 && asleep(eb) && b.trace.some((t: any) => t.t === "STATUS_APPLY" && t.dst === eb.id && t.reason === "FIRST_DAMAGE"));
  ok("every ally recovered 14% of its max HP (Ebisu minus the hit)", allies.slice(1).every((a: any, i: number) => near(a.hp - hp0[i + 1], a.maxHp * 0.14, 1)),
    allies.map((a: any, i: number) => Math.round(a.hp - hp0[i])).join(","));
}

sec("[4] L5: first damage ⇒ Nap (once)");
{
  const { b, eb, foes } = await match(RED(), FOES());
  setOrbs(b, eb, 0);
  await cast(b, foes[0], "202_01", eb);
  ok("first hit: Nap, +1 onibi", asleep(eb) && E.napTurnsLeft(eb) === 1 && orbsOf(b, eb) === 1, orbsOf(b, eb) + "");
  await cast(b, foes[1], "205_01", eb);
  ok("second hit wakes him, no new Nap", !asleep(eb) && E.napTurnsLeft(eb) === 0 && orbsOf(b, eb) === 1);
}

sec("[5] Recast: controls cleared, else new turn");
{
  const { b, eb, allies, foes } = await match(RED(), FOES());
  const dps = allies[1];
  setOrbs(b, eb, 8);
  await cast(b, eb, "566_03", dps);
  ok("first cast: transfer", E.transferActive(b, eb, dps));
  dps.addStatus(stunDef(), foes[0].id, 1, 2, [], 1);
  dps.addStatus(StatusBook.get("frost"), foes[0].id, 1, 2, [], 1);
  dps.addStatus(StatusBook.get("silence"), foes[0].id, 1, 2, [], 1);
  const q0 = pendingExtraTurns(b);
  await cast(b, eb, "566_03", dps);
  ok("recast: stun / silence gone, frost stays", !dps.hasStatus("t26w:stun") && !dps.hasStatus("silence") && dps.hasStatus("frost"));
  ok("recast with controls: no new turn", pendingExtraTurns(b) === q0);
  for (const st of [...dps.statuses]) if (st.def.id === "frost") dps.expireStatus(st);
  const mk = b.trace.length;
  await cast(b, eb, "566_03", dps);
  ok("recast without controls: new turn granted", since(b, mk).some((t: any) => t.t === "EXTRA_TURN_GRANTED" && t.actor === dps.id));
  // Play the new turn: the transfer ends after it.
  setOrbs(b, eb, 0);
  await b.runTurn(dps, TurnType.NEW_TURN);
  ok("transfer removed after the new turn", !E.transferActive(b, eb, dps) && !eb.hasStatus(E.LENT_ID));
}

sec("[6] Soul cap ×1.4 and non-lendable souls");
{
  // Reed (×1.45 at full HP) lent ⇒ capped at ×1.4.
  const { b, eb, allies, foes } = await match(RED(REED), FOES());
  const dps = allies[1];
  const m0 = b.trace.length;
  await cast(b, dps, "202_01", foes[0]);
  const plain = since(b, m0).filter((t: any) => t.t === "DAMAGE" && t.src === dps.id).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
  setOrbs(b, eb, 2);
  await cast(b, eb, "566_03", dps);
  const m1 = b.trace.length;
  await cast(b, dps, "202_01", foes[0]);
  const lent = since(b, m1).filter((t: any) => t.t === "DAMAGE" && t.src === dps.id).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
  ok("Reed ×1.45 capped to ×1.4", since(b, m1).some((t: any) => t.t === "SOUL_CAP") && near(lent / plain, 1.4, 0.01), plain + " → " + lent);
  // Generic soul (Fortune Cat): not lent, Ebisu's own not sealed.
  const g = await match(RED(FORTUNE), FOES());
  setOrbs(g.b, g.eb, 2);
  const mk = g.b.trace.length;
  await cast(g.b, g.eb, "566_03", g.allies[1]);
  ok("Fortune Cat: transfer state but no soul moved", since(g.b, mk).some((t: any) => t.t === "SOUL_TRANSFER_UNSUPPORTED") && !g.eb.hasStatus(E.LENT_ID));
}

sec("[7] Full battle");
{
  const { b, eb } = await match([unit(566, 60000, { spd: 150 }, SHADOW), unit(202, 60000, { spd: 120, atk: 5000 }), unit(217, 60000, { spd: 110 })],
    [unit(203, 120000, { atk: 1500 }), unit(205, 120000, { atk: 1500 }), unit(202, 120000, { atk: 1500 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === eb.id);
  ok("AI casts Entrusted", dec.some((t: any) => t.chosen === "委以重任"), dec.map((t: any) => t.chosen).join(","));
  ok("soul transferred", tr.some((t: any) => t.t === "SOUL_TRANSFER" && t.src === eb.id && t.moved));
  ok("Nap happened", tr.some((t: any) => t.t === "STATUS_APPLY" && t.dst === eb.id && t.skill === "打盹"));
  ok("passive pushed enemies", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === eb.id && t.skill === "洪福降临"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, eb, installed, allies } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:566:cap-pre:" + eb.id));
  ok("BASE: hooks inert", E.KIT.target!(eb, sk(eb, "566_03").ir, allies) === null);
  ok("BASE: compiled IR unpatched", sk(eb, "566_03").ir.purge.length === 2);
  setOrbs(b, eb, 4);
  await cast(b, eb, "566_03", allies[1]);
  ok("BASE: no transfer", !E.transferActive(b, eb, allies[1]));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26w: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
