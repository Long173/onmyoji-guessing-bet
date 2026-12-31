// tests/betting-mechanics-33b.ts — pool kit 歌留多 581 Karuta (betting-karuta581.ts), MAX (betting) mode:
//   wiring + IR patches, every damage part of 五光斩 dealt exactly once, 花忆 (sources, cap, healing, removal), 雨四光 (once
//   until the bearer's turn; free at half damage when hurt), 猪鹿蝶 (-40%, onibi and 花忆, team damage cut, removal, 封札), +50% indirect, 180 DEF ignored, passive
//   suppression, two copies, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-karuta581.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t33b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKaruta(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(581, 900000, extra), unit(205, 60000), unit(203, 60000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(200, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const slash = (b: any, k: any, v: any, type = "NORMAL") => { setOrbs(b, k, 3); return act(b, k, "581_03", v, type); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any, dst: any = null) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && (!dst || t.dst === dst.id));
const pct = (t: any, k: any) => Math.round(t.breakdown.base * t.breakdown.rate / k.prop("atk") * 1000) / 10;
const seq = (tr: any[], k: any, v: any = null) => hits(tr, k, v).map(t => pct(t, k)).join();
/** DEF counted in a traced non-crit hit with no other modifier. */
const countedDef = (t: any) => Math.round(300 * t.breakdown.raw * t.breakdown.modifiers.product / t.breakdown.final - 300);
const seal = () => markDef({ id: "t33b:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
const mem = (k: any, v: any) => M.memoriesOn(v, k);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["581_01", "581_02", "581_03"].every(id => bettingKitSkillOf(id)?.module === "betting-karuta581.ts"));
  ok("compiled KB AI kept", bettingAiRuleOf(581) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
}

sec("[1] 五光斩: 350% on the target, 195% on each other enemy, once each, +50% indirect");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const tr = await slash(b, k, foes[1]);
  ok("target: one hit of 525% (350 x 1.5)", seq(tr, k, foes[1]) === "525", seq(tr, k, foes[1]));
  ok("others: one hit of 292.5% (195 x 1.5) each", seq(tr, k, foes[0]) === "292.5" && seq(tr, k, foes[2]) === "292.5", seq(tr, k, foes[0]) + "/" + seq(tr, k, foes[2]));
  ok("3 damages in all, all indirect", hits(tr, k).length === 3 && hits(tr, k).every(t => t.type === "INDIRECT"));
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  ok("花忆: 2 + 1 on the target, 1 on the others (猪鹿蝶, once per action)", mem(k, foes[1]) === 3 && mem(k, foes[0]) === 1 && mem(k, foes[2]) === 1, foes.map(f => mem(k, f)).join());
  ok("no compiled 花忆 / 猪鹿蝶", foes.every(f => !f.hasStatus("5811_1") && !f.hasStatus("5812_1")));
  const fb = await act(b, k, "581_03", foes[0], "PSEUDO_TURN");
  ok("onibi-short: basic only, 1 stack, the mark stays where it is", seq(fb, k) === "187.5" && mem(k, foes[0]) === 2 && !foes[0].hasStatus(M.BOAR_ID) && foes[1].hasStatus(M.BOAR_ID), seq(fb, k));
}
{
  const { b, k, foes } = await match(RED(), [weak(203, 900000)]);
  ok("a single enemy takes the target part only", seq(await slash(b, k, foes[0]), k) === "525");
}

sec("[2] 青短 125% indirect + 1 花忆; healing -10% per stack; 花忆 is neither resisted nor dispelled");
{
  const { b, k, foes } = await match(RED(), FOES3({ efr: 1000000 }));
  M.placeBoar(b, k, foes[2]);   // the mark is busy elsewhere
  const tr = await act(b, k, "581_01", foes[0], "PSEUDO_TURN");
  ok("187.5% (125 x 1.5) indirect", seq(tr, k) === "187.5" && hits(tr, k)[0].type === "INDIRECT", seq(tr, k));
  ok("1 stack through any effect RES: healing -10%", mem(k, foes[0]) === 1 && near(foes[0].prop("healDown"), 0.1), String(foes[0].prop("healDown")));
  await act(b, k, "581_01", foes[0], "PSEUDO_TURN");
  ok("2 stacks: -20%", mem(k, foes[0]) === 2 && near(foes[0].prop("healDown"), 0.2));
  ok("cannot be dispelled", !foes[0].dispel(M.MEMORY_ID) && mem(k, foes[0]) === 2);
  await act(b, foes[0], "203_01", k);
  ok("below 6 the stacks stay after the bearer's turn (2 + 2 for the hit + 1 from 雨四光 on the bearer)", mem(k, foes[0]) === 5, String(mem(k, foes[0])));
}

