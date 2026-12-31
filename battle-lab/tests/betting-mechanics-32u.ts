// tests/betting-mechanics-32u.ts — pool kit 觉 249 Satori (betting-satori249.ts), MAX (betting) mode:
//   wiring, 记仇 (40% base chance on the attacker, once per attack, contested by effect RES; +15% damage of Satori's next
//   attack on the bearer, then gone), what is no attack, passive suppression, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32u.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-satori249.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number) => unit(id, hp, { atk: 1, spd: 50 });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32u" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isSatori(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = () => [unit(249, 60000), unit(202, 30000), unit(203, 30000)];
const FOES3 = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** Skill ratio in % of `atk`, DEF taken out, damage bonuses included. */
const pct = (t: any, atk: number) => Math.round(t.breakdown.final / t.breakdown.defense.multiplier / atk * 1000) / 10;

/** Every roll passes (true) or fails (false). */
const fixRolls = (b: any, isHit: boolean) => { b.rng.testHit = () => isHit; };
/** 记仇 through the real path: `v` hits Satori with every roll passing; the rolls are random again afterwards. */
const grudge = async (b: any, k: any, v: any) => {
  const orig = b.rng.testHit;
  v.effects.push({ prop: "cri", value: -10, mode: "FIXED", source: "t32u:nocrit" });
  fixRolls(b, true);
  await act(b, v, v.skills[0].ir.id, k);
  b.rng.testHit = orig;
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["249_01", "249_02", "249_03"].every(id => bettingKitSkillOf(id)?.module === "betting-satori249.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(249) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("compiled status slots off", [0, 1].every(i => sk(k, "249_02").ir.statusRefConditionOnly?.includes(i)));
}

sec("[1] Attacked => 40% base chance of 记仇 on the attacker, one roll per attack");
{
  const { b, k, foes, allies } = await match(RED(), FOES3(), 5);
  let landed = 0, rolls = 0;
  const N = 400;
  const orig = b.rng.testHit.bind(b.rng);
  b.rng.testHit = (p: number) => { if (Math.abs(p - 0.4) < 1e-9) rolls++; return orig(p); };
  for (let i = 0; i < N; i++) {
    k.hp = k.maxHp;
    await act(b, foes[0], "203_01", k);
    const st = foes[0].statuses.find((s: any) => s.def.id === M.GRUDGE_ID);
    if (st) { landed++; foes[0].expireStatus(st); }
  }
  ok("about 40% over 400 attacks, one roll each", landed > 130 && landed < 190 && rolls === N, landed + " / " + rolls);
  b.rng.testHit = orig;
  fixRolls(b, true);
  await act(b, foes[1], "205_01", allies[1]);
  ok("an ally is attacked: nothing", !M.hasGrudgeOf(foes[1], k));
  await b.damage(foes[1], k, 10, DamageType.NORMAL);
  ok("damage outside an attack: nothing", !M.hasGrudgeOf(foes[1], k));
  for (const [what, type, tag] of [["indirect", DamageType.INDIRECT, undefined], ["conducted", DamageType.CONDUCTION, undefined], ["soul", DamageType.NORMAL, "soul:test"]] as const) {
    await b.withinResolution({ id: "SKILL:x", type: "SKILL" }, () => dealDamage(b, { source: foes[1], target: k, base: 10, rate: 1, type, skillTag: tag }));
    ok(what + " damage: nothing", !M.hasGrudgeOf(foes[1], k));
  }
  // A multi-hit skill rolls once.
  let count = 0;
  b.rng.testHit = (p: number) => { if (Math.abs(p - 0.4) < 1e-9) count++; return false; };
  await b.withinResolution({ id: "SKILL:multi", type: "SKILL" }, async () => { for (let i = 0; i < 4; i++) await b.damage(foes[1], k, 10, DamageType.NORMAL); });
  ok("4 hits of one attack: one roll", count === 1, String(count));
}

sec("[2] Effect RES");
{
  const rate = async (extra: any, foeExtra: any) => {
    const { b, k, foes } = await match([unit(249, 60000, extra), unit(202, 30000), unit(203, 30000)], [unit(203, 900000, { atk: 1, spd: 50, ...foeExtra }), weak(205, 800000), weak(202, 700000)], 7);
    let n = 0;
    for (let i = 0; i < 200; i++) {
      await act(b, foes[0], "203_01", k);
      const st = foes[0].statuses.find((s: any) => s.def.id === M.GRUDGE_ID);
      if (st) { n++; foes[0].expireStatus(st); }
    }
    return n;
  };
  ok("huge effect RES: never", await rate({}, { efr: 1000000 }) === 0);
  ok("+150% effect HIT: always", await rate({ efh: 150 }, {}) === 200);
}

sec("[3] +15% damage on the bearer, used up by Satori's next attack");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const atk = k.prop("atk");
  await grudge(b, k, foes[0]);
  await grudge(b, k, foes[1]);
  const st = foes[0].statuses.find((s: any) => s.def.id === M.GRUDGE_ID);
  ok("both attackers marked, one stack, dispellable debuff", M.hasGrudgeOf(foes[0], k) && M.hasGrudgeOf(foes[1], k) && st.stacks === 1 && st.def.dispellable && String(st.def.category).startsWith("DEBUFF"));
  await grudge(b, k, foes[0]);
  ok("no second stack", foes[0].statuses.filter((s: any) => s.def.id === M.GRUDGE_ID).length === 1 && st.stacks === 1);
  for (let i = 0; i < 4; i++) await act(b, foes[0], "203_01", b.teams[0].members[1], "NORMAL");
  ok("no countdown on the bearer's turns", M.hasGrudgeOf(foes[0], k));
  const one = async (id: string, v: any) => hitsOn(await act(b, k, id, v), k, v).map(t => pct(t, atk)).join();
  const first = await one("249_01", foes[0]), second = await one("249_01", foes[0]);
  ok("basic: 125% x 1.15, then 125%", first === "143.8" && second === "125", first + " / " + second);
  ok("the other bearer keeps it", !M.hasGrudgeOf(foes[0], k) && M.hasGrudgeOf(foes[1], k));
  setOrbs(b, k, 3);
  const tr = await act(b, k, "249_03", foes[0]);
  const got = foes.map(f => hitsOn(tr, k, f).map(t => pct(t, atk)).join("+")).join(" ");
  ok("bomb: 160% on all, 184% on the bearer", got === "160 184 160", got);
  ok("bomb: 3 onibi, mark used up", b.teams[0].orbs.current === 0 && !M.hasGrudgeOf(foes[1], k));
  await grudge(b, k, foes[0]);
  const mark = b.trace.length;
  await act(b, b.teams[0].members[1], "202_01", foes[0]);
  await dealDamage(b, { source: k, target: foes[0], base: 1000, rate: 1, type: DamageType.NORMAL, skillTag: "soul:test" });
  const soul = hitsOn(b.trace.slice(mark), k, foes[0])[0];
  ok("allies and soul damage neither gain nor use it", Math.abs(soul.breakdown.final - 1000 * 300 / 700) < 1e-3 && M.hasGrudgeOf(foes[0], k));
  k.addModifier({ prop: "dmgDealtB", value: 0.5, mode: "FIXED", source: "t32u" });
  const sum = await one("249_01", foes[0]);
  ok("adds to other damage bonuses: 125% x 1.65", sum === "206.3" || sum === "206.2", sum);
}

