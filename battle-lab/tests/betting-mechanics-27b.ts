// tests/betting-mechanics-27b.ts — pool kit 嘴平伊之助 387 Inosuke Hashibira (betting-inosuke.ts), MAX (betting) mode:
//   Piercing Thrust (compiled 120%), Spatial Awareness (highest-ATK ally bar up while ahead => +30% bar; turn-start
//   Perception: 15% DR per stack, blocks 1 control per stack then damage dealt -20%; tips_11), Crazed Tearing
//   (2 x 76% on all + chained extra hits by Perception), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-27b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { applyContested, markDef } = await import(R + "compile/betting-shared.ts");
const { flushBarReactions } = await import(R + "compile/betting-bar.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-inosuke.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, tol = 0.01) => Math.abs(a / b - 1) < tol;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
const INO = (extra: any = {}) => unit(387, 40000, extra);
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t27b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const i = b.teams[0].members.find((e: any) => E.isInosuke(e));
  return { b, i, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
async function cast(b: any, k: any, id: string, target: any, orbs = 8) {
  const s = sk(k, id);
  b.teams[k.teamId].orbs.orb = orbs;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, k, target));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: s, target, type: "NORMAL" }, k);
  return since(b, mk);
}
const turnStart = (b: any, a: any) => dispatch(b, EV.TURN_START, { battle: b, actor: a, type: "NORMAL", turn: b.turn }, a);
const turnEnd = (b: any, a: any) => dispatch(b, EV.TURN_END, { battle: b, actor: a, type: "NORMAL" }, a);
const actionEnd = (b: any, a: any) => dispatch(b, EV.ACTION_END, { battle: b, actor: a, type: "NORMAL" }, a);
const dmgRows = (tr: any[], src: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src);
async function hit(b: any, src: any, dst: any, base: number) {
  const mk = b.trace.length;
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  return { r, tr: since(b, mk) };
}
const dmgOf = (tr: any[], dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.dst === dst).reduce((a: number, t: any) => a + Number(t.final), 0);
const statusOn = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const ALLIES = () => [INO(), unit(237, 40000, { atk: 9000 }), unit(262, 40000)];
const FOES = () => [unit(243, 40000, { efh: 1000 }), unit(201, 40000), unit(210, 40000)];
const sealDef = markDef({ id: "t27b:seal", name: "压制(test)", category: "DEBUFF_STATE" as any, suppressPassive: true, desc: "test seal" }, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["387_01", "387_02", "387_03"].every(id => bettingKitSkillOf(id)?.module === "betting-inosuke.ts"));
  ok("no hand-written AI rule (compiled KB row kept)", bettingAiRuleOf(387) === null);
  const { b, i, installed } = await match(ALLIES(), FOES());
  ok("installed once for Inosuke", installed.length === 1 && installed[0].entityId === i.id);
  E.KIT.install!(b, b.allEntities());
  ok("second install keeps the handlers (idempotent)", b.bus.hasHandler("betting:387:perception:" + i.id) && b.bus.hasHandler("betting:387:immune"));
  ok("Piercing Thrust compiled 120% kept", sk(i, "387_01").ir.damage?.[0]?.ratioMax === 120);
  ok("Crazed Tearing costs 3, ratio 76%", sk(i, "387_03").ir.orb?.cost === 3 && sk(i, "387_03").ir.damage?.[0]?.ratioMax === 76);
  ok("IR patches: passive pull removed, Tearing status slots condition-only",
    (sk(i, "387_02").ir.timeline ?? []).length === 0 && [0, 1].every(n => (sk(i, "387_03").ir.statusRefConditionOnly ?? []).includes(n)));
}

sec("[1] Piercing Thrust: 120%");
{
  const { b, i, foes } = await match(ALLIES(), FOES());
  const tr = await cast(b, i, "387_01", foes[1]);
  const rows = dmgRows(tr, i.id);
  ok("one hit on the target, base 120% ATK", rows.length === 1 && rows[0].dst === foes[1].id && near(rows[0].breakdown.base, 3600), JSON.stringify(rows.map((r: any) => r.breakdown?.base)));
}

