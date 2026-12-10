// tests/betting-mechanics-26u.ts — pool kit 初音未来 563 Hatsune Miku (betting-hatsune-miku.ts), MAX (betting) mode:
//   Plucked Strings 120% + L5 Rhythm, Rhythm (−12% damage taken / +10 SPD per stack, max 5), Performance (ally skill ⇒
//   1 onibi, +10% damage that cast, +1 Rhythm; not on normal attacks / while controlled / sealed; Effective
//   Exclusively), Dance Song movements (Prelude / Interlude / Finale, Rhythm paid first ⇒ Heartstrings, cap 35%),
//   cost hook + gate, hand-written AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26u.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf, bettingGate } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-hatsune-miku.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26u" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => E.isMiku(e));
  return { b, m, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbsOf = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgBy = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const base = (t: any) => Math.round(t.breakdown?.base ?? NaN);
const dealt = (t: any) => Number(t.breakdown?.modifiers?.dmgDealtB ?? NaN);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const stunDef = () => markDef({ id: "t26u:stun", name: "测试眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, desc: "test stun" } as any, StatusBook);
const sealDef = () => markDef({ id: "t26u:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["563_01", "563_02", "563_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hatsune-miku.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(563) === "betting-hatsune-miku.ts" && !!E.KIT.ruleSkill);
  const { b, m, installed } = await match([unit(563, 20000), unit(202, 20000)], FOES());
  ok("installed once for Miku", installed.length === 1 && installed[0].entityId === m.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:563:perf-start:" + m.id));
  ok("IR: 563_01 120% (compiled, kept)", sk(m, "563_01").ir.damage[0].ratioMax === 120, JSON.stringify(sk(m, "563_01").ir.damage));
}

sec("[1] Rhythm and Plucked Strings");
{
  const { b, m, foes } = await match([unit(563, 20000), unit(202, 20000)], FOES());
  const spd0 = m.prop("spd"), dr0 = m.prop("dmgTakenD");
  E.setBeats(b, m, 3, "test");
  ok("3 Rhythm: +30 SPD, −36% damage taken", near(m.prop("spd") - spd0, 30) && near(m.prop("dmgTakenD") - dr0, -0.36), m.prop("spd") + " / " + m.prop("dmgTakenD"));
  E.setBeats(b, m, 9, "test");
  ok("capped at 5", E.beats(m) === 5 && near(m.prop("spd") - spd0, 50));
  E.setBeats(b, m, 0, "test");
  const mk = b.trace.length;
  await cast(b, m, "563_01", foes[0]);
  const d = dmgBy(b, mk, m);
  ok("Plucked Strings 120% ATK", d.length === 1 && base(d[0]) === 3600, d.map(base).join(","));
  ok("L5: +1 Rhythm after the cast", E.beats(m) === 1);
}

sec("[2] Performance");
{
  const { b, m, allies, foes } = await match([unit(563, 20000), unit(202, 20000), unit(203, 20000)], FOES());
  const kit = allies.find((a: any) => a.shikigamiId === 202 || sk(a, "202_03"));
  const obake = allies.find((a: any) => sk(a, "203_03"));
  // Reference: the same cast with Miku sealed (no Performance).
  m.addStatus(sealDef(), foes[0].id, 1, 99999, [], 1);
  setOrbs(b, m, 8);
  let mk = b.trace.length;
  await cast(b, kit, "202_03", foes[0]);
  const ref = dmgBy(b, mk, kit);
  ok("sealed: no Performance (no boost, no Rhythm, only the skill's 3 onibi)", ref.length > 0 && ref.every((t: any) => near(dealt(t), 1)) && E.beats(m) === 0 && orbsOf(b, m) === 5, orbsOf(b, m) + " / " + ref.map(dealt).join(","));
  m.expireStatus(m.statuses.find((s: any) => s.def.id === "t26u:seal"));

  setOrbs(b, m, 8);
  mk = b.trace.length;
  await cast(b, kit, "202_03", foes[0]);
  const d = dmgBy(b, mk, kit);
  ok("ally skill: +10% damage dealt on every hit", d.length === ref.length && d.every((t: any) => near(dealt(t), 1.1)), d.map(dealt).join(","));
  ok("same base, ×1.1 final", d.every((t: any, i: number) => base(t) === base(ref[i])));
  ok("Performance paid 1 onibi (8 − 3 − 1)", orbsOf(b, m) === 4, String(orbsOf(b, m)));
  ok("+1 Rhythm", E.beats(m) === 1);
  ok("boost gone after the cast", !kit.statuses.some((s: any) => s.def.id === E.PERF_ID));

  mk = b.trace.length;
  await cast(b, kit, "202_01", foes[0]);
  ok("normal attack: no Performance", dmgBy(b, mk, kit).every((t: any) => near(dealt(t), 1)) && E.beats(m) === 1 && orbsOf(b, m) === 4);

  setOrbs(b, m, 5);
  await cast(b, obake, "203_03", obake);
  ok("non-attack ally skill: Performance at its end (5 − 4 − 1, +1 Rhythm)", orbsOf(b, m) === 0 && E.beats(m) === 2, orbsOf(b, m) + " / " + E.beats(m));

  setOrbs(b, m, 3);
  mk = b.trace.length;
  await cast(b, kit, "202_03", foes[0]);
  ok("cannot pay cost + 1: no Performance", dmgBy(b, mk, kit).every((t: any) => near(dealt(t), 1)) && E.beats(m) === 2 && orbsOf(b, m) === 0);

  m.addStatus(stunDef(), foes[0].id, 1, 99999, [], 1);
  setOrbs(b, m, 8);
  await cast(b, kit, "202_03", foes[0]);
  ok("controlled: no Performance", E.beats(m) === 2 && orbsOf(b, m) === 5);
  m.expireStatus(m.statuses.find((s: any) => s.def.id === "t26u:stun"));

  setOrbs(b, m, 8);
  await cast(b, m, "563_01", foes[0]);
  ok("her own casts never perform (basic: +1 Rhythm, no onibi)", E.beats(m) === 3 && orbsOf(b, m) === 8);

  setOrbs(b, m, 1);
  mk = b.trace.length;
  await cast(b, kit, "202_03", foes[0]);
  ok("onibi-short fallback: no Performance payment, no Rhythm", since(b, mk).some((t: any) => t.t === "SKILL_FALLBACK") && E.beats(m) === 3 && orbsOf(b, m) === 1, orbsOf(b, m) + " / " + E.beats(m));
}

sec("[3] Effective Exclusively");
{
  const { b, allies, foes } = await match([unit(563, 20000), unit(563, 20000), unit(202, 20000)], FOES());
  const [m1, m2] = allies.filter((a: any) => E.isMiku(a)).sort((x: any, y: any) => x.id - y.id);
  const kit = allies.find((a: any) => sk(a, "202_03"));
  setOrbs(b, m1, 8);
  const mk = b.trace.length;
  await cast(b, kit, "202_03", foes[0]);
  ok("only the lowest-id Miku performs", E.beats(m1) === 1 && E.beats(m2) === 0 && orbsOf(b, m1) === 4 && dmgBy(b, mk, kit).every((t: any) => near(dealt(t), 1.1)), E.beats(m1) + "/" + E.beats(m2) + " orbs " + orbsOf(b, m1));
}

sec("[4] Dance Song: cost, gate, movements, Heartstrings");
{
  const { b, m, allies, foes } = await match([unit(563, 20000), unit(202, 30000), unit(203, 40000)], FOES());
  const song = sk(m, "563_03");
  E.selectMovement(m, "prelude");
  ok("Prelude costs 3 with no Rhythm", bettingCostOf(b, m, song) === 3);
  E.setBeats(b, m, 2, "test");
  ok("Rhythm paid first: 2 Rhythm ⇒ 1 onibi", bettingCostOf(b, m, song) === 1);
  E.selectMovement(m, "finale");
  ok("Finale costs 4 − 2", bettingCostOf(b, m, song) === 2);
  E.selectMovement(m, "prelude");
  setOrbs(b, m, 0);
  ok("gate: onibi + Rhythm short", bettingGate(b, m, song) === "ONIBI_AND_RHYTHM_SHORT");
  setOrbs(b, m, 1);
  ok("gate open when covered", bettingGate(b, m, song) === null);

  setOrbs(b, m, 8);
  const atk0 = allies.map((a: any) => a.prop("atk"));
  const mk = b.trace.length;
  await cast(b, m, "563_03", m);
  ok("Prelude paid 1 onibi and 2 Rhythm", orbsOf(b, m) === 7 && E.beats(m) === 0, orbsOf(b, m) + " / " + E.beats(m));
  ok("every ally +39% base ATK", allies.every((a: any, i: number) => near(a.prop("atk") - atk0[i], 3000 * 0.39, 1)), allies.map((a: any, i: number) => a.prop("atk") - atk0[i]).join(","));
  const pre = allies.map((a: any) => a.statuses.find((s: any) => s.def.id === E.PRELUDE_ID));
  ok("Prelude 2 bearer turns on every ally (this test's pseudo-turn cast ticks nothing)", pre.every((s: any) => s && s.remaining === 2), pre.map((s: any) => s?.remaining).join(","));
  const h = m.maxHp * 0.05, cap = m.maxHp * 0.35;
  const hs = allies.map((a: any) => E.heartstringOf(a));
  ok("2 consumed Rhythm ⇒ Heartstring 10% of her max HP on every ally", hs.every((s: any) => s && near(s.value, 2 * h)), hs.map((s: any) => s?.value).join(","));
  ok("no damage from Dance Song", dmgBy(b, mk, m).length === 0);

  E.setBeats(b, m, 5, "test");
  E.selectMovement(m, "interlude");
  const bar0 = allies.map((a: any) => b.timeline.get(a.id)?.pos ?? 0);
  const spd0 = allies.map((a: any) => a.prop("spd"));
  setOrbs(b, m, 0);
  await cast(b, m, "563_03", m);
  ok("Interlude paid fully by 3 Rhythm", orbsOf(b, m) === 0 && E.beats(m) === 2);
  ok("every ally +39 SPD (1 turn; the pseudo-turn cast ticks nothing; hers net +9 with −30 from 3 Rhythm spent)", allies.every((a: any, i: number) => near(a.prop("spd") - spd0[i], a.id === m.id ? 9 : 39)), allies.map((a: any, i: number) => a.prop("spd") - spd0[i]).join(","));
  ok("every ally +25% bar", since(b, mk).filter((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "音之舞曲·中幕" && t.percent === 0.25).length === allies.length,
    allies.map((a: any, i: number) => (b.timeline.get(a.id)?.pos ?? 0) - bar0[i]).join(","));
  const hs2 = allies.map((a: any) => E.heartstringOf(a));
  ok("Heartstring topped up (2 + 3 stacks × 5% of her max HP)", hs2.every((s: any) => s && near(s.value, 5 * h)), hs2.map((s: any) => s?.value).join(","));
  E.setBeats(b, m, 5, "test");
  E.selectMovement(m, "finale");
  setOrbs(b, m, 0);
  await cast(b, m, "563_03", m);
  ok("Finale: 4 Rhythm paid, +8 onibi", orbsOf(b, m) === 8 && E.beats(m) === 1, orbsOf(b, m) + " / " + E.beats(m));
  const hs3 = allies.map((a: any) => E.heartstringOf(a));
  ok("Heartstring capped at 35% of her initial HP (9 stacks > cap)", hs3.every((s: any) => s && near(s.value, cap)), hs3.map((s: any) => s?.value).join(","));

  E.setBeats(b, m, 0, "test");
  E.selectMovement(m, "prelude");
  setOrbs(b, m, 2);
  const mk2 = b.trace.length;
  await cast(b, m, "563_03", foes[0]);
  ok("onibi-short: falls back to Plucked Strings, no movement", since(b, mk2).some((t: any) => t.t === "SKILL_FALLBACK") && !since(b, mk2).some((t: any) => t.t === "SKILL_VARIANT") && E.beats(m) === 1);
}

sec("[5] AI (hand-written)");
{
  const { b, m } = await match([unit(563, 20000), unit(202, 20000)], FOES());
  const costOf = (s: any) => bettingCostOf(b, m, s);
  setOrbs(b, m, 3);
  const r1 = E.KIT.ruleSkill!(b, m, costOf);
  ok("first turn, 3 onibi → Prelude", r1?.skill?.ir?.id === "563_03" && E.movementOf(m) === "prelude" && /第1回合/.test(r1.rule), r1?.rule);
  setOrbs(b, m, 1);
  E.setBeats(b, m, 2, "test");
  const r2 = E.KIT.ruleSkill!(b, m, costOf);
  ok("1 onibi + 2 Rhythm → Prelude", r2?.skill?.ir?.id === "563_03", r2?.rule);
  E.setBeats(b, m, 1, "test");
  const r3 = E.KIT.ruleSkill!(b, m, costOf);
  ok("short → Plucked Strings", r3?.skill?.ir?.id === "563_01", r3?.rule);
}

sec("[6] Full battle");
{
  const { b, m } = await match([unit(563, 60000, { spd: 150 }), unit(202, 60000, { spd: 120 }), unit(217, 60000, { spd: 110 })],
    [unit(203, 120000, { atk: 1500 }), unit(205, 120000, { atk: 1500 }), unit(202, 120000, { atk: 1500 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === m.id);
  ok("AI: hand-written rule decides every turn", dec.length > 0 && dec.every((t: any) => t.reason === "BETTING_RULE"), dec.map((t: any) => t.chosen).join(","));
  ok("first decision: Prelude", dec[0]?.chosen === "音之舞曲" && /第1回合/.test(dec[0]?.rule ?? ""), dec[0]?.rule);
  ok("Prelude played, never Interlude / Finale", tr.some((t: any) => t.t === "SKILL_VARIANT" && t.actor === m.id && t.variant === "音之舞曲·序幕")
    && !tr.some((t: any) => t.t === "SKILL_VARIANT" && t.actor === m.id && t.variant !== "音之舞曲·序幕"));
  const casts = tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === m.id && t.skill === "音之舞曲");
  const variants = tr.filter((t: any) => t.t === "SKILL_VARIANT" && t.actor === m.id);
  ok("every Prelude paid 3 (onibi + Rhythm)", casts.length > 0 && casts.length === variants.length && casts.every((t: any, i: number) => t.cost + variants[i].rhythmUsed === 3),
    casts.map((t: any, i: number) => t.cost + "+" + variants[i]?.rhythmUsed).join(","));
  ok("Performance happened",tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === m.id && t.skill === "演奏"));
  ok("Rhythm stacked", tr.some((t: any) => t.t === "STACKS" && t.id === m.id && t.status === E.BEAT_ID && t.stacks > 0));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed, allies, foes } = await match([unit(563, 20000), unit(202, 20000)], FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:563:perf-start:" + m.id));
  ok("BASE: hooks inert", E.KIT.ruleSkill!(b, m, () => 0) === null && E.KIT.gate!(b, m, sk(m, "563_03")) === null && E.KIT.cost!(b, m, sk(m, "563_03"), 0) === 0);
  const kit = allies.find((a: any) => sk(a, "202_03"));
  gainOrbs(b, m, m.teamId, 8, "test");
  await cast(b, kit, "202_03", foes[0]);
  await cast(b, m, "563_01", foes[0]);
  ok("BASE: no Rhythm", E.beats(m) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26u: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
