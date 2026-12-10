// tests/betting-mechanics-22a.ts — 天火命铃彦姬 602 kit (betting-suzuhiko602.ts), MAX (betting) mode:
//   · KB AI: 与我燎原 whenever onibi allows, else 铃刀;
//   · battle start: 先机 火幕 (280% ATK, expires at her next action without detonating) + 1 心火 on every ally;
//   · 心火 stacks (+12% dmg / 12% DR each), transfers: her turn end (random, uncontrolled first), control gone, death;
//   · 与我燎原: designated ally's 心火 → her, +20% bar on that ally, 3 × 50% to all enemies; replacement flag;
//   · 火幕 regained after each active cast (detonates at her next action: 65% of the remaining shield to all enemies);
//   · L5: control gone on her ⇒ detonating 火幕 + 30% bar; 天火破妄 unlock (+100% bar), 3 onibi, final 240% hit, control immunity;
//   · full battle runs with the kit installed; BASE mode: nothing answers.
// The kit is wired through betting-m16.ts; KIT.install is also called by hand before runStartup (idempotent handler ids).
// Run: node battle-lab/tests/betting-mechanics-22a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { TurnType, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { KIT, SUZU602, HEART_ID, WARD_ID, heartsOn, isReplaced } = await import(R + "compile/betting-suzuhiko602.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t22a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const find = (charId: number, team = 0) => b.teams[team].members.find((e: any) => e.skills.some((s: any) => s.ir?.charId === charId));
  return { b, find, installed };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const disp = (b: any, code: string, e: any, type = TurnType.NORMAL) => b.bus.dispatch(code, { actor: e, type }, e.id, e.teamId, (id: number) => b.teamOf(id));
const costOf = (s: any) => Number(s.cost) || 0;
const curtains = (e: any, tag?: string) => (e.shields as any[]).filter((s: any) => !s.broken && String(s.tag).startsWith("602curtain") && (!tag || s.tag === tag));
const runS3 = async (b: any, s: any) => {
  const x = sk(s, "602_03").ir;
  const hook = KIT.damageHook!(x)!;
  return b.withinResolution({ id: "SKILL:" + x.name, type: "SKILL" }, () => hook.run(b, s, [], b.teams[1].members[0]));
};
const stun = () => StatusBook.get("stun");

sec("[0] Wiring");
{
  ok("patch 602_02: compiled 火幕 / 心火 grants removed", JSON.stringify((KIT.patches as any)["602_02"]?.patch?.statusRefConditionOnly) === "[0,1,2]");
  ok("patch 602_03: compiled self pull / mark removed", (KIT.patches as any)["602_03"]?.patch?.timeline?.length === 0
    && JSON.stringify((KIT.patches as any)["602_03"]?.patch?.statusRefConditionOnly) === "[0,1]");
  ok("damage hook only for 602_03", !!KIT.damageHook!({ id: "602_03" }) && KIT.damageHook!({ id: "376_03" }) === null);
}

sec("[1] KB AI: 与我燎原 when onibi allows, else 铃刀");
{
  const { b, find } = await match([unit(602, 30000), unit(220, 30000)], [unit(220, 90000)]);
  const s = find(602, 0);
  b.teams[0].orbs.orb = 8;
  ok("8 onibi ⇒ 与我燎原", KIT.ruleSkill!(b, s, costOf)?.skill?.ir?.id === "602_03");
  b.teams[0].orbs.orb = 1;
  ok("1 onibi ⇒ 铃刀", KIT.ruleSkill!(b, s, costOf)?.skill?.ir?.id === "602_01");
  ok("not her ⇒ null", KIT.ruleSkill!(b, b.teams[0].members.find((e: any) => e.id !== s.id), costOf) === null);
}

