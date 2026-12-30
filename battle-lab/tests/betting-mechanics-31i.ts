// tests/betting-mechanics-31i.ts — pool kit 杀生丸 314 Sesshomaru (betting-sesshomaru314.ts), MAX (betting) mode:
//   wiring, Poison Claw DEF -20%, Tenseiga Barrier block, awakened lethal save (Invincible, Revival Weakness, lifesteal),
//   Shattered Mark (healing cut, revive block), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31i.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { healTarget } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { applyContested, drainOrbs, gainOrbs, markDef } = await import(R + "compile/betting-shared.ts");
const K = await import(R + "compile/betting-sesshomaru314.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t31i" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = K.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => K.isSesshomaru(e));
  return { b, s, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
// Plain units without damage-distorting passives: 203, 205, 202.
const RED = (extra: any = {}) => [unit(314, 40000, { efh: 10000, ...extra }), unit(202, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [203, 205, 202].map(id => unit(id, 900000, { spd: 50, ...extra }));
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const turn = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target }); await b.drainEvents(); };
const has = (e: any, id: string) => e.statuses.find((x: any) => x.def.id === id);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const strike = (b: any, src: any, dst: any, amount: number) => b.damage(src, dst, amount, "TRUE");
/** HP the target loses to one cast of `id`. */
const lossOf = async (b: any, e: any, id: string, v: any) => { const hp = v.hp; await cast(b, e, id, v); return hp - v.hp; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(K.KIT));
  ok("coverage declares the three skills", ["314_01", "314_02", "314_03"].every(id => bettingKitSkillOf(id)?.module === "betting-sesshomaru314.ts"));
  ok("no hand-written AI rule", bettingAiRuleOf(314) === null && !K.KIT.ruleSkill);
  const { b, s, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === s.id);
  const handlers = b.bus.handlers.length, amps = b.healAmplifiers.length;
  K.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === handlers && b.healAmplifiers.length === amps);
  ok("IR: 125% / 182%, cost 3", sk(s, "314_01").ir.damage[0].ratioMax === 125 && sk(s, "314_03").ir.damage[0].ratioMax === 182 && sk(s, "314_03").ir.orb.cost === 3);
}

sec("[1] Poison Claw");
{
  const { b, s, foes } = await match(RED(), FOES());
  const first = await lossOf(b, s, "314_01", foes[0]);
  const st = has(foes[0], K.DEFDOWN_ID);
  ok("125% ATK", near(first, 3000 * 1.25 * 300 / 700, 1), String(first));
  ok("DEF -20%, 1 bearer turn", st?.remaining === 1 && near(foes[0].prop("def"), 320), String(foes[0].prop("def")));
  const second = await lossOf(b, s, "314_01", foes[0]);
  ok("second hit uses 320 DEF; the refresh does not stack", near(second, 3000 * 1.25 * 300 / 620, 1) && near(foes[0].prop("def"), 320), String(second));
  await turn(b, s, "314_01", foes[1]);
  ok("his turn does not count it down", !!has(foes[0], K.DEFDOWN_ID));
  await turn(b, foes[0], "203_01", s);
  ok("gone after the bearer's turn", !has(foes[0], K.DEFDOWN_ID) && near(foes[0].prop("def"), 400));
  const r = await match(RED({ efh: 0 }), FOES({ efr: 100000 }));
  await cast(r.b, r.s, "314_01", r.foes[0]);
  ok("can be resisted", !has(r.foes[0], K.DEFDOWN_ID));
}

sec("[2] Tenseiga Barrier: 30% blocked, max 40% of lost HP");
{
  ok("pure", near(K.barrierBlock(1000, 0), 0) && near(K.barrierBlock(1000, 500), 200) && near(K.barrierBlock(1000, 5000), 300));
  const { b, s, foes } = await match(RED(), FOES());
  await strike(b, foes[0], s, 1000);
  ok("full HP: nothing blocked", near(s.maxHp - s.hp, 1000), String(s.maxHp - s.hp));
  await strike(b, foes[0], s, 10000);
  ok("1000 lost: 400 of 10000 blocked", near(s.maxHp - s.hp, 1000 + 9600), String(s.maxHp - s.hp));
  await strike(b, foes[0], s, 1000);
  ok("10600 lost: 30% blocked", near(s.maxHp - s.hp, 10600 + 700), String(s.maxHp - s.hp));
  const seal = markDef({ id: "t31i:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test" }, StatusBook);
  s.addStatus(seal, foes[1].id, 1, 9, [], 1);
  await strike(b, foes[0], s, 1000);
  ok("sealed by passive suppression", near(s.maxHp - s.hp, 12300), String(s.maxHp - s.hp));
  await strike(b, foes[0], s, 1e7);
  ok("sealed: a lethal hit defeats him", s.dead);
}

