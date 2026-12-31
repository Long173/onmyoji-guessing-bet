// tests/betting-mechanics-33a.ts — pool kit 管狐 236 Kanko (betting-kanko236.ts), MAX (betting) mode: wiring + IR patches, Bamboo
//   Protection (bar, mark, shield, DEF / RES while it stands, its destruction), Fox Wrath consumption, onibi drain, two copies,
//   AI, full battles; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, controlsOn } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-kanko236.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t33a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKanko(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(236, 40000, { efh: 10000, ...extra }), unit(200, 40000), unit(203, 40000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(200, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
/** One empty own turn of `e` (its statuses tick) in which `during` runs before the action ends. */
const idle = (name: string, during?: () => void) => ({ name, cost: 0, ir: { id: "t", damage: [] }, execute: async () => { during?.(); } });
const turn = async (b: any, e: any, during?: () => void) => {
  const mark = b.trace.length;
  b.turn++;
  await b.runPseudoTurn(e, "NORMAL", { skill: idle("t33a", during), target: e });
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const pcts = (tr: any[], k: any, v: any) => hitsOn(tr, k, v).map(t => pct(t, k)).join();
const mods = (t: any) => Number(t.breakdown.modifiers.product);
const stun = (src: any, v: any) => v.addStatus(bearerTurnControl("stun"), src.id, 1, 2, [], 1);
const shieldOf = (e: any) => e.shields.filter((s: any) => !s.broken).reduce((n: number, s: any) => n + s.value, 0);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["236_01", "236_02", "236_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kanko236.ts"));
  ok("KB AI rows kept (no hand-written rule)", bettingAiRuleOf(236) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("costs 0 / 2, no self stun compiled", sk(k, "236_02").ir.orb.cost === 0 && sk(k, "236_03").ir.orb.cost === 2 && sk(k, "236_02").ir.controlRefs.length === 0);
}

sec("[1] Bamboo Protection: +30% bar, 1 mark, 30% shield, +100% DEF and RES");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const def = k.prop("def"), efr = k.prop("efr");
  b.timeline.shift(k.id, -1);
  const pos = b.timeline.get(k.id).pos;
  await act(b, k, "236_02", k);
  ok("bar +30%", b.timeline.get(k.id).pos > pos);
  ok("1 mark, no stun", M.marksOf(k) === 1 && controlsOn(k).length === 0);
  ok("shield 30% of max HP, not dispellable", near(shieldOf(k), k.maxHp * 0.3, 1) && k.shields.every((s: any) => s.broken || !s.dispellable), String(shieldOf(k) / k.maxHp));
  ok("DEF x 2, RES +100%", near(k.prop("def"), def * 2, 0.01) && near(k.prop("efr"), efr + 1), k.prop("def") + "/" + def);
  await b.damage(foes[0], k, 5000, "NORMAL", 1, null);
  ok("absorbed", k.hp === k.maxHp && shieldOf(k) < k.maxHp * 0.3 && M.marksOf(k) === 1);
  for (let i = 0; i < 4; i++) await act(b, k, "236_02", k);
  ok("max 4 marks, the shield is renewed, not added", M.marksOf(k) === 4 && near(shieldOf(k), k.maxHp * 0.3, 1));
  ok("DEF / RES bonus not added twice", near(k.prop("def"), def * 2, 0.01) && near(k.prop("efr"), efr + 1));
}