sec("[4] Passive suppression");
{
  const seal = markDef({ id: "t32u:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const { b, k, foes } = await match(RED(), FOES3());
  const atk = k.prop("atk");
  await grudge(b, k, foes[0]);
  const st = k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  await grudge(b, k, foes[1]);
  ok("sealed: attacker not marked", !M.hasGrudgeOf(foes[1], k));
  const t = hitsOn(await act(b, k, "249_01", foes[0]), k, foes[0])[0];
  ok("sealed: no bonus, mark kept", pct(t, atk) === 125 && M.hasGrudgeOf(foes[0], k));
  k.expireStatus(st);
  ok("seal gone: bonus", pct(hitsOn(await act(b, k, "249_01", foes[0]), k, foes[0])[0], atk) === 143.8);
}

sec("[5] AI (compiled KB rows) and full battle");
{
  const own1 = (b: any, k: any, from = 0) => (b.trace as any[]).slice(from).filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  const pick = async (orbs: number, alive: number, low = false) => {
    const { b, k, foes } = await match(RED(), FOES3());
    foes.slice(alive).forEach(f => { f.alive = false; f.dead = true; f.hp = 0; });
    if (low) foes[1].hp = foes[1].maxHp * 0.15;
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    return { d: own1(b, k, mark)[0], tr: b.trace.slice(mark) as any[], k, foes };
  };
  for (const [orbs, alive, want] of [[3, 3, "棒球炸弹"], [3, 2, "棒球炸弹"], [5, 1, "棒打"], [6, 1, "棒球炸弹"], [2, 3, "棒打"]] as const) {
    const r = await pick(orbs, alive);
    ok(`${orbs} onibi, ${alive} enemies => ${want}`, r.d?.chosen === want, String(r.d?.chosen));
  }
  const e = await pick(0, 3, true);
  ok("basic target: below 20% HP first", hitsOn(e.tr, e.k, e.foes[1]).length === 1 && !hitsOn(e.tr, e.k, e.foes[0]).length);

  const { b, k } = await match([unit(249, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("both skills used", new Set(own1(b, k).map(x => x.chosen)).size === 2);
  ok("记仇 applied and used up", tr.some(x => x.t === "STATUS_APPLY" && x.status === M.GRUDGE_ID) && tr.some(x => x.t === "STATUS_REMOVE" && x.status === M.GRUDGE_ID && x.by === "CONSUMED"));
  ok("no compiled 记仇 applied", !tr.some(x => x.t === "STATUS_APPLY" && x.status === "2492_1"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:249:attacked:" + k.id) && !b.bus.hasHandler("betting:249:bonus:" + k.id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32u: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