sec("[2] Battle start: 先机 火幕 + 心火 on everyone; 先机 curtain ends at her next action without damage");
{
  const { b, find, installed } = await match([unit(602, 30000), unit(220, 30000), unit(220, 30000)], [unit(220, 90000), unit(220, 90000)]);
  const s = find(602, 0), [, a1, a2] = b.teams[0].members;
  ok("installed once", installed.length === 1 && installed[0].entityId === s.id);
  const c = curtains(s, "602curtain:senki");
  ok("火幕 = 280% ATK", c.length === 1 && Math.abs(c[0].value - s.prop("atk") * SUZU602.curtainAtk) < 1, `${c[0]?.value}`);
  ok("1 心火 on her and on each ally", heartsOn(s) === 1 && heartsOn(a1) === 1 && heartsOn(a2) === 1);
  ok("心火: +12% dmg dealt, 12% DR", Math.abs(a1.prop("dmgDealtB") - 0.12) < 1e-9 && Math.abs(a1.prop("dmgTakenD") + 0.12) < 1e-9, `${a1.prop("dmgDealtB")} / ${a1.prop("dmgTakenD")}`);
  const hp = b.teams[1].members.map((e: any) => e.hp);
  const mark = b.trace.length;
  await disp(b, EV.TURN_START, s);
  ok("先机 curtain gone at her turn start", curtains(s).length === 0);
  ok("…and no detonation damage", !since(b, mark).some((t: any) => t.t === "DAMAGE") && b.teams[1].members.every((e: any, i: number) => e.hp === hp[i]));
}

sec("[3] Her turn end: one ally's 心火 moves to her (stacks)");
{
  const { b, find } = await match([unit(602, 30000), unit(220, 30000), unit(220, 30000)], [unit(220, 90000)]);
  const s = find(602, 0), [, a1, a2] = b.teams[0].members;
  a1.addStatus(stun(), b.teams[1].members[0].id, 1, 2, [], 1);
  await disp(b, EV.TURN_END, s);
  ok("uncontrolled ally first: a2 gave its 心火", heartsOn(a2) === 0 && heartsOn(a1) === 1 && heartsOn(s) === 2);
  ok("2 stacks ⇒ +24% dmg / 24% DR", Math.abs(s.prop("dmgDealtB") - 0.24) < 1e-9 && Math.abs(s.prop("dmgTakenD") + 0.24) < 1e-9);
  // Control gone on a1 ⇒ its 心火 moves to her.
  const st = a1.statuses.find((x: any) => x.def.id === "stun");
  a1.expireStatus(st);
  b.queueEvent(EV.STATUS_EXPIRE, { battle: b, entity: a1, status: "stun", name: "眩晕", reason: "DURATION" }, a1.id, a1.teamId);
  await b.drainEvents();
  ok("control gone ⇒ 心火 → her", heartsOn(a1) === 0 && heartsOn(s) === 3);
  ok("no other carrier ⇒ 天火破妄 unlocked", isReplaced(s));
  ok("unlock: +100% bar on her", b.trace.some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === s.id && Math.abs(t.percent - SUZU602.unlockBar) < 1e-9 && t.skill === "天火破妄"));
}

sec("[4] Death of a bearer: 心火 moves to her");
{
  const { b, find } = await match([unit(602, 30000), unit(220, 30000)], [unit(220, 90000)]);
  const s = find(602, 0), a1 = b.teams[0].members.find((e: any) => e.id !== s.id);
  a1.hp = 0; a1.hpZero = true;
  await b.resolveLethal(a1, b.teams[1].members[0].id);
  await b.drainEvents();
  ok("ally died", !a1.alive);
  ok("its 心火 moved to her", heartsOn(s) === 2, String(heartsOn(s)));
}

