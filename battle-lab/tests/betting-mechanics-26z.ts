// tests/betting-mechanics-26z.ts — pool kit 白藏主 316 Hakuzosu (betting-hakuzosu316.ts), MAX (betting) mode:
//   Flame Shadow (125% + Residual Flame ATK -10%), Vow of Protection (Fox Shadow: Guard 40% absorb / pool 10% of his max
//   HP, L3 counter + Crit -30%, L5 SPD / RES by Guard count, tips_11), Dream Mountain Fox Shadow (barrier 2 own turns,
//   single-target / indirect damage -50%), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26z.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-hakuzosu316.ts");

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
const HAKU = (extra: any = {}) => unit(316, 40000, extra);
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26z" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const h = b.teams[0].members.find((e: any) => E.isHakuzosu(e));
  return { b, h, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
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
async function hit(b: any, src: any, dst: any, base: number, type = DamageType.NORMAL) {
  const mk = b.trace.length;
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type });
  await b.drainEvents();
  return { r, tr: since(b, mk) };
}
const statusOn = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const ALLIES = () => [HAKU(), unit(237, 40000), unit(262, 40000)];
const FOES = () => [unit(243, 40000), unit(201, 40000), unit(210, 40000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["316_01", "316_02", "316_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hakuzosu316.ts"));
  ok("no hand-written AI rule (compiled KB row kept)", bettingAiRuleOf(316) === null);
  const { b, h, installed } = await match(ALLIES(), FOES());
  ok("installed once for Hakuzosu", installed.length === 1 && installed[0].entityId === h.id);
  E.KIT.install!(b, b.allEntities());
  ok("second install keeps the handlers (idempotent)", b.bus.hasHandler("betting:316:guards:" + h.id) && b.bus.hasHandler("betting:316:before-damage") && b.bus.hasHandler("betting:316:barrier-tick:" + h.id));
  ok("Flame Shadow compiled 125% kept", sk(h, "316_01").ir.damage?.[0]?.ratioMax === 125);
  ok("Dream Mountain Fox Shadow costs 3, compiled field removed", sk(h, "316_03").ir.orb?.cost === 3 && !sk(h, "316_03").ir.field);
}

sec("[1] Flame Shadow: 125% + Residual Flame");
{
  const { b, h, foes } = await match(ALLIES(), FOES());
  const atk0 = foes[0].prop("atk");
  const tr = await cast(b, h, "316_01", foes[0], 0);
  const d = dmgRows(tr, h.id);
  ok("one hit of 125% ATK on the target", d.length === 1 && d[0].dst === foes[0].id && near(d[0].breakdown.base, h.prop("atk") * 1.25), String(d[0]?.breakdown?.base));
  const st = statusOn(foes[0], E.FLAME_ID);
  ok("Residual Flame landed (debuff, 1 turn)", !!st && st.def.category === StatusCategory.DEBUFF_STATE && st.remaining === 1, st ? String(st.remaining) : "none");
  ok("ATK -10%", near(foes[0].prop("atk"), atk0 * 0.9, 0.001), foes[0].prop("atk") + " vs " + atk0);
  ok("compiled 3161_1 slot not applied", !foes[0].statuses.some((s: any) => s.def.id === "3161_1"));
  await cast(b, h, "316_01", foes[0], 0);
  ok("re-applied: refreshed, not stacked", foes[0].statuses.filter((s: any) => s.def.id === E.FLAME_ID).length === 1 && near(foes[0].prop("atk"), atk0 * 0.9, 0.001));
}
{
  const { b, h, foes } = await match(ALLIES(), [unit(243, 40000, { efr: 1000 })]);
  const tr = await cast(b, h, "316_01", foes[0], 0);
  ok("1000% RES target: Residual Flame resisted", !statusOn(foes[0], E.FLAME_ID) && tr.some((t: any) => /RESIST/.test(t.t)), tr.filter((t: any) => /RESIST|MISS/.test(t.t)).map((t: any) => t.t).join());
}

