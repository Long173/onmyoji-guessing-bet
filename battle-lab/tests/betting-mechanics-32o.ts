// tests/betting-mechanics-32o.ts — pool kit 河童 209 Kappa (betting-kappa209.ts), MAX (betting) mode:
//   wiring, 滋润 (+30% ATK per stack, end of each action, cap 4, dispellable buff, sealed by passive suppression), 大河之歌
//   (112%, +20% damage below 40% HP), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32o.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook, CONTROL_EFFECTS } = await import(R + "kernel/status.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-kappa209.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32o" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKappa(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = () => [unit(209, 60000), unit(202, 30000), unit(203, 30000)];
const FOES3 = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** Skill ratio in % of `atk`, DEF taken out, damage bonuses included. */
const pct = (t: any, atk: number) => Math.round(t.breakdown.final / t.breakdown.defense.multiplier / atk * 1000) / 10;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["209_01", "209_02", "209_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kappa209.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(209) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("compiled status slot off", sk(k, "209_02").ir.statusRefConditionOnly?.includes(0));
}

sec("[1] 滋润: +1 at the end of each action, +30% ATK each, max 4");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const atk0 = k.prop("atk");
  ok("none at battle start", M.nourishedOn(k) === 0);
  const seen: string[] = [];
  for (let i = 1; i <= 6; i++) {
    const tr = await act(b, k, "209_01", foes[0], "NORMAL");
    seen.push(pct(hitsOn(tr, k, foes[0])[0], atk0) + "/" + M.nourishedOn(k) + "/" + Math.round(k.prop("atk") / atk0 * 100));
  }
  ok("basic 91% x (1 + 30% per earlier action), cap 4", seen.join(" ") === "91/1/130 118.3/2/160 145.6/3/190 172.9/4/220 200.2/4/220 200.2/4/220", seen.join(" "));
  const st = k.statuses.find((s: any) => s.def.id === M.NOURISHED_ID);
  ok("a buff state without countdown", st.def.category === StatusCategory.BUFF_STATE && st.remaining > 1000);
  ok("can be dispelled, the ATK goes with it", !!k.dispel(M.NOURISHED_ID) && M.nourishedOn(k) === 0 && near(k.prop("atk"), atk0));
  const r = await match(RED(), FOES3());
  await act(r.b, r.allies[1], "202_01", r.foes[0], "NORMAL");
  await act(r.b, r.foes[0], "203_01", r.k, "NORMAL");
  ok("actions of other units give nothing", M.nourishedOn(r.k) === 0);
  await r.b.counterAttack(r.k, r.foes[0].id);
  ok("a counterattack is an action: +1", M.nourishedOn(r.k) === 1);
  const stun = CONTROL_EFFECTS.find((d: any) => d.preventsAction)!;
  r.k.addStatus(stun, r.foes[0].id, 1, 1, [], 1);
  await r.b.runTurn(r.k, "NORMAL");
  ok("a turn without an action gives nothing", M.nourishedOn(r.k) === 1, stun.id);
  ok("sealed action, then a turn without an action: still nothing", await (async () => {
    const q = await match(RED(), FOES3());
    const seal = q.k.addStatus(markDef({ id: "t32o:seal1", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal 1" } as any, StatusBook), q.foes[0].id, 1, 99, [], 1);
    await act(q.b, q.k, "209_01", q.foes[0], "NORMAL");
    q.k.expireStatus(seal);
    q.k.addStatus(stun, q.foes[0].id, 1, 1, [], 1);
    await q.b.runTurn(q.k, "NORMAL");
    return M.nourishedOn(q.k) === 0;
  })());
  const c = await match(RED(), FOES3());
  c.b.bus.register({ id: "t32o:stun", ownerId: 0, code: "AFTER_DAMAGE", range: "ALL", priority: 0, passive: false, fn: async () => { if (!c.k.hasStatus(stun.id)) c.k.addStatus(stun, c.foes[0].id, 1, 2, [], 1); } });
  await act(c.b, c.k, "209_01", c.foes[0], "NORMAL");
  ok("controlled during the action: the stack is still gained", c.k.hasStatus(stun.id) && M.nourishedOn(c.k) === 1);
}

sec("[2] Passive suppression");
{
  const seal = markDef({ id: "t32o:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const { b, k, foes } = await match(RED(), FOES3());
  await act(b, k, "209_01", foes[0], "NORMAL");
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  await act(b, k, "209_01", foes[0], "NORMAL");
  ok("sealed: no new stack, the old one stays", M.nourishedOn(k) === 1, String(M.nourishedOn(k)));
  setOrbs(b, k, 3);
  foes[0].hp = foes[0].maxHp * 0.3;
  const atk = k.prop("atk");
  ok("sealed: 大河之歌 keeps its low-HP bonus", pct(hitsOn(await act(b, k, "209_03", foes[0]), k, foes[0])[0], atk) === 134.4);
}

sec("[3] 大河之歌: 112% on all, +20% damage below 40% HP (awakened)");
{
  const { b, k, foes } = await match(RED(), FOES3());
  setOrbs(b, k, 3);
  foes[0].hp = foes[0].maxHp * 0.4;
  foes[1].hp = foes[1].maxHp * 0.39;
  const atk = k.prop("atk");
  const tr = await act(b, k, "209_03", foes[0]);
  const got = foes.map(f => hitsOn(tr, k, f).map(t => pct(t, atk)).join("+")).join(" ");
  ok("exactly 40%: 112, 39%: 134.4, full: 112", got === "112 134.4 112", got);
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  ok("one stack for the cast, none consumed", M.nourishedOn(k) === 1);
  const fb = await act(b, k, "209_03", foes[1]);
  ok("onibi-short: basic, no low-HP bonus", hitsOn(fb, k, foes[1]).map(t => pct(t, atk * 1.3)).join() === "91" && !hitsOn(fb, k, foes[0]).length);
  ok("onibi-short action still gives a stack", M.nourishedOn(k) === 2);
  // The bonus adds up with other damage bonuses, and covers the skill's own hits only.
  k.addModifier({ prop: "dmgDealtB", value: 0.5, mode: "FIXED", source: "t32o" });
  setOrbs(b, k, 3);
  const atk2 = k.prop("atk");
  const up = await act(b, k, "209_03", foes[1]);
  ok("+50% and +20%: 112 x 1.7", pct(hitsOn(up, k, foes[1])[0], atk2) === 190.4, String(pct(hitsOn(up, k, foes[1])[0], atk2)));
  const mark = b.trace.length;
  await b.withinResolution({ id: "HIT:大河之歌#1", type: "HIT" }, () => dealDamage(b, { source: k, target: foes[1], base: 1000, rate: 1, type: "NORMAL" as any, skillTag: "soul:test" }));
  ok("soul damage gets no low-HP bonus", near(hitsOn(b.trace.slice(mark), k, foes[1])[0].breakdown.final, 1500 * 300 / 700, 1e-3));
}

sec("[4] AI (compiled KB rows) and full battle");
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
  ok("3 onibi => 大河之歌", (await pick(3, 3)).d?.chosen === "大河之歌");
  ok("3 onibi, 1 enemy => 大河之歌", (await pick(3, 1)).d?.chosen === "大河之歌");
  const e = await pick(2, 3, true);
  ok("2 onibi => 水流弹 on the enemy below 20% HP", e.d?.chosen === "水流弹" && hitsOn(e.tr, e.k, e.foes[1]).length === 1 && !hitsOn(e.tr, e.k, e.foes[0]).length);

  const { b, k } = await match([unit(209, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("both skills used", new Set(own1(b, k).map(x => x.chosen)).size === 2);
  ok("4 stacks reached", tr.some(x => x.t === "STACKS" && x.status === M.NOURISHED_ID && x.stacks === 4));
  ok("low-HP bonus seen", tr.some(x => x.t === "PASSIVE_PROC" && x.skill === "大河之歌"));
  ok("no compiled 滋润 applied", !tr.some(x => x.t === "STATUS_APPLY" && x.status === "2092_1"));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:209:nourish:" + k.id) && !b.bus.hasHandler("betting:209:low-hp:" + k.id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32o: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