sec("[2] Perception: turn-start gain, cap 3, 15% DR per stack, sealed");
{
  const { b, i, foes } = await match(ALLIES(), FOES());
  ok("no Perception at battle start", E.perceptionOf(i) === 0);
  const h0 = dmgOf((await hit(b, foes[1], i, 5000)).tr, i.id);
  await turnStart(b, i);
  ok("his turn start => 1 stack (100%, L5)", E.perceptionOf(i) === 1);
  await turnStart(b, foes[1]);
  ok("an enemy turn start gives nothing", E.perceptionOf(i) === 1);
  await turnStart(b, i); await turnStart(b, i); await turnStart(b, i);
  ok("capped at 3 stacks", E.perceptionOf(i) === 3);
  ok("Perception undispellable Buff / Mark", statusOn(i, E.PERC_ID)?.def.dispellable === false && statusOn(i, E.PERC_ID)?.def.category === "BUFF_MARK");
  const h3 = dmgOf((await hit(b, foes[1], i, 5000)).tr, i.id);
  ok("3 stacks: damage taken x0.55", near(h3 / h0, 0.55), (h3 / h0).toFixed(3));
  const { b: b2, i: i2 } = await match(ALLIES(), FOES());
  i2.addStatus(sealDef, i2.id, 1, 5, [], 1);
  await turnStart(b2, i2);
  ok("passive sealed: no gain", E.perceptionOf(i2) === 0);
}

sec("[3] Perception: control block, damage cut");
{
  const { b, i, foes } = await match(ALLIES(), FOES());
  const stun = StatusBook.get("stun");
  ok("stun definition available", !!stun);
  await turnStart(b, i); await turnStart(b, i);
  const base0 = dmgOf(await cast(b, i, "387_01", foes[1]), foes[1].id);
  await actionEnd(b, i);
  const mk = b.trace.length;
  const landed = await applyContested(b, foes[0], i, stun, 1, 1, [], { skill: "test-stun" });
  await actionEnd(b, foes[0]);
  const tr = since(b, mk);
  ok("control blocked (IMMUNE by Perception)", !landed && !statusOn(i, "stun") && tr.some((t: any) => t.t === "IMMUNE" && t.by === E.PERC_ID));
  ok("one stack consumed (2 -> 1)", E.perceptionOf(i) === 1);
  const cut = statusOn(i, E.CUT_ID);
  ok("damage cut applied: -20% dealt, 1 turn, his turns", !!cut && cut.remaining === 1 && cut.def.durationPolicy === "TARGET_TURN" && near(i.prop("dmgDealtB"), -0.2), String(i.prop("dmgDealtB")));
  const dr = i.prop("dmgTakenD");
  ok("damage reduction rebuilt to 15%", near(dr, -0.15), String(dr));
  const base1 = dmgOf(await cast(b, i, "387_01", foes[1]), foes[1].id);
  ok("his damage x0.8 under the cut", near(base1 / base0, 0.8), (base1 / base0).toFixed(3));
  // compiled path: the EV.IMMUNE dispatch syncs at once
  const imm = await applyContested(b, foes[0], i, stun, 1, 1, [], { skill: "test-stun" });
  await dispatch(b, EV.IMMUNE, { target: i, incoming: stun, by: statusOn(i, E.PERC_ID)?.def ?? { id: E.PERC_ID }, kind: "CONTROL" }, i);
  ok("last stack consumed => Perception gone", !imm && E.perceptionOf(i) === 0 && !statusOn(i, E.PERC_ID));
  ok("no damage reduction left", near(1 + i.prop("dmgTakenD"), 1));
  const third = await applyContested(b, foes[0], i, stun, 1, 1, [], { skill: "test-stun" });
  ok("next control lands (no stack left)", third && !!statusOn(i, "stun"));
  // in his own turn: the cut lasts 2
  const { b: b2, i: i2, foes: f2 } = await match(ALLIES(), FOES());
  await turnStart(b2, i2);
  await applyContested(b2, f2[0], i2, stun, 1, 1, [], { skill: "test-stun" });
  await dispatch(b2, EV.SKILL_END, { battle: b2, actor: i2, skill: sk(i2, "387_01"), target: f2[0], type: "NORMAL" }, i2);
  ok("consumed in his own turn => cut lasts 2", statusOn(i2, E.CUT_ID)?.remaining === 2, String(statusOn(i2, E.CUT_ID)?.remaining));
}

sec("[4] Spatial Awareness: highest-ATK ally bar up while ahead => +30%");
{
  const { b, i, team, foes } = await match(ALLIES(), FOES());
  const top = team[1], other = team[2];
  const pos = (e: any) => b.timeline.get(e.id).pos;
  const set = (e: any, p: number) => { b.timeline.get(e.id).pos = p; };
  ok("highest-ATK ally = the 9000 ATK unit", E.highestAtkAlly(b, i)?.id === top.id);
  set(i, 2000); set(top, 5000);
  b.timeline.shift(top.id, 0.1);
  await flushBarReactions(b);
  ok("top ally ahead, bar up => +30% for him", near(pos(i), 2000 + 0.3 * GOAL), String(pos(i)));
  set(i, 6000); set(top, 1000);
  b.timeline.shift(top.id, 0.1);
  await flushBarReactions(b);
  ok("top ally behind => nothing", near(pos(i), 6000), String(pos(i)));
  set(i, 2000); set(other, 5000);
  b.timeline.shift(other.id, 0.1);
  await flushBarReactions(b);
  ok("another ally bar up => nothing", near(pos(i), 2000), String(pos(i)));
  set(i, 1000); set(foes[0], 5000);
  b.timeline.shift(foes[0].id, 0.1);
  await flushBarReactions(b);
  ok("enemy bar up => nothing", near(pos(i), 1000), String(pos(i)));
  i.addStatus(sealDef, i.id, 1, 5, [], 1);
  set(i, 2000); set(top, 5000);
  b.timeline.shift(top.id, 0.1);
  await flushBarReactions(b);
  ok("passive sealed => nothing", near(pos(i), 2000), String(pos(i)));
}

