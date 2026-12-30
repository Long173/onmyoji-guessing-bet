// tests/betting-mechanics-31z.ts — pool kit 月读 394 Tsukuyomi (betting-tsukuyomi394.ts), MAX (betting) mode:
//   wiring + IR patches, False Moon stats, transfer (chance, debuffs, skill kinds, isolation), damage cut, delayed fall, Planets,
//   pre-summon action bar, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31z.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-tsukuyomi394.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x: unknown = "") => { if (c) { pass++; console.log("  PASS " + n); } else { fail++; console.log("  FAIL " + n + "  " + JSON.stringify(x)); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(394, 60000, extra), unit(202, 60000), unit(203, 60000)];
// Plain foes; 215 Mouba brings a single-target skill with a control (215_02) and an all-enemy one (215_03).
const BLUE = (extra: any = {}) => [unit(203, 900000, { spd: 50, ...extra }), unit(215, 800000, { spd: 50, efh: 10000, ...extra }), unit(202, 700000, { spd: 50, ...extra })];
async function match(red = RED(), blue = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31z" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const t = b.teams[0].members.find((e: any) => M.isTsukuyomi(e));
  return { b, t, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const b2team = (b: any, id: number) => b.teamOf(id);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter(x => x.t === "DAMAGE" && x.src === src.id && x.dst === dst.id);
const isPlanetHit = (x: any) => x.breakdown?.skill === M.PLANET_TAG;
const procs = (tr: any[], t: any) => tr.filter(x => x.t === "PASSIVE_PROC" && x.actor === t.id && x.skill === "惑星").length;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const summon = async (m: any) => { setOrbs(m.b, m.t, 8); await act(m.b, m.t, "394_02", m.foes[0]); return M.moonOf(m.b, m.t); };
const clearPlanets = (m: any) => { for (const f of m.foes) for (const s of [...f.statuses]) if (s.def.id === M.PLANET_ID) f.expireStatus(s); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["394_01", "394_02", "394_03"].every(id => bettingKitSkillOf(id)?.module === "betting-tsukuyomi394.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(394) === "betting-tsukuyomi394.ts");
  const { b, t, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === t.id);
  const n = (b.bus as any).handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  ok("IR ratios 125 / 4 x 56, costs 2 / 3", sk(t, "394_01").ir.damage[0].ratioMax === 125 && sk(t, "394_03").ir.damage[0].ratioMax === 56
    && sk(t, "394_03").ir.hits === 4 && sk(t, "394_02").ir.orb.cost === 2 && sk(t, "394_03").ir.orb.cost === 3);
}

sec("[1] False Moon");
{
  const m = await match();
  setOrbs(m.b, m.t, 2);
  await act(m.b, m.t, "394_02", m.foes[0]);
  const moon = M.moonOf(m.b, m.t);
  ok("summoned, 2 onibi paid", !!moon && m.b.teams[0].orbs.current === 0, m.b.teams[0].orbs.current);
  ok("45% HP, 100% DEF, 100% SPD", near(moon.maxHp, m.t.maxHp * 0.45, 1) && near(moon.prop("def"), m.t.base.def, 1) && near(moon.speed, m.t.base.spd, 1),
    [moon.maxHp, m.t.maxHp, moon.prop("def"), moon.speed]);
  ok("2 Planets on every enemy, none on him", m.foes.every(f => M.planetsOn(f, m.t) === 2) && !m.t.statuses.some((s: any) => s.def.name === "惑星"));
  await m.b.runTurn(moon, "NORMAL");
  ok("Moon turn: +2 Planets", m.foes.every(f => M.planetsOn(f, m.t) === 4), m.foes.map(f => M.planetsOn(f, m.t)));
  await m.b.runTurn(moon, "NORMAL");
  ok("cap 5", m.foes.every(f => M.planetsOn(f, m.t) === 5));
  setOrbs(m.b, m.t, 8);
  ok("no second Moon (gate)", !!M.KIT.gate!(m.b, m.t, sk(m.t, "394_02")) && M.summonMoon(m.b, m.t) === null);
  moon.hp = moon.maxHp * 0.5;
  clearPlanets(m);
  await act(m.b, m.t, "394_01", m.foes[0]);
  ok("basic: Moon +10% max HP", near(moon.hp, moon.maxHp * 0.6, 1), moon.hp / moon.maxHp);
}

sec("[2] Transfer");
{
  ok("chance 100 / 90 / 80 / 70%", [[1, 1], [0.9, 1], [0.89, 0.9], [0.6, 0.9], [0.3, 0.8], [0.29, 0.7]].every(([hp, p]) => near(M.transferChance(hp, 1), p)));
  const m = await match();
  const moon = await summon(m), ally = m.allies[1], mouba = m.foes[1];
  let hp = ally.hp;
  let tr = await act(m.b, m.foes[0], "203_01", ally);
  ok("enemy basic at 100%: the Moon is hit, not the ally", ally.hp === hp && hitsOn(tr, m.foes[0], moon).length > 0);
  const cut = hitsOn(tr, m.foes[0], moon)[0].final;
  moon.hp = moon.maxHp;
  tr = await act(m.b, m.foes[0], "203_01", moon);
  ok("transferred damage is half of a direct hit", near(hitsOn(tr, m.foes[0], moon)[0].final / cut, 2, 0.01), [cut, hitsOn(tr, m.foes[0], moon)[0].final]);
  moon.hp = moon.maxHp;
  setOrbs(m.b, mouba, 8);
  setPos(m.b, ally, GOAL * 0.5);
  hp = ally.hp;
  tr = await act(m.b, mouba, "215_02", ally);
  ok("single-target skill: damage, control and push leave the ally", ally.hp === hp && !ally.statuses.some((s: any) => s.def.id === "silence") && near(pos(m.b, ally), GOAL * 0.5));
  ok("the Moon is immune to the control", !moon.statuses.some((s: any) => s.def.id === "silence"));
  moon.hp = moon.maxHp;
  setOrbs(m.b, mouba, 8);
  hp = ally.hp;
  tr = await act(m.b, mouba, "215_03", ally);
  const onAlly = hitsOn(tr, mouba, ally)[0]?.final, onMoon = hitsOn(tr, mouba, moon)[0]?.final;
  ok("all-enemy skill not transferred; -50% on the Moon", ally.hp < hp && !tr.some(x => x.t === "RETARGET") && near(onAlly / onMoon, 2, 0.01), [onAlly, onMoon]);
  // Onibi-short skill: one roll only.
  moon.hp = moon.maxHp;
  setOrbs(m.b, mouba, 0);
  tr = await act(m.b, mouba, "215_02", ally);
  ok("onibi-short: one transfer, basic on the Moon", tr.filter(x => x.t === "RETARGET").length === 1 && hitsOn(tr, mouba, moon).length > 0);
  // Failure: 70% at low HP; both outcomes happen and a failed roll is not repeated.
  let moved = 0;
  for (let i = 0; i < 200; i++) {
    moon.hp = moon.maxHp * 0.29; ally.hp = ally.maxHp;
    tr = await act(m.b, m.foes[0], "203_01", ally);
    if (tr.some(x => x.t === "RETARGET")) moved++;
  }
  ok("29% HP: about 70% transferred", moved > 118 && moved < 162, moved);
  moon.hp = moon.maxHp;
  const iso = markDef({ id: "t31z:iso", name: "孤立", category: StatusCategory.DEBUFF_STATE, desc: "test" } as any, StatusBook);
  ally.addStatus(iso, m.foes[0].id, 1, 9, [], 1);
  tr = await act(m.b, m.foes[0], "203_01", ally);
  ok("isolated ally: not transferred", !tr.some(x => x.t === "RETARGET") && hitsOn(tr, m.foes[0], ally).length > 0);
  tr = await act(m.b, m.allies[2], "203_01", m.foes[0]);
  ok("his side's attacks are not transferred", !tr.some(x => x.t === "RETARGET"));
  let endTarget: any = null;
  m.b.bus.register({ id: "t31z:end", ownerId: 0, code: "SKILL_END", range: "ALL", priority: 0, passive: false, fn: async (c: any) => { endTarget = c.target; } });
  await act(m.b, m.foes[0], "203_01", m.t);
  ok("SKILL_END names the Moon", endTarget === moon, endTarget?.id);
}

sec("[2b] Random-target hits: one roll per hit");
{
  // Inuyasha (7 random hits), and Zenitsu's basic attack (its text also names an ally).
  const m = await match(RED(), [unit(313, 900000, { spd: 50, atk: 100 }), unit(386, 900000, { spd: 50, atk: 100 }), unit(202, 900000, { spd: 50 })]);
  const moon = await summon(m), ally = m.allies[1], [inu, zen] = m.foes;
  const onOthers = (tr: any[], src: any) => tr.filter(x => x.t === "DAMAGE" && x.src === src.id && x.dst !== moon.id && b2team(m.b, x.dst) === 0 && !isPlanetHit(x)).length;
  const cast = async (hp: number) => { moon.hp = moon.maxHp * hp; setOrbs(m.b, inu, 8); return act(m.b, inu, "313_03", ally); };
  let tr = await cast(1);
  const n = hitsOn(tr, inu, moon).length;
  ok("100%: every random hit lands on the Moon", n >= 5 && onOthers(tr, inu) === 0, [n, onOthers(tr, inu)]);
  let moved = 0, kept = 0, both = 0;
  for (let i = 0; i < 60; i++) {
    m.allies.forEach((a: any) => { if (a !== moon) a.hp = a.maxHp; });
    tr = await cast(0.29);
    const a = tr.filter(x => x.t === "RETARGET").length, b = onOthers(tr, inu);
    moved += a; kept += b; if (a && b) both++;
  }
  ok("29% HP: about 70% of the hits move, not the whole cast", moved / (moved + kept) > 0.6 && moved / (moved + kept) < 0.8 && both > 30, [moved, kept, both]);
  moon.hp = moon.maxHp;
  tr = await act(m.b, zen, "386_01", ally);
  ok("Zenitsu's basic attack is transferred", tr.some(x => x.t === "RETARGET"));
}

sec("[3] Delayed fall");
{
  const m = await match(RED(), BLUE({ atk: 9000000 }));
  const moon = await summon(m), mouba = m.foes[1];
  let aliveAtEnd: boolean | null = null;
  m.b.bus.register({ id: "t31z:end", ownerId: 0, code: "SKILL_END", range: "ALL", priority: 0, passive: false, fn: async () => { aliveAtEnd = moon.alive; } });
  await act(m.b, mouba, "215_01", m.t);
  ok("alive until the action is over, then defeated", aliveAtEnd === true && !moon.alive && M.moonOf(m.b, m.t) === null, [aliveAtEnd, moon.alive]);
  ok("Tsukuyomi untouched", m.t.hp === m.t.maxHp);
  ok("one DEATH row", m.b.trace.filter((x: any) => x.t === "DEATH" && x.id === moon.id).length === 1);
  setOrbs(m.b, m.t, 8);
  const cost = (s: any) => Number(s?.ir?.orb?.cost ?? 0);
  ok("AI: summons again", M.KIT.ruleSkill!(m.b, m.t, cost)!.skill.ir.id === "394_02");
  ok("the Moon can be summoned again", !!(await summon(m)));
}

sec("[4] Planets");
{
  const m = await match();
  const moon = await summon(m);
  moon.hp = moon.maxHp * 0.5;
  let tr = await act(m.b, m.allies[1], "202_01", m.foes[0]);
  ok("ally attack: 1 Planet detonates on the attacked bearer only", M.planetsOn(m.foes[0], m.t) === 1 && M.planetsOn(m.foes[2], m.t) === 2 && procs(tr, m.t) === 1, procs(tr, m.t));
  ok("Moon +5% max HP", near(moon.hp, moon.maxHp * 0.55, 1), moon.hp / moon.maxHp);
  const planet = hitsOn(tr, m.t, m.foes[0]).filter(isPlanetHit);
  setOrbs(m.b, m.t, 8);
  clearPlanets(m);
  tr = await act(m.b, m.t, "394_01", m.foes[0]);
  const basic = hitsOn(tr, m.t, m.foes[0]);
  ok("no Planet: his basic detonates nothing", basic.length === 1 && procs(tr, m.t) === 0);
  ok("Planet 55% ATK (basic 125%)", planet.length === 1 && near(basic[0].final / planet[0].final, 125 / 55, 0.01), [basic[0]?.final, planet[0]?.final]);
  tr = await act(m.b, m.t, "394_03", m.foes[2]);
  ok("月烬天极: 4 hits on everyone, 2 Planets on the target only, none detonated", m.foes.every(f => hitsOn(tr, m.t, f).length === 4)
    && M.planetsOn(m.foes[2], m.t) === 2 && M.planetsOn(m.foes[0], m.t) === 0 && procs(tr, m.t) === 0);
  setOrbs(m.b, m.t, 8);
  tr = await act(m.b, m.t, "394_03", m.foes[2]);
  ok("bearer hit by 月烬天极: +2, then 3 detonate", M.planetsOn(m.foes[2], m.t) === 1 && procs(tr, m.t) === 3, [M.planetsOn(m.foes[2], m.t), procs(tr, m.t)]);
  setOrbs(m.b, m.t, 0);
  const before = M.planetsOn(m.foes[0], m.t);
  await act(m.b, m.t, "394_03", m.foes[0]);
  ok("onibi-short: no Planet given", M.planetsOn(m.foes[0], m.t) === before);
  // Enemy souls are silent during the detonation, his own are not.
  let soulCalls = 0;
  M.addPlanets(m.b, m.t, m.foes[0], "test");
  m.b.bus.register({ id: "t31z:soul", ownerId: m.foes[0].id, code: "AFTER_DAMAGE", range: "ALL", priority: 0, passive: false, source: "SOUL",
    fn: async (c: any) => { if (c.input.target === m.foes[0]) soulCalls++; } });
  await act(m.b, m.t, "394_01", m.foes[0]);
  ok("enemy souls see the basic, not the Planets", soulCalls === 1, soulCalls);
}

sec("[5] Action bar until the first summon");
{
  const m = await match();
  const turn = async (e: any) => { setPos(m.b, m.t, GOAL * 0.2); await m.b.runTurn(e, "NORMAL"); return pos(m.b, m.t) / GOAL; };
  m.foes.forEach(f => setOrbs(m.b, f, 0));
  const enemy = await turn(m.foes[0]);
  ok("enemy turn end => +10%", near(enemy, 0.3, 1e-6), enemy);
  const ally = await turn(m.allies[1]);
  ok("ally turn => nothing", near(ally, 0.2, 1e-6), ally);
  await summon(m);
  const after = await turn(m.foes[0]);
  ok("after the first summon => nothing", near(after, 0.2, 1e-6), after);
}

sec("[6] AI (KB rows)");
{
  const m = await match();
  const cost = (s: any) => Number(s?.ir?.orb?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(m.b, m.t, cost)!.skill.ir.id;
  setOrbs(m.b, m.t, 1); ok("1 onibi => basic", pick() === "394_01");
  setOrbs(m.b, m.t, 8); ok("no Moon => 虚诞月落", pick() === "394_02");
  await summon(m);
  setOrbs(m.b, m.t, 3); ok("Moon => 月烬天极", pick() === "394_03");
  setOrbs(m.b, m.t, 2); ok("Moon, 2 onibi => basic", pick() === "394_01");
  m.foes[0].hp = 1000;
  const chosen = sk(m.t, "394_03").pickTarget(m.b, m.t, m.b.enemiesOf(1 - m.foes[0].teamId));
  ok("月烬天极 target: highest current HP", chosen === m.foes[1], chosen?.id);
}

sec("[7] Full battle");
{
  const { b, t } = await match(RED({ spd: 130 }), [unit(203, 50000), unit(215, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner === 0 || b.winner === 1, b.winner);
  const chosen = new Set(tr.filter(x => x.t === "AI_DECISION" && x.actor === t.id).map(x => x.chosen));
  ok("AI casts 虚诞月落 and 月烬天极", chosen.has("虚诞月落") && chosen.has("月烬天极"), [...chosen]);
  ok("transfers and detonations happen", tr.some(x => x.t === "RETARGET") && procs(tr, t) > 0);
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, t, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:394:wrap"));
  ok("BASE: hooks inert", M.KIT.ruleSkill!(b, t, () => 0) === null && M.KIT.gate!(b, t, sk(t, "394_02")) === null
    && await M.KIT.afterCast!(b, t, sk(t, "394_02").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31z: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
