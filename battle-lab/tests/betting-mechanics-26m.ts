// tests/betting-mechanics-26m.ts — pool kit 缚骨清姬 352 Lovebound Kiyohime (betting-lovebound-kiyohime.ts), MAX mode:
//   Heart Entwined (100%, per-attack Lv.5 Poison / −50 DEF max 500), Bone Corrosion (Grudge, Serpent Spirit 200% +
//   Grudge Flame, L2 bar, L3 strike on summon, L4 −40% taken, L5 strike after the bearer's turn, return: controls
//   removed, 40% attributes absorbed, Scorching Love and Grudge; lethal pounce), Gaze (3 × 100%, Pupil Gu: heal /
//   bar-up nullified, L5 −8% max HP), hand-written AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26m.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage, healTarget } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, isControlDef } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-lovebound-kiyohime.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26m" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKiyohime(e));
  return { b, k, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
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
const hit = async (b: any, src: any, dst: any, base: number, type = DamageType.NORMAL) => { const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type } as any); await b.drainEvents(); return r; };
const kill = async (b: any, src: any, dst: any) => hit(b, src, dst, 1e9);
const st = (v: any, id: string) => v.statuses.filter((x: any) => x.def.id === id);
const defMul = (def: number) => 300 / (300 + Math.max(0, def));
const amount = (t: any) => Number(t.final ?? t.applied ?? t.amount ?? t.value ?? 0);
const serpent = (b: any, k: any) => E.serpentOf(b, k);
const stunDef = () => markDef({ id: "t26m:stun", name: "测试眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, dispellable: true, removable: true, desc: "test control" } as any, StatusBook);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 900000), weak(202, 900000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["352_01", "352_02", "352_03"].every(id => bettingKitSkillOf(id)?.module === "betting-lovebound-kiyohime.ts"));
  ok("hand-written AI rule registered", bettingAiRuleOf(352) === "betting-lovebound-kiyohime.ts" && typeof E.KIT.ruleSkill === "function");
  const p: any = M7_PATCHES;
  ok("patches: inert compiled status slots removed",
    JSON.stringify(p["352_01"]?.patch?.statusRefConditionOnly) === "[0]" && JSON.stringify(p["352_02"]?.patch?.statusRefConditionOnly) === "[0,1]"
    && JSON.stringify(p["352_03"]?.patch?.statusRefConditionOnly) === "[0]");
  const { b, k, installed } = await match([unit(352, 20000), unit(203, 20000)], FOES());
  ok("installed once for Kiyohime", installed.length === 1 && installed[0].entityId === k.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:352:bone:" + k.id) && b.bus.hasHandler("betting:352:before-dmg"));
  ok("IR: 352_01 100%, 352_02 cost 0, 352_03 cost 3 / 100%",
    sk(k, "352_01").ir.damage[0].ratioMax === 100 && sk(k, "352_02").cost === 0 && sk(k, "352_03").cost === 3 && sk(k, "352_03").ir.damage[0].ratioMax === 100);
}

sec("[1] Heart Entwined: 100%, Lv.5 Poison, −50 DEF per attack");
{
  const { b, k, foes } = await match([unit(352, 20000)], FOES());
  const v = foes[0];
  let m = b.trace.length;
  await cast(b, k, "352_01", v, 0);
  const d = dmgBy(b, m, k);
  ok("one hit, 100% ATK", d.length === 1 && near(amount(d[0]), 3000 * defMul(400)), String(amount(d[0])));
  ok("Poison landed (5 turns, −10% SPD) and −50 DEF", st(v, E.POISON_ID).length === 1 && st(v, E.POISON_ID)[0].remaining === 5
    && near(v.prop("spd"), 45) && v.prop("def") === 350, JSON.stringify({ spd: v.prop("spd"), def: v.prop("def") }));
  ok("compiled inert 99_1 not applied", !since(b, m).some((t: any) => t.t === "STATUS_APPLY" && t.status === "99_1"));
  await cast(b, k, "352_01", v, 0);
  ok("second attack: one Poison (SPD once), −100 DEF", st(v, E.POISON_ID).length === 1 && near(v.prop("spd"), 45) && v.prop("def") === 300);
  for (let i = 0; i < 10; i++) await cast(b, k, "352_01", v, 0);
  ok("DEF reduction capped at −500", v.prop("def") === 0 && E.KIT && st(v, E.DEFDOWN_ID)[0].stacks === 10, String(v.prop("def")));
  const w = foes[1];
  await cast(b, k, "352_01", w, 0);
  m = b.trace.length;
  await hit(b, k, w, 1000, DamageType.INDIRECT);
  const ind = dmgBy(b, m, k);
  ok("indirect damage on a poisoned unit: −50 more DEF", ind.length === 1 && near(amount(ind[0]), 1000 * defMul(350 - 50)), String(amount(ind[0])));
  m = b.trace.length;
  await hit(b, k, w, 1000);
  ok("direct damage: plain (reduced) DEF", near(amount(dmgBy(b, m, k)[0]), 1000 * defMul(350)));
  const { b: b2, k: k2, foes: f2 } = await match([unit(352, 20000)], [weak(203, 900000, { efr: 100 })]);
  await cast(b2, k2, "352_01", f2[0], 0);
  ok("effect RES blocks the Poison, not the DEF reduction", st(f2[0], E.POISON_ID).length === 0 && f2[0].prop("def") === 350);
}

sec("[2] Bone Corrosion: Grudge, Serpent Spirit, L2..L5");
{
  const { b, k, allies, foes } = await match([unit(352, 20000), unit(203, 20000)], FOES());
  const v = foes[0];
  let m = b.trace.length;
  await cast(b, k, "352_02", v, 0);
  const s = serpent(b, k);
  ok("Grudge on the target (not on herself)", st(v, E.GRUDGE_ID).length === 1 && st(k, E.GRUDGE_ID).length === 0 && E.grudgeBearer(b, k)?.id === v.id);
  ok("Serpent Spirit summoned: untargetable, inherits her ATK", !!s && s.caps.canBeTargeted === false && s.prop("atk") === 3000 && b.timeline.has(s.id));
  const sd = dmgBy(b, m, s);
  ok("L3 strike on summon: 200% ATK", sd.length === 1 && sd[0].dst === v.id && near(amount(sd[0]), 6000 * defMul(400)), String(amount(sd[0] ?? {})));
  ok("Grudge Flame on the bearer", st(v, E.FLAME_ID).length === 1);
  ok("L2: her +30% bar", since(b, m).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === k.id && t.percent === 0.3));
  ok("gate: no recast while the serpent is out", E.KIT.gate!(b, k, sk(k, "352_02")) === "SERPENT_ON_FIELD");
  m = b.trace.length;
  await ev(b, EV.TURN_START, s);
  ok("serpent turn: one strike on the bearer", dmgBy(b, m, s).length === 1 && dmgBy(b, m, s)[0].dst === v.id);
  m = b.trace.length;
  await ev(b, EV.TURN_END, v);
  ok("L5: after the bearer's turn, one more strike", dmgBy(b, m, s).length === 1);
  m = b.trace.length;
  await ev(b, EV.TURN_END, foes[1]);
  ok("other enemy's turn end: nothing", dmgBy(b, m, s).length === 0);
  const lost = E.lostFraction(v);
  m = b.trace.length;
  await ev(b, EV.TURN_START, v);
  const fl = dmgBy(b, m, k).filter((t: any) => t.dst === v.id);
  ok("Grudge Flame: before acting, 99% ATK indirect (Grudge +1% per 1% lost)", fl.length === 1 && near(amount(fl[0]), 0.99 * 3000 * defMul(400) * (1 + lost)), amount(fl[0] ?? {}) + " lost=" + lost.toFixed(4));
  const lost2 = E.lostFraction(v);
  m = b.trace.length;
  await hit(b, v, allies[1], 1000);
  const out = dmgBy(b, m, v);
  ok("Grudge: bearer's damage −30% and −0.5% per 1% lost", out.length === 1 && near(amount(out[0]), 1000 * defMul(400) * (1 - 0.3 - 0.5 * lost2)), String(amount(out[0] ?? {})));
  m = b.trace.length;
  await hit(b, foes[1], k, 1000);
  ok("L4: she takes −40% while the serpent is out", near(amount(dmgBy(b, m, foes[1])[0]), 1000 * defMul(400) * 0.6));
  const ai = E.KIT.ruleSkill!(b, k, (x: any) => x.cost);
  ok("AI: serpent out + onibi ⇒ Gaze", ai?.skill?.ir?.id === (b.teams[0].orbs.canPay(3) ? "352_03" : "352_01"), ai?.rule);
}

sec("[3] Gaze + Pupil Gu");
{
  const { b, k, foes } = await match([unit(352, 20000)], FOES());
  const v = foes[0];
  let m = b.trace.length;
  await cast(b, k, "352_03", v);
  const d = dmgBy(b, m, k);
  ok("3 hits of 100% ATK", d.length === 3 && d.every((t: any) => near(amount(t), 3000 * defMul(400))), d.map(amount).join(","));
  const g = st(v, E.GU_ID);
  const gApply = since(b, m).filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.GU_ID);
  // The pseudo (test) turn is not her own turn: duration 2 (pseudo turns tick nothing).
  ok("3 Pupil Gu, 2 of her turns", E.guOn(v) === 3 && g.length === 1 && gApply.length === 3 && gApply.every((t: any) => t.duration === 2)
    && g[0].def.durationPolicy === "SOURCE_TURN", JSON.stringify({ gu: E.guOn(v), d: gApply.map((t: any) => t.duration) }));
  ok("Poison / DEF reduction once per cast", st(v, E.POISON_ID).length === 1 && v.prop("def") === 350);
  v.hp = v.maxHp * 0.5;
  const hp0 = v.hp, max0 = v.maxHp;
  const healed = await healTarget(b, foes[1], v, 10000);
  ok("heal nullified, −1 stack, L5 −8% max HP", healed === 0 && v.hp === hp0 && E.guOn(v) === 2 && near(v.maxHp, max0 * 0.92), JSON.stringify({ healed, gu: E.guOn(v), max: v.maxHp / max0 }));
  const pos0 = b.timeline.get(v.id).pos;
  b.timeline.shift(v.id, 0.3);
  ok("L3: action-bar increase nullified, −1 stack", b.timeline.get(v.id).pos === pos0 && E.guOn(v) === 1);
  b.timeline.shift(v.id, -0.1);
  ok("bar decrease untouched", b.timeline.get(v.id).pos < pos0 || pos0 === 0);
  const w = foes[1];
  w.hp = w.maxHp - 50000;
  ok("no Pupil Gu: heal works", (await healTarget(b, foes[2], w, 10000)) > 0);
  E.cutMaxHp(b, v, 1e12, "test");
  ok("max HP never below 20% of the battle-start max HP", near(v.maxHp, 0.2 * E.initialMaxHp(v)));
}

