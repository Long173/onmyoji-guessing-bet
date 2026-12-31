// tests/betting-mechanics-32m.ts — pool kit 弈 303 Kisei (betting-kisei303.ts), MAX (betting) mode:
//   wiring + IR patches, alternating stones, 5% numbers, cap 4 and overwrite, 600% at 4 of one colour, turn-end removal,
//   skill 3 (1 + 8 random), effect RES, passive suppression, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32m.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { setRandomHitRule } = await import(R + "compile/betting-random-hit.ts");
const M = await import(R + "compile/betting-kisei303.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32m" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKisei(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(303, 60000, { efh: 0, ...extra }), unit(202, 30000), unit(203, 30000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const hitsOn = (tr: any[], src: any, dst: any) => hits(tr, src).filter((t: any) => t.dst === dst.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const mods = (t: any) => Number(t.breakdown.modifiers.product);
const seen = (v: any, k: any) => { const s = M.stonesOn(v, k); return s.black + "B" + s.white + "W"; };
const put = (v: any, k: any, black: number, white: number) => { M.setStones(v, k, { black, white }); };
const hold = (k: any, c: "BLACK" | "WHITE") => M.setHeld(k, c);
const kill = (e: any) => { e.alive = false; e.dead = true; e.hp = 0; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["303_01", "303_02", "303_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kisei303.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(303) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  const passive = sk(k, "303_02").ir;
  ok("303_02 has no compiled 600% loop / purge", passive.damage.length === 0 && passive.purge.length === 0 && passive.statusRefConditionOnly.length === 2);
}

sec("[1] Basic: 120%, black first, then alternating; 5% per stone");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const v = foes[0];
  const first = await act(b, k, "303_01", v);
  ok("one hit of 120%, no Vulnerability yet", hits(first, k).length === 1 && pct(hits(first, k)[0], k) === 120 && near(mods(hits(first, k)[0]), 1));
  ok("black stone: +5% damage taken", seen(v, k) === "1B0W" && near(v.prop("dmgTakenD"), 0.05) && near(v.prop("dmgDealtB"), 0), seen(v, k));
  const second = await act(b, k, "303_01", v);
  ok("second hit x1.05", near(mods(hits(second, k)[0]), 1.05));
  ok("white stone: -5% damage dealt", seen(v, k) === "1B1W" && near(v.prop("dmgDealtB"), -0.05), seen(v, k));
  await act(b, k, "303_01", foes[1]);
  ok("the held stone does not depend on the target", seen(foes[1], k) === "1B0W" && M.heldStone(k) === "WHITE", seen(foes[1], k));
  hold(k, "BLACK");
  await b.counterAttack(k, v.id);
  ok("a counterattack throws a stone too", seen(v, k) === "2B1W" && near(v.prop("dmgTakenD"), 0.1), seen(v, k));
  const st = v.statuses.find((s: any) => s.def.id === M.BLACK_ID);
  ok("a stone is a debuff mark without duration", st.def.category === StatusCategory.DEBUFF_MARK && st.remaining > 1000);
}

sec("[2] Cap 4, the other colour is overwritten first");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const v = foes[0];
  for (let i = 0; i < 4; i++) await act(b, k, "303_01", v);
  ok("4 alternating stones: 2B2W", seen(v, k) === "2B2W", seen(v, k));
  await act(b, k, "303_01", v);
  ok("5th (black) replaces a white", seen(v, k) === "3B1W" && near(v.prop("dmgTakenD"), 0.15) && near(v.prop("dmgDealtB"), -0.05), seen(v, k));
  await act(b, k, "303_01", v);
  ok("6th (white) replaces a black", seen(v, k) === "2B2W", seen(v, k));
  const many = [];
  for (let i = 0; i < 10; i++) many.push(...hits(await act(b, k, "303_01", v), k));
  ok("pure alternation never reaches 4 of a colour", many.length === 10 && many.every(t => pct(t, k) === 120));
}

sec("[3] 600% when the 4th stone of one colour lands");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const v = foes[0];
  put(v, k, 3, 0); hold(k, "BLACK");
  let h = hits(await act(b, k, "303_01", v), k);
  ok("3B + black: 120%, 600%", h.map(t => pct(t, k)).join() === "120,600", h.map(t => pct(t, k)).join());
  ok("the 600% counts the 4th black stone (x1.2)", near(mods(h[0]), 1.15) && near(mods(h[1]), 1.2), h.map(mods).join());
  ok("the 600% uses up all 4 stones, numbers included", seen(v, k) === "0B0W" && near(v.prop("dmgTakenD"), 0), seen(v, k));
  hold(k, "BLACK");
  h = hits(await act(b, k, "303_01", v), k);
  ok("the count starts again from 1", h.length === 1 && seen(v, k) === "1B0W", seen(v, k));
  put(v, k, 3, 1); hold(k, "BLACK");
  h = hits(await act(b, k, "303_01", v), k);
  ok("3B1W + black: 600% again", h.length === 2 && seen(v, k) === "0B0W", seen(v, k));
  put(foes[1], k, 1, 3); hold(k, "WHITE");
  h = hits(await act(b, k, "303_01", foes[1]), k);
  ok("1B3W + white: 4 whites, 600%", h.length === 2 && pct(h[1], k) === 600 && seen(foes[1], k) === "0B0W" && near(foes[1].prop("dmgDealtB"), 0));
}

sec("[4] Bearer's turn end: 1 random stone removed when no onibi was spent");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const v = foes[2]; // 202: 红颜怒发 costs 3
  const total = (e: any) => { const s = M.stonesOn(e, k); return s.black + s.white; };
  put(v, k, 2, 2); setOrbs(b, v, 0);
  await b.runTurn(v, "NORMAL");
  ok("no onibi spent: 4 -> 3", total(v) === 3, seen(v, k));
  put(v, k, 2, 2); setOrbs(b, v, 8);
  const mark = b.trace.length;
  await b.runTurn(v, "NORMAL");
  ok("onibi spent: 4 stay", b.trace.slice(mark).some((t: any) => t.t === "ORB_PAY" && t.actor === v.id) && total(v) === 4, seen(v, k));
  setOrbs(b, v, 0);
  await b.runTurn(v, "NORMAL");
  ok("the spending is forgotten on the next turn", total(v) === 3, seen(v, k));
  await b.runPseudoTurn(v, "PSEUDO_TURN", { skill: sk(v, "202_01"), target: k });
  await b.runTurn(foes[1], "NORMAL");
  ok("pseudo turns and other units' turns remove nothing", total(v) === 3);
  let black = 0;
  for (let i = 0; i < 80; i++) { put(v, k, 1, 1); setOrbs(b, v, 0); await b.runTurn(v, "NORMAL"); if (M.stonesOn(v, k).black === 0) black++; k.hp = k.maxHp; }
  ok("the removed stone is random", black > 20 && black < 60, String(black));
  put(v, k, 0, 1); setOrbs(b, v, 0);
  await b.runTurn(v, "NORMAL");
  ok("last stone gone: the numbers go too", total(v) === 0 && near(v.prop("dmgDealtB"), 0) && !v.statuses.some((s: any) => s.def.id === M.WHITE_ID));
}

sec("[5] 神之一手: 9 x 51%, first on the target, 8 random, a stone per hit");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const count = [0, 0, 0];
  let firstOnTarget = true, shape = true;
  for (let i = 0; i < 30; i++) {
    foes.forEach(f => { put(f, k, 0, 0); f.hp = f.maxHp; });
    setOrbs(b, k, 3); hold(k, "BLACK");
    const h = hits(await act(b, k, "303_03", foes[2]), k);
    const thrown = h.filter(t => pct(t, k) === 51);
    if (thrown.length !== 9 || h.some(t => ![51, 600].includes(pct(t, k)))) shape = false;
    if (thrown[0].dst !== foes[2].id) firstOnTarget = false;
    thrown.slice(1).forEach(t => { count[foes.findIndex(f => f.id === t.dst)]++; });
    if (M.heldStone(k) !== "WHITE") shape = false;
  }
  ok("9 throws of 51%, the stone changes after each", shape);
  ok("the first hit is always on the target", firstOnTarget);
  ok("the other 8 spread over all enemies", count.every(c => c > 50 && c < 110) && count[0] + count[1] + count[2] === 240, count.join());
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  setRandomHitRule(b, () => foes[1]);
  setOrbs(b, k, 3);
  const moved = hits(await act(b, k, "303_03", foes[0]), k).filter(t => pct(t, k) === 51);
  ok("random hits go through randomHitTarget, the first does not", moved[0].dst === foes[0].id && moved.slice(1).every(t => t.dst === foes[1].id));
  setRandomHitRule(b, (_b: any, _a: any, p: any) => p);
  foes.slice(1).forEach(kill);
  put(foes[0], k, 0, 0); setOrbs(b, k, 3); hold(k, "BLACK");
  const lone = hits(await act(b, k, "303_03", foes[0]), k);
  ok("one enemy left: 9 hits on it, ends at 3B1W", lone.length === 9 && seen(foes[0], k) === "3B1W", seen(foes[0], k));
  setOrbs(b, k, 0);
  const short = hits(await act(b, k, "303_03", foes[0]), k).filter(t => pct(t, k) !== 600);
  ok("onibi-short: one basic", short.length === 1 && pct(short[0], k) === 120);
}

