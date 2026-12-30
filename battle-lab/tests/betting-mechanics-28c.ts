// tests/betting-mechanics-28c.ts — pool kit 修罗鬼童丸 396 Shura Kidoumaru (betting-shura-kidoumaru396.ts), MAX (betting) mode:
//   wiring + IR patches, Soul Embrace (conditional bar, Soul Web, Soul Loss), Soul Web (damage cut, control immunity, losses),
//   forced basic attack, target avoidance, Maze Ghost City (single / all, lifesteal, bar lock), Annihilation Strike,
//   hand-written KB AI, full battle (also without trace); BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-28c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { EV } = await import(R + "kernel/types.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs, applyContested } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-shura-kidoumaru396.ts");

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
async function match(red: any[], blue: any[], o: { seed?: number; startup?: boolean; traceLevel?: string } = {}) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28c" }, red, blue } as any, { seed: o.seed ?? 1, traceLevel: (o.traceLevel ?? "FULL") as any });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (o.startup !== false) await b.runStartup();
  return { b, k: b.teams[0].members.find((e: any) => M.isShura396(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basicOf = (e: any) => e.skills.find((s: any) => s.cost === 0);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const dmgs = (tr: any[], src: any) => tr.filter((x: any) => x.t === "DAMAGE" && x.src === src.id);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const DEF_MULT = 300 / 700;
/** Always lands: 1000% effect hit. */
const RED = (extra: any = {}) => [unit(396, 40000, { efh: 1000, ...extra }), unit(202, 30000), unit(203, 30000)];
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["396_01", "396_02", "396_03"].every(id => bettingKitSkillOf(id)?.module === "betting-shura-kidoumaru396.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(396) === "betting-shura-kidoumaru396.ts");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: basic 2 x 62%", sk(k, "396_01").ir.hits === 2 && sk(k, "396_01").ir.damage[0].ratioMax === 62);
  ok("IR: skill 2 bar gain and slots removed", sk(k, "396_02").ir.timeline.length === 0 && sk(k, "396_02").ir.statusRefConditionOnly.length === 4);
}

sec("[1] Bone-Lock Soul Embrace");
{
  const { b, k, foes } = await match(RED(), FOES3());
  setOrbs(b, k, 8); setPos(b, k, 0);
  await act(b, k, "396_02", foes[1]);
  ok("3 Soul Web", M.webStacks(k) === 3);
  ok("+40% bar without Soul Web", near(pos(b, k), GOAL * 0.4, 1e-3), String(pos(b, k)));
  ok("Soul Loss on the target only", !!M.lossOf(foes[1]) && !M.lossOf(foes[0]) && !M.lossOf(foes[2]));
  ok("2 onibi paid", b.teams[0].orbs.current === 6, String(b.teams[0].orbs.current));
  setPos(b, k, 0);
  await act(b, k, "396_02", foes[2]);
  ok("recast with Soul Web: no bar gain, cap 3", pos(b, k) === 0 && M.webStacks(k) === 3);
  ok("Soul Loss moved (one bearer)", !M.lossOf(foes[1]) && !!M.lossOf(foes[2]));
  const s = await match(RED(), FOES3());
  setOrbs(s.b, s.k, 1); setPos(s.b, s.k, 0);
  await act(s.b, s.k, "396_02", s.foes[0]);
  ok("onibi short: basic attack, nothing else", M.webStacks(s.k) === 0 && !M.lossOf(s.foes[0]) && pos(s.b, s.k) === 0 && dmgs(s.b.trace, s.k).length === 2);
}

sec("[2] Soul Web: damage cut, control immunity, losses, strike");
{
  const { b, k, foes } = await match(RED(), FOES3({ atk: 3000 }));
  const hit = async () => { const m = b.trace.length; await b.damage(foes[0], k, 1000, "NORMAL"); return dmgs(since(b, m), foes[0])[0].breakdown.final; };
  const plain = await hit();
  setOrbs(b, k, 8);
  await act(b, k, "396_02", foes[1]);
  const cut3 = await hit();
  ok("3 stacks: x 0.7 each (about -66% damage taken)", near(cut3 / plain, 0.343), String(cut3 / plain));

  const m1 = b.trace.length;
  const landed = await applyContested(b, foes[0], k, StatusBook.get("stun"), null, 1, [], { skill: "test" });
  ok("control blocked, 1 stack consumed", !landed && !k.hasStatus("stun") && M.webStacks(k) === 2);
  ok("2 stacks: x 0.7 each (-51%)", near(await hit() / plain, 0.49));
  await b.runPseudoTurn(foes[0], "PSEUDO_TURN", { skill: basicOf(foes[0]), target: b.teams[0].members[1] });
  ok("1 stack lost: no strike yet", dmgs(since(b, m1), k).length === 0);

  const m2 = b.trace.length;
  await b.bus.dispatch(EV.TURN_END, { actor: k, type: "NORMAL" }, k.id, k.teamId, (id: number) => b.teamOf(id));
  const st = dmgs(since(b, m2), k);
  ok("own turn end: -1; 2 lost => strike 2 hits x 3 enemies", M.webStacks(k) === 1 && st.length === 6, M.webStacks(k) + "/" + st.length);
  ok("strike hit = 49% ATK", st.every((x: any) => near(x.breakdown.base, 3000 * 0.49, 1e-3)));
  ok("Soul Loss kept while a stack is left", !!M.lossOf(foes[1]));

  const m3 = b.trace.length;
  await b.bus.dispatch(EV.TURN_END, { actor: k, type: "NORMAL" }, k.id, k.teamId, (id: number) => b.teamOf(id));
  ok("last stack gone: Soul Loss ends, no strike (1 lost)", M.webStacks(k) === 0 && !M.lossOf(foes[1]) && dmgs(since(b, m3), k).length === 0);
  ok("no Soul Web: control lands", await applyContested(b, foes[0], k, StatusBook.get("stun"), null, 1, [], { skill: "test" }));
}
{
  const { b, k, foes } = await match(RED(), FOES3());
  setOrbs(b, k, 8);
  await act(b, k, "396_02", foes[1]);
  k.addStatus(StatusBook.get("stun"), foes[0].id, 1, 5);
  const m = b.trace.length;
  for (let i = 0; i < 2; i++) await b.bus.dispatch(EV.TURN_END, { actor: k, type: "NORMAL" }, k.id, k.teamId, (id: number) => b.teamOf(id));
  ok("2 stacks lost while unable to act: no strike", M.webStacks(k) === 1 && dmgs(since(b, m), k).length === 0);
  k.hp = 0; k.hpZero = true;
  await b.resolveLethal(k, foes[0].id);
  ok("death: Soul Web and Soul Loss end", M.webStacks(k) === 0 && !M.lossOf(foes[1]));
}

sec("[3] Soul Loss: forced basic attack on an ally");
{
  const { b, k, foes } = await match(RED(), FOES3());
  setOrbs(b, k, 8);
  await act(b, k, "396_02", foes[0]);
  const victims = new Set<number>();
  let forced = 0;
  const N = 200;
  k.effects.push({ prop: "efh", value: -10, mode: "FIXED", source: "test" });
  for (let i = 0; i < N; i++) {
    const m = b.trace.length;
    await b.runTurn(foes[0], "NORMAL");
    const f = since(b, m).find((x: any) => x.t === "SKILL_FORCED" && x.by === M.LOSS_ID);
    if (!f) continue;
    forced++; victims.add(f.target);
    const d = dmgs(since(b, m), foes[0]);
    if (!d.length || d.some((x: any) => x.dst !== f.target)) { ok("forced attack hits the chosen ally", false, JSON.stringify(d.map((x: any) => x.dst))); break; }
  }
  ok("about 80% of the turns (0 effect hit, 0 RES)", forced / N > 0.7 && forced / N < 0.9, String(forced / N));
  ok("random ally, never itself", victims.size === 2 && !victims.has(foes[0].id) && [...victims].every(id => b.teamOf(id) === 1), [...victims].join());
  const m = b.trace.length;
  await b.runPseudoTurn(foes[0], "PSEUDO_TURN", { skill: basicOf(foes[0]), target: k });
  ok("a counter keeps its own target", !since(b, m).some((x: any) => x.t === "SKILL_FORCED" && x.by === M.LOSS_ID));
}
{
  const { b, k, foes } = await match(RED(), [weak(203, 900000)]);
  setOrbs(b, k, 8);
  await act(b, k, "396_02", foes[0]);
  const m = b.trace.length;
  await b.runTurn(foes[0], "NORMAL");
  ok("no ally left: acts normally", !since(b, m).some((x: any) => x.t === "SKILL_FORCED" && x.by === M.LOSS_ID) && dmgs(since(b, m), foes[0]).every((x: any) => b.teamOf(x.dst) === 0));
}

sec("[4] Enemy target picks avoid him without Soul Web");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  setOrbs(b, foes[0], 0);
  const seen = async (n: number) => {
    const got = new Set<number>();
    for (let i = 0; i < n; i++) {
      const m = b.trace.length;
      await b.runTurn(foes[0], "NORMAL");
      for (const d of dmgs(since(b, m), foes[0])) got.add(d.dst);
    }
    return got;
  };
  const a = await seen(10);
  ok("no Soul Web: never picked", a.size > 0 && !a.has(k.id), [...a].join());
  const pick = () => basicOf(foes[0]).pickTarget(b, foes[0], [k, allies[1]]);
  const fullHp = k.hp;
  k.hp = 1;   // the KB rule of 203 prefers a low-HP enemy
  ok("hidden: the other candidate, even at 1 HP", pick().id === allies[1].id);
  k.hp = fullHp;
  ok("only candidate: still picked", basicOf(foes[0]).pickTarget(b, foes[0], [k]).id === k.id);
  setOrbs(b, k, 8);
  await act(b, k, "396_02", foes[1]);
  ok("with Soul Web: a normal candidate again", !M.isHidden(b, k) && basicOf(foes[1]).pickTarget(b, foes[1], [k]).id === k.id && (k.hp = 1, pick().id === k.id));
}

sec("[5] Maze Ghost City");
{
  const { b, k, foes } = await match(RED(), FOES3());
  setOrbs(b, k, 8);
  k.hp = 1000;
  const m = b.trace.length;
  await act(b, k, "396_03", foes[1]);
  const d = dmgs(since(b, m), k);
  ok("no Soul Web: 3 hits on the target only", d.length === 3 && d.every((x: any) => x.dst === foes[1].id));
  ok("95% ATK per hit", d.every((x: any) => near(x.breakdown.base, 2850, 1e-3)), String(d[0]?.breakdown.base));
  const heal = since(b, m).filter((x: any) => x.t === "LIFESTEAL" && x.src === k.id);
  ok("50% lifesteal", heal.length === 3 && near(k.hp, 1000 + 3 * 2850 * DEF_MULT * 0.5, 1), String(k.hp));
  ok("no Soul Web gained", M.webStacks(k) === 0);
  setPos(b, foes[1], 5000); setPos(b, foes[0], 5000);
  b.timeline.shift(foes[1].id, -0.2); b.timeline.shift(foes[0].id, -0.2);
  ok("bar lock on the target", pos(b, foes[1]) === 5000 && near(pos(b, foes[0]), 3000));
  const lock = () => foes[1].statuses.find((s: any) => s.def.id === M.LOCK_ID);
  await b.runTurn(foes[0], "NORMAL");
  ok("lock counts the bearer's turns only", lock()?.remaining === 2);
  await b.runTurn(foes[1], "NORMAL"); await b.runTurn(foes[1], "NORMAL");
  ok("lock gone after 2 bearer turns", !lock());
}
{
  const { b, k, foes } = await match(RED(), FOES3());
  setOrbs(b, k, 8);
  await act(b, k, "396_02", foes[0]);
  await b.bus.dispatch(EV.TURN_END, { actor: k, type: "NORMAL" }, k.id, k.teamId, (id: number) => b.teamOf(id));
  setOrbs(b, k, 8);
  const m = b.trace.length;
  await act(b, k, "396_03", foes[1]);
  const d = dmgs(since(b, m), k);
  ok("Soul Web: 3 hits on every enemy", d.length === 9 && new Set(d.map((x: any) => x.dst)).size === 3, String(d.length));
  ok("+1 Soul Web on cast (2 => 3)", M.webStacks(k) === 3);
  ok("lock on the cast target only", foes.filter((f: any) => f.statuses.some((s: any) => s.def.id === M.LOCK_ID)).map((f: any) => f.id).join() === String(foes[1].id));
}

sec("[6] AI (KB rows)");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const pick = () => M.KIT.ruleSkill!(b, k, (s: any) => s.cost)!.skill.ir.id;
  setOrbs(b, k, 4); ok("no Soul Web => skill 2", pick() === "396_02");
  setOrbs(b, k, 1); ok("no Soul Web, 1 onibi => basic", pick() === "396_01");
  setOrbs(b, k, 8); await act(b, k, "396_02", foes[0]);
  ok("Soul Web => skill 3", pick() === "396_03");
  setOrbs(b, k, 2); ok("Soul Web, 2 onibi => basic", pick() === "396_01");
  for (const id of ["396_01", "396_02", "396_03"]) {
    const got = new Set(Array.from({ length: 60 }, () => sk(k, id).pickTarget(b, k, b.enemiesOf(0)).id));
    ok(id + ": random enemy", got.size === 3 && [...got].every((v: any) => b.teamOf(v) === 1));
  }
}

