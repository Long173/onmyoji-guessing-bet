// tests/betting-mechanics-26n.ts — pool kit 蝉冰雪女 362 Frosty Yuki Onna (betting-frosty-yuki-onna.ts), MAX (betting) mode:
//   wiring / IR patches, Breath (+30% DEF aura, unique), Eternal Winter (450% DEF, Frostbite with bar lock, Cicada Wing
//   585% initial DEF + Crit RES, ends on Wing loss: turn start / shield broken / death, gate), L5 Upper Hand, Ice Flowers
//   and Extreme Cold (L2 / L4 multipliers, blocked while she cannot act), condensed allies (L3 SPD), Breath cast
//   (revive 100% HP, +100% bar, Herald of Spring), hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26n.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, EV, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-frosty-yuki-onna.ts");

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
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26n" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isFrostyYuki(e));
  return { b, k, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const setOrbs = (b: any, n: number) => { b.teams[0].orbs.orb = n; };
const fire = (b: any, code: string, actor: any, type = "NORMAL") => b.bus.dispatch(code, { actor, type }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
const dmgTo = (b: any, mark: number, dst: any) => since(b, mark).filter((x: any) => x.t === "DAMAGE" && x.dst === dst.id);
const stunDef = () => markDef({ id: "t26n_stun", name: "测试控制", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, preventsAction: true, desc: "t26n control" }, StatusBook);
const clearWing = (b: any, k: any) => E.loseWing(b, k, "TEST");
// 九命猫 207: no damage-taken passive — a clean target / ally.
const FOE = 207;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["362_01", "362_02", "362_03"].every(id => bettingKitSkillOf(id)?.module === "betting-frosty-yuki-onna.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(362) === "betting-frosty-yuki-onna.ts", String(bettingAiRuleOf(362)));
  const p: any = M7_PATCHES;
  ok("patch: 362_02 self-targeted, no pull, no Ice Flower slot", JSON.stringify(p["362_02"]?.patch?.targeting) === JSON.stringify(["自身"])
    && p["362_02"].patch.timeline.length === 0 && JSON.stringify(p["362_02"].patch.statusRefConditionOnly) === "[0]");
  ok("patch: 362_03 compiled Frostbite / end-on-lose / gate removed", p["362_03"]?.patch?.controlRefs?.length === 0
    && p["362_03"].patch.endOnLose === null && p["362_03"].patch.castGate === null);
  const { b, k, installed } = await match([unit(362, 30000), unit(FOE, 30000)], [unit(FOE, 30000)]);
  ok("installed once for Frosty Yuki Onna", installed.length === 1 && installed[0].entityId === k.id);
  ok("IR: Jade Echo 125%, Breath 0 onibi, Eternal Winter 3 onibi",
    sk(k, "362_01").ir.damage[0].ratioMax === 125 && bettingCostOf(b, k, sk(k, "362_02")) === 0 && bettingCostOf(b, k, sk(k, "362_03")) === 3);
  ok("IR patched: Breath timeline empty, Eternal Winter no controlRefs", sk(k, "362_02").ir.timeline.length === 0 && sk(k, "362_03").ir.controlRefs.length === 0);
  ok("install idempotent (execute wrapped once)", (E.KIT.install!(b, b.allEntities()), (sk(k, "362_02") as any).__frostyYuki === true));
  ok("other units are not Frosty Yuki Onna", !E.isFrostyYuki(b.teams[1].members[0]));
}

sec("[1] Breath aura (unique) and L5 Upper Hand");
{
  const { b, k, allies, foes } = await match([unit(362, 30000), unit(362, 30000), unit(FOE, 30000)], [unit(FOE, 30000)]);
  ok("every ally +30% DEF", allies.every((a: any) => near(a.prop("def"), 400 * 1.3)), allies.map((a: any) => a.prop("def")).join(","));
  ok("enemy DEF unchanged", foes[0].prop("def") === 400);
  ok("unique: one DEF aura per ally (not stacked)", allies.every((a: any) => a.statuses.filter((s: any) => s.def.id === E.DEF_AURA_ID).length === 1));
  ok("holder = first Frosty Yuki Onna", E.holderOf(b, 0)?.id === k.id && !E.breathActive(b, allies[1]));
  ok("L5 Upper Hand: Cicada Wing at battle start (both)", E.wingOf(k) && E.wingOf(allies[1]));
  ok("Wing shield 585% of initial DEF, +100% Crit RES", near(k.shields.find((s: any) => !s.broken)?.value ?? 0, 400 * 5.85) && k.prop("critRes") === 1, String(k.prop("critRes")));
  const mark = b.trace.length;
  await fire(b, EV.TURN_END, foes[0]);
  ok("only the holder forms Ice Flowers", E.flowersOf(k) === 1 && E.flowersOf(allies[1]) === 0);
  ok("Wing removed at her turn start", (await fire(b, EV.TURN_START, k), !E.wingOf(k)) && since(b, mark).some((x: any) => x.t === "STATUS_EXPIRE" && x.status === E.WING_ID && x.reason === "TURN_START"));
}

sec("[2] Eternal Winter: 450% DEF, Frostbite, Cicada Wing");
{
  const { b, k, foes } = await match([unit(362, 30000), unit(FOE, 30000)], [unit(FOE, 300000), unit(FOE, 300000)]);
  clearWing(b, k);
  setOrbs(b, 5);
  const [f1, f2] = foes;
  let mark = b.trace.length;
  await sk(k, "362_03").execute(b, k, f1);
  const d = dmgTo(b, mark, f1);
  ok("one hit, base = 450% of her DEF (aura included)", d.length === 1 && near(d[0].breakdown.base, 400 * 1.3 * 4.5), String(d[0]?.breakdown?.base));
  const fb = st(f1, E.FROST_ID);
  ok("Frostbite on the target: no action, bar lock, undispellable", !!fb && fb.def.preventsAction && fb.def.locksTimeline && !fb.def.dispellable && !fb.def.removable);
  ok("compiled 1-turn frost not applied", !st(f1, "frost"));
  ok("Cicada Wing gained (shield 585% initial DEF, Crit RES +100%)", E.wingOf(k) && near(k.shields.find((s: any) => !s.broken).value, 400 * 5.85) && k.prop("critRes") === 1);
  ok("gate: cannot cast while an enemy is Frostbitten", E.KIT.gate!(b, k, sk(k, "362_03")) === "ENEMY_FROSTBITTEN");
  ok("Frostbite survives the bearer's own turn end", (await fire(b, EV.TURN_END, f1), !!st(f1, E.FROST_ID)));
  ok("bar locked while Frostbitten", b.timeline.isLocked?.(f1.id) === true);
  mark = b.trace.length;
  await fire(b, EV.TURN_START, k);
  ok("her next turn start: Wing gone, Frostbite ends", !E.wingOf(k) && !st(f1, E.FROST_ID)
    && since(b, mark).some((x: any) => x.t === "STATUS_EXPIRE" && x.status === E.FROST_ID && /TURN_START/.test(x.reason)));
  ok("gate open again", E.KIT.gate!(b, k, sk(k, "362_03")) === null);
  // Wing broken by damage.
  setOrbs(b, 5);
  await sk(k, "362_03").execute(b, k, f2);
  ok("second cast lands on f2", !!st(f2, E.FROST_ID) && E.wingOf(k));
  await b.withinResolution({ id: "HIT:t26n", type: "HIT" }, async () => { await b.damage(f1, k, 30000, DamageType.NORMAL, 1, null); });
  ok("shield broken ⇒ Wing lost ⇒ Frostbite ends", !E.wingOf(k) && !st(f2, E.FROST_ID));
  // Her death ends it too.
  setOrbs(b, 5);
  await sk(k, "362_03").execute(b, k, f1);
  ok("third cast: Frostbite on f1", !!st(f1, E.FROST_ID));
  await b.withinResolution({ id: "HIT:t26n2", type: "HIT" }, async () => { await b.damage(f2, k, 9e6, DamageType.NORMAL, 1, null); });
  ok("her death ends the Frostbite", !k.alive && !st(f1, E.FROST_ID));
}

sec("[3] Ice Flowers and Extreme Cold");
{
  const { b, k, allies, foes } = await match([unit(362, 300000), unit(FOE, 300000)], [unit(FOE, 300000), unit(FOE, 300000)]);
  clearWing(b, k);
  const ally = allies[1], [f1, f2] = foes;
  await fire(b, EV.TURN_END, f1);
  await fire(b, EV.TURN_END, ally);
  ok("ally / enemy turn end: +1 flower each", E.flowersOf(k) === 2);
  await fire(b, EV.TURN_END, f1, "PSEUDO_TURN");
  ok("pseudo turns form no flower", E.flowersOf(k) === 2);
  await fire(b, EV.TURN_END, k);
  ok("L5: her own turn end gives 3", E.flowersOf(k) === 5);
  // Frostbite f1 (Eternal Winter) so L2 applies; then the 6th flower.
  setOrbs(b, 5);
  await sk(k, "362_03").execute(b, k, f1);
  const mark = b.trace.length;
  await fire(b, EV.TURN_END, f2);
  const def = k.prop("def") * 4.5;
  const h1 = dmgTo(b, mark, f1), h2 = dmgTo(b, mark, f2), ha = dmgTo(b, mark, ally), hk = dmgTo(b, mark, k);
  ok("6 flowers consumed ⇒ Extreme Cold", E.flowersOf(k) === 0 && since(b, mark).some((x: any) => x.t === "SUBCAST" && x.skill === "极寒之气"));
  ok("enemy: 450% DEF indirect", h2.length === 1 && h2[0].type === DamageType.INDIRECT && near(h2[0].breakdown.base, def), String(h2[0]?.breakdown?.base));
  ok("L2: Frostbitten enemy x1.5", h1.length === 1 && near(h1[0].breakdown.base, def * 1.5), String(h1[0]?.breakdown?.base));
  ok("L4: ally x0.7", ha.length === 1 && near(ha[0].breakdown.base, def * 0.7), String(ha[0]?.breakdown?.base));
  ok("she is not hit", hk.length === 0);
  // Unable to take actions: flowers stack, no burst.
  k.addStatus(stunDef(), f1.id, 1, 5, [], 1);
  for (let i = 0; i < 6; i++) await fire(b, EV.TURN_END, f2);
  ok("controlled: 6 flowers kept, no burst", E.flowersOf(k) === 6);
  for (const s of k.statuses.filter((s: any) => s.def.id === "t26n_stun")) k.expireStatus(s);
  await fire(b, EV.TURN_END, f2);
  ok("free again: next flower bursts (7 → 1)", E.flowersOf(k) === 1);
}

sec("[4] Condensed allies, Breath cast, Herald of Spring, KB AI");
{
  const { b, k, allies, foes } = await match([unit(362, 300000), unit(FOE, 20000, { atk: 2000 }), unit(FOE, 20000, { atk: 5000 })], [unit(FOE, 300000)]);
  clearWing(b, k);
  const [, a1, a2] = allies, f = foes[0];
  ok("no condensed ally: Breath gated", E.KIT.gate!(b, k, sk(k, "362_02")) === "NO_CONDENSED_ALLY");
  const spd0 = k.prop("spd");
  for (const a of [a1, a2]) await b.withinResolution({ id: "HIT:t26n-kill", type: "HIT" }, async () => { await b.damage(f, a, 9e6, DamageType.NORMAL, 1, null); });
  ok("dead allies condensed (still dead)", E.condensedOf(b, k).length === 2 && !a1.alive && !a2.alive);
  ok("L3: +50 SPD per condensed ally", k.prop("spd") === spd0 + 100, String(k.prop("spd") - spd0));
  ok("Breath castable", E.KIT.gate!(b, k, sk(k, "362_02")) === null);
  setOrbs(b, 0);
  let r = E.KIT.ruleSkill!(b, k, costOf(b, k));
  ok("not disarmed, onibi short ⇒ Jade Echo (never revives on its own)", r?.skill === sk(k, "362_01"), r?.rule);
  k.addStatus(StatusBook.get("disarm"), f.id, 1, 3, [], 1);
  r = E.KIT.ruleSkill!(b, k, costOf(b, k));
  ok("disarmed and onibi short ⇒ Breath", r?.skill === sk(k, "362_02"), r?.rule);
  setOrbs(b, 5);
  r = E.KIT.ruleSkill!(b, k, costOf(b, k));
  ok("affordable ⇒ Eternal Winter", r?.skill === sk(k, "362_03"), r?.rule);
  const mark = b.trace.length;
  await sk(k, "362_02").execute(b, k, k);
  ok("all condensed allies revived at 100% HP", a1.alive && a2.alive && a1.hp === a1.maxHp && a2.hp === a2.maxHp);
  ok("selected (highest ATK) +100% bar", since(b, mark).some((x: any) => x.t === "TIMELINE_SHIFT" && x.id === a2.id && x.percent === 1)
    && !since(b, mark).some((x: any) => x.t === "TIMELINE_SHIFT" && x.id === a1.id));
  ok("replaced by Herald of Spring; Breath gated", E.heraldOf(k) && E.KIT.gate!(b, k, sk(k, "362_02")) === "REPLACED_BY_HERALD_OF_SPRING");
  ok("Herald: every ally +20% damage, +20 SPD; DEF aura gone",
    allies.every((a: any) => a.prop("dmgDealtB") === 0.2 && !st(a, E.DEF_AURA_ID)) && k.prop("spd") === spd0 + 20 && near(k.prop("def"), 400), String(k.prop("spd") - spd0));
  await fire(b, EV.TURN_END, f);
  ok("Ice Flowers stop after the replacement", E.flowersOf(k) === 0);
}

sec("[5] Passive suppression seals Breath");
{
  const { b, k, allies, foes } = await match([unit(362, 300000), unit(FOE, 300000)], [unit(FOE, 300000)]);
  const seal = markDef({ id: "t26n_seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "t26n seal" }, StatusBook);
  k.addStatus(seal, foes[0].id, 1, 5, [], 1);
  await fire(b, EV.ACTION_END, foes[0]);
  ok("sealed: DEF aura removed", !st(allies[1], E.DEF_AURA_ID) && allies[1].prop("def") === 400);
  await fire(b, EV.TURN_END, foes[0]);
  ok("sealed: no Ice Flower", E.flowersOf(k) === 0);
}

sec("[6] Full battle");
{
  const { b, k } = await match([unit(362, 40000, { spd: 160, def: 600 }), unit(FOE, 30000), unit(FOE, 30000)],
    [unit(FOE, 30000, { cri: 60 }), unit(FOE, 30000, { cri: 60 }), unit(FOE, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Eternal Winter cast with Frostbite", tr.some((x: any) => x.t === "SKILL_CAST" && x.actor === k.id && x.skill === sk(k, "362_03").name)
    && tr.some((x: any) => x.t === "STATUS_APPLY" && x.src === k.id && x.status === E.FROST_ID));
  ok("Extreme Cold fired", tr.some((x: any) => x.t === "SUBCAST" && x.actor === k.id && x.skill === "极寒之气"));
  const decisions = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id);
  ok("decides through the hand-written rule", decisions.length > 0 && decisions.every((x: any) => x.reason === "BETTING_RULE"), String(decisions.length));
  // Living Frostbitten enemies replayed from the trace (apply / end / bearer death).
  const frozen = new Set<number>();
  let castWhileFrozen = 0;
  for (const x of tr) {
    if (x.status === E.FROST_ID && x.t === "STATUS_APPLY") frozen.add(x.dst);
    if (x.status === E.FROST_ID && x.t === "STATUS_EXPIRE") frozen.delete(x.id);
    if (x.t === "DEATH") frozen.delete(x.id);
    if (x.t === "SKILL_CAST" && x.actor === k.id && x.skill === sk(k, "362_03").name && frozen.size) castWhileFrozen++;
  }
  ok("no Eternal Winter while an enemy is Frostbitten", castWhileFrozen === 0, String(castWhileFrozen));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match([unit(362, 20000), unit(FOE, 20000)], [unit(FOE, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no afterCast / rule / gate / hook", (await E.KIT.afterCast!(b, k, sk(k, "362_02").ir)) === false && E.KIT.ruleSkill!(b, k, costOf(b, k)) === null
    && E.KIT.gate!(b, k, sk(k, "362_03")) === null && E.KIT.damageHook!(sk(k, "362_03").ir) === null);
  ok("BASE: no handler, no aura, execute not wrapped", !b.bus.hasHandler("betting:362:turn-start") && !(sk(k, "362_02") as any).__frostyYuki
    && !st(b.teams[0].members[1], E.DEF_AURA_ID));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26n: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