sec("[2] Shield destroyed: marks lost, stunned for 1 turn, bonuses gone");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const def = k.prop("def"), efr = k.prop("efr");
  await act(b, k, "236_02", k);
  await act(b, k, "236_02", k);
  await turn(b, foes[0], () => {});
  await b.damage(foes[0], k, k.maxHp * 0.35 * (300 + def * 2) / 300, "NORMAL", 1, null);
  await b.drainEvents();
  ok("marks 0, stunned", M.marksOf(k) === 0 && k.hasStatus("stun") && k.alive);
  ok("DEF / RES back", near(k.prop("def"), def, 0.01) && near(k.prop("efr"), efr));
  const tr = await turn(b, k);
  ok("the next own turn is lost", tr.some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === k.id) && !k.hasStatus("stun"));
  const seal = markDef({ id: "t33a:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  await act(b, k, "236_02", k);
  k.addStatus(seal, foes[0].id, 1, 99, [], 1);
  await b.damage(foes[0], k, k.maxHp, "TRUE", 1, null).catch(() => {});
  ok("rule of an active skill: a passive seal does not stop it", M.marksOf(k) === 0);
}

sec("[3] Fox Wrath Mark: +75% per stack, used up by the damage");
{
  const { b, k, foes } = await match(RED(), FOES3());
  for (let i = 0; i < 3; i++) await act(b, k, "236_02", k);
  let tr = hitsOn(await act(b, k, "236_01", foes[0]), k, foes[0]);
  ok("3 marks: basic 125% x 3.25", tr.length === 1 && pct(tr[0], k) === 125 && near(mods(tr[0]), 3.25), String(mods(tr[0])));
  ok("marks used, shield stays", M.marksOf(k) === 0 && shieldOf(k) > 0);
  tr = hitsOn(await act(b, k, "236_01", foes[0]), k, foes[0]);
  ok("then x 1", near(mods(tr[0]), 1));
  await act(b, k, "236_02", k);
  setOrbs(b, k, 2);
  tr = hitsOn(await act(b, k, "236_03", foes[1]), k, foes[1]);
  ok("爆轰炮 266% x 1.75", tr.length === 1 && pct(tr[0], k) === 266 && near(mods(tr[0]), 1.75));
}

sec("[4] 爆轰炮: 50% to remove 1 onibi, 100% on a crit");
{
  const run = async (cri: number, n: number) => {
    const { b, k, foes } = await match(RED({ cri }), FOES3());
    let drained = 0;
    for (let i = 0; i < n; i++) {
      foes[0].hp = foes[0].maxHp;
      setOrbs(b, k, 2);
      setOrbs(b, foes[0], 4);
      await act(b, k, "236_03", foes[0]);
      drained += 4 - b.teams[1].orbs.current;
      if (b.teams[0].orbs.current !== 0) throw new Error("own onibi must be 0 after the cast");
    }
    return drained / n;
  };
  ok("crit: always 1", await run(100, 20) === 1);
  const p = await run(0, 300);
  ok("no crit: about half", p > 0.42 && p < 0.58, String(p));
}

sec("[5] Two copies keep separate shields and marks");
{
  const { b, allies, foes } = await match([unit(236, 40000), unit(236, 40000), unit(200, 40000)], FOES3());
  const [a, c] = allies;
  await act(b, a, "236_02", a);
  await act(b, c, "236_02", c);
  await act(b, c, "236_02", c);
  ok("1 and 2 marks", M.marksOf(a) === 1 && M.marksOf(c) === 2);
  await b.damage(foes[0], a, 1e6, "NORMAL", 1, null);
  ok("only the broken one loses them", M.marksOf(c) === 2 && shieldOf(c) > 0);
}

sec("[6] AI and full battles");
{
  const decide = async (hp: number, orbs: number, seed: number) => {
    const { b, k, foes } = await match(RED(), FOES3(), seed);
    k.hp = k.maxHp * hp;
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { chosen: tr.find((t: any) => t.t === "AI_DECISION" && t.actor === k.id)?.chosen, hit: foes.findIndex((f: any) => hitsOn(tr, k, f).length) };
  };
  ok("HP >= 40% => 爆轰炮", (await decide(1, 4, 1)).chosen === "爆轰炮");
  ok("HP < 40% => 竹之护", (await decide(0.3, 4, 1)).chosen === "竹之护");
  ok("no onibi => basic", (await decide(1, 0, 1)).chosen === "竹管投掷");
  const seen = new Set<number>();
  for (let s = 1; s <= 12; s++) seen.add((await decide(1, 4, s)).hit);
  ok("爆轰炮 on a random enemy (duel note)", seen.size === 3 && !seen.has(-1), [...seen].join());
  for (const both of [false, true]) {
    const { b, k } = await match([unit(236, 30000, { spd: 130, cri: 60 }), unit(200, 30000), unit(203, 30000)],
      [both ? unit(236, 30000, { spd: 128, cri: 60 }) : unit(215, 30000), unit(205, 30000), unit(203, 30000)], 3, false);
    await b.run();
    ok((both ? "mirror" : "one side") + ": battle finishes", b.winner !== undefined && b.winner !== null, b.winner + " in " + b.turn);
    ok("  爆轰炮 cast", b.trace.some((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "爆轰炮"));
  }
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:236:")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "236_03").ir) === null && (await M.KIT.afterCast!(b, k, sk(k, "236_02").ir)) === false && M.KIT.target!(k, sk(k, "236_03").ir, b.teams[1].members) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
