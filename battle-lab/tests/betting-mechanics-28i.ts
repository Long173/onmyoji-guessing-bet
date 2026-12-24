// tests/betting-mechanics-28i.ts — pool kit 面灵气 311 Menreiki (betting-menreiki311.ts), MAX (betting) mode:
//   wiring + IR patches, battle start release, mask stats, conversion, skill 3, Faceless, KB AI, full battle; BASE.
// Run: node battle-lab/tests/betting-mechanics-28i.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, HpMutation } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, stacksOn } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-menreiki311.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const FOES = () => [203, 205, 202, 203, 205].map(id => unit(id, 900000, { atk: 1, spd: 50 }));
const RED = () => [unit(311, 60000), unit(202, 30000), unit(203, 30000), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28i" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isMenreiki(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members.filter((e: any) => e !== m) as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const hits = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const evil = (m: any, v: any) => stacksOn(v, M.EVIL_ID, m.id);
const kind = (m: any, v: any) => stacksOn(v, M.KIND_ID, m.id);
const total = (f: any[], fn: (v: any) => number) => f.reduce((n, v) => n + fn(v), 0);
const sealDef = () => markDef({ id: "t28i:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["311_01", "311_02", "311_03"].every(id => bettingKitSkillOf(id)?.module === "betting-menreiki311.ts"));
  ok("no hand-written AI rule", bettingAiRuleOf(311) === null && !M.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: compiled pulls removed, cost 3", sk(m, "311_02").ir.timeline.length === 0 && sk(m, "311_03").ir.timeline.length === 0 && sk(m, "311_03").ir.orb.cost === 3);
}

sec("[1] Battle start release and mask stats");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  ok("4 Kind Masks on the other allies, none on her", allies.every(a => kind(m, a) === 1) && kind(m, m) === 0);
  ok("3 Evil Masks on 3 different enemies", total(foes, v => evil(m, v)) === 3 && foes.every(v => evil(m, v) <= 1));
  ok("stats: +60 SPD, +30% damage, +80% RES, -40% taken", near(m.speed, m.base.spd + 60) && near(m.prop("dmgDealtB"), 0.3)
    && near(m.prop("efr"), m.base.efr + 0.8) && near(m.prop("dmgTakenD"), -0.4), JSON.stringify([m.speed, m.base.spd, m.prop("efr"), m.prop("dmgTakenD")]));
  m.addStatus(sealDef(), foes[0].id, 1, 5, [], 1);
  await b.drainEvents();
  ok("passive suppression takes the stats away", near(m.speed, m.base.spd) && near(m.prop("dmgTakenD"), 0));
  await cast(b, allies[0], "202_01", foes[0], "NORMAL");
  ok("sealed: no conversion", kind(m, allies[0]) === 1);
  m.expireStatus(m.statuses.find((s: any) => s.def.id === "t28i:seal"));
  await cast(b, foes[0], "203_01", allies[1], "NORMAL");
  ok("stats return after the seal", near(m.speed, m.base.spd + 60));
}

sec("[2] Conversion after an ally's action");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  const a = allies[0];
  await cast(b, a, "202_01", foes[0]);
  ok("pseudo turn: nothing", kind(m, a) === 1);
  const before = foes.map(v => evil(m, v));
  b.timeline.get(a.id).pos = 0;
  const mk = b.trace.length;
  await cast(b, a, "202_01", foes[0], "NORMAL");
  const pull = since(b, mk).filter((t: any) => t.t === "TIMELINE_SHIFT" && t.id === a.id);
  ok("+10% action bar", pull.length === 1 && near(pull[0].percent, 0.1) && near(b.timeline.get(a.id).pos, 1000));
  const gained = foes.findIndex((v, i) => evil(m, v) > before[i]);
  ok("Kind Mask gone, Evil Mask on an enemy without one", kind(m, a) === 0 && gained >= 0 && before[gained] === 0);
  ok("stats follow (4 evil / 3 kind)", near(m.speed, m.base.spd + 80) && near(m.prop("dmgTakenD"), -0.3));
  await cast(b, a, "202_01", foes[0], "NORMAL");
  ok("no mask: nothing more", total(foes, v => evil(m, v)) === 4);
  await cast(b, allies[1], "203_01", foes[0], "NORMAL");
  ok("all 5 enemies marked", foes.every(v => evil(m, v) === 1));
  foes[3].hp = foes[3].maxHp * 0.2;
  await cast(b, allies[2], "202_01", foes[0], "NORMAL");
  ok("then the lowest HP ratio stacks", evil(m, foes[3]) === 2);
  foes[3].mutateHp(HpMutation.DAMAGE, foes[3].hp + 1, "test");
  await b.resolveLethal(foes[3], allies[2].id);
  await b.drainEvents();
  ok("bearer dead: its masks leave the field", evil(m, foes[3]) === 0 && near(m.speed, m.base.spd + 80));
}

sec("[3] Skill 3");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  await cast(b, allies[0], "202_01", foes[0], "NORMAL");
  await cast(b, allies[1], "203_01", foes[0], "NORMAL");
  const low = foes[2];
  low.hp = low.maxHp * 0.5;
  await cast(b, allies[2], "202_01", foes[0], "NORMAL");
  const stacks = foes.map(v => evil(m, v));
  for (const e of [m, ...allies]) b.timeline.get(e.id).pos = 0;
  setOrbs(b, m, 8);
  const mk = b.trace.length;
  await cast(b, m, "311_03", foes[0]);
  const tr = since(b, mk);
  ok("only the ally still holding a Kind Mask: +30%", near(b.timeline.get(allies[3].id).pos, 3000) && [m, allies[0], allies[1], allies[2]].every(e => b.timeline.get(e.id).pos === 0));
  const atk = m.prop("atk");
  const bonus = 1 + 0.1 * stacks.reduce((x, y) => x + y, 0);
  ok("every marked enemy: one indirect hit, 150% + 10% per mask", foes.every((v, i) => {
    const h = hits(tr, m, v);
    const want = atk * (1.5 + 0.1 * stacks[i]) * bonus * 300 / (300 + v.prop("def"));
    return stacks[i] === 0 ? h.length === 0 : h.length === 1 && h[0].type === "INDIRECT" && Math.abs(h[0].final - want) <= 1;
  }), JSON.stringify({ stacks, final: foes.map(v => hits(tr, m, v)[0]?.final) }));
  ok("a stacked target takes the higher ratio", stacks[2] === 2 && near(hits(tr, m, low)[0].final / hits(tr, m, foes[0])[0].final, 1.7 / 1.6, 1e-3));
  ok("7 masks released again (4 + 3)", allies.every(a => kind(m, a) === 1) && total(foes, v => evil(m, v)) === 3 && evil(m, low) === 1);
  ok("3 onibi paid", tr.some((t: any) => t.t === "ORB_PAY" && t.amount === 3));

  setOrbs(b, m, 0);
  const mk2 = b.trace.length;
  await cast(b, m, "311_03", foes[0]);
  const short = since(b, mk2);
  ok("onibi-short: basic only, masks untouched", short.some((t: any) => t.t === "SKILL_FALLBACK") && !short.some((t: any) => t.reason === "RECALLED") && !!foes[0].statuses.find((s: any) => s.def.id === M.FACELESS_ID));
}
{
  const { b, m, foes } = await match([unit(311, 60000)], FOES());
  ok("alone: all 7 are Evil Masks", total(foes, v => evil(m, v)) === 7 && foes.every(v => evil(m, v) >= 1) && near(m.speed, m.base.spd + 140));
}

