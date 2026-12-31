// tests/betting-mechanics-32w.ts — pool kit 瑶音紧那罗 579 Panharmonic Kinnara (betting-panharmonic-kinnara579.ts), MAX (betting) mode:
//   wiring, awakening of the biwa (battle start, after Kinnara's turns) and its buffs, 3 x 62% in the turn of the ally with
//   the highest initial ATK, target choice, +12% / +24% on 世间之曲, unique per side, passive suppression, compiled KB AI,
//   full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32w.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-panharmonic-kinnara579.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32w" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isPanKinnara(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
/** Ally 205 has the highest initial ATK. */
const RED = (extra: any = {}) => [unit(579, 60000, extra), unit(205, 60000, { atk: 5000 }), unit(203, 60000)];
const FOES3 = () => [weak(203, 900000), weak(205, 800000), weak(200, 700000)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base * t.breakdown.rate / k.prop("atk") * 1000) / 10;
const seal = () => markDef({ id: "t32w:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
const stun = (b: any, v: any) => v.addStatus(StatusBook.get("stun")!, b.teams[1].members[0].id, 1, 3, [], 1);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["579_01", "579_02", "579_03"].every(id => bettingKitSkillOf(id)?.module === "betting-panharmonic-kinnara579.ts"));
  ok("compiled KB AI kept", bettingAiRuleOf(579) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
}

sec("[1] Awakening: battle start and after Kinnara's own turns; buffs last 2 turns");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const buffs = (cr: number, er: number, def: number) => near(k.prop("critRes"), cr) && near(k.prop("efr"), er) && allies.every(a => near(a.prop("def"), 400 + def));
  ok("battle start: awake, +100% Crit RES / Effect RES, team DEF +160", M.isAwake(k) && buffs(1, 1, 160), [k.prop("critRes"), k.prop("efr"), k.prop("def")].join());
  await act(b, allies[2], "203_01", foes[0]);
  ok("another ally's turn: no biwa, still awake", M.isAwake(k));
  await act(b, allies[2], "203_01", foes[0]);
  ok("DEF of an ally ends after 2 of that ally's turns", near(allies[2].prop("def"), 400) && near(allies[1].prop("def"), 560));
  await act(b, k, "579_01", foes[0]);
  ok("Kinnara's turn end refreshes, never adds up", buffs(1, 1, 160), String(k.prop("def")));
  M.setAwake(k, false);
  await act(b, k, "579_01", foes[0], "PSEUDO_TURN");
  ok("a pseudo turn does not wake the biwa", !M.isAwake(k));
  k.addStatus(seal(), foes[0].id, 1, 99, [], 1);
  await act(b, k, "579_01", foes[0]);
  ok("1 more turn: buffs still on (2 turns after the refresh)", near(k.prop("critRes"), 1));
  await act(b, k, "579_01", foes[0]);
  ok("sealed: not woken, buffs gone after 2 turns", !M.isAwake(k) && near(k.prop("critRes"), 0) && near(k.prop("efr"), 0));
}
{
  const { b, k, foes } = await match(RED(), [weak(203, 900000, { cri: 100 }), weak(205, 900000), weak(200, 900000)]);
  await b.damage(foes[0], k, 100, "NORMAL");
  ok("100% crit attacker cannot crit on Kinnara", hits(b.trace, foes[0])[0]?.crit === false);
}

sec("[2] Biwa: 3 x 62% of Kinnara's ATK in the turn of the ally with the highest initial ATK");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const none = await act(b, allies[2], "203_01", foes[0]);
  ok("not in the turn of another ally", hits(none, k).length === 0);
  const tr = await act(b, allies[1], "205_01", foes[1]);
  const h = hits(tr, k);
  ok("3 x 62% on the ally's target", h.length === 3 && h.every(t => pct(t, k) === 62 && t.dst === foes[1].id && t.type === "NORMAL"), h.map(t => pct(t, k) + "@" + t.dst).join());
  ok("after the ally's own attack", tr.findIndex(t => t.t === "DAMAGE" && t.src === allies[1].id) < tr.findIndex(t => t.t === "DAMAGE" && t.src === k.id));
  ok("asleep afterwards: next turn of the ally has none", !M.isAwake(k) && hits(await act(b, allies[1], "205_01", foes[1]), k).length === 0);
  await act(b, k, "579_01", foes[0]);
  ok("a pseudo turn of the ally does not call it", hits(await act(b, allies[1], "205_01", foes[1], "PSEUDO_TURN"), k).length === 0 && M.isAwake(k));
  ok("an extra turn of the ally does", hits(await act(b, allies[1], "205_01", foes[1], "NEW_TURN"), k).length === 3);
}
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  foes[2].hp = foes[2].maxHp * 0.5;
  stun(b, allies[1]);
  const mark = b.trace.length;
  await b.runTurn(allies[1], "NORMAL");
  const h = hits(b.trace.slice(mark), k);
  ok("controlled ally: no target chosen => lowest HP ratio", h.length === 3 && h.every(t => t.dst === foes[2].id), h.map(t => t.dst).join());
  M.setAwake(k, true);
  foes[0].hp = 1;
  foes[1].hp = foes[1].maxHp * 0.2;
  allies[1].statuses.splice(0);
  const tr = hits(await act(b, allies[1], "205_01", foes[0]), k);
  ok("chosen target already defeated => lowest HP ratio", foes[0].dead && tr.length === 3 && tr.every(t => t.dst === foes[1].id), tr.map(t => t.dst).join());
}
{
  const { b, k, foes } = await match([unit(579, 60000, { atk: 9000 }), unit(205, 60000), unit(203, 60000)], FOES3());
  const tr = await act(b, k, "579_01", foes[1]);
  const h = hits(tr, k).map(t => pct(t, k)).join();
  ok("Kinnara has the highest initial ATK: 125 + 3 x 62 in Kinnara's own turn", h === "125,62,62,62", h);
  ok("and the biwa wakes again at the end of it", M.isAwake(k));
}
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  allies[2].addModifier({ prop: "atk", value: 9000, mode: "FIXED", source: "test" });
  ok("a battle ATK buff does not change the initial ATK", hits(await act(b, allies[2], "203_01", foes[0]), k).length === 0);
  allies[1].alive = false; allies[1].dead = true; allies[1].hp = 0;
  k.base.atk = 2000;
  ok("highest one defeated: the next ally counts", hits(await act(b, allies[2], "203_01", foes[0]), k).length === 3);
  await act(b, k, "579_01", foes[0]);
  k.addStatus(seal(), foes[0].id, 1, 99, [], 1);
  ok("passive sealed: no biwa", M.isAwake(k) && hits(await act(b, allies[2], "203_01", foes[0]), k).length === 0);
}