sec("[6] Effect RES and passive suppression");
{
  const r = await match(RED(), FOES3({ efr: 1000000 }));
  await act(r.b, r.k, "303_01", r.foes[0]);
  ok("resisted: no stone, the stone in hand still changes", seen(r.foes[0], r.k) === "0B0W" && M.heldStone(r.k) === "WHITE");
  ok("the resist is reported", r.b.trace.some((t: any) => t.t === "STATUS_RESIST" && t.status === M.BLACK_ID));
  const seal = markDef({ id: "t32m:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const { b, k, foes } = await match(RED(), FOES3());
  put(foes[0], k, 3, 0); hold(k, "BLACK");
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  const h = hits(await act(b, k, "303_01", foes[0]), k);
  ok("sealed: damage only, no stone, no 600%", h.length === 1 && pct(h[0], k) === 120 && seen(foes[0], k) === "3B0W" && M.heldStone(k) === "BLACK");
  setOrbs(b, foes[0], 0);
  await b.damage(foes[1], k, 1e9, "NORMAL", 1, null);
  await b.runTurn(foes[0], "NORMAL");
  ok("Kisei defeated: stones stay and still wear off", k.dead && seen(foes[0], k) === "2B0W", seen(foes[0], k));
}

sec("[7] AI (compiled KB rows) and full battle");
{
  const pick = async (orbs: number) => {
    const { b, k, foes } = await match(RED(), FOES3());
    foes[1].hp = foes[1].maxHp * 0.4;
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { d: tr.find(t => t.t === "AI_DECISION" && t.actor === k.id), first: hits(tr, k)[0], foes };
  };
  const three = await pick(3), none = await pick(2);
  ok("3 onibi => 神之一手 on the enemy below 50% HP", three.d?.chosen === "神之一手" && three.first?.dst === three.foes[1].id);
  ok("2 onibi => 征子 on the enemy below 50% HP", none.d?.chosen === "征子" && none.first?.dst === none.foes[1].id);

  const { b, k } = await match([unit(303, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("both skills used", new Set(tr.filter(x => x.t === "AI_DECISION" && x.actor === k.id).map(x => x.chosen)).size === 2);
  ok("the 600% occurs", tr.some(x => x.t === "PASSIVE_PROC" && x.actor === k.id), String(tr.filter(x => x.t === "PASSIVE_PROC" && x.actor === k.id).length));
  ok("never more than 4 stones", tr.filter(x => x.t === "STACKS" && x.src === k.id).every(x => x.black + x.white <= 4));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:303:turn-end"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "303_01").ir) === null && M.KIT.damageHook!(sk(k, "303_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32m: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
