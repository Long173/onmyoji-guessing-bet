// tests/betting-mechanics-26i.ts — pool kit 梦寻山兔 377 Ninja Yamausagi (betting-ninja-yamausagi.ts), MAX (betting) mode:
//   Bunny Bomb placement / cap / tips_11 duplicate, detonation on a 50% bar crossing (damage, L2 DEF ignore, L4 RES cut,
//   Rabbit Ninja Dance + Dream Ninjutsu, not actionable, arriving actor, no re-trigger), enemy turn counter (dispel /
//   free 2 bombs / unable to act / summons / passive seal), Dream-Hunting Frenzy (L2 EH, Morph on bearer turns,
//   Dream Ninjutsu damage and consumption, L4 bomb), hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26i.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, EV, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const E = await import(R + "compile/betting-ninja-yamausagi.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26i" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const y = b.teams[0].members.find((e: any) => E.isNinjaYamausagi(e));
  return { b, y, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const fire = async (b: any, code: string, e: any, extra: any = {}) => {
  await b.bus.dispatch(code, { actor: e, type: "NORMAL", battle: b, ...extra }, e.id, e.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos ?? 0);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const setBombs = (y: any, n: number) => { y.notes = y.notes.filter((s: string) => !s.startsWith("377:bombs=")); y.notes.push("377:bombs=" + n); };
/** Turn start of `actor` after the foe's bar moved from `from` to `to`. */
async function cross(b: any, foe: any, actor: any, from: number, to: number) {
  setPos(b, foe, from);
  await fire(b, EV.TURN_START, actor);            // snapshot
  setPos(b, foe, to);
  await fire(b, EV.TURN_START, actor);
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["377_01", "377_02", "377_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ninja-yamausagi.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(377) === "betting-ninja-yamausagi.ts", String(bettingAiRuleOf(377)));
  const p: any = M7_PATCHES;
  ok("patches: 377_02 purge removed + Dream slot condition-only, 377_03 compiled Morph removed",
    JSON.stringify(p["377_02"]?.patch?.purge) === "[]" && JSON.stringify(p["377_02"]?.patch?.statusRefConditionOnly) === "[0]"
    && JSON.stringify(p["377_03"]?.patch?.controlRefs) === "[]");
  const { y, installed } = await match([unit(377, 20000), unit(220, 20000)], [unit(220, 30000)]);
  ok("installed once for Ninja Yamausagi", installed.length === 1 && installed[0].entityId === y.id && E.isHolder(y));
  ok("IR: 377_01 2 x 65%, 377_02 no purge, 377_03 160% no Morph",
    sk(y, "377_01").ir.damage[0].ratioMax === 65 && sk(y, "377_01").ir.hits === 2 && !(sk(y, "377_02").ir.purge ?? []).length
    && sk(y, "377_03").ir.damage[0].ratio === 160 && !(sk(y, "377_03").ir.controlRefs ?? []).length);
  ok("R Yamausagi 237 is not this unit", !E.isNinjaYamausagi({ skills: [{ ir: { id: "237_02" } }, { ir: { id: "237_03" } }] } as any));
}

sec("[1] Dreamheart Bunny Array!: bombs, cap 9, tips_11 duplicate");
{
  const { b, y, allies } = await match([unit(377, 20000), unit(377, 20000)], [unit(220, 30000)]);
  const dup = allies[1];
  ok("only the first is the holder", E.isHolder(y) && !E.isHolder(dup));
  ok("cast handled", (await E.KIT.afterCast!(b, y, sk(y, "377_02").ir)) === true && E.bombsOf(y) === 3, String(E.bombsOf(y)));
  await E.KIT.afterCast!(b, y, sk(y, "377_02").ir);
  await E.KIT.afterCast!(b, y, sk(y, "377_02").ir);
  await E.KIT.afterCast!(b, y, sk(y, "377_02").ir);
  ok("cap 9 bombs", E.bombsOf(y) === 9, String(E.bombsOf(y)));
  const m = b.trace.length;
  await E.KIT.afterCast!(b, dup, sk(dup, "377_02").ir);
  ok("duplicate places nothing", E.bombsOf(dup) === 0 && since(b, m).some((x: any) => x.t === "PASSIVE_PROC" && x.actor === dup.id && /唯一效果/.test(x.effect)));
  ok("basic is not handled", (await E.KIT.afterCast!(b, y, sk(y, "377_01").ir)) === false);
}

sec("[2] Bomb detonation on a 50% crossing");
{
  const { b, y, allies, foes } = await match([unit(377, 20000), unit(220, 20000)], [unit(220, 300000), unit(220, 300000)]);
  const [f1, f2] = foes, ally = allies[1];
  setBombs(y, 3);
  // Reference: plain 150% ATK hit on f2 (no DEF ignore).
  let h0 = f2.hp;
  await dealDamage(b, { source: y, target: f2, base: y.prop("atk") * 1.5, rate: 1, type: DamageType.NORMAL });
  const plain = h0 - f2.hp;
  const atk0 = y.prop("atk"), allyBar0 = (setPos(b, ally, 1000), 1000);
  h0 = f1.hp;
  await cross(b, f1, ally, 4000, 6000);
  const dealt = h0 - f1.hp;
  ok("one bomb used", E.bombsOf(y) === 2, String(E.bombsOf(y)));
  ok("150% ATK, L2 ignores 150 DEF (x700/550 vs plain)", near(dealt / plain, 700 / 550), (dealt / plain).toFixed(4));
  const rd = st(f1, E.RESDOWN_ID);
  ok("L4: -30% Effect RES for 1 turn on the bearer's turns", !!rd && rd.remaining === 1 && rd.def.durationPolicy === "TARGET_TURN" && rd.effects.some((x: any) => x.prop === "efr" && x.value === -0.3));
  ok("Rabbit Ninja Dance: ally +10% bar", near(pos(b, ally), allyBar0 + 1000), String(pos(b, ally)));
  const dn = st(y, E.DANCE_ID);
  const da = st(ally, E.DANCE_ID);
  ok("Rabbit Ninja Dance: +20% ATK (L3), 2 turns on her", !!dn && dn.remaining === 2 && dn.def.durationPolicy === "TARGET_TURN"
    && dn.effects.some((x: any) => x.prop === "atk" && x.value === 0.2 && x.mode === "ADD_RATE") && atk0 > 0, String(dn?.remaining));
  ok("Rabbit Ninja Dance: landing at the ally's own turn start => 2 + 1 turns", !!da && da.remaining === 3, String(da?.remaining));
  ok("constants (vdlonmyoji 377.json): +10% bar, +20% ATK, 2 turns", E.NINJA_USAGI.danceBar === 0.1 && E.NINJA_USAGI.danceAtk === 0.2 && E.NINJA_USAGI.danceTurns === 2);
  ok("Dream Ninjutsu +1", E.dreamOf(y) === 1);
  // Already past 50%: no new bomb.
  await fire(b, EV.TURN_START, ally);
  ok("no re-trigger while staying past 50%", E.bombsOf(y) === 2);
  // Arriving actor: from 3000 to its own turn (bar reset to 0 by the advance).
  setPos(b, f2, 3000);
  await fire(b, EV.TURN_START, ally);
  setPos(b, f2, 0);
  await fire(b, EV.TURN_START, f2);
  ok("the arriving actor counts as passing 50%", E.bombsOf(y) === 1 && E.dreamOf(y) === 2);
  // Not actionable: stunned ⇒ damage but no dance / Dream.
  y.addStatus(bearerTurnControl("stun"), f1.id, 1, 2, [], 1);
  const m = b.trace.length;
  h0 = f1.hp;
  await cross(b, f1, ally, 2000, 5500);
  ok("stunned: bomb still hits", f1.hp < h0 && E.bombsOf(y) === 0);
  ok("stunned: no dance, no Dream", E.dreamOf(y) === 2 && !since(b, m).some((x: any) => x.t === "SUBCAST" && x.skill === "兔忍舞！！"));
  h0 = f1.hp;
  await cross(b, f1, ally, 2000, 5500);
  ok("no bombs left: nothing", f1.hp === h0);
}

sec("[3] Enemy turn counter (L5: 5 turns)");
{
  const { b, y, allies, foes } = await match([unit(377, 20000), unit(220, 20000)], [unit(220, 30000)]);
  const foe = foes[0];
  for (let i = 0; i < 4; i++) await fire(b, EV.TURN_END, foe);
  ok("4 enemy turns counted", E.enemyActs(y) === 4 && E.bombsOf(y) === 0);
  await fire(b, EV.TURN_END, allies[1]);
  await fire(b, EV.TURN_END, foe, { type: "PSEUDO_TURN" });
  ok("ally turns / pseudo turns not counted", E.enemyActs(y) === 4);
  await fire(b, EV.TURN_END, foe);
  ok("5th: free Bunny Array, 2 bombs, counter reset", E.bombsOf(y) === 2 && E.enemyActs(y) === 0);
  y.addStatus(StatusBook.get("silence"), foe.id, 1, 3, [], 1);
  for (let i = 0; i < 5; i++) await fire(b, EV.TURN_END, foe);
  ok("dispellable control: dispelled instead of the free cast", !st(y, "silence") && E.bombsOf(y) === 2);
  y.addStatus(bearerTurnControl("stun"), foe.id, 1, 3, [], 1);
  for (let i = 0; i < 5; i++) await fire(b, EV.TURN_END, foe);
  ok("undispellable stun (unable to act): neither", !!st(y, "stun") && E.bombsOf(y) === 2 && E.enemyActs(y) === 0);
  for (const s of [...y.statuses]) y.expireStatus(s);
  const seal = markDef({ id: "t26i_seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "t26i" }, StatusBook);
  y.addStatus(seal, 999, 1, 3, [], 1);
  for (let i = 0; i < 3; i++) await fire(b, EV.TURN_END, foe);
  ok("passive suppressed: counter frozen", E.enemyActs(y) === 0);
}

sec("[4] Dream-Hunting Frenzy!");
{
  const { b, y, foes } = await match([unit(377, 20000, { efh: 500 })], [unit(220, 300000), unit(220, 300000)]);
  const [f1, f2] = foes;
  const ult = sk(y, "377_03");
  const hook = E.KIT.damageHook!(ult.ir)!;
  ok("damage hook only for 377_03", !!hook && E.KIT.damageHook!(sk(y, "377_02").ir) === null);
  let a = f1.hp, c = f2.hp;
  await hook.run(b, y, [], f1);
  const d0 = a - f1.hp, e0 = c - f2.hp;
  ok("hits every enemy for the same amount", d0 > 0 && near(d0, e0, 0.02), d0 + " / " + e0);
  const mo = st(f1, "morph");
  ok("Morph landed (30% x 6 EH) on the chosen enemy, bearer's turns, 1 turn", !!mo && mo.def.durationPolicy === "TARGET_TURN" && mo.remaining === 1 && !st(f2, "morph"));
  const eh = st(y, E.EFH_ID);
  ok("L2: +30% Effect HIT on herself", !!eh && eh.effects.some((x: any) => x.prop === "efh" && x.value === 0.3));
  for (const s of [...f1.statuses]) f1.expireStatus(s);
  setStackedStatus(y, StatusBook.get(E.DREAM_ID), 9, 9, y.id, []);
  a = f1.hp;
  await hook.run(b, y, [], f1);
  ok("9 Dream Ninjutsu: damage x2.8", near((a - f1.hp) / d0, 2.8, 0.02), ((a - f1.hp) / d0).toFixed(3));
  ok("afterCast handled: Dream consumed, L4 +1 bomb", (await E.KIT.afterCast!(b, y, ult.ir)) === true && E.dreamOf(y) === 0 && E.bombsOf(y) === 1);
}

sec("[5] KB AI (hand-written)");
{
  const { b, y, allies } = await match([unit(377, 20000), unit(220, 20000)], [unit(220, 30000)]);
  b.teams[0].orbs.orb = 2;
  ok("Dream < 9, 2 onibi ⇒ Dreamheart Bunny Array!", E.KIT.ruleSkill!(b, y, costOf(b, y))?.skill === sk(y, "377_02"));
  b.teams[0].orbs.orb = 1;
  ok("1 onibi ⇒ basic", E.KIT.ruleSkill!(b, y, costOf(b, y))?.skill === sk(y, "377_01"));
  setStackedStatus(y, StatusBook.get(E.DREAM_ID), 9, 9, y.id, []);
  b.teams[0].orbs.orb = 3;
  ok("Dream 9, 3 onibi ⇒ Dream-Hunting Frenzy!", E.KIT.ruleSkill!(b, y, costOf(b, y))?.skill === sk(y, "377_03"));
  b.teams[0].orbs.orb = 2;
  ok("Dream 9, 2 onibi ⇒ basic (saves for Frenzy)", E.KIT.ruleSkill!(b, y, costOf(b, y))?.skill === sk(y, "377_01"));
  ok("not this kit for others", E.KIT.ruleSkill!(b, allies[1], costOf(b, y)) === null);
}

sec("[6] Full battle");
{
  const { b, y } = await match([unit(377, 40000, { spd: 160, efh: 80 }), unit(220, 30000), unit(306, 30000)],
    [unit(220, 30000, { cri: 60 }), unit(306, 30000, { cri: 60 }), unit(328, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Bunny Array cast", tr.some((x: any) => x.t === "SKILL_CAST" && x.actor === y.id && x.skill === sk(y, "377_02").name));
  ok("bombs set off in battle", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.actor === y.id && x.skill === "迷兔炸弹" && /引爆/.test(x.effect)));
  ok("Rabbit Ninja Dance cast", tr.some((x: any) => x.t === "SUBCAST" && x.actor === y.id && x.skill === "兔忍舞！！"));
  const decisions = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === y.id);
  ok("decides through the hand-written rule", decisions.length > 0 && decisions.every((x: any) => x.reason === "BETTING_RULE"), String(decisions.length));
  ok("no compiled purge from the Bunny Array", !tr.some((x: any) => x.t === "STATUS_REMOVE" && x.src === y.id && x.by === "DISPEL" && x.skill !== "梦心迷兔阵！"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, y, installed } = await match([unit(377, 20000), unit(220, 20000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no afterCast / rule / hook", (await E.KIT.afterCast!(b, y, sk(y, "377_02").ir)) === false && E.KIT.ruleSkill!(b, y, costOf(b, y)) === null && E.KIT.damageHook!(sk(y, "377_03").ir) === null);
  ok("BASE: no handler, no bombs", !b.bus.hasHandler("betting:377:bombs") && !b.bus.hasHandler("betting:377:count:" + y.id) && E.bombsOf(y) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26i: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