sec("[5] 与我燎原: transfer + 20% bar on the designated ally, 3 × 50% to all enemies; replacement");
{
  const { b, find } = await match([unit(602, 30000), unit(220, 30000, { atk: 5000 }), unit(220, 30000)], [unit(220, 900000), unit(220, 900000)]);
  const s = find(602, 0), [, a1, a2] = b.teams[0].members;
  const mark = b.trace.length;
  await runS3(b, s);
  const tr = since(b, mark);
  ok("highest-ATK carrier designated: a1's 心火 → her", heartsOn(a1) === 0 && heartsOn(a2) === 1 && heartsOn(s) === 2);
  ok("+20% bar on a1", tr.some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === a1.id && Math.abs(t.percent - SUZU602.s3Bar) < 1e-9));
  const d = tr.filter((t: any) => t.t === "DAMAGE" && t.src === s.id);
  ok("6 damage events (3 hits × 2 enemies)", d.length === 6, String(d.length));
  ok("not replaced yet (a2 still carries)", !isReplaced(s));
  await runS3(b, s);
  ok("last carrier taken ⇒ replaced by 天火破妄", heartsOn(a2) === 0 && heartsOn(s) === 3 && isReplaced(s));
  const m2 = b.trace.length;
  await runS3(b, s);
  const dd = since(b, m2).filter((t: any) => t.t === "DAMAGE" && t.src === s.id);
  const [f1] = b.teams[1].members;
  ok("天火破妄: 3 × 2 enemies + 1 final hit on the main target", dd.length === 7 && dd[6].dst === f1.id, String(dd.length));
  ok("天火破妄: final hit 240% vs 50% hits (≈4.8×)", dd.length === 7 && Math.abs(dd[6].final / dd[0].final - SUZU602.breakFinal / SUZU602.breakRatio) < 0.2, `${dd[0]?.final} / ${dd[6]?.final}`);
  ok("天火破妄: no transfer / ally bar", !since(b, m2).some((t: any) => t.t === "TIMELINE_SHIFT" || t.t === "STATUS_TRANSFER"));
  const ward = s.statuses.find((x: any) => x.def.id === WARD_ID);
  ok("天火破妄: control immunity through her next turn", !!ward && (ward.def.immuneTo ?? []).includes("CONTROL") && ward.remaining === SUZU602.wardTurns && ward.def.durationPolicy === "TARGET_TURN");
  ok("replaced skill costs 3 onibi", KIT.cost!(b, s, sk(s, "602_03"), 2) === SUZU602.breakCost);
  // The cast path (character.ts execute) hands the hook the IR, the AI path the skill object: both must price it 3.
  const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
  const aiCost = bettingCostOf(b, s, sk(s, "602_03")), castCost = bettingCostOf(b, s, sk(s, "602_03").ir);
  ok("AI path and cast path agree on 天火破妄's cost (3)", aiCost === SUZU602.breakCost && castCost === SUZU602.breakCost, `${aiCost} / ${castCost}`);
  const kcost = (x: any) => KIT.cost!(b, s, x, costOf(x));
  b.teams[0].orbs.orb = 2;
  ok("2 onibi ⇒ 铃刀 (天火破妄 needs 3)", KIT.ruleSkill!(b, s, kcost)?.skill?.ir?.id === "602_01");
  b.teams[0].orbs.orb = 3;
  ok("3 onibi ⇒ 天火破妄", /天火破妄/.test(String(KIT.ruleSkill!(b, s, kcost)?.rule)) && KIT.ruleSkill!(b, s, kcost)?.skill?.ir?.id === "602_03");
}

sec("[5b] After an active cast: detonating 火幕 regained; detonates at her next action");
{
  const { b, find } = await match([unit(602, 30000), unit(220, 30000)], [unit(220, 900000), unit(220, 900000)]);
  const s = find(602, 0);
  await disp(b, EV.TURN_START, s);   // 先机 curtain ends
  ok("afterCast(602_03) handled", KIT.afterCast!(b, s, sk(s, "602_03").ir) === true);
  const c = curtains(s, "602curtain:blast");
  ok("curtain 280% ATK regained", c.length === 1 && Math.abs(c[0].value - s.prop("atk") * SUZU602.curtainAtk) < 1);
  ok("basic attack does not regain", KIT.afterCast!(b, s, sk(s, "602_01").ir) === false && curtains(s).length === 1);
  const left = c[0].value;
  const m = b.trace.length;
  await disp(b, EV.TURN_START, s);
  const d = since(b, m).filter((t: any) => t.t === "DAMAGE" && t.src === s.id);
  ok("detonation: both enemies hit", d.length === 2 && curtains(s).length === 0, String(d.length));
  ok("detonation damage ≤ 65% of the shield (DEF applies)", d.length === 2 && d[0].final > 0 && d[0].final <= left * SUZU602.detonate + 1, `${d[0]?.final} vs ${left * SUZU602.detonate}`);
}

