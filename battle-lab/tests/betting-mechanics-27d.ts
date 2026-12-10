// tests/betting-mechanics-27d.ts — pool kit 樱花妖 267 Sakura (betting-sakura.ts), MAX (betting) mode:
//   Falling Sakura (compiled 125%, <20% HP target), Revival (passive 6% / 9% + self 4% heals, Revival Dance 2 turns:
//   heal x2, +50% RES), Cherry Blossom Storm (dispel 3 buffs, -60% healing, Falling Petals 19% max HP <= 370% ATK,
//   L5 refund), hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-27d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV } = await import(R + "kernel/types.ts");
const { healTarget } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-sakura.ts");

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
const SAK = (extra: any = {}) => unit(267, 40000, extra);
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t27d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => E.isSakura(e));
  return { b, s, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
async function cast(b: any, k: any, id: string, target: any, orbs = 8) {
  const x = sk(k, id);
  b.teams[k.teamId].orbs.orb = orbs;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + x.name, type: "SKILL" }, () => x.execute(b, k, target));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: x, target, type: "NORMAL" }, k);
  return since(b, mk);
}
const turnStart = (b: any, a: any) => dispatch(b, EV.TURN_START, { battle: b, actor: a, type: "NORMAL", turn: b.turn }, a);
const turnEnd = (b: any, a: any, type = "NORMAL") => dispatch(b, EV.TURN_END, { actor: a, type }, a);
const actionEnd = (b: any, a: any, type = "NORMAL") => dispatch(b, EV.ACTION_END, { actor: a, type }, a);
const statusOn = (e: any, id: string) => e.statuses.find((x: any) => x.def.id === id);
const ALLIES = () => [SAK(), unit(237, 40000), unit(201, 40000)];
const FOES = () => [unit(243, 40000), unit(210, 40000), unit(262, 40000)];
const sealDef = markDef({ id: "t27d:seal", name: "压制(test)", category: "DEBUFF_STATE" as any, suppressPassive: true, desc: "test seal" }, StatusBook);
const stunDef = markDef({ id: "t27d:stun", name: "眩晕(test)", category: "DEBUFF_STATE" as any, preventsAction: true, desc: "test stun" }, StatusBook);
const buffDef = (i: number) => markDef({ id: "t27d:buff" + i, name: "增益(test)" + i, category: "BUFF_STATE" as any, dispellable: true, desc: "test buff " + i }, StatusBook);
const orbsOf = (b: any, t: number) => b.teams[t].orbs.current;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["267_01", "267_02", "267_03"].every(id => bettingKitSkillOf(id)?.module === "betting-sakura.ts"));
  ok("hand-written AI rule registered", bettingAiRuleOf(267) === "betting-sakura.ts" && !!E.KIT.ruleSkill);
  const { b, s, installed } = await match(ALLIES(), FOES());
  ok("installed once for Sakura", installed.length === 1 && installed[0].entityId === s.id);
  E.KIT.install!(b, b.allEntities());
  ok("second install keeps the handlers (idempotent)", b.bus.hasHandler("betting:267:action:" + s.id) && b.bus.hasHandler("betting:267:turn:" + s.id) && b.bus.hasHandler("betting:267:petals"));
  ok("Falling Sakura compiled 125% kept", sk(s, "267_01").ir.damage?.[0]?.ratioMax === 125);
  ok("Revival costs 2, no compiled cast heal, Dance slot condition-only",
    sk(s, "267_02").ir.orb?.cost === 2 && sk(s, "267_02").ir.heal.length === 0 && (sk(s, "267_02").ir.statusRefConditionOnly ?? []).includes(0));
  ok("Cherry Blossom Storm costs 3, compiled dispel removed, Petals slot condition-only",
    sk(s, "267_03").ir.orb?.cost === 3 && sk(s, "267_03").ir.purge.length === 0 && (sk(s, "267_03").ir.statusRefConditionOnly ?? []).includes(0));
}

sec("[1] Falling Sakura: 125%, <20% HP target first");
{
  const { b, s, foes } = await match(ALLIES(), FOES());
  const tr = await cast(b, s, "267_01", foes[1]);
  const rows = tr.filter((t: any) => t.t === "DAMAGE" && t.src === s.id);
  ok("one hit, base 125% ATK", rows.length === 1 && rows[0].dst === foes[1].id && near(rows[0].breakdown.base, 3750), JSON.stringify(rows.map((r: any) => r.breakdown?.base)));
  foes[2].hp = foes[2].maxHp * 0.1;
  const pick = sk(s, "267_01").pickTarget?.(b, s, b.enemiesOf(s.teamId));
  ok("KB target: enemy below 20% HP picked", pick?.id === foes[2].id, String(pick?.id));
}