sec("[3] Lethal save");
{
  const { b, s, foes } = await match(RED(), FOES());
  const before = await lossOf(b, s, "314_01", foes[1]);
  const mark = markDef({ id: "t31i:mark", name: "m", category: StatusCategory.DEBUFF_MARK, desc: "test" }, StatusBook);
  s.addStatus(mark, foes[0].id, 1, 9, [{ prop: "atk", value: -0.5, mode: "ADD_RATE" }], 1);
  s.hp = 20000;
  await strike(b, foes[0], s, 1e7);
  await b.drainEvents();
  ok("alive, HP as before the hit", s.alive && !s.hpZero && near(s.hp, 20000), String(s.hp));
  ok("statuses and marks removed with their effects", !has(s, "t31i:mark") && near(s.prop("atk"), 3000));
  ok("Invincible + lifesteal", K.isInvincible(s) && !!has(s, K.LIFESTEAL_ID));
  await strike(b, foes[0], s, 1e7);
  ok("Invincible: no damage", s.alive && near(s.hp, 20000));
  ok("Invincible: debuffs and control do not land", !(await applyContested(b, foes[0], s, mark, null, 2, [], { skill: "t" }))
    && !(await applyContested(b, foes[0], s, StatusBook.get("stun")!, null, 2, [], { skill: "t" })));
  const hp = foes[0].hp;
  await cast(b, s, "314_01", foes[0]);
  ok("Invincible: cannot be Challenged (no pseudo turn action)", near(foes[0].hp, hp));
  await turn(b, foes[0], "203_01", s);
  ok("Invincible outlasts enemy turns", K.isInvincible(s));

  s.hp = 20000;
  const foeHp = foes[2].hp;
  await turn(b, s, "314_01", foes[2]);
  const weak = foeHp - foes[2].hp;
  ok("next turn: he acts, Invincible over, damage -40%", !K.isInvincible(s) && near(weak, before * 0.6, 1), weak + " / " + before);
  ok("lifesteal 30% of the damage", near(s.hp - 20000, weak * 0.3, 1), String(s.hp - 20000));
  ok("Revival Weakness gone after that turn", !has(s, K.WEAKNESS_ID) && near(s.prop("dmgDealtB"), 0));
  s.hp = 20000;
  const again = await lossOf(b, s, "314_01", foes[0]);
  ok("full damage again, lifesteal stays", again > weak * 1.5 && near(s.hp - 20000, again * 0.3, 1), String(again));
  await strike(b, foes[0], s, 1e7);
  ok("once per battle: the second lethal hit defeats him", s.dead);
}
{
  const { b, s, foes } = await match(RED(), FOES());
  s.hp = 1000;
  await strike(b, foes[0], s, 1200);
  ok("a hit the barrier makes non-lethal does not spend the save", near(s.hp, 160) && !K.isInvincible(s), String(s.hp));
}

sec("[4] Meido Zangetsuha: Shattered Mark");
{
  const { b, s, foes } = await match(RED(), FOES());
  setOrbs(b, s, 8);
  const hp = foes.map((f: any) => f.hp);
  await cast(b, s, "314_03", foes[0]);
  ok("182% ATK on every enemy", foes.every((f: any, i: number) => near(hp[i] - f.hp, 3000 * 1.82 * 300 / 700, 1)), String(hp[0] - foes[0].hp));
  ok("every enemy marked once, 2 bearer turns, compiled mark gone", foes.every((f: any) => has(f, K.SHATTER_ID)?.remaining === 2 && !has(f, "3143_1")));
  const v = foes[0];
  v.hp = v.maxHp * 0.5;
  ok("50% HP: healing works", near(await healTarget(b, foes[1], v, 1000), 1000));
  v.hp = v.maxHp * 0.2;
  ok("20% HP: healing 0", near(await healTarget(b, foes[1], v, 1000), 0));
  ok("20% HP: recovery works", near(await healTarget(b, foes[1], v, 1000, { recover: true }), 1000));
  foes[1].hp = 100;
  await strike(b, s, foes[1], 1e6);
  ok("a marked unit cannot be revived", foes[1].dead && !(await b.revive(foes[1], 100)));
  await turn(b, v, "203_01", s);
  await turn(b, s, "314_01", foes[2]);
  ok("1 turn left after one bearer turn", has(v, K.SHATTER_ID)?.remaining === 1);
  await turn(b, v, "203_01", s);
  ok("gone after the second", !has(v, K.SHATTER_ID) && near(await healTarget(b, foes[2], v, 1000), 1000));
  ok("the defeated bearer stays unrevivable", !(await b.revive(foes[1], 100)));

  const r = await match(RED(), FOES());
  setOrbs(r.b, r.s, 0);
  await cast(r.b, r.s, "314_03", r.foes[0]);
  ok("onibi-short: Poison Claw instead, no mark", r.foes.every((f: any) => !has(f, K.SHATTER_ID)) && !!has(r.foes[0], K.DEFDOWN_ID) && !has(r.foes[1], K.DEFDOWN_ID));
}

sec("[5] AI (KB rows) and full battle");
{
  const { b, s, foes } = await match(RED(), FOES());
  foes[1].hp = foes[1].maxHp * 0.25;
  const pick = sk(s, "314_01").pickTarget(b, s, foes);
  ok("Poison Claw prefers a unit below 30% HP", pick.id === foes[1].id, String(pick.id));
  const f = await match([unit(314, 40000, { spd: 130, efh: 100 }), unit(202, 40000), unit(203, 40000)], [203, 205, 202].map(id => unit(id, 60000, { atk: 6000 })), 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  const dec = tr.filter(x => x.t === "AI_DECISION" && x.actor === f.s.id);
  ok("battle finishes", f.b.winner === 0 || f.b.winner === 1, String(f.b.winner));
  ok("AI: Meido Zangetsuha exactly when affordable", dec.length > 0 && dec.every(x => (x.chosen === "冥道残月破") === (x.orbs >= 3)), dec.map(x => x.orbs + ":" + x.chosen).join(" "));
  ok("save triggered at most once, barrier worked", tr.filter(x => x.t === "UNDYING" && x.id === f.s.id).length === 1 && tr.some(x => x.t === "PASSIVE_PROC" && String(x.effect).startsWith("抵挡伤害")));
}

sec("[6] BASE mode");
{
  setSkillLevelMode("BASE");
  const { b, s, installed, foes } = await match(RED(), FOES());
  ok("nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:314:guard:" + s.id) && b.healAmplifiers === undefined);
  ok("afterCast inert", (await K.KIT.afterCast!(b, s, sk(s, "314_01").ir, foes[0])) === false && !has(foes[0], K.DEFDOWN_ID));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31i: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