sec("[6] L5: control gone on her ⇒ detonating 火幕 + 30% bar; detonation at her next action");
{
  const { b, find } = await match([unit(602, 30000), unit(220, 30000)], [unit(220, 900000), unit(220, 900000)]);
  const s = find(602, 0);
  await disp(b, EV.TURN_START, s);   // the 先机 curtain ends
  s.addStatus(stun(), b.teams[1].members[0].id, 1, 1, [], 1);
  const st = s.statuses.find((x: any) => x.def.id === "stun");
  s.expireStatus(st);
  const mark = b.trace.length;
  b.queueEvent(EV.STATUS_EXPIRE, { battle: b, entity: s, status: "stun", name: "眩晕", reason: "DURATION" }, s.id, s.teamId);
  await b.drainEvents();
  const c = curtains(s, "602curtain:blast");
  ok("detonating 火幕 280% ATK", c.length === 1 && Math.abs(c[0].value - s.prop("atk") * SUZU602.curtainAtk) < 1);
  ok("+30% bar on her", since(b, mark).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === s.id && Math.abs(t.percent - SUZU602.l5Bar) < 1e-9));
  c[0].value = 4000;
  const m2 = b.trace.length;
  await disp(b, EV.TURN_START, s);
  const d = since(b, m2).filter((t: any) => t.t === "DAMAGE" && t.src === s.id);
  ok("detonation hits both enemies", d.length === 2, String(d.length));
  ok("curtain consumed", curtains(s).length === 0);
}

sec("[7] Full battle with the kit installed");
{
  const { b, find } = await match([unit(602, 60000, { spd: 130 }), unit(220, 60000), unit(220, 60000)], [unit(220, 60000), unit(220, 60000), unit(220, 60000)], 7, false);
  const res = await b.run();
  const s = find(602, 0);
  ok("battle finished", res && typeof res.turns === "number" && res.turns > 0, JSON.stringify(res));
  ok("battle start 火幕 applied", b.trace.some((t: any) => t.t === "SHIELD_APPLY" && t.src === s.id && t.skill === "焚心照夜"));
  ok("turn-end transfers happened", b.trace.some((t: any) => t.t === "STATUS_TRANSFER" && t.dst === s.id));
  const hers = b.turnLog.filter((l: any) => l.actorId === s.id).map((l: any) => l.skill);
  ok("wired AI: she cast 与我燎原 / 天火破妄 in a real battle", hers.some((n: string) => n === sk(s, "602_03").name), hers.join(","));
  ok("after-cast 火幕 regained in a real battle", b.trace.some((t: any) => t.t === "SHIELD_APPLY" && t.src === s.id && t.reason === "AFTER_CAST"));
  ok("she cast skills",b.trace.some((t: any) => t.t === "SKILL_CAST" && t.actor === s.id) || b.turnLog.some((l: any) => l.actorId === s.id));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, find, installed } = await match([unit(602, 30000), unit(220, 30000)], [unit(220, 20000)]);
  const s = find(602, 0);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no rule", KIT.ruleSkill!(b, s, costOf) === null);
  ok("BASE: no damage hook", KIT.damageHook!(sk(s, "602_03").ir) === null);
  ok("BASE: no kit 火幕", curtains(s).length === 0);
  ok("BASE: no kit 心火 stacks on her", !s.statuses.some((x: any) => x.def.id === HEART_ID && x.sourceId === s.id && x.stacks > 1));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-22a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