sec("[3] 6 stacks: 雨四光 300% once until the bearer's turn, all removed after that turn");
{
  const { b, k, foes } = await match(RED(), FOES3());
  M.placeBoar(b, k, foes[2]);
  M.addMemories(b, k, foes[0], 5, "test");
  const tr = await act(b, k, "581_01", foes[0], "PSEUDO_TURN");
  ok("187.5% then 450% (300 x 1.5)", seq(tr, k) === "187.5,450" && hits(tr, k)[1].type === "INDIRECT", seq(tr, k));
  ok("雨四光 ignores 180 DEF (400 => 220), the 5-stack basic does not", countedDef(hits(tr, k)[0]) === 400 && countedDef(hits(tr, k)[1]) === 220, hits(tr, k).map(countedDef).join());
  ok("still 6 stacks", mem(k, foes[0]) === 6);
  const again = await act(b, k, "581_01", foes[0], "PSEUDO_TURN");
  ok("not again before the bearer's turn; the basic ignores 180 DEF at 6", seq(again, k) === "187.5" && countedDef(hits(again, k)[0]) === 220);
  await act(b, foes[0], "203_01", b.teams[0].members[1]);
  ok("all removed after the bearer's turn", mem(k, foes[0]) === 0 && near(foes[0].prop("healDown"), 0));
  M.addMemories(b, k, foes[0], 5, "test");
  ok("the next 6 strikes again", seq(await act(b, k, "581_01", foes[0], "PSEUDO_TURN"), k) === "187.5,450");
  const own = await act(b, foes[0], "203_01", k);
  ok("6 kept into the bearer's turn: hitting Karuta then calls 雨四光 again, and the free one goes to the bearer", seq(own, k, foes[0]) === "450" && seq(own, k, foes[2]) === "225" && mem(k, foes[0]) === 0, seq(own, k));
}
{
  const { b, k, foes } = await match(RED(), FOES3());
  M.addMemories(b, k, foes[0], 5, "test");
  k.addStatus(StatusBook.get("stun")!, foes[0].id, 1, 5, [], 1);
  await act(b, foes[0], "203_01", k, "PSEUDO_TURN");
  ok("controlled Karuta: stacks land, no 雨四光", mem(k, foes[0]) === 6 && hits(b.trace, k).length === 0);
}
{
  const { b, k, foes } = await match(RED(), FOES3({ def: 150 }));
  M.placeBoar(b, k, foes[2]);
  M.addMemories(b, k, foes[0], 5, "test");
  const h = hits(await act(b, k, "581_01", foes[0], "PSEUDO_TURN"), k)[1];
  ok("DEF 150 at 6 stacks: indirect damage crits (0 DEF left)", near(h.breakdown.final, k.prop("atk") * 4.5 * 1.5, 1), String(h.breakdown.final));
}

