// tests/betting-mechanics-30d.ts — pool kit 八岐大蛇 325 Orochi (betting-orochi325.ts), MAX (betting) mode:
//   wiring, Unclean Power (immunity, new turn, conversion), Serpent Demons (stats, aura, Venom), Demon detonation, Gaze,
//   Shadow of Divine Thought / Flames of Divine Wrath, soul inheritance, enemy conversion, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { pendingExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-orochi325.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}, soulIds: number[] = []) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds,
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}, soul: number[] = []) => [unit(325, 60000, extra), unit(202, 30000, {}, soul), unit(203, 20000, { atk: 2000 })];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, o: b.teams[0].members.find((e: any) => M.isOrochi325(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: number, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
const demons = (e: any) => e.statuses.find((s: any) => s.def.id === M.DEMON_ID)?.stacks ?? 0;
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const mit = (def: number) => 300 / (300 + def);

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares the skills and the AI", ["325_01", "325_02", "325_03"].every(id => bettingKitSkillOf(id)?.module === "betting-orochi325.ts") && bettingAiRuleOf(325) === "betting-orochi325.ts");
  const { b, o, installed } = await match(RED(), FOES());
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR ratios 115 / 183", sk(o, "325_01").ir.damage[0].ratioMax === 115 && sk(o, "325_03").ir.damage[0].ratioMax === 183);
}

sec("[1] Unclean Power: immunity, buffs, new turn, conversion after 2 following turns");
{
  const { b, o, foes, allies } = await match(RED({ efr: 50, cri: 10 }), FOES());
  const a = allies[1], spd0 = a.speed;
  await act(b, o, "325_02", a, "NORMAL");
  ok("mark on the ally only", has(a, M.UNCLEAN_ID) && !has(o, M.UNCLEAN_ID) && !has(a, M.DEMON_ID) && !foes.some((f: any) => has(f, M.UNCLEAN_ID)));
  ok("+30 SPD, +30% damage", near(a.speed - spd0, 30) && near(a.prop("dmgDealtB"), 0.3));
  ok("new turn queued", pendingExtraTurns(b) === 1);
  const hp0 = a.hp;
  await b.damage(foes[0], a, 50000, "NORMAL");
  ok("immune to damage", a.hp === hp0 && a.alive);
  await act(b, a, "202_01", foes[0], "NORMAL");
  ok("the ally's own turns do not count", has(a, M.UNCLEAN_ID));
  await act(b, o, "325_01", foes[0], "NORMAL");
  ok("still marked after his next turn", has(a, M.UNCLEAN_ID) && a.alive);
  const orbs = b.teams[0].orbs.current;
  await act(b, o, "325_01", foes[0], "NORMAL");
  const s = M.snakesOf(b, o)[0];
  ok("converted: ally out, 1 Serpent Demon", !a.alive && a.dead && !!s && M.snakesOf(b, o).length === 1, String(orbs));
  ok("no revive", (await b.revive(a, 100)) === false && !a.alive);
  ok("panel + 20% of Orochi's", ["atk", "hp", "def", "spd", "cri", "crid", "efh", "efr"].every(p => near(s.base[p], a.base[p] + 0.2 * o.base[p], 1e-6)), JSON.stringify(s.base));
  ok("full HP, on the bar, slot free, no victory count", s.hp === s.maxHp && b.timeline.has(s.id) && !s.caps.occupiesSummonSlot && !s.caps.countsForVictory && b.teams[0].summonSlots === 1 && b.teams[0].summons.length === 1);
  ok("L2 / L3 aura: +20% DEF, +20% RES, +10 SPD on both", [o, s].every(e => near(e.prop("def"), e.base.def * 1.2, 1e-6) && near(e.prop("efr"), e.base.efr + 0.2) && near(e.speed, e.base.spd + 10)));
  ok("not first blood", b.firstDeathId === null);
  // second Serpent Demon: the aura adds up, falls with a death
  const s2 = M.spawnSnake(b, o, allies[2]);
  ok("2 Serpent Demons: +40% / +40% / +20, unique ids", near(o.prop("def"), o.base.def * 1.4, 1e-6) && near(s.speed, s.base.spd + 20) && s2.id !== s.id && b.timeline.has(s2.id));
  await b.damage(foes[0], s2, 1e9, "NORMAL");
  ok("a Serpent Demon falls: back to 1", !s2.alive && near(o.speed, o.base.spd + 10));
}

sec("[2] Venom on its own turn, Demon and detonation, bar");
{
  const { b, o, foes, allies } = await match(RED(), FOES());
  const s = M.spawnSnake(b, o, allies[2]);
  b.timeline.get(o.id).pos = 0;
  let mk = b.trace.length;
  await b.runTurn(s, "NORMAL");
  let tr = since(b, mk);
  const h = hits(tr, s.id);
  ok("Venom 100% ATK on 1 enemy", h.length === 1 && near(h[0].final, s.prop("atk") * mit(400), 1), JSON.stringify(h[0]?.final));
  ok("+1 Demon", demons(foes.find((f: any) => f.id === h[0].dst)) === 1);
  ok("Orochi +10% bar after the turn", near(b.timeline.get(o.id).pos, GOAL * 0.1, 1e-6));
  const v = foes[0];
  for (const f of foes) for (const st of [...f.statuses]) if (st.def.id === M.DEMON_ID) f.expireStatus(st);
  await M.addDemon(b, o, v); await M.addDemon(b, o, v);
  o.hp = 1000; s.hp = 1000;
  mk = b.trace.length;
  await M.addDemon(b, o, v);
  tr = hits(since(b, mk), o.id, v.id);
  ok("3 stacks: 211% ATK indirect, marks gone", tr.length === 1 && tr[0].type === "INDIRECT" && near(tr[0].breakdown.base, o.prop("atk") * 2.11, 1e-6) && demons(v) === 0);
  ok("Orochi and the Serpent Demon absorb it", near(o.hp, 1000 + tr[0].applied, 1) && near(s.hp, 1000 + tr[0].applied, 1), JSON.stringify([o.hp, s.hp, tr[0].applied]));
}

sec("[3] Soul Shatter: 115%, Gaze 20% DEF");
{
  const { b, o, foes, allies } = await match(RED(), FOES());
  let mk = b.trace.length;
  await act(b, o, "325_01", foes[0]);
  ok("no Serpent Demon: 115%", near(hits(since(b, mk), o.id, foes[0].id)[0].final, 3000 * 1.15 * mit(400), 1) && demons(foes[0]) === 1);
  M.spawnSnake(b, o, allies[1]); M.spawnSnake(b, o, allies[2]);
  mk = b.trace.length;
  await act(b, o, "325_01", foes[1]);
  ok("with Serpent Demons: 20% DEF ignored (flat)", near(hits(since(b, mk), o.id, foes[1].id)[0].final, 3000 * 1.15 * mit(320), 1));
}

sec("[4] Shadow of Divine Thought / Flames of Divine Wrath");
{
  const { b, o, foes, allies } = await match(RED({ efh: 100000 }), FOES());
  for (let i = 0; i < 6; i++) M.spawnSnake(b, o, allies[i % 2 + 1]);
  const snakes = M.snakesOf(b, o);
  snakes[0].base.atk = 10;   // weakest: not enslaved
  setOrbs(b, o, 6);
  b.timeline.get(o.id).pos = 0;
  const orig = b.damage.bind(b);
  let sealed = 0;
  b.damage = (...x: any[]) => { if (x[0] === o) sealed = Math.max(sealed, foes.filter((f: any) => has(f, M.SENSES_ID)).length); return orig(...x); };
  const mk = b.trace.length;
  await act(b, o, "325_03", foes[0], "NORMAL");
  const tr = since(b, mk);
  ok("183% to every enemy", foes.every((f: any) => hits(tr, o.id, f.id).some((t: any) => near(t.final, 3000 * 1.83 * mit(400), 1))));
  ok("Loss of Senses during the cast, gone after the turn", sealed >= 1 && !foes.some((f: any) => has(f, M.SENSES_ID)), String(sealed));
  const users = tr.filter((t: any) => t.t === "SKILL_CAST" && t.skill === "毒液").map((t: any) => t.actor);
  ok("5 highest-ATK Serpent Demons, once each", users.length === 5 && new Set(users).size === 5 && !users.includes(snakes[0].id));
  ok("3 onibi with allies alive", tr.filter((t: any) => t.t === "ORB_PAY").reduce((n: number, t: any) => n + t.amount, 0) === 3);
  ok("5 Venoms: +50% bar after the turn", tr.some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === o.id && near(t.percent, 0.5)));

  const w = await match(RED({ efh: 100000 }), FOES());
  for (const a of w.allies.slice(1)) await M.convertAlly(w.b, w.o, a);
  setOrbs(w.b, w.o, 5);
  const mk2 = w.b.trace.length;
  await act(w.b, w.o, "325_03", w.foes[0]);
  const tr2 = since(w.b, mk2);
  ok("alone, 5 onibi: 2 extra rounds (3 x 2 Venoms), onibi 0", tr2.filter((t: any) => t.t === "SKILL_CAST" && t.skill === "毒液").length === 6 && tr2.some((t: any) => t.t === "ORB_PAY" && t.skill === "神愤之炎" && t.amount === 2));
  setOrbs(w.b, w.o, 0);
  const mk3 = w.b.trace.length;
  await act(w.b, w.o, "325_03", w.foes[0]);
  ok("onibi-short: basic only", !since(w.b, mk3).some((t: any) => t.t === "SKILL_CAST" && t.skill === "毒液"));
}