sec("[4] Serpent returns: controls removed, absorb, Scorching Love and Grudge");
{
  const { b, k, allies, foes } = await match([unit(352, 20000), unit(203, 20000)], [weak(203, 900000), unit(205, 900000, { atk: 2000 }), weak(202, 900000)]);
  const v = foes[1];
  await cast(b, k, "352_02", v, 0);
  k.addStatus(stunDef(), foes[0].id, 1, 3, [], 1);
  ok("control on her (setup)", k.statuses.some((x: any) => isControlDef(x.def)));
  const atk0 = k.prop("atk"), max0 = k.maxHp, def0 = k.prop("def");
  let m = b.trace.length;
  await kill(b, allies[1], v);
  ok("serpent returned", !serpent(b, k) && since(b, m).some((t: any) => t.t === "SUMMON_REMOVE" && t.reason === "SERPENT_RETURN"));
  ok("her controls removed", !k.statuses.some((x: any) => isControlDef(x.def)));
  ok("absorbed 40%: ATK +800, DEF +160, max HP +40% of the bearer's (at most hers)",
    near(k.prop("atk"), atk0 + 800) && near(k.prop("def"), def0 + 160) && near(k.maxHp, max0 + Math.min(0.4 * v.maxHp, max0)), JSON.stringify({ atk: k.prop("atk"), def: k.prop("def"), hp: k.maxHp }));
  ok("Gaze replaced by Scorching Love and Grudge", E.isReplaced(k) && sk(k, "352_03").name === E.SCORCH_NAME);
  b.environment.round = Number(b.environment.round ?? 0) + 1;
  b.turn = Number(b.turn ?? 0) + 1;
  ok("serpent gone, new turn and referee round: still used up (once per battle)", E.KIT.gate!(b, k, sk(k, "352_02")) === "ONCE_PER_BATTLE");
  const t = foes[0];
  const tMax = t.maxHp;
  m = b.trace.length;
  await cast(b, k, "352_03", t);
  const d = dmgBy(b, m, k).filter((x: any) => x.dst === t.id);
  ok("Scorching: 3 hits of 100% (current ATK)", d.length === 3 && near(amount(d[0]), k.prop("atk") * defMul(400)), d.map(amount).join(","));
  const gApply = since(b, m).filter((x: any) => x.t === "STATUS_APPLY" && x.status === E.GU_ID && x.dst === t.id);
  ok("Scorching: Pupil Gu for 1 of her turns, −7% max HP per hit", gApply.length === 3 && gApply.every((x: any) => x.duration === 1)
    && near(t.maxHp, tMax * 0.93 ** 3), JSON.stringify({ d: gApply.map((x: any) => x.duration), r: t.maxHp / tMax }));
  ok("Scorching: Grudge Flame on every living enemy, 3 turns", foes.filter((f: any) => f.alive).every((f: any) => st(f, E.FLAME_ID).length === 1 && st(f, E.FLAME_ID)[0].remaining === 3));
}