sec("[4] Karuta takes damage: 2 花忆 on the source, a free 雨四光 at half damage (max 3 before the own turn), healing 40%");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const calm = async (fn: () => Promise<unknown>) => { const m = b.trace.length; await fn(); await act(b, allies[1], "205_01", foes[2], "PSEUDO_TURN"); return (b.trace as any[]).slice(m); };
  allies[1].hp = 10000; allies[2].hp = 20000; k.hp = 500000;
  const one = await calm(() => b.damage(foes[0], k, 10, "NORMAL"));
  ok("1 damage, nobody marked: 2 stacks, 雨四光 on the source for 225% (300 x 1.5 x 0.5)", mem(k, foes[0]) === 2 && seq(one, k) === "225" && hits(one, k)[0].dst === foes[0].id, mem(k, foes[0]) + "/" + seq(one, k));
  ok("雨四光 heals Karuta and the lowest ally for 40% of ATK", near(allies[1].hp, 10000 + 0.4 * k.prop("atk"), 1) && k.hp > 500000 && near(allies[2].hp, 20000), allies.map(a => Math.round(a.hp)).join());
  ok("the indirect hit put 猪鹿蝶 on the source", foes[0].hasStatus(M.BOAR_ID));
  const two = await calm(() => b.damage(foes[1], k, 10, "NORMAL"));
  ok("another source: 2 stacks on it, 雨四光 on the bearer first", mem(k, foes[1]) >= 2 && hits(two, k).map(t => t.dst).join() === String(foes[0].id), hits(two, k).map(t => t.dst).join());
  const three = await calm(async () => { await b.damage(foes[1], k, 10, "NORMAL"); await b.damage(foes[1], k, 10, "NORMAL"); });
  ok("max 3 before Karuta's own turn", hits(three, k).filter(t => pct(t, k) === 225).length === 1, seq(three, k));
  await act(b, k, "581_01", foes[2]);
  const next = await calm(() => b.damage(foes[1], k, 10, "NORMAL"));
  ok("available again after the own turn", hits(next, k).some(t => pct(t, k) === 225), seq(next, k));
}
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  await b.damage(allies[1], k, 10, "NORMAL");
  await act(b, allies[1], "205_01", foes[2], "PSEUDO_TURN");
  ok("an ally's damage: no stacks", mem(k, allies[1]) === 0);
}
{
  const { b, k, foes } = await match(RED(), FOES3());
  k.addStatus(seal(), foes[1].id, 1, 99, [], 1);
  const mark = b.trace.length;
  await act(b, foes[0], "203_01", k, "PSEUDO_TURN");
  const tr = b.trace.slice(mark);
  ok("upgrades of the active skill: work while the passive is sealed (no +50%, no mark)", mem(k, foes[0]) === 2 && seq(tr, k) === "150" && !foes[0].hasStatus(M.BOAR_ID), mem(k, foes[0]) + "/" + seq(tr, k));
}

