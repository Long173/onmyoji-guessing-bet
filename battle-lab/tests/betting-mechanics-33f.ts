// tests/betting-mechanics-33f.ts — pool kit 二口女 263 Futakuchi (betting-futakuchi263.ts), MAX (betting) mode:
//   wiring + IR patches, Upper Hand 4 stacks, 66% per ally action (cap 6), 歉意 = 2 + stacks hits on random enemies (never twice
//   through the generic per-hit loop), suppression, dispel, two copies, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingDamageHook } = await import(R + "compile/betting-mechanics.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { setRandomHitRule } = await import(R + "compile/betting-random-hit.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-futakuchi263.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, extra: any = {}) => unit(id, 900000, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const units = b.allEntities().filter((e: any) => M.isFutakuchi(e));
  return { b, k: units[0], units, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(263, 60000, extra), weak(200), weak(203)];
const FOES3 = () => [weak(203), weak(205), weak(215)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const basic = (b: any, e: any, target: any, type = "NORMAL") => act(b, e, e.skills[0].ir.id, target, type);
const hits = (tr: any[], src: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["263_01", "263_02", "263_03"].every(id => bettingKitSkillOf(id)?.module === "betting-futakuchi263.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(263) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("263_03: 3 onibi, no compiled stack slot", sk(k, "263_03").ir.orb.cost === 3 && sk(k, "263_03").ir.statusRefConditionOnly.length === 2);
  ok("the kit's loop replaces the generic per-hit one", bettingDamageHook(sk(k, "263_03").ir, "ENEMY_RANDOM")?.kind === "FUTAKUCHI263_APOLOGY");
}

sec("[1] Yoki Bombs: 4 at battle start, 66% per ally action, cap 6");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  ok("Upper Hand: 4", M.bombsOn(k) === 4, String(M.bombsOn(k)));
  for (let i = 0; i < 30; i++) await basic(b, allies[1], foes[0]);
  ok("cap 6", M.bombsOn(k) === 6);
  const gains = async (n: number, actor: any, type = "NORMAL") => {
    let c = 0;
    for (let i = 0; i < n; i++) { M.setBombs(b, k, 0, "test"); await basic(b, actor, actor.teamId === k.teamId ? foes[0] : k, type); c += M.bombsOn(k); }
    return c;
  };
  const ally = await gains(200, allies[1]), own = await gains(200, k);
  ok("about 66% over 200 ally actions", ally > 112 && ally < 152, String(ally));
  ok("own actions count too", own > 112 && own < 152, String(own));
  ok("enemy actions never", await gains(30, foes[1]) === 0);
  ok("counters / assists never", await gains(30, allies[1], "PSEUDO_TURN") === 0);
  allies[1].addStatus({ ...StatusBook.get("stun")!, durationPolicy: "GLOBAL" }, foes[0].id, 1, 99999, [], 1);
  ok("an ally that cannot act gives none", await gains(30, allies[1]) === 0);
}

sec("[2] Apology: 2 + stacks hits of 63%, each on a random enemy, stacks used");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const cast = async (n: number) => { M.setBombs(b, k, n, "test"); setOrbs(b, k, 3); return act(b, k, "263_03", foes[0]); };
  for (const n of [0, 1, 4, 6]) {
    const h = hits(await cast(n), k);
    ok(`${n} stacks: ${2 + n} hits of 63%`, h.length === 2 + n && h.every(t => pct(t, k) === 63), h.length + " x " + h.map(t => pct(t, k)).join());
    ok(`${n} stacks: all used`, M.bombsOn(k) === 0 && !k.hasStatus("2632_1"));
  }
  const seen = new Map<number, number>();
  for (let i = 0; i < 40; i++) for (const t of hits(await cast(6), k)) seen.set(t.dst, (seen.get(t.dst) ?? 0) + 1);
  ok("spread over the 3 enemies", [...seen.values()].length === 3 && [...seen.values()].every(v => v > 75 && v < 140), [...seen.values()].join());
  foes[0].hp = 1; foes[1].alive = false; foes[1].dead = true; foes[1].hp = 0;
  const h = hits(await cast(6), k);
  ok("goes on to the living when one falls", h.length === 8 && h.some(t => t.dst === foes[2].id), String(h.length));
  setRandomHitRule(b, () => foes[2]);
  ok("random hits go through randomHitTarget", hits(await cast(3), k).every(t => t.dst === foes[2].id));
  M.setBombs(b, k, 5, "test");
  setOrbs(b, k, 0);
  const fb = hits(await act(b, k, "263_03", foes[2]), k);
  ok("onibi-short: one basic of 120%, stacks kept", fb.length === 1 && pct(fb[0], k) === 120 && M.bombsOn(k) === 5);
}

sec("[3] Passive suppression, dispel, two copies");
{
  const seal = markDef({ id: "t33f:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const { b, k, foes, allies } = await match(RED(), FOES3());
  k.addStatus(seal, foes[0].id, 1, 99, [], 1);
  M.setBombs(b, k, 2, "test");
  for (let i = 0; i < 20; i++) await basic(b, allies[1], foes[0]);
  ok("sealed: no gain", M.bombsOn(k) === 2);
  setOrbs(b, k, 3);
  ok("sealed: the stacks held are still used", hits(await act(b, k, "263_03", foes[0]), k).length === 4);
  M.setBombs(b, k, 3, "test");
  ok("a buff state: can be dispelled", k.dispel(M.BOMB_ID) && M.bombsOn(k) === 0);
  const two = await match([...RED().slice(0, 2), unit(263, 60000)], [weak(203), weak(205), unit(263, 60000)]);
  M.setBombs(two.b, two.units[0], 1, "test");
  ok("separate stacks", two.units.map((e: any) => M.bombsOn(e)).join() === "1,4,4", two.units.map((e: any) => M.bombsOn(e)).join());
}

sec("[4] AI (compiled KB rows) and full battle");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const turn = async (orbs: number) => {
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { tr, name: tr.find(t => t.t === "AI_DECISION" && t.actor === k.id)?.chosen };
  };
  ok("3 onibi: Apology", (await turn(3)).name === "歉意");
  foes[1].hp = foes[1].maxHp * 0.15;
  const low = await turn(0);
  ok("short: basic on the enemy below 20% HP", low.name === "意外袭击" && hits(low.tr, k).every(t => t.dst === foes[1].id));
  const f = await match([unit(263, 60000, { spd: 130 }), unit(200, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(215, 50000)], 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== undefined && f.b.winner !== null, String(f.b.winner));
  ok("first Apology: 6 hits (4 + 2) or more", tr.some(t => t.t === "PASSIVE_PROC" && t.actor === f.k.id && t.hits >= 6));
  ok("no compiled stack applied", !tr.some(x => x.t === "STATUS_APPLY" && x.status === "2632_1"));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:263")) && M.bombsOn(k) === 0);
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "263_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