sec("[2] Revival passive heals");
{
  const { b, s, team, foes } = await match(ALLIES(), FOES());
  const a = team[1];
  const H = a.maxHp, S = s.maxHp;
  a.hp = 10000; s.hp = 20000;
  await turnEnd(b, a);
  ok("ally turn end: ally +9% of its max HP", near(a.hp, 10000 + 0.09 * H), String(a.hp));
  ok("ally turn end: Sakura +4% of her max HP", near(s.hp, 20000 + 0.04 * S), String(s.hp));
  a.hp = 10000; s.hp = 20000;
  await actionEnd(b, a, "NORMAL");
  ok("action end of a turn: no extra heal (turn end handles it)", a.hp === 10000 && s.hp === 20000);
  await actionEnd(b, a, "PSEUDO_TURN");
  ok("non-turn action (pseudo turn): ally +6%, no self heal", near(a.hp, 10000 + 0.06 * H) && s.hp === 20000, a.hp + " / " + s.hp);
  a.hp = 10000;
  await turnEnd(b, s);
  ok("her own turn end: nothing", a.hp === 10000 && s.hp === 20000);
  await turnEnd(b, foes[0]);
  ok("enemy turn end: nothing", a.hp === 10000 && s.hp === 20000);
  s.addStatus(stunDef, foes[0].id, 1, 2, [], 1);
  await turnEnd(b, a);
  ok("Sakura cannot act: nothing", a.hp === 10000 && s.hp === 20000);
  s.statuses.filter((x: any) => x.def.id === stunDef.id).forEach((x: any) => s.expireStatus(x));
  s.addStatus(sealDef, foes[0].id, 1, 2, [], 1);
  await turnEnd(b, a);
  ok("passive sealed: nothing", a.hp === 10000 && s.hp === 20000);
  s.statuses.filter((x: any) => x.def.id === sealDef.id).forEach((x: any) => s.expireStatus(x));
  await turnEnd(b, a);
  ok("seal lifted: heals again", near(a.hp, 10000 + 0.09 * H), String(a.hp));
  // tips_11: a second Sakura on the same side adds nothing.
  const two = await match([SAK(), SAK(), unit(237, 40000)], FOES());
  ok("two Sakuras on a side: one passive", two.installed.length === 1);
  const al = two.team[2];
  al.hp = 10000;
  await turnEnd(two.b, al);
  ok("two Sakuras: ally healed once (9%)", near(al.hp, 10000 + 0.09 * al.maxHp), String(al.hp));
}

sec("[3] Revival cast: Revival Dance");
{
  const { b, s, team } = await match(ALLIES(), FOES());
  s.hp = 20000;
  const efr0 = s.prop("efr");
  const tr = await cast(b, s, "267_02", s);
  const d = statusOn(s, E.DANCE_ID);
  ok("Revival Dance granted for 2 turns (cast outside her turn)", !!d && d.remaining === 2, String(d?.remaining));
  ok("+50% effect RES", near(s.prop("efr") - efr0, 0.5), String(s.prop("efr") - efr0));
  ok("no compiled cast heal on herself", s.hp === 20000 && !tr.some((t: any) => t.t === "HEAL" && t.src === s.id), String(s.hp));
  ok("2 onibi paid", orbsOf(b, 0) === 6, String(orbsOf(b, 0)));
  ok("undispellable mark", d?.def?.dispellable === false && String(d?.def?.category) === "BUFF_MARK");
  const a = team[1];
  a.hp = 10000;
  await turnEnd(b, a);
  ok("Dance: ally turn-end heal doubled (18%)", near(a.hp, 10000 + 0.18 * a.maxHp), String(a.hp));
  ok("Dance: self heal doubled (8%)", near(s.hp, 20000 + 0.08 * s.maxHp), String(s.hp));
  a.hp = 10000;
  await actionEnd(b, a, "PSEUDO_TURN");
  ok("Dance: non-turn action heal doubled (12%)", near(a.hp, 10000 + 0.12 * a.maxHp), String(a.hp));
  // Cast in her own turn: +1 (the casting turn's tick).
  const m2 = await match(ALLIES(), FOES());
  await turnStart(m2.b, m2.s);
  await cast(m2.b, m2.s, "267_02", m2.s);
  ok("cast in her own turn: 3 (covers her next 2 turns)", statusOn(m2.s, E.DANCE_ID)?.remaining === 3, String(statusOn(m2.s, E.DANCE_ID)?.remaining));
  // Onibi short: fallback basic, no Dance.
  const m3 = await match(ALLIES(), FOES());
  await cast(m3.b, m3.s, "267_02", m3.s, 1);
  ok("onibi-short fallback: no Revival Dance", !statusOn(m3.s, E.DANCE_ID));
}