sec("[5] Enemy conversion, Orochi's death, soul inheritance");
{
  const { b, o, foes, allies } = await match([unit(325, 60000), unit(266, 30000), unit(203, 20000)], FOES());
  await act(b, o, "325_02", allies[1]);
  foes[0].hp = 1; foes[1].hp = 1;
  setOrbs(b, o, 8);
  await act(b, allies[1], "266_03", foes[1]);
  ok("an all-enemy skill kills 2: only the selected target is converted", foes[0].dead && foes[1].dead && foes[1].transformed && !foes[0].transformed && M.snakesOf(b, o).length === 1);
  await b.damage(allies[1], foes[2], 1e9, "NORMAL");
  ok("a kill outside a skill converts nothing", M.snakesOf(b, o).length === 1);
}
{
  const { b, o, foes, allies } = await match(RED(), FOES());
  await act(b, o, "325_02", allies[1]);
  foes[0].hp = 1;
  await act(b, allies[1], "202_03", foes[0]);
  const s = M.snakesOf(b, o)[0];
  ok("enemy killed by the bearer joins as a Serpent Demon", !!s && s.teamId === 0 && near(s.base.hp, foes[0].base.hp + 0.2 * o.base.hp, 1) && (await b.revive(foes[0], 1)) === false);
  await b.damage(allies[2], foes[1], 1e9, "NORMAL");
  ok("a kill by an unmarked ally converts nothing", M.snakesOf(b, o).length === 1);
  await b.damage(foes[2], o, 1e9, "NORMAL");
  ok("Orochi dies: the running mark ends, the bearer is converted", !o.alive && !allies[1].alive && M.snakesOf(b, o).length === 2 && allies[2].alive);
  for (const [id, name] of [[7, "招财猫"], [56, "无刀取"]] as const) {
    const r = await match(RED({}, [id, id, id, id]), FOES());
    await M.convertAlly(r.b, r.o, r.allies[1]);
    await M.convertAlly(r.b, r.o, r.allies[2]);
    const mk = r.b.trace.length;
    for (let i = 0; i < 6; i++) await act(r.b, r.o, "325_01", r.foes[0], "NORMAL");
    const tr = since(r.b, mk);
    const works = id === 7 ? tr.some((t: any) => (t.t === "ORB_GAIN" || t.t === "ORB_SOUL_MISS") && t.src === r.o.id && t.skill.startsWith(name)) : near(r.o.prop("dmgDealtB"), 0.45);
    ok("L4: inherits " + name + " of the first converted ally", M.inheritedSoulOf(r.o) === name && works);
  }
  const { loadSoulDefs } = await import(R + "soul/guessing-match.ts");
  const needle: any = [...(await loadSoulDefs()).values()].find((d: any) => d.name === "破势");
  const r = await match(RED({}, Array(4).fill(Number(needle.id))), FOES());
  const before = (r.b.bus as any).handlers.filter((h: any) => h.ownerId === r.o.id).length;
  await M.convertAlly(r.b, r.o, r.allies[1]);
  ok("L4: hand-written soul installed on Orochi", M.inheritedSoulOf(r.o) === "破势" && (r.b.bus as any).handlers.filter((h: any) => h.ownerId === r.o.id).length > before);
}