sec("[5] 猪鹿蝶: no duration, one bearer; -40%; team cut; onibi and 花忆 once per action, max 3; removal +50% bar; 封札");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  ok("no mark: no cut", allies.every(a => near(a.prop("dmgTakenD"), 0)));
  await slash(b, k, foes[0]);
  ok("bearer: damage -40%", foes[0].hasStatus(M.BOAR_ID) && near(foes[0].prop("dmgDealtB"), -0.4) && near(foes[1].prop("dmgDealtB"), 0));
  ok("damage taken: Karuta -60%, other allies -35%", near(k.prop("dmgTakenD"), -0.6) && near(allies[1].prop("dmgTakenD"), -0.35) && near(allies[2].prop("dmgTakenD"), -0.35), allies.map(a => a.prop("dmgTakenD")).join());
  for (let i = 0; i < 4; i++) await act(b, k, "581_01", foes[0]);
  ok("no duration", foes[0].hasStatus(M.BOAR_ID) && near(k.prop("dmgTakenD"), -0.6));
  b.timeline.get(k.id).pos = 1000;
  M.placeBoar(b, k, foes[1]);
  ok("moved: one bearer only, Karuta +50% bar", !foes[0].hasStatus(M.BOAR_ID) && near(foes[0].prop("dmgDealtB"), 0) && foes[1].hasStatus(M.BOAR_ID) && near(b.timeline.get(k.id).pos, 6000), String(b.timeline.get(k.id).pos));
  M.placeBoar(b, k, foes[1]);
  ok("placed again on the same bearer: nothing is removed", near(b.timeline.get(k.id).pos, 6000));
  b.timeline.get(k.id).pos = 1000;
  await b.damage(allies[1], foes[1], 1e9, "TRUE");
  await b.drainEvents();
  ok("bearer defeated: +50% bar, the cut ends", foes[1].dead && near(b.timeline.get(k.id).pos, 6000) && allies.every(a => near(a.prop("dmgTakenD"), 0)), b.timeline.get(k.id).pos + " " + k.prop("dmgTakenD"));
  await b.damage(allies[1], foes[2], 10, "INDIRECT");
  ok("no mark on the field: an ally's indirect damage places it", foes[2].hasStatus(M.BOAR_ID) && near(k.prop("dmgTakenD"), -0.6));
  await b.damage(allies[1], foes[0], 10, "INDIRECT");
  ok("it stays while the mark is on the field", foes[2].hasStatus(M.BOAR_ID) && !foes[0].hasStatus(M.BOAR_ID));
}
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const end = () => act(b, allies[1], "205_01", foes[2], "PSEUDO_TURN");
  M.placeBoar(b, k, foes[0]);
  setOrbs(b, foes[0], 5);
  await b.damage(allies[1], foes[0], 10, "NORMAL");
  ok("direct damage: nothing", b.teams[1].orbs.current === 5 && foes.every(f => mem(k, f) === 0));
  await b.damage(allies[1], foes[0], 10, "INDIRECT");
  await b.damage(allies[1], foes[0], 10, "INDIRECT");
  ok("indirect damage: -1 onibi, 1 花忆 on every enemy, once per action", b.teams[1].orbs.current === 4 && foes.every(f => mem(k, f) === 1), b.teams[1].orbs.current + "/" + foes.map(f => mem(k, f)).join());
  ok("2 hits: no 封札 yet", !foes[0].hasStatus(M.SEAL_ID));
  await end();
  await b.damage(allies[1], foes[0], 10, "INDIRECT");
  ok("third hit: 封札", foes[0].hasStatus(M.SEAL_ID));
  await end();
  await b.damage(allies[1], foes[0], 10, "INDIRECT"); await end();
  await b.damage(allies[1], foes[0], 10, "INDIRECT"); await end();
  ok("max 3 times before Karuta's turn", b.teams[1].orbs.current === 2 && foes.every(f => mem(k, f) === 3), b.teams[1].orbs.current + "/" + foes.map(f => mem(k, f)).join());
  await act(b, k, "581_01", foes[2]);
  await b.damage(allies[1], foes[0], 10, "INDIRECT");
  ok("again after Karuta's turn", b.teams[1].orbs.current === 1, String(b.teams[1].orbs.current));

  const gauge = b.teams[1].orbs.gauge;
  await act(b, foes[1], "205_01", allies[1]);
  ok("a unit without 封札 moves the onibi gauge", b.teams[1].orbs.gauge === gauge + 1 || b.teams[1].orbs.gauge === 0, gauge + " -> " + b.teams[1].orbs.gauge);
  const before = b.teams[1].orbs.gauge, reads: number[] = [];
  for (let i = 0; i < 2; i++) { await act(b, foes[0], "203_01", allies[1]); reads.push(b.teams[1].orbs.gauge); }
  ok("封札: 2 turns without a gauge step, then gone", reads.every(g => g === before) && !foes[0].hasStatus(M.SEAL_ID), before + " -> " + reads.join());
}
{
  // A tick after ACTION_END (venom, burn) is over when the next turn starts.
  const { b, k, foes, allies } = await match(RED(), FOES3());
  M.placeBoar(b, k, foes[0]);
  await b.damage(allies[1], foes[0], 10, "INDIRECT");
  await act(b, k, "581_01", foes[0]);
  ok("a hit outside an action does not use up the next action's trigger", mem(k, foes[1]) === 2, String(mem(k, foes[1])));
  // Off-field units: no heal wasted on an ally, no 花忆 on an enemy.
  allies[1].hp = 100; allies[2].hp = 30000;
  allies[1].notes.push("offField:test:1"); foes[1].notes.push("offField:test:1");
  const before = mem(k, foes[1]);
  await act(b, foes[2], "200_01", k, "PSEUDO_TURN");
  ok("雨四光 heals the lowest ally on the field", allies[2].hp > 30000 && allies[1].hp === 100, allies.map(a => Math.round(a.hp)).join());
  await b.damage(allies[2], foes[0], 10, "INDIRECT");
  ok("an off-field enemy gets no 花忆", mem(k, foes[1]) === before, before + " -> " + mem(k, foes[1]));
}
{
  const { b, k, foes, allies } = await match(RED(), FOES3({ efr: 1000000 }));
  M.placeBoar(b, k, foes[0]);
  for (let i = 0; i < 3; i++) await b.damage(allies[1], foes[0], 10, "INDIRECT");
  ok("封札 is a debuff: effect RES can resist it", !foes[0].hasStatus(M.SEAL_ID));
  await b.damage(foes[1], k, 1e12, "NORMAL");
  await b.drainEvents();
  ok("Karuta defeated: mark and cuts vanish", k.dead && !foes[0].hasStatus(M.BOAR_ID) && allies.slice(1).every(a => near(a.prop("dmgTakenD"), 0)));
}
{
  const { b, k, foes } = await match(RED(), FOES3());
  foes.forEach(f => M.addMemories(b, k, f, 3, "test"));
  M.addMemories(b, k, foes[1], 2, "test");
  const tr = await slash(b, k, foes[0]);
  ok("雨四光 chain: every enemy struck at most once by it", foes.every(f => hits(tr, k, f).length <= 2) && hits(tr, k, foes[0]).length === 2 && hits(tr, k, foes[1]).length === 2,
    foes.map(f => mem(k, f) + ":" + seq(tr, k, f)).join(" | "));
}
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  k.addStatus(seal(), foes[0].id, 1, 99, [], 1);
  M.addMemories(b, k, foes[0], 4, "test");
  const tr = await slash(b, k, foes[0]);
  ok("passive sealed: no mark, no cut, no +50%, no DEF ignored", !foes[0].hasStatus(M.BOAR_ID) && allies.every(a => near(a.prop("dmgTakenD"), 0)) && seq(tr, k, foes[0]) === "350,300"
    && hits(tr, k, foes[0]).every(t => countedDef(t) === 400) && mem(k, foes[1]) === 0, seq(tr, k, foes[0]));
}