sec("[5] Lethal damage with the serpent out: pounce");
{
  const { b, k, foes } = await match([unit(352, 20000), unit(203, 20000)], FOES());
  const v = foes[0];
  await cast(b, k, "352_02", v, 0);
  const s = serpent(b, k);
  await kill(b, foes[1], k);
  ok("she died, serpent gone", !k.alive && !s.alive && !(b.teams[0].summons as any[]).some((x: any) => x.alive));
  ok("pounce mark on the Grudge bearer", st(v, E.POUNCE_ID).length === 1);
  const max0 = v.maxHp;
  const m = b.trace.length;
  await hit(b, b.teams[0].members[1], v, 10000);
  const d = since(b, m).filter((t: any) => t.t === "DAMAGE" && t.dst === v.id);
  ok("bearer loses max HP equal to the damage taken", d.length === 1 && near(max0 - v.maxHp, amount(d[0])), (max0 - v.maxHp) + " vs " + amount(d[0] ?? {}));
  const { b: b2, k: k2, foes: f2 } = await match([unit(352, 20000), unit(203, 20000)], FOES());
  await kill(b2, f2[1], k2);
  ok("no serpent: no pounce", f2.every((f: any) => st(f, E.POUNCE_ID).length === 0));
}

sec("[6] Full battle (hand-written AI)");
{
  const { b, k } = await match([unit(352, 30000, { spd: 150 }), unit(203, 30000), unit(205, 30000)],
    [unit(203, 30000, { atk: 4000 }), unit(205, 30000, { atk: 4000 }), unit(202, 30000, { atk: 4000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
  ok("AI: Bone Corrosion first", dec.length > 0 && dec[0].chosen === "蚀骨", dec.map((d: any) => d.chosen).join(","));
  ok("AI: no Bone Corrosion while the serpent is out, Gaze used", dec.some((d: any) => d.chosen === "降蛊之瞳" || d.chosen === E.SCORCH_NAME)
    && dec.filter((d: any) => d.chosen === "蚀骨").length <= 1 + tr.filter((t: any) => t.t === "SUMMON_REMOVE" && /SERPENT/.test(t.reason)).length, dec.map((d: any) => d.chosen).join(","));
  ok("serpent summoned and struck", tr.some((t: any) => t.t === "SUMMON_CREATE" && t.owner === k.id) && tr.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "蛇灵"));
  ok("kit statuses on enemies only", tr.filter((t: any) => t.t === "STATUS_APPLY" && [E.POISON_ID, E.GU_ID, E.FLAME_ID, E.GRUDGE_ID].includes(t.status)).every((t: any) => t.dst >= 200));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, foes } = await match([unit(352, 900000)], FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:352:bone:" + k.id) && !b.bus.hasHandler("betting:352:before-dmg"));
  ok("BASE: hooks inert", E.KIT.damageHook!({ id: "352_03" }) === null && E.KIT.ruleSkill!(b, k, (x: any) => x.cost) === null && E.KIT.gate!(b, k, sk(k, "352_02")) === null);
  await cast(b, k, "352_02", foes[0]);
  ok("BASE: no serpent, no Grudge on the enemy", !(b.teams[0].summons ?? []).length && st(foes[0], E.GRUDGE_ID).length === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26m: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
