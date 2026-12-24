// tests/betting-mechanics-29i.ts — pool kit 蟹姬 335 Kanihime (betting-kanihime335.ts), MAX (betting) mode:
//   wiring + IR patches, basic (SPD, no-stun charge), Crab Shell (timing, cut, cap, crit RES), Snail Hammer self stun and
//   Fired Up, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29i.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, clearControls } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-kanihime335.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const FOES = () => [unit(203, 900000, { spd: 50 }), unit(205, 800000, { spd: 50 }), unit(202, 700000, { spd: 50 })];
const RED = (extra: any = {}) => [unit(335, 60000, extra), unit(202, 30000), unit(203, 30000)];
async function match(red = RED(), blue: any[] = FOES(), startup = true, seed = 1) {
  const A = await assembleGuessingMatch({ _meta: { title: "t29i" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, k: b.teams[0].members[0], foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** A whole own turn; onibi decide the skill (3+ = Snail Hammer, 0 = basic). */
const ownTurn = async (b: any, e: any, orbs: number) => { setOrbs(b, e, orbs); await b.runTurn(e, "NORMAL"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const { SHELL_ID, STUN_ID, FIRED_ID, SPD_ID, STEADY_ID } = M;
const FACTOR = 300 / 700;   // DEF 400

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares the three skills", ["335_01", "335_02", "335_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kanihime335.ts"));
  ok("no hand-written AI rule declared", bettingAiRuleOf(335) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match();
  ok("installed for Kanihime only", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 2 x 62.5% / 2 x 161%, cost 3", sk(k, "335_01").ir.damage[0].ratioMax === 62.5 && sk(k, "335_03").ir.damage[0].ratioMax === 161 && sk(k, "335_01").ir.hits === 2 && sk(k, "335_03").ir.hits === 2 && sk(k, "335_03").ir.orb.cost === 3);
}

sec("[1] Left Claw into Right Fist");
{
  const { b, k, foes } = await match();
  const spd = k.speed;
  const total = () => foes.reduce((s: number, f: any) => s + f.hp, 0);
  let hp = total();
  await ownTurn(b, k, 0);
  ok("2 x 62.5% ATK", near(hp - total(), 2 * 0.625 * 3000 * FACTOR, 1e-3), String(hp - total()));
  ok("+30 SPD after her turn, 1 turn left", near(k.speed - spd, 30) && st(k, SPD_ID)?.remaining === 1, String(k.speed));
  ok("no-stun charge", !!st(k, STEADY_ID));
  await ownTurn(b, foes[0], 0);
  ok("a foe's turn ticks nothing", near(k.speed - spd, 30));
  await ownTurn(b, k, 3);
  ok("SPD gone after her next turn, charge used, no stun", near(k.speed, spd) && !st(k, STEADY_ID) && !st(k, STUN_ID));
  const m2 = await match();
  await cast(m2.b, m2.k, "335_01", m2.foes[0]);
  ok("outside her turn: no SPD, no charge", !st(m2.k, SPD_ID) && !st(m2.k, STEADY_ID));
}

sec("[2] Crab Shell");
{
  ok("pure cut: 40%, then what is left of 150% ATK", near(M.shellCutOf(1000, 3000, 0), 400) && near(M.shellCutOf(100000, 3000, 0), 4500) && near(M.shellCutOf(1000, 3000, 4400), 100) && M.shellCutOf(1000, 3000, 4500) === 0);
  const { b, k, foes } = await match();
  ok("battle start: Crab Shell, 1 turn, +30% crit RES", st(k, SHELL_ID)?.remaining === 1 && near(k.prop("critRes"), 0.3));
  const hit = async (base: number) => { const h = k.hp; await b.damage(foes[0], k, base, DamageType.NORMAL); return h - k.hp; };
  ok("non-crit hit -40%", near(await hit(3000), 3000 * FACTOR * 0.6, 1e-3));
  ok("used total recorded", near(M.shellUsed(k), 3000 * FACTOR * 0.4, 1e-3), String(M.shellUsed(k)));
  const before = M.shellUsed(k);
  const lost = await hit(70000);
  ok("running cap 150% ATK", near(lost, 70000 * FACTOR - (4500 - before), 1e-3) && near(M.shellUsed(k), 4500, 1e-3), String(lost));
  k.hp = k.maxHp;
  ok("spent: no more cut, crit RES stays", near(await hit(3000), 3000 * FACTOR, 1e-3) && near(k.prop("critRes"), 0.3));
  await ownTurn(b, k, 0);
  ok("new Crab Shell after her turn: total reset, 1 turn left", M.shellUsed(k) === 0 && st(k, SHELL_ID)?.remaining === 1);
  k.hp = k.maxHp;
  foes[0].addModifier({ prop: "cri", value: 10, mode: "FIXED", source: "t29i" });
  ok("crit hit not reduced", near(await hit(3000), 3000 * FACTOR * foes[0].prop("crid"), 1e-3) && M.shellUsed(k) === 0);
  // enemy control: no new shell, the old one runs out
  k.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  await ownTurn(b, k, 0);
  ok("controlled at the end of her turn: no Crab Shell", !st(k, SHELL_ID) && near(k.prop("critRes"), 0));
  ok("an enemy stun gives no Fired Up", !st(k, FIRED_ID));
  await ownTurn(b, k, 0);
  ok("free again: Crab Shell back", !!st(k, SHELL_ID));
  const seal = markDef({ id: "t29i:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  k.addStatus(seal, foes[1].id, 1, 9, [], 1);
  await ownTurn(b, k, 0);
  ok("passive suppression seals the gain", !st(k, SHELL_ID));
}

sec("[3] Snail Hammer: damage, self stun, Fired Up");
{
  const { b, k, foes } = await match(RED({ efr: 100000 }));
  const hp = foes.map((f: any) => f.hp);
  await ownTurn(b, k, 3);
  ok("2 x 161% ATK on every enemy", foes.every((f: any, i: number) => near(hp[i] - f.hp, 2 * 1.61 * 3000 * FACTOR, 1e-3)), String(hp[0] - foes[0].hp));
  ok("she is stunned (own effect RES ignored), no enemy is", st(k, STUN_ID)?.remaining === 1 && foes.every((f: any) => !f.statuses.some((s: any) => /3351_1|stun/.test(s.def.id))));
  ok("L5: Crab Shell in spite of the hammer stun", st(k, SHELL_ID)?.remaining === 1);
  ok("no Fired Up yet", !st(k, FIRED_ID));
  const mk = b.trace.length;
  await ownTurn(b, k, 3);
  ok("next turn lost", b.trace.slice(mk).some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === k.id));
  ok("stun over: Fired Up 1 turn, +40% crit damage", !st(k, STUN_ID) && st(k, FIRED_ID)?.remaining === 1 && near(k.prop("crid"), 1.9), String(k.prop("crid")));
  ok("Crab Shell kept through the stunned turn", !!st(k, SHELL_ID));
  await ownTurn(b, k, 3);
  ok("Fired Up covers one own turn; hammer stuns again", !st(k, FIRED_ID) && near(k.prop("crid"), 1.5) && !!st(k, STUN_ID));
  clearControls(b, k, k, "test");
  await b.drainEvents();
  ok("stun removed early: Fired Up for her next turn", !st(k, STUN_ID) && st(k, FIRED_ID)?.remaining === 1);

  const o = await match();
  setOrbs(o.b, o.k, 0);
  await cast(o.b, o.k, "335_03", o.foes[0]);
  ok("onibi-short: basic instead, no stun", !st(o.k, STUN_ID));
  setOrbs(o.b, o.k, 3);
  await cast(o.b, o.k, "335_03", o.foes[0]);
  ok("cast outside her turn: stunned 1 turn", st(o.k, STUN_ID)?.remaining === 1);

  const i = await match();
  const guard = markDef({ id: "t29i:immune", name: "免控", category: StatusCategory.BUFF_STATE, immuneTo: ["CONTROL"], desc: "test immunity" } as any, StatusBook);
  i.k.addStatus(guard, i.k.id, 1, 9, [], 1);
  await ownTurn(i.b, i.k, 3);
  ok("control immunity blocks the stun, no Fired Up", !st(i.k, STUN_ID) && !st(i.k, FIRED_ID));
}

sec("[4] Full battle and AI");
{
  const { b, k } = await match([unit(335, 60000, { spd: 130, atk: 4500 }), unit(202, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(202, 60000)], false, 3);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === k.id);
  ok("AI: Snail Hammer whenever affordable, else basic", dec.some(t => t.chosen === "螺螺锤") && dec.every(t => t.chosen === (t.orbs >= 3 ? "螺螺锤" : "左钳接右拳")), dec.map(t => t.orbs + ":" + t.chosen).join(" "));
  const tgt = tr.filter(t => t.t === "AI_TARGET" && t.actor === k.id && t.skill === "左钳接右拳");
  ok("AI: basic below 50% HP first", tgt.length > 0 && tgt.every(t => t.rule === "优先选择血量低于50%的单位"));
  ok("self stun happened in the battle", tr.some(t => t.t === "ACTION_PREVENTED" && t.actor === k.id && t.by?.includes(STUN_ID)));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, foes } = await match();
  await cast(b, k, "335_01", foes[0]);
  ok("BASE: nothing installed, no status", installed.length === 0 && !b.bus.hasHandler("betting:335:shell") && !st(k, SHELL_ID));
  ok("BASE: afterCast inert", (await M.KIT.afterCast!(b, k, sk(k, "335_03").ir)) === false && !st(k, STUN_ID));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29i: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