sec("[6] AI");
{
  const { b, o, foes, allies } = await match(RED(), FOES());
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? s?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, o, costOf)!.skill.ir.id;
  setOrbs(b, o, 3);
  ok("3 onibi: 325_03", pick() === "325_03");
  setOrbs(b, o, 2);
  ok("short: 325_02", pick() === "325_02");
  const seen = new Set<number>();
  for (let i = 0; i < 40; i++) seen.add(sk(o, "325_02").pickTarget(b, o, foes).id);
  ok("random ally, never himself", seen.size === 2 && !seen.has(o.id));
  foes[2].hp = foes[2].maxHp * 0.05;
  ok("basic: HP below 10% first (KB)", sk(o, "325_01").pickTarget(b, o, foes).id === foes[2].id);
  for (let i = 0; i < 6; i++) M.spawnSnake(b, o, allies[1]);
  ok("6 Serpent Demons: 325_02 blocked", pick() === "325_01");
  const w = await match(RED(), FOES());
  for (const a of w.allies.slice(1)) await M.convertAlly(w.b, w.o, a);
  setOrbs(w.b, w.o, 2);
  ok("alone and short: basic", M.KIT.ruleSkill!(w.b, w.o, costOf)!.skill.ir.id === "325_01");
}

sec("[7] Full battles");
{
  let conversions = 0, ended = 0, chosen = new Set<string>();
  for (const seed of [1, 2, 3, 4, 5]) {
    const { b, o } = await match([unit(325, 40000, { spd: 130 }), unit(202, 30000), unit(203, 30000), unit(205, 30000), unit(202, 30000)],
      [unit(203, 40000), unit(205, 40000), unit(202, 40000), unit(203, 40000), unit(205, 40000)], seed, false);
    await b.run();
    if (b.winner !== null) ended++;
    const tr = b.trace as any[];
    conversions += tr.filter(t => t.t === "DEATH" && t.reason === "CONVERTED").length;
    for (const t of tr) if (t.t === "AI_DECISION" && t.actor === o.id) chosen.add(t.chosen + "|" + String(t.rule).startsWith("八岐大蛇"));
    const ids = b.allEntities().map((e: any) => e.id);
    if (new Set(ids).size !== ids.length) ok("unique ids seed " + seed, false);
  }
  ok("battles finish", ended === 5, String(ended));
  ok("allies get converted", conversions > 0, String(conversions));
  ok("both skills chosen by the hand-written rule", chosen.has("神念之影|true") && chosen.has("不洁之力|true"), [...chosen].join(","));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, o, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:325:death"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(o, "325_03").ir) === null && M.KIT.ruleSkill!(b, o, () => 0) === null && M.KIT.gate!(b, o, sk(o, "325_02")) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