sec("[6] Two copies: stacks per Karuta, one working 猪鹿蝶 per side");
{
  const { b, foes, allies } = await match([unit(581, 900000), unit(581, 900000), unit(203, 60000)], [unit(581, 900000, { atk: 1 }), weak(205, 900000), weak(200, 900000)]);
  await slash(b, allies[0], foes[1]);
  await slash(b, allies[1], foes[1]);
  ok("second copy: own stacks, no second mark", mem(allies[0], foes[1]) >= 3 && mem(allies[1], foes[1]) >= 2 && near(foes[1].prop("dmgDealtB"), -0.4), mem(allies[0], foes[1]) + "/" + mem(allies[1], foes[1]));
  ok("the enemy Karuta marks its own sources", mem(foes[0], allies[0]) >= 2 && mem(foes[0], allies[1]) >= 2, mem(foes[0], allies[0]) + "/" + mem(foes[0], allies[1]));
}

sec("[7] AI (compiled KB rows) and full battle");
{
  const turn = async (orbs: number) => {
    const { b, k, foes } = await match(RED(), [weak(203, 500000), weak(205, 900000), weak(200, 700000)]);
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { d: tr.find(t => t.t === "AI_DECISION" && t.actor === k.id), k, foes, tr };
  };
  const a = await turn(3);
  ok("3 onibi => 五光斩 on the enemy with the highest HP", a.d?.chosen === "五光斩" && a.foes[1].hasStatus(M.BOAR_ID), JSON.stringify(a.tr.find(t => t.t === "AI_TARGET") ?? {}).slice(0, 200));
  const c = await turn(0);
  ok("0 onibi => 青短", seq(c.tr, c.k) === "187.5", seq(c.tr, c.k));

  const { b, k } = await match([unit(581, 60000, { spd: 130 }), unit(205, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(200, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("五光斩 and 雨四光 both seen", tr.some(t => t.t === "ORB_PAY" && t.actor === k.id) && tr.some(t => t.t === "PASSIVE_PROC" && t.actor === k.id && t.skill === "雨四光"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:581:damaged:" + k.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "581_01").ir) === null && M.KIT.damageHook!(sk(k, "581_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
