// tests/betting-mechanics-26j.ts — pool kit 鬼使白 210 Shiro Mujou (betting-shiro-mujou.ts), MAX (betting) mode:
//   Living Dead (120% + 100% base −40% healing 2 bearer turns, no doubling), Shinigami's Death Claim (3 × 32% on every
//   enemy, per-hit Lv.4 Poison, Life Taker 182% indirect at the bearer's turn end for 2 turns, Poison −40 DEF per stack
//   on indirect damage), Soul Hunt (enemy death +50% bar, sealed by passive suppression; cast: imps at dead enemy
//   positions 30% HP / 90% ATK, revive blocked, sacrifice for 100% indirect on all), KB AI (compiled), full battle;
//   BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26j.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage, healTarget } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-shiro-mujou.ts");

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
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26j" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => E.isShiroMujou(e));
  return { b, s, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, orbs = 8) => {
  if (orbs > 0) gainOrbs(b, e, e.teamId, orbs, "test");
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgBy = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const ev = async (b: any, code: string, actor: any) => {
  await b.bus.dispatch(code, { actor, type: "NORMAL" }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const hit = async (b: any, src: any, dst: any, base: number) => { const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type: DamageType.NORMAL } as any); await b.drainEvents(); return r; };
const kill = async (b: any, src: any, dst: any) => hit(b, src, dst, 1e9);
const st = (v: any, id: string) => v.statuses.filter((x: any) => x.def.id === id);
const sealDef = () => markDef({ id: "t26j:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
const defMul = (def: number) => 300 / (300 + Math.max(0, def));
const amount = (t: any) => Number(t.final ?? t.applied ?? t.amount ?? t.value ?? 0);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 900000), weak(202, 900000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["210_01", "210_02", "210_03"].every(id => bettingKitSkillOf(id)?.module === "betting-shiro-mujou.ts"));
  ok("no hand-written AI rule (KB rule compiled correctly)", bettingAiRuleOf(210) === null && !E.KIT.ruleSkill);
  const p: any = M7_PATCHES;
  ok("patches: 210_02 damage/timeline removed, 210_03 status slots condition-only",
    Array.isArray(p["210_02"]?.patch?.damage) && p["210_02"].patch.damage.length === 0 && p["210_02"].patch.timeline.length === 0
    && JSON.stringify(p["210_03"]?.patch?.statusRefConditionOnly) === "[0,1]");
  const { b, s, installed } = await match([unit(210, 20000), unit(203, 20000)], FOES());
  ok("installed once for Shiro Mujou", installed.length === 1 && installed[0].entityId === s.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:210:kill-bar:" + s.id) && b.bus.hasHandler("betting:210:life-taker"));
  ok("IR: 210_01 120%, 210_02 cost 1 no damage / timeline, 210_03 cost 3",
    sk(s, "210_01").ir.damage[0].ratioMax === 120 && sk(s, "210_02").cost === 1 && sk(s, "210_02").ir.damage.length === 0
    && (sk(s, "210_02").ir.timeline ?? []).length === 0 && sk(s, "210_03").cost === 3);
}

sec("[1] Living Dead: 120% + −40% healing received");
{
  const { b, s, foes } = await match([unit(210, 20000)], FOES());
  const v = foes[0];
  let m = b.trace.length;
  await cast(b, s, "210_01", v, 0);
  const d = dmgBy(b, m, s);
  ok("one hit, 120% ATK", d.length === 1 && near(amount(d[0]), 3000 * 1.2 * defMul(400)), String(amount(d[0])));
  const hd = st(v, E.HEALDOWN_ID);
  ok("healing reduction landed, 40%, 2 turns", hd.length === 1 && near(v.prop("healDown"), 0.4) && hd[0].remaining === 2, JSON.stringify({ n: hd.length, p: v.prop("healDown"), r: hd[0]?.remaining }));
  v.hp = v.maxHp - 100000;
  const before = v.hp;
  await healTarget(b, v, v, 10000);
  ok("a 10000 heal restores 6000", near(v.hp - before, 6000), String(v.hp - before));
  await cast(b, s, "210_01", v, 0);
  ok("recast refreshes, never doubles", st(v, E.HEALDOWN_ID).length === 1 && near(v.prop("healDown"), 0.4), String(v.prop("healDown")));
  const { b: b2, s: s2, foes: f2 } = await match([unit(210, 20000)], [weak(203, 900000, { efr: 100 })]);
  m = b2.trace.length;
  await cast(b2, s2, "210_01", f2[0], 0);
  ok("effect RES contests it", st(f2[0], E.HEALDOWN_ID).length === 0 && since(b2, m).some((t: any) => t.t === "STATUS_RESIST" || t.t === "RESIST" || /RESIST/.test(t.t)));
}

sec("[2] Shinigami's Death Claim: hits, Poison, Life Taker");
{
  const { b, s, foes } = await match([unit(210, 20000)], FOES());
  const m = b.trace.length;
  await cast(b, s, "210_03", foes[0]);
  const d = dmgBy(b, m, s);
  ok("3 hits on each of 3 enemies, 32% each, no immediate 182% hit",
    d.length === 9 && d.every((t: any) => near(amount(t), 3000 * 0.32 * defMul(400))), d.map(amount).join(","));
  ok("each enemy: 3 Poisons, −10% SPD once", foes.every(v => E.poisonsOn(v) === 3) && foes.every(v => near(v.prop("spd"), 45)), foes.map(v => E.poisonsOn(v) + "/" + v.prop("spd")).join(" "));
  ok("Life Taker on every enemy, 2 turns, no compiled 99_1 / 2104_1", foes.every(v => st(v, E.LIFE_TAKER_ID).length === 1 && st(v, E.LIFE_TAKER_ID)[0].remaining === 2)
    && !since(b, m).some((t: any) => t.t === "STATUS_APPLY" && (t.status === "99_1" || t.status === "2104_1")));
  const v = foes[1];
  let mk = b.trace.length;
  await ev(b, EV.TURN_END, v);
  const tick = dmgBy(b, mk, s).filter((t: any) => t.dst === v.id);
  ok("bearer turn end: 182% indirect, 3 Poisons = −120 DEF", tick.length === 1 && near(amount(tick[0]), 3000 * 1.82 * defMul(400 - 120)), String(amount(tick[0] ?? {})));
  for (const x of st(v, E.POISON_ID)) v.expireStatus(x);
  mk = b.trace.length;
  await ev(b, EV.TURN_END, v);
  const tick2 = dmgBy(b, mk, s).filter((t: any) => t.dst === v.id);
  ok("without Poison: plain DEF", tick2.length === 1 && near(amount(tick2[0]), 3000 * 1.82 * defMul(400)), String(amount(tick2[0] ?? {})));
  mk = b.trace.length;
  await b.bus.dispatch(EV.TURN_END, { actor: v, type: "PSEUDO_TURN" }, v.id, v.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
  ok("pseudo turn: no tick", dmgBy(b, mk, s).length === 0);
  mk = b.trace.length;
  await ev(b, EV.TURN_END, s);
  ok("Shiro's own turn end: no tick on enemies", dmgBy(b, mk, s).length === 0);
  s.hp = 0; s.alive = false;
  mk = b.trace.length;
  await ev(b, EV.TURN_END, foes[2]);
  ok("ticks after Shiro's death", dmgBy(b, mk, s).filter((t: any) => t.dst === foes[2].id).length === 1);
}

sec("[3] Soul Hunt passive: enemy death +50% bar");
{
  const { b, s, allies, foes } = await match([unit(210, 20000), unit(203, 20000)], FOES());
  let m = b.trace.length;
  await kill(b, allies[1], foes[0]);
  const sh = since(b, m).filter((t: any) => t.t === "TIMELINE_SHIFT" && t.id === s.id && t.skill === "魂狩");
  ok("enemy defeated ⇒ +50% bar", sh.length === 1 && sh[0].percent === 0.5);
  m = b.trace.length;
  await kill(b, foes[1], allies[1]);
  ok("ally defeated ⇒ nothing", !since(b, m).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === s.id));
  s.addStatus(sealDef(), foes[2].id, 1, 5, [], 1);
  m = b.trace.length;
  await kill(b, s, foes[1]);
  ok("sealed by passive suppression", !since(b, m).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === s.id));
}

sec("[4] Soul Hunt cast: imps");
{
  const { b, s, allies, foes } = await match([unit(210, 20000), unit(203, 20000)], FOES());
  let m = b.trace.length;
  await cast(b, s, "210_02", foes[0]);
  ok("no dead enemy: no imp, no damage", (b.teams[0].summons ?? []).length === 0 && dmgBy(b, m, s).length === 0);
  await kill(b, allies[1], foes[0]);
  m = b.trace.length;
  await cast(b, s, "210_02", foes[1]);
  const imps = (b.teams[0].summons as any[]).filter((x: any) => x.alive && E.isImp(x));
  ok("one imp at the dead enemy's position, no cast damage", imps.length === 1 && dmgBy(b, m, s).length === 0);
  const imp = imps[0];
  ok("imp: 30% HP, 90% ATK", imp && near(imp.maxHp, s.base.hp * 0.3) && near(imp.prop("atk"), 3000 * 0.9), JSON.stringify({ hp: imp?.maxHp, atk: imp?.prop("atk") }));
  ok("occupied enemy cannot be revived", foes[0].reviveBlocked === true && (await b.revive(foes[0], 1000)) === false && !foes[0].alive);
  await cast(b, s, "210_02", foes[1]);
  ok("recast: the occupied position gets no second imp", (b.teams[0].summons as any[]).filter((x: any) => x.alive && E.isImp(x)).length === 1);
  m = b.trace.length;
  await ev(b, EV.TURN_START, imp);
  const d = dmgBy(b, m, imp);
  ok("imp turn: 90%-ATK indirect on each living enemy", d.length === 2 && d.every((t: any) => near(amount(t), 2700 * defMul(400))), d.map(amount).join(","));
  ok("imp sacrificed, revive unblocked", !imp.alive && since(b, m).some((t: any) => t.t === "SUMMON_REMOVE" && t.summon === imp.id) && foes[0].reviveBlocked === false);
}

sec("[5] Full battle (KB AI compiled)");
{
  const { b, s } = await match([unit(210, 30000, { spd: 150 }), unit(203, 30000), unit(205, 30000)],
    [unit(203, 30000, { atk: 4000 }), unit(205, 30000, { atk: 4000 }), unit(202, 30000, { atk: 4000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === s.id);
  ok("AI: Death Claim when affordable, else Living Dead", dec.length > 0 && dec.every((d: any) => d.chosen === "无常夺命" || d.chosen === "活死人")
    && dec.some((d: any) => d.chosen === "无常夺命"), dec.map((d: any) => d.chosen).join(","));
  ok("Poison / Life Taker / healing reduction applied to enemies only", [E.POISON_ID, E.LIFE_TAKER_ID].every(id => tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === id))
    && tr.filter((t: any) => t.t === "STATUS_APPLY" && [E.POISON_ID, E.LIFE_TAKER_ID, E.HEALDOWN_ID].includes(t.status)).every((t: any) => t.dst >= 200));
  ok("Life Taker ticked", tr.some((t: any) => t.t === "DAMAGE" && t.src === s.id && t.type === DamageType.INDIRECT) || tr.some((t: any) => t.t === "DAMAGE" && t.src === s.id && /tick/.test(String(t.tag ?? t.skillTag ?? ""))));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, s, installed, foes } = await match([unit(210, 900000)], FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:210:kill-bar:" + s.id) && !b.bus.hasHandler("betting:210:life-taker"));
  ok("BASE: hooks inert", E.KIT.damageHook!({ id: "210_03" }) === null && E.KIT.afterCast!(b, s, { id: "210_02" }) === false);
  const m = b.trace.length;
  await cast(b, s, "210_01", foes[0]);
  ok("BASE: one hit, no healing reduction", dmgBy(b, m, s).length === 1 && st(foes[0], E.HEALDOWN_ID).length === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26j: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
