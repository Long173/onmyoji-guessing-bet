// tests/betting-mechanics-31r.ts — pool kit 夏目&猫老师 576 Natsume & Nyanko-sensei (betting-natsume576.ts), MAX (betting):
//   wiring + IR patches, Herbs (refill, cap, effect RES, bar, ATK aura), Healing (Herb use, boost, automatic cast),
//   damage cut, Madara (once per own turn, souls ignored, push from the 2nd time, last ally), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31r.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook, CONTROL_EFFECTS } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-natsume576.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
// Plain units: 202 Kitsune, 203 Chochin Obake, 205 Zashiki Warashi.
const RED = () => [unit(576, 40000), unit(202, 40000), unit(203, 40000)];
const BLUE = () => [unit(203, 900000), unit(205, 900000), unit(202, 900000)];
async function match(red: any[] = RED(), blue: any[] = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31r" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const n = b.teams[0].members.find((e: any) => M.isNatsume(e));
  return { b, n, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
/** One real turn of `e` with a chosen skill and target; returns its trace rows. */
async function turn(b: any, e: any, id: string, target: any): Promise<any[]> {
  const mark = b.trace.length, sel = b.skillSelector, s = sk(e, id), pick = s.pickTarget;
  b.skillSelector = () => s;
  s.pickTarget = () => target;
  try { b.timeline.get(e.id).pos = 0; await b.runTurn(e, "NORMAL"); } finally { b.skillSelector = sel; s.pickTarget = pick; }
  return b.trace.slice(mark);
}
const heals = (tr: any[], n: any) => tr.filter((t: any) => t.t === "HEAL" && t.src === n.id);
const madara = (tr: any[], n: any) => tr.filter((t: any) => t.t === "SKILL_VARIANT" && t.actor === n.id && t.variant === "斑");
const hitsOf = (tr: any[], n: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === n.id);
const stun = () => CONTROL_EFFECTS.find((d: any) => d.preventsAction);
const seal = () => markDef({ id: "t31r:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, desc: "t", suppressPassive: true } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["576_01", "576_02", "576_03"].every(id => bettingKitSkillOf(id)?.module === "betting-natsume576.ts"));
  const { b, n, installed } = await match();
  const count = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === count);
  ok("IR patches", sk(n, "576_01").ir.heal.length === 0 && sk(n, "576_02").ir.damage[0].ratio === 45 && sk(n, "576_03").cost === 2);
}

sec("[1] Herbs and the ATK aura");
{
  const { b, n, allies, foes } = await match();
  ok("battle start: 4 Herbs, +40% effect RES", M.herbsOf(n) === 4 && near(n.prop("efr"), 0.4), JSON.stringify([M.herbsOf(n), n.prop("efr")]));
  ok("4 Herbs: every ally +24% ATK", allies.every((a: any) => near(a.prop("atk"), a.base.atk * 1.24, 1e-3)), allies.map((a: any) => a.prop("atk") / a.base.atk).join(","));
  setOrbs(b, n, 4);
  const tr = await turn(b, n, "576_03", foes[0]);
  ok("cast: 6 Herbs, 2 onibi, boost for 2 more own turns", M.herbsOf(n) === 6 && tr.some((t: any) => t.t === "ORB_PAY" && t.amount === 2)
    && n.statuses.find((s: any) => s.def.id === M.BOOST_ID)?.remaining === 2);
  M.setHerbs(b, n, 9, "test");
  ok("cap 6", M.herbsOf(n) === 6);
  M.setHerbs(b, n, 3, "test");
  ok("3 Herbs: no aura", allies.every((a: any) => near(a.prop("atk"), a.base.atk, 1e-3)));
  await turn(b, n, "576_01", allies[1]);
  ok("own turn start refills to 4, Healing uses 1", M.herbsOf(n) === 3);
  M.setHerbs(b, n, 6, "test");
  await turn(b, n, "576_01", allies[1]);
  ok("6 Herbs are not lowered by the refill", M.herbsOf(n) === 5);
  n.hp = 0; n.hpZero = true;
  await b.resolveLethal(n, foes[0].id);
  ok("aura gone with her", allies.slice(1).every((a: any) => near(a.prop("atk"), a.base.atk, 1e-3)));
}

sec("[2] Healing");
{
  const { b, n, allies, foes } = await match();
  allies[1].hp = allies[1].maxHp * 0.9;
  const atk = n.base.atk;   // the Herb is used first: 3 left, so this heal is already without the aura
  let tr = await turn(b, n, "576_01", allies[1]);
  ok("50% ATK, 1 Herb (used before the heal), +5% bar", near(heals(tr, n)[0].amount, atk * 0.5, 1) && M.herbsOf(n) === 3 && near(pos(b, n), GOAL * 0.05, 1), JSON.stringify([heals(tr, n)[0]?.amount, atk, pos(b, n)]));
  setOrbs(b, n, 8);
  await turn(b, n, "576_03", foes[0]);
  const atk2 = n.prop("atk");
  for (const i of [1, 2]) {
    tr = await turn(b, n, "576_01", allies[1]);
    ok("boosted 70% ATK, turn " + i, near(heals(tr, n)[0].amount, atk2 * 0.7, 1), String(heals(tr, n)[0]?.amount / atk2));
  }
  ok("boost over after 2 turns", !n.hasStatus(M.BOOST_ID));
  allies[2].hp = allies[2].maxHp * 0.8;
  tr = await turn(b, n, "576_01", foes[0]);
  ok("enemy as target (forced / fallback): heals the lowest ally instead", heals(tr, n).length === 1 && heals(tr, n)[0].dst === allies[2].id);
}

sec("[3] Automatic Healing at any turn end");
{
  const { b, n, allies, foes } = await match();
  const quiet = async (e: any) => turn(b, e, e.skills[0].ir.id, null);   // no target: the turn only passes
  allies[1].hp = allies[1].maxHp * 0.71;
  ok("nobody below 70%: nothing", heals(await quiet(foes[0]), n).length === 0 && M.herbsOf(n) === 4);
  allies[1].hp = allies[1].maxHp * 0.6; allies[2].hp = allies[2].maxHp * 0.5;
  const before = pos(b, n);
  let tr = await quiet(foes[0]);
  ok("enemy turn end: one cast on the lowest ratio", heals(tr, n).length === 1 && heals(tr, n)[0].dst === allies[2].id && M.herbsOf(n) === 3);
  ok("+5% bar for the Herb", near(pos(b, n) - before, GOAL * 0.05, 1));
  tr = await quiet(allies[1]);
  ok("ally turn end too", heals(tr, n).length === 1);
  n.addStatus(stun(), foes[0].id, 1, 1, [], 1);
  ok("not while she cannot act", heals(await quiet(foes[0]), n).length === 0 && M.herbsOf(n) === 2);
  for (const s of [...n.statuses]) if (s.def.preventsAction) n.expireStatus(s);
  n.addStatus(seal(), foes[0].id, 1, 50, [], 1);
  ok("passive suppression does not stop it", heals(await quiet(foes[0]), n).length === 1);
  M.setHerbs(b, n, 0, "test");
  ok("no Herb: no cast", heals(await quiet(foes[0]), n).length === 0);
}

sec("[4] Damage cut and Madara");
{
  const { b, n, foes } = await match();
  const f = foes[0], raw = f.prop("atk") * sk(f, "203_01").ir.damage[0].ratioMax / 100 * 300 / 700;
  let tr = await turn(b, f, "203_01", n);
  const hit = tr.find((t: any) => t.t === "DAMAGE" && t.dst === n.id);
  ok("40% less damage taken", near(hit.breakdown.final, raw * 0.6, 0.5), JSON.stringify([hit.breakdown.final, raw]));
  let h = hitsOf(tr, n);
  ok("Madara once: 3 attacks on every enemy", madara(tr, n).length === 1 && h.length === 9 && foes.every((v: any) => h.filter((t: any) => t.dst === v.id).length === 3), String(h.length));
  ok("45% ATK each", h.every((t: any) => near(t.breakdown.final, n.prop("atk") * 0.45 * 300 / 700, 0.5)), String(h[0]?.breakdown.final));
  ok("first appearance: no push", !tr.some((t: any) => t.t === "TIMELINE_SHIFT" && t.direction === "push"));
  tr = await turn(b, foes[1], foes[1].skills[0].ir.id, n);
  ok("once until her next turn start", madara(tr, n).length === 0);
  await turn(b, n, "576_01", n);
  for (const v of foes) b.timeline.get(v.id).pos = GOAL * 0.5;
  const p0 = pos(b, foes[2]);
  tr = await turn(b, f, "203_01", n);
  ok("second appearance: each attack pushes 5%", madara(tr, n)[0]?.appearance === 2 && near(p0 - pos(b, foes[2]), GOAL * 0.15, 1), String((p0 - pos(b, foes[2])) / GOAL));

  await turn(b, n, "576_01", n);
  n.addStatus(stun(), f.id, 1, 1, [], 1);
  tr = await turn(b, f, "203_01", n);
  ok("hard control: no Madara", madara(tr, n).length === 0);
  for (const s of [...n.statuses]) if (s.def.preventsAction) n.expireStatus(s);
  ok("and the once is not used up", madara(await turn(b, f, "203_01", n), n).length === 1);
  await turn(b, n, "576_01", n);
  n.addStatus(seal(), f.id, 1, 50, [], 1);
  tr = await turn(b, f, "203_01", n);
  ok("passive suppression: no cut, no Madara", madara(tr, n).length === 0 && near(tr.find((t: any) => t.t === "DAMAGE" && t.dst === n.id).breakdown.final, raw, 0.5));
}
{
  const { b, n, foes } = await match();
  const seen = { madara: 0, other: 0 };
  b.bus.register({ id: "t31r:soul", ownerId: foes[0].id, code: "DAMAGE", range: "ALL", priority: 0, passive: false, source: "SOUL",
    fn: async (ctx: any) => { if (ctx.input.source.id === n.id) seen.madara++; else seen.other++; } });
  await turn(b, foes[0], "203_01", n);
  ok("enemy souls are silent during Madara only", seen.madara === 0 && seen.other === 1, JSON.stringify(seen));
}
{
  const { b, n, allies, foes } = await match();
  ok("allies alive: no Madara at her turn end", madara(await turn(b, n, "576_01", n), n).length === 0);
  for (const a of allies.slice(1)) { a.hp = 0; a.hpZero = true; await b.resolveLethal(a, foes[0].id); }
  ok("alone: Madara at her turn end", madara(await turn(b, n, "576_01", n), n).length === 1);
  ok("not at an enemy turn end", madara(await turn(b, foes[0], "203_01", null), n).length === 0);
  ok("the damage one is still available", madara(await turn(b, foes[0], "203_01", n), n).length === 1);
}

sec("[5] AI and full battle");
{
  const { b, n } = await match([unit(576, 20000, { spd: 160 }), unit(202, 15000), unit(203, 15000)], [unit(215, 15000), unit(205, 15000), unit(202, 15000)], 3, false);
  await b.run();
  const tr = b.trace as any[], dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === n.id);
  ok("battle finishes", b.winner !== null && b.winner !== undefined, String(b.winner));
  ok("AI: skill 3 whenever affordable, else Healing", dec.length > 0 && dec.every((t: any) => t.chosen === (t.orbs >= 2 ? "疗愈的药草" : "疗愈")), [...new Set(dec.map((t: any) => t.chosen + t.orbs))].join(","));
  ok("automatic heals and Madara seen", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === n.id && t.skill === "疗愈") && madara(tr, n).length > 0);
  const s = await match();
  s.n.hp = s.n.maxHp * 0.75; s.allies[1].hp = s.allies[1].maxHp * 0.8;
  ok("Healing target: lowest HP ratio, herself included", sk(s.n, "576_01").pickTarget(s.b, s.n, s.foes) === s.n);
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, n, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:576:cut:" + n.id) && M.herbsOf(n) === 0);
  ok("BASE: hooks inert", M.KIT.damageHook!({ id: "576_02" }) === null && await M.KIT.afterCast!(b, n, sk(n, "576_01").ir) === false
    && M.KIT.target!(n, sk(n, "576_01").ir, [n]) === null && sk(n, "576_01").ir.heal.length === 1);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31r: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