sec("[4] Faceless");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  const v = foes[0];
  let mk = b.trace.length;
  await cast(b, m, "311_01", v);
  await cast(b, m, "311_01", v);
  ok("no immediate damage, one Faceless", hits(since(b, mk), m, v).length === 0 && v.statuses.filter((s: any) => s.def.id === M.FACELESS_ID).length === 1);
  await cast(b, allies[0], "202_01", foes[1], "NORMAL");
  mk = b.trace.length;
  await cast(b, v, "203_01", m, "NORMAL");
  const tick = hits(since(b, mk), m, v);
  const want = m.prop("atk") * 1.25 * (1 + m.prop("dmgDealtB")) * 300 / (300 + v.prop("def"));
  ok("125% ATK indirect before the bearer's turn", tick.length === 1 && tick[0].type === "INDIRECT" && Math.abs(tick[0].final - want) <= 1, tick.map((t: any) => t.final) + " / " + want.toFixed(1));
  ok("gone after that turn", !v.statuses.some((s: any) => s.def.id === M.FACELESS_ID));
}

sec("[5] Full battle and AI");
{
  const { b, m } = await match([unit(311, 20000, { spd: 130 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("AI: skill 3 chosen by the KB row", dec.some((x: any) => x.chosen === sk(m, "311_03").name), JSON.stringify(dec[0] ?? {}).slice(0, 260));
  const maxMasks = tr.filter((x: any) => x.t === "STATUS_APPLY" && x.status === M.EVIL_ID).reduce((n: number, x: any) => Math.max(n, x.stacks), 0);
  ok("never more than 7 masks", maxMasks <= 7, String(maxMasks));

  const r = await match(RED(), FOES());
  r.foes[3].hp = r.foes[3].maxHp * 0.25;
  const s1 = sk(r.m, "311_01");
  ok("basic aims at a unit below 30% HP", s1.pickTarget(r.b, r.m, r.b.enemiesOf(0)) === r.foes[3]);
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed, foes } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:311:start:" + m.id) && !b.bus.hasHandler("betting:311:faceless"));
  ok("BASE: no masks, no damage hook", foes.every(v => evil(m, v) === 0) && M.KIT.damageHook!(sk(m, "311_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28i: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