sec("[3] 世间之曲: 6 x 100%, +12% per biwa performance (max +24%)");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const song = async () => { setOrbs(b, k, 3); return hits(await act(b, k, "579_03", foes[0], "PSEUDO_TURN"), k); };
  const plain = await song();
  ok("6 x 100% on one target", plain.length === 6 && plain.every(t => pct(t, k) === 100 && t.dst === foes[0].id), plain.map(t => pct(t, k)).join());
  M.setSongBonus(k, 1);
  ok("1 performance: 112%", (await song()).every(t => pct(t, k) === 112));
  M.setSongBonus(k, 0);
  await act(b, allies[1], "205_01", foes[0]);
  const half = await song();
  ok("one performance (3 biwa attacks): 112%", M.songBonus(k) === 1 && half.every(t => pct(t, k) === 112), half.map(t => pct(t, k)).join());
  await act(b, k, "579_01", foes[0]);
  await act(b, allies[1], "205_01", foes[0]);
  const full = await song();
  ok("after 2 performances: 124% (cap)", M.songBonus(k) === 2 && full.length === 6 && full.every(t => pct(t, k) === 124), full.map(t => pct(t, k)).join());
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  const fb = hits(await act(b, k, "579_03", foes[0], "PSEUDO_TURN"), k);
  ok("onibi-short: basic 125%, no bonus", fb.length === 1 && pct(fb[0], k) === 125);
  foes[1].hp = 5000;
  setOrbs(b, k, 3);
  const killed = hits(await act(b, k, "579_03", foes[1], "PSEUDO_TURN"), k);
  ok("stops when the target is defeated", foes[1].dead && killed.length < 6 && killed.every(t => t.dst === foes[1].id), String(killed.length));
}

sec("[4] Unique effect: one Kinnara per side works, each side its own");
{
  const { b, foes, allies } = await match([unit(579, 60000), unit(205, 60000, { atk: 5000 }), unit(579, 60000)], [unit(579, 900000), weak(205, 900000), weak(200, 900000)]);
  const [first, second] = [allies[0], allies[2]];
  ok("first copy awake, second not, enemy copy awake", M.isAwake(first) && !M.isAwake(second) && M.isAwake(foes[0]));
  ok("team DEF +160 once", near(allies[1].prop("def"), 560), String(allies[1].prop("def")));
  const tr = await act(b, allies[1], "205_01", foes[1]);
  ok("3 attacks in all, enemy biwa silent", hits(tr, first).length === 3 && hits(tr, second).length === 0 && hits(tr, foes[0]).length === 0 && M.isAwake(foes[0]));
  first.alive = false; first.dead = true; first.hp = 0;
  await act(b, second, "579_01", foes[1]);
  ok("first copy defeated: the second takes over", M.isAwake(second));
}

sec("[5] AI (compiled KB rows) and full battle");
{
  const turn = async (orbs: number, prep: (foes: any[]) => void) => {
    const { b, k, foes } = await match(RED(), [weak(203, 500000), weak(205, 900000), weak(200, 700000)]);
    prep(foes);
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { d: tr.find(t => t.t === "AI_DECISION" && t.actor === k.id), dst: hits(tr, k)[0]?.dst, foes, tr };
  };
  const a = await turn(3, () => {});
  ok("3 onibi => 世间之曲", a.d?.chosen === "世间之曲", JSON.stringify(a.d ?? {}).slice(0, 200));
  ok("on the enemy with the highest HP", a.dst === a.foes[1].id, JSON.stringify(a.tr.find(t => t.t === "AI_TARGET") ?? {}).slice(0, 200));
  const c = await turn(0, foes => { foes[2].hp = foes[2].maxHp * 0.15; });
  ok("0 onibi => basic on the enemy below 20% HP", c.dst === c.foes[2].id, JSON.stringify(c.tr.find(t => t.t === "AI_TARGET") ?? {}).slice(0, 200));

  const { b, k } = await match([unit(579, 60000, { spd: 130 }), unit(205, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(200, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("世间之曲 and biwa both seen", tr.some(t => t.t === "ORB_PAY" && t.actor === k.id) && tr.some(t => t.t === "PASSIVE_PROC" && t.actor === k.id && /协助攻击/.test(t.effect)));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:579:biwa:" + k.id) && !M.isAwake(k));
  ok("BASE: hook inert", M.KIT.damageHook!(sk(k, "579_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32w: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
