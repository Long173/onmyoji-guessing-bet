// tests/betting-mechanics-26p.ts — pool kit 清姬 260 Kiyohime (betting-kiyohime.ts), MAX (betting) mode:
//   Serpent Strike (102% + 100% base Lv.3 Poison 5 bearer turns + Burn 33% indirect at the bearer's turn end),
//   Venom Tempering (−20 DEF per landed Poison until the end of battle, shared −300 cap, sealed by passive suppression),
//   Self-Immolating Flame (3 × 42% on every enemy, per-hit Poison max 3, Burn 99%), Poison −30 DEF per stack on indirect
//   damage, KB AI (compiled), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26p.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-kiyohime.ts");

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
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26p" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKiyohime(e));
  return { b, k, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, orbs = 8) => {
  if (orbs > 0) gainOrbs(b, e, e.teamId, orbs, "test");
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgBy = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const ev = async (b: any, code: string, actor: any, type = "NORMAL") => {
  await b.bus.dispatch(code, { actor, type }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const st = (v: any, id: string) => v.statuses.filter((x: any) => x.def.id === id);
const sealDef = () => markDef({ id: "t26p:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
const defMul = (def: number) => 300 / (300 + Math.max(0, def));
const amount = (t: any) => Number(t.final ?? t.applied ?? t.amount ?? t.value ?? 0);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 900000), weak(202, 900000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["260_01", "260_02", "260_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kiyohime.ts"));
  ok("no hand-written AI rule (KB rule compiled correctly)", bettingAiRuleOf(260) === null && !E.KIT.ruleSkill);
  const p: any = M7_PATCHES;
  ok("patches: inert status slots condition-only",
    JSON.stringify(p["260_01"]?.patch?.statusRefConditionOnly) === "[0,1]" && JSON.stringify(p["260_02"]?.patch?.statusRefConditionOnly) === "[0]"
    && JSON.stringify(p["260_03"]?.patch?.statusRefConditionOnly) === "[0,1]");
  const { b, k, installed } = await match([unit(260, 20000), unit(203, 20000)], FOES());
  ok("installed once for Kiyohime", installed.length === 1 && installed[0].entityId === k.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:260:burn") && b.bus.hasHandler("betting:260:poison-def"));
  ok("IR: 260_01 102% / 33%, 260_03 cost 3, 42% / 99%",
    sk(k, "260_01").ir.damage[0].ratioMax === 102 && sk(k, "260_01").ir.damage[1].ratioMax === 33
    && sk(k, "260_03").cost === 3 && sk(k, "260_03").ir.damage[0].ratio === 42 && sk(k, "260_03").ir.damage[1].ratio === 99,
    JSON.stringify([sk(k, "260_01").ir.damage, sk(k, "260_03").ir.damage]));
}

sec("[1] Serpent Strike: 102%, Poison, Venom Tempering, Burn 33%");
{
  const { b, k, foes } = await match([unit(260, 20000)], FOES());
  const v = foes[0];
  let m = b.trace.length;
  await cast(b, k, "260_01", v, 0);
  const d = dmgBy(b, m, k);
  ok("one hit, 102% ATK, no immediate indirect hit", d.length === 1 && near(amount(d[0]), 3000 * 1.02 * defMul(400)), d.map(amount).join(","));
  ok("no compiled 99_1 / 2603_1 status", !since(b, m).some((t: any) => t.t === "STATUS_APPLY" && (t.status === "99_1" || t.status === "2603_1")));
  ok("Poison: 1 stack, 5 turns, −10% SPD", E.poisonsOn(v) === 1 && st(v, E.POISON_ID)[0].remaining === 5 && near(v.prop("spd"), 45), JSON.stringify({ n: E.poisonsOn(v), spd: v.prop("spd") }));
  ok("Venom Tempering: −20 DEF", E.venomOn(v) === 1 && v.prop("def") === 380, String(v.prop("def")));
  ok("Burn (basic) 1 turn", st(v, E.BURN_BASIC_ID).length === 1 && st(v, E.BURN_BASIC_ID)[0].remaining === 1);
  m = b.trace.length;
  await ev(b, EV.TURN_END, v);
  const tick = dmgBy(b, m, k).filter((t: any) => t.dst === v.id);
  ok("bearer turn end: 33% indirect, DEF 380 − 30 (1 Poison)", tick.length === 1 && tick[0].type === DamageType.INDIRECT && near(amount(tick[0]), 3000 * 0.33 * defMul(350)), String(amount(tick[0] ?? {})));
  await cast(b, k, "260_01", v, 0);
  ok("recast: 2 Poisons, SPD reduced once, −40 DEF", E.poisonsOn(v) === 2 && near(v.prop("spd"), 45) && v.prop("def") === 360, JSON.stringify({ n: E.poisonsOn(v), spd: v.prop("spd"), def: v.prop("def") }));
  ok("recast refreshes the Burn (one status)", st(v, E.BURN_BASIC_ID).length === 1);
  const { b: b2, k: k2, foes: f2 } = await match([unit(260, 20000)], [weak(203, 900000, { efr: 100 })]);
  m = b2.trace.length;
  await cast(b2, k2, "260_01", f2[0], 0);
  ok("effect RES: no Poison, no Burn, no DEF loss", E.poisonsOn(f2[0]) === 0 && st(f2[0], E.BURN_BASIC_ID).length === 0 && E.venomOn(f2[0]) === 0
    && since(b2, m).some((t: any) => /RESIST/.test(t.t)));
}

sec("[2] Self-Immolating Flame: 3 × 42% on all, per-hit Poison, Burn 99%");
{
  const { b, k, foes } = await match([unit(260, 20000)], FOES());
  let m = b.trace.length;
  await cast(b, k, "260_03", foes[0]);
  const d = dmgBy(b, m, k);
  const exp = [400, 380, 360].map(def => 3000 * 0.42 * defMul(def));
  ok("3 hits on each of 3 enemies, 42% each (DEF drops 20 per Poison between hits), no immediate 99% hit",
    d.length === 9 && foes.every(v => { const a = d.filter((t: any) => t.dst === v.id).map(amount); return a.length === 3 && a.every((x, i) => near(x, exp[i])); }),
    d.map(amount).map(Math.round).join(","));
  ok("each enemy: 3 Poisons, −10% SPD once, −60 DEF", foes.every(v => E.poisonsOn(v) === 3 && near(v.prop("spd"), 45) && v.prop("def") === 340),
    foes.map(v => E.poisonsOn(v) + "/" + v.prop("spd") + "/" + v.prop("def")).join(" "));
  ok("Burn (ultimate) on every enemy, 1 turn", foes.every(v => st(v, E.BURN_FLAME_ID).length === 1 && st(v, E.BURN_FLAME_ID)[0].remaining === 1));
  const v = foes[1];
  m = b.trace.length;
  await ev(b, EV.TURN_END, v);
  const tick = dmgBy(b, m, k).filter((t: any) => t.dst === v.id);
  ok("bearer turn end: 99% indirect, 3 Poisons = −90 DEF", tick.length === 1 && near(amount(tick[0]), 3000 * 0.99 * defMul(340 - 90)), String(amount(tick[0] ?? {})));
  await cast(b, k, "260_03", foes[0]);
  ok("recast: Poison capped at 3, DEF keeps dropping (−120)", foes.every(v => E.poisonsOn(v) === 3 && v.prop("def") === 280), foes.map(v => E.poisonsOn(v) + "/" + v.prop("def")).join(" "));
  await cast(b, k, "260_01", foes[2], 0);
  m = b.trace.length;
  await ev(b, EV.TURN_END, foes[2]);
  const both = dmgBy(b, m, k).filter((t: any) => t.dst === foes[2].id).map(amount);
  const def2 = foes[2].prop("def") - 90;
  ok("basic and ultimate Burns both tick", both.length === 2 && both.some(x => near(x, 3000 * 0.33 * defMul(def2))) && both.some(x => near(x, 3000 * 0.99 * defMul(def2))), both.join(","));
  m = b.trace.length;
  await ev(b, EV.TURN_END, foes[0], "PSEUDO_TURN");
  ok("pseudo turn: no tick", dmgBy(b, m, k).length === 0);
  m = b.trace.length;
  await ev(b, EV.TURN_END, k);
  ok("Kiyohime's own turn end: no tick on enemies", dmgBy(b, m, k).length === 0);
  k.hp = 0; k.alive = false;
  m = b.trace.length;
  await ev(b, EV.TURN_END, foes[0]);
  ok("ticks after Kiyohime's death", dmgBy(b, m, k).filter((t: any) => t.dst === foes[0].id).length === 1);
}

sec("[3] Venom Tempering: shared −300 cap, passive suppression");
{
  const { b, k, allies, foes } = await match([unit(260, 20000), unit(260, 20000)], FOES());
  const k2 = allies.find((e: any) => e !== k && E.isKiyohime(e));
  const v = foes[0];
  ok("two Kiyohime installed", !!k2);
  for (let i = 0; i < 10; i++) E.venomTempering(b, k, v, "test");
  for (let i = 0; i < 10; i++) E.venomTempering(b, k2, v, "test");
  ok("20 triggers from two Kiyohime: shared cap 15 stacks = −300 DEF", E.venomOn(v) === 15 && v.prop("def") === 100, JSON.stringify({ n: E.venomOn(v), def: v.prop("def") }));
  const w = foes[1];
  k.addStatus(sealDef(), foes[2].id, 1, 5, [], 1);
  await cast(b, k, "260_01", w, 0);
  ok("sealed: Poison still lands, no DEF loss", E.poisonsOn(w) === 1 && E.venomOn(w) === 0 && w.prop("def") === 400, JSON.stringify({ p: E.poisonsOn(w), def: w.prop("def") }));
  ok("dispel-proof: Venom Tempering is undispellable", st(v, E.VENOM_ID).every((s: any) => !s.def.dispellable));
}

sec("[4] Full battle (KB AI compiled)");
{
  const { b, k } = await match([unit(260, 30000, { spd: 150 }), unit(203, 30000), unit(205, 30000)],
    [unit(203, 30000, { atk: 4000 }), unit(205, 30000, { atk: 4000 }), unit(202, 30000, { atk: 4000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
  ok("AI: Self-Immolating Flame when affordable, else Serpent Strike", dec.length > 0 && dec.every((d: any) => d.chosen === "焚身之火" || d.chosen === "蛇行击")
    && dec.some((d: any) => d.chosen === "焚身之火"), dec.map((d: any) => d.chosen).join(","));
  ok("Poison / Burn applied to enemies only", [E.POISON_ID, E.BURN_FLAME_ID].every(id => tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === id))
    && tr.filter((t: any) => t.t === "STATUS_APPLY" && [E.POISON_ID, E.BURN_BASIC_ID, E.BURN_FLAME_ID].includes(t.status)).every((t: any) => t.dst !== k.id && b.teamOf(t.dst) !== k.teamId));
  ok("Burn ticked", tr.some((t: any) => t.t === "DAMAGE" && t.src === k.id && t.type === DamageType.INDIRECT));
  ok("Venom Tempering procced", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === k.id && t.skill === "淬毒"));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, foes } = await match([unit(260, 900000)], FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:260:burn") && !b.bus.hasHandler("betting:260:poison-def"));
  ok("BASE: hooks inert", E.KIT.damageHook!({ id: "260_03" }) === null && E.KIT.damageHook!({ id: "260_01" }) === null);
  await cast(b, k, "260_01", foes[0]);
  ok("BASE: no kit Poison / Burn / DEF loss", E.poisonsOn(foes[0]) === 0 && st(foes[0], E.BURN_BASIC_ID).length === 0 && E.venomOn(foes[0]) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26p: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