sec("[2] Vow of Protection: Guards, absorption, break counter, L5");
{
  const { b, h, team, foes } = await match(ALLIES(), FOES());
  const spd0 = h.base.spd, efr0 = h.base.efr ?? 0;
  ok("L5 with no Guard: +60 SPD", h.prop("spd") === spd0 + 60, h.prop("spd") + " vs " + spd0);
  ok("L5 with no Guard: +60% RES", near(h.prop("efr") - efr0, 0.6, 0.001), String(h.prop("efr")));
  await turnEnd(b, foes[0]);
  ok("an enemy turn end: no Guard", team.every((m: any) => !E.guardOf(m)));
  await turnEnd(b, h);
  ok("his turn end: both other allies guarded, not himself", !!E.guardOf(team[1], h) && !!E.guardOf(team[2], h) && !E.guardOf(h));
  ok("pool = 10% of his max HP", near(E.guardPoolLeft(team[1]), h.maxHp * 0.1), E.guardPoolLeft(team[1]) + " vs " + h.maxHp);
  ok("L5 with 2 Guards: +40 SPD / +40% RES", h.prop("spd") === spd0 + 40 && near(h.prop("efr") - efr0, 0.4, 0.001), h.prop("spd") + " / " + h.prop("efr"));
  ok("Guard is a buff mark, undispellable", statusOn(team[1], E.GUARD_ID).def.category === StatusCategory.BUFF_MARK && !statusOn(team[1], E.GUARD_ID).def.dispellable);
  const hp0 = team[1].hp;
  let x = await hit(b, foes[0], team[1], 1000, DamageType.FIXED);
  const ab = x.tr.find((t: any) => t.t === "GUARD_ABSORB");
  ok("absorbs 40% of a hit", !!ab && ab.absorbed === 400 && near(hp0 - team[1].hp, 600), JSON.stringify(ab) + " lost " + (hp0 - team[1].hp));
  ok("pool lowered", near(E.guardPoolLeft(team[1]), h.maxHp * 0.1 - 400));
  const left = E.guardPoolLeft(team[1]);
  x = await hit(b, foes[0], team[1], 100000, DamageType.FIXED);
  ok("big hit: absorbs only what is left", x.tr.some((t: any) => t.t === "GUARD_ABSORB" && Math.abs(t.absorbed - left) <= 1));
  ok("Guard broken", !E.guardOf(team[1]) && x.tr.some((t: any) => t.status === E.GUARD_ID && t.by === "BROKEN"));
  ok("L5 after the break: +50 SPD", h.prop("spd") === spd0 + 50, String(h.prop("spd")));
  ok("counter waits for the end of the action", !x.tr.some((t: any) => t.t === "COUNTER"));
  // second Guard broken by the same source in the same action ⇒ still one counter
  await hit(b, foes[0], team[2], 100000, DamageType.FIXED);
  const mk = b.trace.length;
  await actionEnd(b, foes[0]);
  const tr = since(b, mk);
  const c = tr.filter((t: any) => t.t === "COUNTER" && t.actor === h.id);
  ok("one counter on the damage source for two Guards", c.length === 1 && c[0].target === foes[0].id, String(c.length));
  const cd = dmgRows(tr, h.id);
  ok("counter = 10% of his max HP", cd.length === 1 && cd[0].dst === foes[0].id && near(cd[0].breakdown.base, h.maxHp * 0.1), String(cd[0]?.breakdown?.base));
  const cr = statusOn(foes[0], E.CRIT_DOWN_ID);
  ok("Crit -30% on the source", !!cr && cr.effects.some((f: any) => f.prop === "cri" && f.value === -0.3));
  ok("all Guards gone: L5 back to +60 SPD", h.prop("spd") === spd0 + 60);
  // re-grant, break again: crit-down refreshed, not stacked
  await turnEnd(b, h);
  await hit(b, foes[0], team[1], 100000, DamageType.FIXED);
  await actionEnd(b, foes[0]);
  const crs = foes[0].statuses.filter((s: any) => s.def.id === E.CRIT_DOWN_ID);
  ok("Crit -30% not stackable", crs.length === 1 && crs[0].effects.length === 1, crs.map((s: any) => s.effects.length).join());
  await turnStart(b, h);
  ok("his turn start: his Guards end", team.every((m: any) => !E.guardOf(m)));
}
{
  const { b, h, team, foes } = await match(ALLIES(), FOES());
  await turnEnd(b, h);
  const stun = markDef({ id: "t26z:stun", name: "stun", category: StatusCategory.DEBUFF_STATE, durationPolicy: "GLOBAL", preventsAction: true, desc: "test stun" }, StatusBook);
  h.addStatus(stun, foes[0].id, 1, 5, [], 1);
  await hit(b, foes[0], team[1], 100000, DamageType.FIXED);
  const mk = b.trace.length;
  await actionEnd(b, foes[0]);
  const tr = since(b, mk);
  ok("controlled: no counter", !tr.some((t: any) => t.t === "COUNTER") && tr.some((t: any) => t.t === "COUNTER_SKIPPED" && t.reason === "CONTROLLED"));
}
{
  const { b, h, team, foes } = await match(ALLIES(), FOES());
  await turnEnd(b, h);
  await hit(b, team[2], team[1], 100000, DamageType.FIXED);
  const mk = b.trace.length;
  await actionEnd(b, team[2]);
  ok("Guard broken by an ally: no counter", !since(b, mk).some((t: any) => /COUNTER/.test(t.t)));
  void foes;
}
{
  const { b, h, team, foes } = await match(ALLIES(), FOES());
  const seal = markDef({ id: "t26z:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, durationPolicy: "GLOBAL", suppressPassive: true, desc: "test seal" }, StatusBook);
  h.addStatus(seal, foes[0].id, 1, 5, [], 1);
  await turnEnd(b, h);
  ok("passive sealed: no Guard", team.every((m: any) => !E.guardOf(m)));
  ok("passive sealed: no L5 bonus", E.vowSteps(h) === 0 && h.prop("spd") === h.base.spd);
}
{
  const { b, h, team } = await match([HAKU(), HAKU(), unit(237, 40000)], FOES());
  const hs = team.filter((m: any) => E.isHakuzosu(m));
  await turnEnd(b, hs[1]);
  ok("tips_11: the second Hakuzosu of a team grants no Guard", team.every((m: any) => !E.guardOf(m)));
  await turnEnd(b, hs[0]);
  ok("tips_11: the first one does (also on the other Hakuzosu)", !!E.guardOf(hs[1], hs[0]) && !!E.guardOf(team[2], hs[0]));
  void h;
}

sec("[3] Dream Mountain Fox Shadow: barrier");
{
  const { b, h, team, foes } = await match(ALLIES(), FOES());
  const base = (await hit(b, foes[1], team[1], 2000)).r.final;
  const tr = await cast(b, h, "316_03", foes[0]);
  ok("barrier opened", !!E.barrierOf(b, h.teamId) && tr.some((t: any) => t.t === "FIELD_ENTER" && t.name === E.BARRIER_NAME));
  ok("no damage dealt by the cast", dmgRows(tr, h.id).length === 0);
  const cut = (await hit(b, foes[1], team[1], 2000)).r.final;
  ok("single-target damage -50%", near(cut, base * 0.5), cut + " vs " + base);
  const self = (await hit(b, foes[1], h, 2000)).r.final;
  ok("on himself too", near(self, base * 0.5), String(self));
  const ind0 = 1000;
  const ind = (await hit(b, foes[1], team[2], ind0, DamageType.INDIRECT)).r.final;
  ok("indirect damage -50%", ind < 1000 && near(ind, (await (async () => { const m = await match(ALLIES(), FOES()); return (await hit(m.b, m.foes[1], m.team[2], ind0, DamageType.INDIRECT)).r.final; })()) * 0.5), String(ind));
  const fx = (await hit(b, foes[1], team[1], 1000, DamageType.FIXED)).r.final;
  ok("FIXED damage not cut", near(fx, 1000), String(fx));
  // AoE: Yamawaro's 3-hit all-enemy skill is not cut
  const aoe = await cast(b, foes[0], "243_03", h);
  const rows = aoe.filter((t: any) => t.t === "DAMAGE" && t.src === foes[0].id);
  ok("all-enemy hits not cut", rows.length > 0 && !aoe.some((t: any) => t.t === "FIELD_DAMAGE_CUT"), rows.length + " hits");
  // duration: 2 of his own turn ends after the casting turn
  await turnEnd(b, h);
  ok("casting turn end does not count", !!E.barrierOf(b, h.teamId));
  b.turn++;
  await turnEnd(b, foes[0]);
  await turnEnd(b, h);
  ok("after 1 own turn: still up", !!E.barrierOf(b, h.teamId));
  b.turn++;
  await turnEnd(b, h);
  ok("after 2 own turns: closed", !E.barrierOf(b, h.teamId));
  ok("afterCast ignores the basic (onibi-short fallback opens nothing)", (await E.KIT.afterCast!(b, h, { id: "316_01" })) === false);
}
{
  const { b, h, team, foes } = await match(ALLIES(), FOES());
  await cast(b, h, "316_03", foes[0]);
  await turnEnd(b, h);
  await dealDamage(b, { source: foes[0], target: h, base: 1e9, rate: 1, type: DamageType.FIXED });
  await b.drainEvents();
  ok("his death closes the barrier", !h.alive && !E.barrierOf(b, h.teamId));
  ok("his death removes his Guards", team.every((m: any) => !E.guardOf(m)));
}

sec("[4] AI (compiled KB row) + full battle");
{
  let finished = 0, barriers = 0, recastWhileUp = 0, condFalse = 0, guards = 0, absorbs = 0, counters = 0, cuts = 0, flames = 0;
  // Seeds 5-8: he covers the lowest other ally all the time, so Guards break only when they are small (10% of his HP) and the
  // allies are sturdy and attacked first.
  for (let seed = 1; seed <= 8; seed++) {
    const red = seed <= 4 ? [HAKU({ spd: 120 }), unit(237, 40000), unit(262, 40000)]
      : [unit(237, 120000), unit(262, 120000), HAKU({ spd: 120, hp: 12000 })];
    const hard = { atk: 25000 };
    const { b, h } = await match(red, [unit(243, 40000, hard), unit(201, 40000, hard), unit(210, 40000, hard), unit(269, 40000, hard)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    barriers += tr.filter((t: any) => t.t === "FIELD_ENTER" && t.name === E.BARRIER_NAME).length;
    const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === h.id);
    condFalse += dec.filter((t: any) => t.rules?.[0]?.cond === false && t.chosen === "炎影").length;
    recastWhileUp += dec.filter((t: any) => t.chosen === "梦山狐影" && t.rules?.[0]?.cond === false).length;
    guards += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.GUARD_ID).length;
    absorbs += tr.filter((t: any) => t.t === "GUARD_ABSORB").length;
    counters += tr.filter((t: any) => t.t === "COUNTER" && t.actor === h.id).length;
    cuts += tr.filter((t: any) => t.t === "FIELD_DAMAGE_CUT").length;
    flames += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.FLAME_ID).length;
  }
  ok("battles finish", finished === 8, String(finished));
  ok("barrier opened", barriers > 0, String(barriers));
  ok("barrier up ⇒ AI uses Flame Shadow", condFalse > 0, String(condFalse));
  ok("never recast while the barrier is up", recastWhileUp === 0, String(recastWhileUp));
  ok("Guards granted", guards > 0, String(guards));
  ok("Guards absorb", absorbs > 0, String(absorbs));
  ok("barrier cuts damage", cuts > 0, String(cuts));
  ok("Residual Flame applied", flames > 0, String(flames));
  ok("L3 counters happen", counters > 0, String(counters));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(316, 30000)], [unit(237, 20000)]);
  const h = b.teams[0].members[0];
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handlers", !b.bus.hasHandler("betting:316:guards:" + h.id) && !b.bus.hasHandler("betting:316:before-damage"));
  ok("BASE: afterCast ignored", (await E.KIT.afterCast!(b, h, { id: "316_03" })) === false);
  ok("BASE: no damage hook", E.KIT.damageHook!({ id: "316_01" }) === null);
  ok("BASE: no coverage entry", bettingKitSkillOf("316_02") === null);
  ok("BASE: no L5 bonus", E.vowSteps(h) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26z: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