sec("[5] Crazed Tearing: 2 x 76% on all + chained extra hits");
{
  const { b, i, foes } = await match(ALLIES(), FOES());
  let tr = await cast(b, i, "387_03", foes[0]);
  let rows = dmgRows(tr, i.id);
  ok("0 stacks: 2 hits on each of 3 enemies, base 76%", rows.length === 6 && rows.every((r: any) => near(r.breakdown.base, 2280)) && foes.every((f: any) => rows.filter((r: any) => r.dst === f.id).length === 2), String(rows.length));
  ok("no compiled self Perception", !statusOn(i, "3872_1") && E.perceptionOf(i) === 0);
  E.setPerception(i, 3);
  tr = await cast(b, i, "387_03", foes[0]);
  rows = dmgRows(tr, i.id);
  ok("3 stacks: 100% => 5 hits on each enemy", rows.length === 15, String(rows.length));
  ok("casting keeps the stacks", E.perceptionOf(i) === 3);
  const avg = (st: number) => { let s = 0; for (let n = 0; n < 4000; n++) s += E.rollExtraHits(b, st); return s / 4000; };
  ok("1 stack: 60% chained, mean extra ~1.18", Math.abs(avg(1) - 1.176) < 0.08, avg(1).toFixed(3));
  ok("2 stacks: 80% chained, mean extra ~1.95", Math.abs(avg(2) - 1.952) < 0.08, avg(2).toFixed(3));
  ok("0 stacks: never", avg(0) === 0);
  let maxSeen = 0;
  for (let n = 0; n < 500; n++) maxSeen = Math.max(maxSeen, E.rollExtraHits(b, 1));
  ok("at most 3 extra hits", maxSeen === 3, String(maxSeen));
}

sec("[6] AI (compiled KB row) + full battle");
{
  let finished = 0, ult = 0, gains = 0, extras = 0, pulls = 0, blocks = 0, skipped = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const hard = { efh: 150 };
    const { b, i } = await match([INO({ spd: 125 }), unit(237, 40000), unit(262, 40000), unit(210, 40000, { atk: 6000 })],
      [unit(243, 40000, hard), unit(201, 40000, hard), unit(210, 40000, hard), unit(269, 40000, hard)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === i.id);
    ult += dec.filter((t: any) => t.chosen === "伍之牙·狂乱撕扯").length;
    skipped += dec.filter((t: any) => t.chosen !== "伍之牙·狂乱撕扯" && t.rules?.[0]?.affordable === true).length;
    gains += tr.filter((t: any) => t.t === "STACKS" && t.status === E.PERC_ID && t.id === i.id).length;
    extras += tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.actor === i.id && Number(t.extra) > 0).length;
    pulls += tr.filter((t: any) => t.t === "TIMELINE_SHIFT" && t.id === i.id && t.skill === "柒之型·空间感知").length;
    blocks += tr.filter((t: any) => t.t === "IMMUNE" && t.dst === i.id && t.by === E.PERC_ID).length;
  }
  ok("battles finish", finished === 4, String(finished));
  ok("AI casts Crazed Tearing", ult > 0, String(ult));
  ok("never skips an affordable Crazed Tearing", skipped === 0, String(skipped));
  ok("Perception gained", gains > 0, String(gains));
  ok("extra hits happen", extras > 0, String(extras));
  ok("bar pulls happen", pulls > 0, String(pulls));
  console.log("    (controls blocked by Perception: " + blocks + ")");
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(387, 30000)], [unit(237, 20000)]);
  const i = b.teams[0].members[0];
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handlers", !b.bus.hasHandler("betting:387:perception:" + i.id) && !b.bus.hasHandler("betting:387:immune"));
  ok("BASE: no damage hook", E.KIT.damageHook!({ id: "387_03" }) === null);
  ok("BASE: no coverage entry", bettingKitSkillOf("387_02") === null);
  await turnStart(b, i);
  ok("BASE: no Perception", E.perceptionOf(i) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-27b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
