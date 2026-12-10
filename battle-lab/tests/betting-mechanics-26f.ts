// tests/betting-mechanics-26f.ts — pool kit 酒吞童子 219 Shuten Doji (betting-shuten219.ts), MAX (betting) mode:
//   Demon Gourd 125% × (1 + Madness) hits (1 on a counter, re-target on kill, Advent lifesteal 30%), Madness (Upper Hand
//   +2, action end 50%, attacked 25% once per attack, cap 4, −15% damage taken per stack, gains sealed by passive
//   suppression), Mad Roar (heal 30% + 50% bar kept, Demon King's Advent 3 turns: control immunity; no ally purge;
//   turn-start control removal + 1 Madness, Frostbite kept; free auto-cast below 30% HP at any turn end), compiled KB
//   AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const E = await import(R + "compile/betting-shuten219.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => E.isShuten219(e));
  return { b, s, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const dmgBy = (b: any, mark: number, src: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
const setMad = (b: any, s: any, n: number) => E.madnessGain(b, s, n - E.madness(s), "test");
/** Records every Madness roll and forces its outcome (null = real draw). */
function rig(b: any, force: boolean | null) {
  const rolls: string[] = [];
  const expect = b.rng.expect.bind(b.rng), testHit = b.rng.testHit.bind(b.rng);
  let last = "";
  b.rng.expect = (tag: string) => { last = String(tag); return expect(tag); };
  b.rng.testHit = (p: number) => {
    if (!last.startsWith("219_madness:")) return testHit(p);
    rolls.push(last + "@" + p);
    last = "";
    const real = testHit(p);
    return force === null ? real : force;
  };
  return rolls;
}
const ev = async (b: any, code: string, actor: any) => {
  await b.bus.dispatch(code, { actor, type: "NORMAL" }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const advent = (s: any) => s.statuses.find((x: any) => x.def.id === E.ADVENT_ID);
const sealDef = () => markDef({ id: "t26f:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
const unseal = (s: any) => { for (const x of [...s.statuses]) if (x.def.id === "t26f:seal") s.expireStatus(x); };
const hitOnShuten = async (b: any, v: any, s: any, type = DamageType.NORMAL) =>
  dealDamage(b, { source: v, target: s, base: 1000, rate: 1, type } as any);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["219_01", "219_02", "219_03"].every(id => bettingKitSkillOf(id)?.module === "betting-shuten219.ts"));
  ok("no hand-written AI rule (compiled KB AI kept)", bettingAiRuleOf(219) === null && !E.KIT.ruleSkill, String(bettingAiRuleOf(219)));
  const p: any = M7_PATCHES;
  ok("patches: status slots condition-only, 219_03 purge removed",
    JSON.stringify(p["219_01"]?.patch?.statusRefConditionOnly) === "[0]" && JSON.stringify(p["219_02"]?.patch?.statusRefConditionOnly) === "[0,1,2]"
    && JSON.stringify(p["219_03"]?.patch?.statusRefConditionOnly) === "[0,1]" && Array.isArray(p["219_03"]?.patch?.purge) && p["219_03"].patch.purge.length === 0);
  const { b, s, installed } = await match([unit(219, 20000), unit(306, 20000)], [weak(306, 30000)]);
  ok("installed once for Shuten Doji", installed.length === 1 && installed[0].entityId === s.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:219:auto-roar:" + s.id));
  ok("IR: 219_01 125%, 219_03 cost 3 + heal 30% + bar 50% kept, purge gone",
    sk(s, "219_01").ir.damage[0].ratioMax === 125 && sk(s, "219_03").cost === 3 && sk(s, "219_03").ir.heal[0]?.ratio === 30
    && sk(s, "219_03").ir.timeline[0]?.percent === 0.5 && (sk(s, "219_03").ir.purge ?? []).length === 0);
}

sec("[1] Madness: Upper Hand +2, −15% damage taken per stack, cap 4");
{
  const { b, s, foes } = await match([unit(219, 900000)], [unit(306, 900000)]);
  const v = foes[0];
  ok("Upper Hand ⇒ 2 stacks at battle start", E.madness(s) === 2, String(E.madness(s)));
  const st = s.statuses.find((x: any) => x.def.id === E.MADNESS_ID);
  ok("undispellable buff state", st?.def.dispellable === false && st?.def.category === StatusCategory.BUFF_STATE);
  setMad(b, s, 0);
  const d0 = (await hitOnShuten(b, v, s)).final;
  setMad(b, s, 2);
  const d2 = (await hitOnShuten(b, v, s)).final;
  setMad(b, s, 4);
  const d4 = (await hitOnShuten(b, v, s)).final;
  ok("2 stacks ⇒ ×0.70 damage taken", near(d2 / d0, 0.7, 0.02), (d2 / d0).toFixed(3));
  ok("4 stacks ⇒ ×0.40 damage taken", near(d4 / d0, 0.4, 0.02), (d4 / d0).toFixed(3));
  ok("cap 4", E.madnessGain(b, s, 3, "test") === 4);
}

sec("[2] Demon Gourd: 125% × (1 + Madness) hits");
{
  const { b, s, foes } = await match([unit(219, 900000)], [weak(306, 900000)]);
  const v = foes[0];
  rig(b, false);
  setMad(b, s, 0);
  let m = b.trace.length;
  await cast(b, s, "219_01", v);
  const one = dmgBy(b, m, s);
  ok("0 stacks ⇒ 1 hit", one.length === 1, String(one.length));
  setMad(b, s, 3);
  m = b.trace.length;
  await cast(b, s, "219_01", v);
  const four = dmgBy(b, m, s);
  ok("3 stacks ⇒ 4 hits on the target", four.length === 4 && four.every((t: any) => t.dst === v.id), String(four.length));
  ok("each hit = the single hit (125% ATK, base 3750)", four.every((t: any) => near(t.breakdown.base, 3750)) && near(four[0].final, one[0].final, 0.05), String(four[0]?.breakdown?.base));
  ok("stacks not consumed", E.madness(s) === 3);
}
{
  const { b, s, foes } = await match([unit(219, 900000, { atk: 1e6 })], [weak(306, 100), weak(306, 9e9)]);
  rig(b, false);
  setMad(b, s, 2);
  const m = b.trace.length;
  await cast(b, s, "219_01", foes[0]);
  const d = dmgBy(b, m, s);
  ok("target killed by hit 1 ⇒ hits 2-3 on the other living enemy", !foes[0].alive && d.length === 3 && d[0].dst === foes[0].id && d[1].dst === foes[1].id && d[2].dst === foes[1].id,
    d.map((t: any) => t.dst).join(","));
}
{
  const { b, s, foes } = await match([unit(219, 900000)], [weak(306, 900000)]);
  rig(b, false);
  setMad(b, s, 4);
  const m = b.trace.length;
  const did = await b.counterAttack(s, foes[0].id);
  await b.drainEvents();
  const d = dmgBy(b, m, s);
  ok("counterattack ⇒ 1 hit despite 4 stacks", did && d.length === 1, did + " / " + d.length);
  ok("flag cleared after the counter", !E.isCountering(b, s));
  const m2 = b.trace.length;
  await cast(b, s, "219_01", foes[0]);
  ok("next normal cast ⇒ 5 hits again", dmgBy(b, m2, s).length === 5);
}

sec("[3] Madness rolls: action end 50%, attacked 25% once per attack");
{
  const { b, s, foes } = await match([unit(219, 900000)], [unit(306, 900000)]);
  const v = foes[0];
  const rolls = rig(b, true);
  setMad(b, s, 0);
  await ev(b, EV.ACTION_END, s);
  ok("own action end ⇒ 50% roll, landed ⇒ +1", rolls.length === 1 && rolls[0].endsWith("@0.5") && E.madness(s) === 1, rolls.join(" "));
  await ev(b, EV.ACTION_END, v);
  ok("enemy action end ⇒ no roll", rolls.length === 1);
  b.turn = 77;
  await b.withinResolution({ id: "SKILL:t26f", type: "SKILL" }, async () => {
    await hitOnShuten(b, v, s);
    await hitOnShuten(b, v, s);
  });
  await b.drainEvents();
  ok("one enemy attack with 2 hits ⇒ one 25% roll", rolls.length === 2 && rolls[1].endsWith("@0.25") && E.madness(s) === 2, rolls.join(" "));
  await b.withinResolution({ id: "SKILL:t26f2", type: "SKILL" }, () => hitOnShuten(b, v, s));
  ok("another attack ⇒ another roll", rolls.length === 3 && E.madness(s) === 3);
  await hitOnShuten(b, v, s, DamageType.INDIRECT);
  ok("indirect damage ⇒ no roll", rolls.length === 3);
  setMad(b, s, 4);
  await ev(b, EV.ACTION_END, s);
  ok("at the cap ⇒ no roll", rolls.length === 3);
}
{
  const { b, s, foes } = await match([unit(219, 900000)], [unit(306, 900000)]);
  const rolls = rig(b, false);
  setMad(b, s, 0);
  await ev(b, EV.ACTION_END, s);
  ok("roll missed ⇒ no stack", rolls.length === 1 && E.madness(s) === 0);
  s.addStatus(sealDef(), foes[0].id, 1, 2, [], 1);
  await ev(b, EV.ACTION_END, s);
  await b.withinResolution({ id: "SKILL:t26f", type: "SKILL" }, () => hitOnShuten(b, foes[0], s));
  ok("passive suppression ⇒ no rolls", rolls.length === 1, String(rolls.length));
  unseal(s);
}

sec("[4] Mad Roar cast: heal 30%, +50% bar, Demon King's Advent, no ally purge");
{
  const { b, s, allies, foes } = await match([unit(219, 100000), unit(306, 100000)], [weak(306, 900000)]);
  const ally = allies.find((e: any) => e !== s);
  const debuff = markDef({ id: "t26f:debuff", name: "测试减益", category: StatusCategory.DEBUFF_MARK, dispellable: true, removable: true, desc: "test debuff" } as any, StatusBook);
  ally.addStatus(debuff, foes[0].id, 1, 5, [], 1);
  s.hp = s.maxHp * 0.4;
  b.teams[0].orbs.gain(8);
  rig(b, false);
  const m = b.trace.length;
  await cast(b, s, "219_03", foes[0]);
  ok("heal 30% max HP", near(s.hp / s.maxHp, 0.7, 0.01), (s.hp / s.maxHp).toFixed(3));
  ok("+50% bar on himself", since(b, m).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === s.id && t.percent === 0.5 && t.applied));
  const a = advent(s);
  ok("Advent: TARGET_TURN, immune to control + banish, 3 turns incl. the casting turn (its own TURN_END counts it; this test's pseudo-turn cast ticks nothing)",
    !!a && a.def.durationPolicy === "TARGET_TURN" && a.def.immuneTo.includes("CONTROL") && a.def.immuneTo.includes("BANISH") && a.remaining === 3, JSON.stringify({ rem: a?.remaining }));
  ok("ally debuff not purged (compiled misparse removed)", ally.statuses.some((x: any) => x.def.id === "t26f:debuff"));
  ok("no compiled 2192_1 / 2193_1", !s.statuses.some((x: any) => x.def.id === "2192_1" || x.def.id === "2193_1"));
  const landed = await applyContested(b, foes[0], s, bearerTurnControl("stun"), 1, 1, [], { skill: "t26f" });
  ok("Advent ⇒ Stun blocked (IMMUNE)", !landed && since(b, m).some((t: any) => t.t === "IMMUNE" && t.dst === s.id && t.status === "stun"));
  const hp0 = s.hp;
  setMad(b, s, 1);
  const m2 = b.trace.length;
  await cast(b, s, "219_01", foes[0]);
  const dealt = dmgBy(b, m2, s).reduce((n: number, t: any) => n + t.applied, 0);
  ok("Advent ⇒ attacks heal 30% of the damage", near(s.hp - hp0, dealt * 0.3, 0.03), (s.hp - hp0).toFixed(0) + " vs " + (dealt * 0.3).toFixed(0));
}

sec("[5] Turn start: controls removed + 1 Madness (Frostbite stays)");
{
  const { b, s, foes } = await match([unit(219, 900000)], [weak(306, 900000)]);
  setMad(b, s, 1);
  s.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 2, [], 1);
  await ev(b, EV.TURN_START, s);
  ok("Stun removed, +1 Madness", !s.statuses.some((x: any) => x.def.id === "stun") && E.madness(s) === 2, String(E.madness(s)));
  await ev(b, EV.TURN_START, s);
  ok("not controlled ⇒ nothing", E.madness(s) === 2);
  s.addStatus(StatusBook.get("frost"), foes[0].id, 1, 2, [], 1);
  await ev(b, EV.TURN_START, s);
  ok("Frostbite cannot be removed ⇒ kept, no stack", s.statuses.some((x: any) => x.def.id === "frost") && E.madness(s) === 2);
  for (const x of [...s.statuses]) if (x.def.id === "frost") s.expireStatus(x);
  s.addStatus(sealDef(), foes[0].id, 1, 2, [], 1);
  s.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 2, [], 1);
  await ev(b, EV.TURN_START, s);
  ok("active-skill line: still runs under passive suppression", !s.statuses.some((x: any) => x.def.id === "stun"));
  await ev(b, EV.TURN_START, foes[0]);
  ok("enemy turn start ⇒ nothing", E.madness(s) === 3);
}

sec("[6] Auto Mad Roar: end of any turn below 30% HP, not in Advent");
{
  const { b, s, foes } = await match([unit(219, 100000)], [weak(306, 900000)]);
  const v = foes[0];
  s.hp = s.maxHp * 0.35;
  await ev(b, EV.TURN_END, v);
  ok("35% HP ⇒ nothing", !advent(s) && near(s.hp / s.maxHp, 0.35));
  s.hp = s.maxHp * 0.2;
  s.addStatus(bearerTurnControl("stun"), v.id, 1, 2, [], 1);
  const orbs = b.teams[0].orbs.orb;
  const m = b.trace.length;
  await ev(b, EV.TURN_END, v);
  ok("enemy turn end at 20% ⇒ controls removed, heal 30%, +50% bar, Advent 3",
    !s.statuses.some((x: any) => x.def.id === "stun") && near(s.hp / s.maxHp, 0.5, 0.01) && advent(s)?.remaining === 3
    && since(b, m).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === s.id && t.percent === 0.5), (s.hp / s.maxHp).toFixed(3));
  ok("free (no onibi), traced as an out-of-turn cast", b.teams[0].orbs.orb === orbs && since(b, m).some((t: any) => t.t === "SKILL_CAST" && t.actor === s.id && t.outOfTurn));
  s.hp = s.maxHp * 0.1;
  await ev(b, EV.TURN_END, v);
  ok("in Advent ⇒ no second auto-cast", near(s.hp / s.maxHp, 0.1));
  for (const x of [...s.statuses]) if (x.def.id === E.ADVENT_ID) s.expireStatus(x);
  s.addStatus(sealDef(), v.id, 1, 2, [], 1);
  await ev(b, EV.TURN_END, s);
  ok("own turn end, passive suppressed ⇒ still fires (active-skill line)", !!advent(s) && near(s.hp / s.maxHp, 0.4, 0.01));
}

sec("[7] Full battle (compiled KB AI: HP >25% Demon Gourd, else Mad Roar)");
{
  const { b, s } = await match([unit(219, 30000, { spd: 150, def: 100 }), unit(306, 30000), unit(220, 30000)],
    [unit(220, 30000, { atk: 6000 }), unit(306, 30000, { atk: 6000 }), unit(328, 30000, { atk: 6000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === s.id);
  ok("AI decisions traced", dec.length > 0 && dec.every((d: any) => d.chosen === "鬼葫芦" || d.chosen === "狂啸"), JSON.stringify(dec[0] ?? null).slice(0, 160));
  ok("Demon Gourd multi-hit during the battle", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === s.id && /hits/.test(t.effect) && !t.counter));
  ok("Madness stacks gained", tr.some((t: any) => t.t === "STACKS" && t.id === s.id && t.status === E.MADNESS_ID && t.gained > 0));
  ok("Mad Roar used (cast or auto)", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === s.id && t.skill === "狂啸"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, s, installed, foes } = await match([unit(219, 900000)], [weak(306, 900000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no Shuten handler", !b.bus.hasHandler("betting:219:auto-roar:" + s.id));
  ok("BASE: no Madness at start", E.madness(s) === 0);
  const m = b.trace.length;
  await cast(b, s, "219_01", foes[0]);
  ok("BASE: one hit, no kit proc", dmgBy(b, m, s).length === 1 && !since(b, m).some((t: any) => t.t === "PASSIVE_PROC" && t.actor === s.id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
