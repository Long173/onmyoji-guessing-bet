// tests/betting-mechanics-31c.ts — pool kit 鬼灯 308 Hozuki (betting-hozuki308.ts), MAX (betting) mode:
//   wiring + IR patches, hit ratios, 22% Stun per hit (bearer turn, contested), sure crit on stunned enemies, help to a
//   controlled ally after his turn, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, controlsOn } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const K = await import(R + "compile/betting-hozuki308.ts");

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
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(308, 60000, extra), unit(202, 30000), unit(203, 30000)];
async function match(red: any[] = RED(), blue: any[] = FOES3(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = K.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const h = b.teams[0].members.find((e: any) => K.isHozuki308(e));
  return { b, h, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return since(b, mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const control = (e: any, id: string, src: any, turns = 3) => e.addStatus(bearerTurnControl(id), src.id, 1, turns, [], 1);
const seal = () => markDef({ id: "t31c:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
const DEF_MUL = 300 / 700;
/** Fixes the outcome of the Stun rolls by the effect hit / RES of the units: p = 22% x (1 + hit) / (1 + RES). */
const SURE = { efh: 100000 }, NEVER = { efr: 10000000 };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(K.KIT));
  ok("coverage declares all three skills", ["308_01", "308_02", "308_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hozuki308.ts"));
  ok("AI compiled (no hand-written rule)", bettingAiRuleOf(308) === null && !K.KIT.ruleSkill && !K.KIT.target);
  const { b, h, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === h.id);
  const n = b.bus.handlers.length;
  K.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  const p = sk(h, "308_02").ir;
  ok("passive slots removed", [p.controlRefs, p.damage, p.timeline, p.purge].every(a => a.length === 0));
}

sec("[1] Hit ratios");
{
  const { b, h, foes } = await match(RED(), FOES3(NEVER));
  const one = dmgOn(await cast(b, h, "308_01", foes[0]), h.id, foes[0].id);
  ok("Hammer Strike 38% + 88%", one.length === 2 && near(one[0].final, 3000 * 0.38 * DEF_MUL, 1) && near(one[1].final, 3000 * 0.88 * DEF_MUL, 1), one.map(d => d.final).join(","));
  setOrbs(b, h, 3);
  const tr = await cast(b, h, "308_03", foes[1]);
  const three = dmgOn(tr, h.id, foes[1].id);
  ok("Demon of Hell 55% + 110% + 165%", three.length === 3 && [0.55, 1.1, 1.65].every((r, i) => near(three[i].final, 3000 * r * DEF_MUL, 1)), three.map(d => d.final).join(","));
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  ok("only the target is hit", dmgOn(tr, h.id, foes[0].id).length === 0 && dmgOn(tr, h.id, foes[2].id).length === 0);
  ok("resisted: no Stun, no crit", !K.isStunned(foes[1]) && three.every(d => !d.crit));
}

sec("[2] Stun and sure crit");
{
  const { b, h, foes } = await match(RED(SURE));
  const tr = await cast(b, h, "308_01", foes[0]);
  const st = foes[0].statuses.find((s: any) => s.def.id === "stun");
  ok("Stun landed, 1 bearer turn", !!st && st.remaining === 1 && st.def.durationPolicy === "TARGET_TURN");
  const d = dmgOn(tr, h.id, foes[0].id);
  ok("hit 1 (stuns) no crit, hit 2 crits x1.5", !d[0].crit && d[1].crit && near(d[1].final, 3000 * 0.88 * 1.5 * DEF_MUL, 1), d.map(x => x.final).join(","));
  ok("one Stun roll once it is on", tr.filter(t => t.t === "STATUS_APPLY" && t.status === "stun").length === 1);
  ok("sure-crit modifier removed", near(h.prop("cri"), 0));
  await cast(b, foes[1], "205_01", h, "NORMAL");
  ok("another unit's turn does not end it", K.isStunned(foes[0]));
  await cast(b, foes[0], "203_01", h, "NORMAL");
  ok("gone after the bearer's turn", !K.isStunned(foes[0]));
}
{
  const { b, h, foes, allies } = await match(RED(), FOES3(NEVER));
  control(foes[0], "stun", allies[1]);
  ok("a Stun of another source gives the sure crit", dmgOn(await cast(b, h, "308_01", foes[0]), h.id, foes[0].id).every(d => d.crit));
  control(foes[1], "freeze", allies[1]);
  ok("Freeze does not", dmgOn(await cast(b, h, "308_01", foes[1]), h.id, foes[1].id).every(d => !d.crit));
  h.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  ok("sealed: no sure crit", dmgOn(await cast(b, h, "308_01", foes[0]), h.id, foes[0].id).every(d => !d.crit));
}
{
  const { b, h, foes } = await match();
  const N = 2000;
  let landed = 0;
  for (let i = 0; i < N; i++) {
    if (await K.rollStun(b, h, foes[0])) { landed++; foes[0].expireStatus(foes[0].statuses.find((s: any) => s.def.id === "stun")); }
  }
  ok("base chance about 22%", Math.abs(landed / N - 0.22) < 0.04, String(landed / N));
}

sec("[3] After his turn: helps a controlled ally");
{
  const { b, h, foes, allies } = await match(RED(), FOES3(NEVER));
  control(allies[1], "stun", foes[0]); control(allies[1], "silence", foes[1]);
  setPos(b, allies[1], GOAL * 0.2); setPos(b, allies[2], GOAL * 0.2);
  let tr = await cast(b, h, "308_01", foes[0]);
  ok("pseudo turn: nothing", controlsOn(allies[1]).length === 2 && dmgOn(tr, h.id, allies[1].id).length === 0);
  tr = await cast(b, h, "308_01", foes[0], "NORMAL");
  const d = dmgOn(tr, h.id, allies[1].id);
  const mul = 300 / (300 + allies[1].prop("def"));
  ok("2 x 10% ATK on the ally, no crit from its Stun", d.length === 2 && d.every(x => near(x.final, 300 * mul, 1) && !x.crit), d.map(x => x.final).join(","));
  ok("Stun and Silence removed", controlsOn(allies[1]).length === 0);
  ok("+30% bar", near(pos(b, allies[1]), GOAL * 0.5, 1e-6), String(pos(b, allies[1]) / GOAL));
  ok("the uncontrolled ally is untouched", dmgOn(tr, h.id, allies[2].id).length === 0 && near(pos(b, allies[2]), GOAL * 0.2));
  tr = await cast(b, h, "308_01", foes[0], "NORMAL");
  ok("nobody controlled: nothing", allies.every(a => dmgOn(tr, h.id, a.id).length === 0));
  control(allies[1], "frost", foes[0]); control(allies[1], "sleep", foes[0]);
  setPos(b, allies[1], 0);
  await cast(b, h, "308_01", foes[0], "NORMAL");
  ok("Frost stays, Sleep goes, bar +30%", controlsOn(allies[1]).map((s: any) => s.def.id).join() === "frost" && near(pos(b, allies[1]), GOAL * 0.3, 1e-6));
}
{
  const { b, h, foes, allies } = await match(RED(), FOES3(NEVER));
  control(allies[1], "stun", foes[0], 9); control(allies[2], "stun", foes[0], 9);
  await cast(b, h, "308_01", foes[0], "NORMAL");
  ok("one ally per turn", allies.filter(a => K.isStunned(a)).length === 1);
  const left = allies.find(a => K.isStunned(a));
  control(h, "silence", foes[0], 1);
  await cast(b, h, "308_01", foes[0], "NORMAL");
  ok("controlled himself (Silence): no help", K.isStunned(left));
  h.addStatus(seal(), foes[0].id, 1, 1, [], 1);
  await cast(b, h, "308_01", foes[0], "NORMAL");
  ok("passive suppressed: no help", K.isStunned(left));
  h.expireStatus(h.statuses.find((s: any) => s.def.id === "t31c:seal") ?? { def: {} } as any);
  await cast(b, h, "308_01", foes[0], "NORMAL");
  ok("free again: helps", !K.isStunned(left));
}
{
  const { b, h, foes, allies } = await match(RED(), FOES3(NEVER));
  control(allies[1], "stun", foes[0], 9);
  allies[1].hp = 1;
  await cast(b, h, "308_01", foes[0], "NORMAL");
  ok("the attack can kill the ally (reading)", !allies[1].alive);
}

sec("[4] AI (compiled KB row) and full battle");
{
  const { b, h } = await match([unit(308, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 60000), unit(261, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr: any[] = b.trace;
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === h.id);
  ok("battle ends", b.winner === 0 || b.winner === 1, String(b.winner));
  ok("Demon of Hell from the unconditional rule", dec.some(t => t.chosen === "地狱之鬼" && (t.rule ?? t.reason) === "UNCONDITIONAL_RULE"));
  ok("basic when it is unaffordable", dec.some(t => t.chosen === "锤击"));
  ok("target rule: below 30% HP", tr.some(t => t.t === "AI_TARGET" && t.actor === h.id && t.rule === "优先选择血量低于30%的单位"));
  ok("Stuns land in the battle", tr.some(t => t.t === "STATUS_APPLY" && t.status === "stun" && t.src === h.id));
}

sec("[5] BASE mode does nothing");
{
  setSkillLevelMode("BASE");
  const { b, h, installed } = await match();
  ok("nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:308:turn-end:" + h.id));
  ok("no damage hook", K.KIT.damageHook!(sk(h, "308_03").ir) === null);
  ok("IR untouched", sk(h, "308_02").ir.controlRefs.length === 1);
  setSkillLevelMode("MAX");
}

console.log("\nbetting-mechanics-31c: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