sec("[7] Full battle");
{
  const red = () => [unit(396, 60000, { spd: 130 }), unit(202, 30000), unit(203, 30000)];
  const blue = () => [unit(203, 60000), unit(205, 60000), unit(202, 60000)];
  const { b, k } = await match(red(), blue(), { seed: 3, startup: false });
  await b.run();
  const tr = b.trace as any[];
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id);
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("skill 2 then skill 3 through the kit rule", dec[0]?.chosen === "骨锁拥魂" && dec.some((x: any) => x.chosen === "迷迹鬼城" && x.reason === "BETTING_RULE"), dec.map((x: any) => x.chosen).join());
  ok("strike and forced attack happen", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.skill === "追猎绝击") && tr.some((x: any) => x.t === "SKILL_FORCED" && x.by === M.LOSS_ID));
  const q = await match(red(), blue(), { seed: 3, startup: false, traceLevel: "NONE" });
  await q.b.run();
  ok("same result without trace", q.b.winner === b.winner && q.b.turn === b.turn && near(q.k.hp, k.hp), q.b.turn + "/" + b.turn);
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, foes } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:396")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "396_03").ir) === null && M.KIT.ruleSkill!(b, k, () => 0) === null
    && (await M.KIT.afterCast!(b, k, sk(k, "396_02").ir, foes[0])) === false && M.KIT.target!(k, sk(k, "396_01").ir, foes) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
