// tests/betting-mechanics-26t.ts — pool kit 须佐之男 389 Susanoo (betting-susanoo.ts), MAX (betting) mode:
//   Thunderbolt Form 125% + KB target <20% HP, Divine Domain (Thunder Tomb seal from his lethal damage; no Heavenly
//   Might / swords / thunder shield in betting, user), Myriad Heavenly Thunders 6 x 80% + max-HP bonus (cap 80%) and
//   the L5 fighting spirit always on (+20/+20, he never has a thunder shield), full battle (no ally ever uses Heavenly
//   Might); BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26t.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-susanoo.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26t" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => E.isSusanoo(e));
  return { b, s, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, orbs = 8) => {
  if (orbs > 0) gainOrbs(b, e, e.teamId, orbs, "test");
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgBy = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const near = (a: number, x: number) => Math.abs(a - x) < 1;
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 900000), weak(202, 900000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["389_01", "389_02", "389_03"].every(id => bettingKitSkillOf(id)?.module === "betting-susanoo.ts"));
  ok("no hand-written skill choice (KB rule compiled correctly)", bettingAiRuleOf(389) === null && !E.KIT.ruleSkill);
  const { b, s, installed } = await match([unit(389, 20000), unit(203, 20000)], FOES());
  ok("installed once for Susanoo", installed.length === 1 && installed[0].entityId === s.id);
  ok("install idempotent, no Heavenly Might / sword handlers", E.KIT.install!(b, b.allEntities()).length === 1 && !b.bus.hasHandler("betting:389:might:" + s.id) && !b.bus.hasHandler("betting:389:refill:" + s.id));
  ok("IR: 389_01 125%, 389_03 cost 3 / 6 x 80%",
    sk(s, "389_01").ir.damage[0].ratioMax === 125 && sk(s, "389_03").cost === 3 && sk(s, "389_03").ir.damage[0].ratioMax === 80 && sk(s, "389_03").ir.hits === 6);
  ok("no sword marks at battle start", !s.statuses.some((x: any) => x.def.id === "bet:389_swords"));
  ok("no Heavenly Might machinery exported", !("heavenlyMight" in E) && !("swordsOf" in E) && !("thunderShields" in E));
  ok("not the Divine Prophet Susabi 390 / an ally", !E.isSusanoo(b.teams[0].members[1]) && !E.isSusanoo(b.teams[1].members[0]));
}

sec("[1] Thunderbolt Form 125% + KB target");
{
  const { b, s, foes } = await match([unit(389, 20000)], FOES());
  const m = b.trace.length;
  await cast(b, s, "389_01", foes[0], 0);
  const d = dmgBy(b, m, s);
  ok("1 hit of 125% ATK", d.length === 1 && near(d[0].breakdown.base, 3750), JSON.stringify(d.map((x: any) => x.breakdown?.base)));
  foes[2].hp = foes[2].maxHp * 0.1; foes[1].hp = foes[1].maxHp * 0.15;
  const t = E.KIT.target!(s, sk(s, "389_01").ir, foes);
  ok("target: lowest ratio below 20% first", t?.target === foes[2], String(t?.target?.id));
  foes[2].hp = foes[2].maxHp; foes[1].hp = foes[1].maxHp;
  ok("no enemy below 20% => no override", E.KIT.target!(s, sk(s, "389_01").ir, foes) === null);
  ok("ultimate target not overridden (compiled highest HP)", E.KIT.target!(s, sk(s, "389_03").ir, foes) === null);
}

sec("[2] Myriad Heavenly Thunders: max-HP bonus + fighting spirit");
{
  const { b, s, foes } = await match([unit(389, 20000)], [weak(203, 900000), weak(205, 20000), weak(202, 25000)]);
  let m = b.trace.length;
  await cast(b, s, "389_03", foes[0]);
  let d = dmgBy(b, m, s);
  ok("spirit always on: 6 x (80+20)% x (1 + 100% capped bonus) = 6000", d.length === 6 && d.every((x: any) => near(x.breakdown.base, 6000)), JSON.stringify(d.map((x: any) => Math.round(x.breakdown.base))));
  ok("spirit traced", since(b, m).some((t: any) => t.t === "PASSIVE_PROC" && /激发斗志/.test(t.effect)));
  m = b.trace.length;
  await cast(b, s, "389_03", foes[1]);
  d = dmgBy(b, m, s);
  ok("equal max HP: no bonus, (80+20)% = 3000 per hit", d.length === 6 && d.every((x: any) => near(x.breakdown.base, 3000)), String(d[0]?.breakdown.base));
  m = b.trace.length;
  await cast(b, s, "389_03", foes[2]);
  d = dmgBy(b, m, s);
  ok("max HP +25%: 2 steps = +6% (3180)", d.length === 6 && near(d[0].breakdown.base, 3180), String(d[0]?.breakdown.base));
  m = b.trace.length;
  await cast(b, s, "389_03", foes[0]);
  d = dmgBy(b, m, s);
  ok("spirit again on the next cast (never a thunder shield)", d.length === 6 && d.every((x: any) => near(x.breakdown.base, 6000)), String(d[0]?.breakdown.base));
  ok("hpBonus helper", E.hpBonus(s, foes[2], 0.8) === 0.06 && E.hpBonus(s, foes[1], 0.8) === 0);
}
{
  const { b, s, foes } = await match([unit(389, 20000)], [weak(203, 30000), weak(205, 900000)]);
  foes[0].hp = 5000;
  const m = b.trace.length;
  await cast(b, s, "389_03", foes[0]);
  ok("volley stops when the target falls (sealed into a Thunder Tomb)", dmgBy(b, m, s).length < 6 && since(b, m).some((t: any) => t.t === "SEAL" && t.victim === foes[0].id && t.killer === s.id),
    String(dmgBy(b, m, s).length));
}

sec("[3] Full battle (KB AI compiled: ultimate always, highest-HP target)");
{
  const { b, s } = await match([unit(389, 40000, { spd: 150 }), unit(203, 30000), unit(205, 30000, { spd: 120 })],
    [unit(203, 60000, { atk: 2000 }), unit(205, 30000, { atk: 2000 }), unit(202, 30000, { atk: 2000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === s.id);
  ok("AI: Myriad Heavenly Thunders whenever affordable", dec.length > 0 && dec.every((t: any) => t.chosen === "天雷万象" || t.orbs < 3), dec.map((t: any) => t.chosen).join(","));
  ok("nobody used Heavenly Might", !tr.some((t: any) => t.skill === "天威" || t.reason === "使用「天威」后，本回合无法造成伤害"));
  ok("Thunder Tomb seal by Susanoo", tr.some((t: any) => t.t === "SEAL" && t.killer === s.id));
  ok("no thunder shield ever given", !tr.some((t: any) => t.t === "SHIELD_APPLY" && t.dst === s.id && t.skill === "神之领域"));
}

sec("[4] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, s, installed, foes } = await match([unit(389, 20000), unit(203, 20000)], [weak(203, 900000), weak(205, 900000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: hooks inert", E.KIT.damageHook!({ id: "389_03" }) === null && E.KIT.target!(s, { id: "389_01" }, foes) === null);
  const m = b.trace.length;
  await cast(b, s, "389_03", foes[0]);
  ok("BASE: compiled 6 hits, no kit bonus traces", !since(b, m).some((t: any) => t.t === "PASSIVE_PROC" && (t.skill === "神之领域" || t.skill === "天雷万象" && /伤害提升/.test(t.effect))));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26t: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