sec("[4] Cherry Blossom Storm");
{
  const { b, s, foes } = await match(ALLIES(), [unit(243, 20000), unit(210, 80000), unit(262, 40000, { efr: 1000 })]);
  for (let i = 0; i < 4; i++) foes[0].addStatus(buffDef(i), foes[0].id, 1, 3, [], 1);
  const tr = await cast(b, s, "267_03", foes[0]);
  ok("no direct damage", !tr.some((t: any) => t.t === "DAMAGE" && t.src === s.id));
  ok("3 buffs dispelled, 1 left", tr.filter((t: any) => t.t === "STATUS_REMOVE" && t.by === "DISPEL" && t.id === foes[0].id).length === 3
    && foes[0].statuses.filter((x: any) => String(x.def.id).startsWith("t27d:buff")).length === 1);
  ok("buffs dispelled => no refund (8 - 3 = 5)", orbsOf(b, 0) === 5, String(orbsOf(b, 0)));
  ok("healing reduction -60% for 2 turns on the uncontested foes", [0, 1].every(i => statusOn(foes[i], E.HEALDOWN_ID)?.remaining === 2 && near(foes[i].prop("healDown"), 0.6)));
  ok("Falling Petals 1 turn on the uncontested foes", [0, 1].every(i => statusOn(foes[i], E.PETALS_ID)?.remaining === 1));
  ok("high-RES foe resists both", !statusOn(foes[2], E.HEALDOWN_ID) && !statusOn(foes[2], E.PETALS_ID));
  foes[0].hp = 10000;
  const healed = await healTarget(b, foes[0], foes[0], 1000);
  ok("heal reduction: 1000 heal -> 400", near(healed, 400), String(healed));
  // Falling Petals ticks at the end of the bearer's turn.
  let mk = b.trace.length;
  await turnEnd(b, foes[0], "PSEUDO_TURN");
  ok("pseudo turn end: no tick", !since(b, mk).some((t: any) => t.t === "DAMAGE" && t.src === s.id));
  mk = b.trace.length;
  await turnEnd(b, foes[0]);
  let rows = since(b, mk).filter((t: any) => t.t === "DAMAGE" && t.src === s.id && t.dst === foes[0].id);
  ok("turn end: indirect 19% of the bearer's max HP (below the cap)", rows.length === 1 && rows[0].type === "INDIRECT" && near(rows[0].breakdown.base, 0.19 * foes[0].maxHp) && 0.19 * foes[0].maxHp < 11100, JSON.stringify(rows.map((r: any) => [r.type, r.breakdown?.base])));
  mk = b.trace.length;
  await turnEnd(b, foes[1]);
  rows = since(b, mk).filter((t: any) => t.t === "DAMAGE" && t.src === s.id && t.dst === foes[1].id);
  ok("80000 HP bearer: capped at 370% ATK (11100)", rows.length === 1 && near(rows[0].breakdown.base, 11100), JSON.stringify(rows.map((r: any) => r.breakdown?.base)));
  // Recast refreshes without doubling the reduction.
  await cast(b, s, "267_03", foes[0]);
  ok("recast: reduction not doubled", near(foes[0].prop("healDown"), 0.6), String(foes[0].prop("healDown")));
  ok("recast: 1 buff dispelled => no refund", orbsOf(b, 0) === 5, String(orbsOf(b, 0)));
  // L5: nothing to dispel => +1 onibi.
  const m2 = await match(ALLIES(), FOES());
  const tr2 = await cast(m2.b, m2.s, "267_03", m2.foes[0]);
  ok("L5: no buff dispelled => 1 onibi refunded (8 - 3 + 1)", orbsOf(m2.b, 0) === 6 && tr2.some((t: any) => t.t === "PASSIVE_PROC" && String(t.skill).endsWith("L5")), String(orbsOf(m2.b, 0)));
  // Onibi short: fallback basic, no Storm effects.
  const m3 = await match(ALLIES(), FOES());
  await cast(m3.b, m3.s, "267_03", m3.foes[0], 2);
  ok("onibi-short fallback: no Petals, no refund", !m3.foes.some((f: any) => statusOn(f, E.PETALS_ID)) && orbsOf(m3.b, 0) === 2, String(orbsOf(m3.b, 0)));
}

sec("[5] AI (hand-written KB rows)");
{
  const { b, s, team } = await match(ALLIES(), FOES());
  const costOf = (x: any) => Number(x?.ir?.orb?.cost ?? x?.cost ?? 0);
  const pick = () => E.KIT.ruleSkill!(b, s, costOf)?.skill?.ir?.id;
  b.teams[0].orbs.orb = 8;
  ok("all allies >= 70% => Cherry Blossom Storm", pick() === "267_03");
  team[1].hp = team[1].maxHp * 0.6;
  ok("an ally < 70% => Revival", pick() === "267_02");
  s.hp = s.maxHp * 0.5; team[1].hp = team[1].maxHp;
  ok("Sakura herself < 70% => Revival", pick() === "267_02");
  E.grantDance(b, s, "test");
  ok("Revival Dance held => no Revival, basic", pick() === "267_01");
  s.statuses.filter((x: any) => x.def.id === E.DANCE_ID).forEach((x: any) => s.expireStatus(x));
  b.teams[0].orbs.orb = 1;
  ok("ally low, 1 onibi => basic", pick() === "267_01");
  s.hp = s.maxHp;
  b.teams[0].orbs.orb = 2;
  ok("all healthy, 2 onibi => basic (Storm unaffordable)", pick() === "267_01");
  const solo = await match([SAK()], FOES());
  solo.s.hp = solo.s.maxHp * 0.3;
  solo.b.teams[0].orbs.orb = 8;
  ok("alone and low => basic (never Revival)", E.KIT.ruleSkill!(solo.b, solo.s, costOf)?.skill?.ir?.id === "267_01");
}

sec("[6] Full battle");
{
  let finished = 0, storms = 0, revivals = 0, heals = 0, ticks = 0, bad = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const { b, s } = await match([SAK({ spd: 125 }), unit(237, 40000), unit(262, 40000), unit(210, 40000, { atk: 6000 })],
      [unit(243, 40000), unit(201, 40000), unit(210, 40000), unit(269, 40000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === s.id);
    storms += dec.filter((t: any) => t.chosen === "樱吹雪").length;
    revivals += dec.filter((t: any) => t.chosen === "复苏").length;
    bad += dec.filter((t: any) => !String(t.rule ?? JSON.stringify(t.rules ?? "")).includes("樱花妖")).length;
    heals += tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.actor === s.id && t.skill === "复苏").length;
    ticks += tr.filter((t: any) => t.t === "DAMAGE" && t.src === s.id && t.type === "INDIRECT").length;
  }
  ok("battles finish", finished === 4, String(finished));
  ok("AI casts Cherry Blossom Storm", storms > 0, String(storms));
  ok("AI casts Revival", revivals > 0, String(revivals));
  ok("every decision comes from the hand-written rule", bad === 0, String(bad));
  ok("passive heals happen", heals > 0, String(heals));
  ok("Falling Petals ticks happen", ticks > 0, String(ticks));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(267, 30000), unit(237, 30000)], [unit(243, 20000)]);
  const s = b.teams[0].members[0];
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handlers", !b.bus.hasHandler("betting:267:action:" + s.id) && !b.bus.hasHandler("betting:267:petals"));
  ok("BASE: no damage hook", E.KIT.damageHook!({ id: "267_03" }) === null);
  ok("BASE: no rule / no coverage entry", E.KIT.ruleSkill!(b, s, () => 0) === null && bettingKitSkillOf("267_02") === null && bettingAiRuleOf(267) === null);
  ok("BASE: afterCast does nothing", (await E.KIT.afterCast!(b, s, { id: "267_02" })) === false && !statusOn(s, E.DANCE_ID));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-27d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
