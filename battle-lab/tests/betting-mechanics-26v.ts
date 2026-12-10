// tests/betting-mechanics-26v.ts — pool kit 神堕八岐大蛇 383 Fallen God Orochi (betting-fallen-god-orochi.ts), MAX (betting)
//   mode: L5 Upper Hand transformation (Serpent God 380% ATK HP, Orochi's stats, Soul Reproach, ally ATK sealed),
//   gates / consecutive cost / hand-written AI, Ritual of Judgment (per-20% steps: heal, damage +25 points, bar; L5 ATK
//   draw; sword break; Corruption; Orochi returns), Serpent God AoE cut and defeat (+100 SPD, no Power next turn),
//   Corruption (SPD, 24% HP loss, sleep, death bar / break), seals returned on death, Serpent God's Bite / Final
//   Judgment, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26v.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, setNote } = await import(R + "compile/betting-shared.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const E = await import(R + "compile/betting-fallen-god-orochi.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26v" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const o = b.teams[0].members.find((e: any) => E.isOrochi(e));
  return { b, o, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, orbs = 8) => {
  if (orbs > 0) gainOrbs(b, e, e.teamId, orbs, "test");
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, x: number, tol = 1) => Math.abs(a - x) < tol;
const costOf = (b: any, e: any) => (s: any) => E.KIT.cost!(b, e, s, s.cost);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 900000), weak(202, 900000)];
const RED = () => [unit(383, 40000), unit(203, 30000), unit(205, 30000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["383_01", "383_02", "383_03"].every(id => bettingKitSkillOf(id)?.module === "betting-fallen-god-orochi.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(383) === "betting-fallen-god-orochi.ts" && !!E.KIT.ruleSkill);
  const { b, o, installed } = await match(RED(), FOES(), 1, false);
  ok("installed once for Orochi", installed.length === 1 && installed[0].entityId === o.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:383:upper-hand:" + o.id) && b.bus.hasHandler("betting:383:death"));
  const f = sk(o, "383_02").ir.forms?.[0];
  ok("IR: 383_01 125%, 383_03 3 onibi 188%, Serpent God HP 380% ATK (L2 patch)",
    sk(o, "383_01").ir.damage[0].ratioMax === 125 && sk(o, "383_03").cost === 3 && sk(o, "383_03").ir.damage[0].ratio === 188 && f?.spec?.hp?.ratio === 3.8);
  ok("IR: Ritual's compiled self Corruption removed", JSON.stringify(sk(o, "383_03").ir.statusRefConditionOnly ?? []) === "[0]");
  ok("not an ally / not an enemy", !E.isOrochi(b.teams[0].members[1]) && !E.isOrochi(b.teams[1].members[0]));
}

sec("[1] L5 Upper Hand: Serpent God at battle start, seals");
{
  const { b, o, allies } = await match(RED(), FOES());
  const s = E.serpentOf(b, o);
  ok("Serpent God on the field", !!s && s.alive && E.isSerpent(s), String(s?.id));
  ok("HP = 380% of Orochi's ATK", near(s.maxHp, o.base.atk * 3.8), s.maxHp + " vs " + o.base.atk * 3.8);
  ok("Serpent God copies Orochi's ATK / DEF", near(s.prop("atk"), o.prop("atk")) && near(s.prop("def"), o.prop("def")), s.prop("atk") + "/" + s.prop("def"));
  ok("Serpent God has Soul Reproach + Ritual of Judgment", !!sk(s, "383_01") && !!sk(s, "383_03") && !sk(s, "383_02"));
  ok("Orochi off the field (untargetable)", o.caps.canBeTargeted === false && o.alive);
  ok("1 seal, 6% of each ally's initial ATK", E.sealsOf(o) === 1 && near(allies[1].prop("atk"), 3000 * 0.94) && near(E.sealedAtkOf(o), 2 * 3000 * 0.06), allies[1].prop("atk") + " sealed " + E.sealedAtkOf(o));
  ok("Upper Hand not counted as a consecutive cast", E.streakOf(o) === 0);
  ok("Serpent God immune to debuffs (engine)", s.statuses.some((x: any) => x.def.id === "summon_immune_debuff"));
}

sec("[2] Gates, consecutive cost, AI");
{
  const { b, o } = await match(RED(), FOES());
  const s = E.serpentOf(b, o);
  ok("Power gated while the Serpent God is out", E.KIT.gate!(b, o, sk(o, "383_02")) === "SERPENT_GOD_ON_FIELD");
  ok("Ritual gated on Orochi's own body", E.KIT.gate!(b, o, sk(o, "383_03")) === "SERPENT_GOD_STANCE_ONLY");
  ok("Ritual allowed for the Serpent God", E.KIT.gate!(b, s, sk(s, "383_03")) === null);
  const orbs = b.teams[0].orbs;
  (orbs as any).orb = 3;
  ok("Serpent God: Ritual with 3 onibi", E.KIT.ruleSkill!(b, s, costOf(b, s))?.skill?.ir?.id === "383_03");
  (orbs as any).orb = 2;
  ok("Serpent God: Soul Reproach when short", E.KIT.ruleSkill!(b, s, costOf(b, s))?.skill?.ir?.id === "383_01");
  ok("cost 0 before any cast; IR form also read", E.KIT.cost!(b, o, sk(o, "383_02"), 0) === 0 && E.KIT.cost!(b, o, sk(o, "383_02").ir, 0) === 0);
  await cast(b, s, "383_03", b.teams[1].members[0]);
  ok("Orochi back after the Ritual", !E.serpentOf(b, o) && o.caps.canBeTargeted !== false);
  (orbs as any).orb = 8;
  ok("Orochi AI: Power first", E.KIT.ruleSkill!(b, o, costOf(b, o))?.skill?.ir?.id === "383_02");
  await cast(b, o, "383_02", o, 0);
  ok("Power cast: Serpent God again, 2 seals, streak 1", !!E.serpentOf(b, o) && E.sealsOf(o) === 2 && E.streakOf(o) === 1);
  ok("next Power costs 1 (consecutive)", E.KIT.cost!(b, o, sk(o, "383_02"), 0) === 1 && E.KIT.cost!(b, o, sk(o, "383_02").ir, 0) === 1);
  await cast(b, E.serpentOf(b, o), "383_03", b.teams[1].members[0]);
  (orbs as any).orb = 0;
  ok("Orochi AI: Soul Reproach when Power is unaffordable", E.KIT.ruleSkill!(b, o, costOf(b, o))?.skill?.ir?.id === "383_01");
  await cast(b, o, "383_01", b.teams[1].members[0], 0);
  ok("Soul Reproach resets the streak", E.streakOf(o) === 0 && E.KIT.cost!(b, o, sk(o, "383_02"), 0) === 0);
}

sec("[3] Ritual of Judgment: steps, draw, break, Corruption, return");
{
  const { b, o, allies, foes } = await match(RED(), FOES());
  const s = E.serpentOf(b, o);
  o.hp = o.maxHp * 0.2;
  const atk0 = o.prop("atk"), sealed = E.sealedAtkOf(o), pos0 = b.timeline.get(o.id)?.pos ?? 0;
  const m = b.trace.length;
  await cast(b, s, "383_03", foes[0]);
  const tr = since(b, m);
  const dmg = tr.filter((t: any) => t.t === "DAMAGE" && t.src === s.id);
  const atk1 = o.prop("atk");
  ok("L5 draw: Orochi ATK + sealed ATK", near(atk1, atk0 + sealed), atk0 + " -> " + atk1);
  ok("full HP (5 steps): 313% of the drawn ATK on every enemy", dmg.length === 3 && dmg.every((t: any) => near(t.breakdown.base, atk1 * 3.13, 2)), dmg.map((t: any) => Math.round(t.breakdown.base)).join(","));
  ok("L2: Orochi heals 60% of his max HP", near(o.hp, o.maxHp * 0.8, 2), String(o.hp / o.maxHp));
  const sh = tr.find((t: any) => t.t === "TIMELINE_SHIFT" && t.id === o.id && t.skill === "审判仪式");
  ok("L3: Orochi +40% bar after returning", !!sh && sh.percent === 40 && (b.timeline.get(o.id)?.pos ?? 0) > pos0, JSON.stringify(sh ?? null));
  ok("1 Feather Slash broken", E.brokenOf(o) === 1);
  const corr = allies.filter((a: any) => a.id !== o.id && E.corruptedBy(a, o));
  ok("Corruption on exactly 1 ally (not Orochi)", corr.length === 1 && !E.isCorrupted(o));
  ok("Serpent God removed, Orochi targetable", !s.alive && tr.some((t: any) => t.t === "FORM_RETURN" && t.reason === "RITUAL") && o.caps.canBeTargeted !== false);
  // Half HP: 2 steps → 238%.
  await cast(b, o, "383_02", o, 0);
  const s2 = E.serpentOf(b, o);
  s2.hp = s2.maxHp * 0.5;
  const m2 = b.trace.length;
  await cast(b, s2, "383_03", foes[0]);
  const d2 = since(b, m2).filter((t: any) => t.t === "DAMAGE" && t.src === s2.id);
  ok("50% HP (2 steps): 238%", d2.length === 3 && d2.every((t: any) => near(t.breakdown.base, o.prop("atk") * 2.38, 2)), d2.map((t: any) => Math.round(t.breakdown.base)).join(","));
  ok("second Corruption goes to the other ally", allies.filter((a: any) => a.id !== o.id && E.corruptedBy(a, o)).length === 2);
  ok("draw capped at 100% initial ATK", E.drawAtk(b, o, "t") <= 3000 + 1e-6);
}

sec("[4] Serpent God: AoE cut, defeat");
{
  // The hits are dealt directly inside an enemy Orochi's skill scope: Ritual of Judgment (all enemies) vs Soul Reproach
  // (single target). The engine now lists the Serpent God as an enemy (summons are targetable), Orochi off the field not.
  const { b, o, allies, foes } = await match(RED(), [unit(383, 900000, { spd: 50 }), weak(205, 900000)], 1, false);
  await cast(b, o, "383_02", o, 0);
  const s = E.serpentOf(b, o);
  const eList = b.enemiesOf(foes[0].teamId);
  ok("engine: enemiesOf lists the Serpent God, not the off-field Orochi", eList.includes(s) && !eList.includes(o), eList.map((e: any) => e.id).join(","));
  const eo = foes[0];
  const hitIn = async (skill: string, dst: any) => {
    const m0 = b.trace.length;
    await b.withinResolution({ id: "SKILL:" + skill, type: "SKILL" }, () => b.withinResolution({ id: "HIT:" + skill + "#1", type: "HIT" },
      () => b.damage(eo, dst, 3000, "NORMAL", 1, null)));
    await b.drainEvents();
    return since(b, m0).find((t: any) => t.t === "DAMAGE" && t.dst === dst.id);
  };
  const onS = await hitIn("审判仪式", s), onA = await hitIn("审判仪式", allies[1]);
  ok("Serpent God takes 70% of an AoE (same DEF as the ally)", !!onS && !!onA && near(onS.final / onA.final, 0.7, 0.01), (onS?.final / onA?.final).toFixed(3));
  const m2 = b.trace.length;
  const single = await hitIn("灵魂惩戒", s);
  ok("single-target hit not cut", !!single && near(single.final, onA.final, 2) && !since(b, m2).some((t: any) => t.t === "PASSIVE_PROC" && /群体伤害/.test(t.effect)));
  await b.damage(foes[1], s, 10_000_000, "NORMAL", 1, null);
  await b.drainEvents();
  ok("defeated ⇒ Orochi returns", !s.alive && o.caps.canBeTargeted !== false && b.trace.some((t: any) => t.t === "FORM_RETURN" && t.reason === "SUMMON_DEATH"));
  ok("L4: +100 SPD for 1 turn", near(o.prop("spd"), o.base.spd + 100) && o.statuses.some((x: any) => x.def.id === E.DEFEAT_SPD_ID && x.remaining === 1), String(o.prop("spd")));
  ok("returned Orochi can be healed (stale off-field note dropped)", !o.notes.some((n: string) => n.startsWith("offField:form:")));
  ok("fell before its turn ⇒ no Power next turn (KB note)", E.skipsPower(o) && E.KIT.ruleSkill!(b, o, costOf(b, o))?.skill?.ir?.id === "383_01");
  await cast(b, o, "383_01", foes[1], 0);
  ok("after Soul Reproach: Power again", !E.skipsPower(o) && E.KIT.ruleSkill!(b, o, costOf(b, o))?.skill?.ir?.id === "383_02");
}

sec("[5] Corruption");
{
  const { b, o, allies, foes } = await match(RED(), FOES());
  const s = E.serpentOf(b, o);
  const a = allies[1];
  const spd0 = a.prop("spd");
  E.corrupt(b, o, a);
  ok("+40% SPD, common mark, undispellable", near(a.prop("spd"), spd0 * 1.4) && StatusBook.get(E.CORRUPTION_ID)?.category === "COMMON_MARK" && !a.dispel(E.CORRUPTION_ID));
  a.addStatus(StatusBook.get("sleep"), foes[0].id, 1, 2);
  const hp0 = a.hp;
  await b.bus.dispatch("TURN_START", { actor: a, type: "NORMAL" }, a.id, a.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
  ok("turn start: loses 24% current HP (HP loss)", near(a.hp, hp0 * 0.76) && b.trace.some((t: any) => t.t === "HP_LOSS" && t.dst === a.id));
  ok("wakes from Sleep", !a.statuses.some((x: any) => x.def.id === "sleep"));
  await b.bus.dispatch("TURN_START", { actor: a, type: "PSEUDO_TURN" }, a.id, a.teamId, (id: number) => b.teamOf(id));
  ok("no loss on a pseudo turn", near(a.hp, hp0 * 0.76));
  const sPos = b.timeline.get(s.id)?.pos ?? 0;
  const m = b.trace.length;
  await b.damage(foes[0], a, 10_000_000, "NORMAL", 1, null);
  await b.drainEvents();
  const sh = since(b, m).find((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "堕化");
  ok("bearer dies: +40% bar to the Serpent God (Orochi off the field)", !!sh && sh.id === s.id && sh.percent === 40 && (b.timeline.get(s.id)?.pos ?? 0) > sPos, JSON.stringify(sh ?? null));
  ok("1 Fallen Sword, 1 Feather Slash broken", E.fallenOf(o) === 1 && E.brokenOf(o) === 1);
}

sec("[6] Orochi's death returns the sealed ATK");
{
  const { b, o, allies, foes } = await match(RED(), FOES());
  await cast(b, E.serpentOf(b, o), "383_03", foes[0]);
  ok("ally ATK sealed", allies[1].prop("atk") < 3000);
  await b.damage(foes[0], o, 10_000_000, "NORMAL", 1, null);
  await b.drainEvents();
  ok("Orochi dead ⇒ ally ATK back", !o.alive && near(allies[1].prop("atk"), 3000) && near(allies[2].prop("atk"), 3000), String(allies[1].prop("atk")));
}

sec("[7] Serpent God's Bite / Final Judgment");
{
  const { b, o, foes } = await match(RED(), FOES());
  await cast(b, E.serpentOf(b, o), "383_03", foes[0]);
  setNote(o, "orochi383:broken=", 4);
  await cast(b, o, "383_02", o, 0);
  await cast(b, E.serpentOf(b, o), "383_03", foes[0]);
  ok("5th break ⇒ Bite ready", E.brokenOf(o) === 5 && E.phaseOf(o) === "BITE_READY");
  ok("AI casts Bite (the Power slot)", /蛇神之噬/.test(E.KIT.ruleSkill!(b, o, costOf(b, o))?.rule ?? ""));
  const m = b.trace.length;
  await cast(b, o, "383_02", o, 0);
  ok("Bite: no transformation, 6th sword, Final phase", !since(b, m).some((t: any) => t.t === "FORM_ENTER") && !E.serpentOf(b, o) && E.brokenOf(o) === 6 && E.phaseOf(o) === "FINAL");
  ok("Power gated afterwards; Final Judgment allowed", E.KIT.gate!(b, o, sk(o, "383_02")) === "REPLACED_BY_BITE_USED" && E.KIT.gate!(b, o, sk(o, "383_03")) === null);
  (b.teams[0].orbs as any).orb = 3;
  ok("AI: Final Judgment with 3 onibi", E.KIT.ruleSkill!(b, o, costOf(b, o))?.skill?.ir?.id === "383_03");
  const m2 = b.trace.length;
  await cast(b, o, "383_03", foes[0]);
  const d = since(b, m2).filter((t: any) => t.t === "DAMAGE" && t.src === o.id);
  const atk = o.prop("atk");
  ok("Final Judgment: 3 x 313% + 4 x 128%", d.length === 7 && d.slice(0, 3).every((t: any) => near(t.breakdown.base, atk * 3.13, 2)) && d.slice(3).every((t: any) => near(t.breakdown.base, atk * 1.28, 2)),
    d.map((t: any) => Math.round(t.breakdown.base)).join(","));
}

sec("[8] Full battle (hand-written AI)");
{
  const { b, o } = await match([unit(383, 40000, { spd: 130 }), unit(203, 30000), unit(205, 30000, { spd: 120 })],
    [unit(203, 60000, { atk: 2000 }), unit(205, 30000, { atk: 2000 }), unit(202, 30000, { atk: 2000 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Upper Hand at battle start", tr.some((t: any) => t.t === "SUBCAST" && t.actor === o.id && t.ref === "383_02"));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === o.id);
  ok("Orochi: hand-written rule, Power of the Fallen God chosen", dec.length > 0 && dec.every((t: any) => t.reason === "BETTING_RULE") && dec.some((t: any) => t.chosen === "神堕之力"), dec.map((t: any) => t.chosen).join(","));
  const sd = tr.filter((t: any) => t.t === "AI_DECISION" && String(t.rule ?? "").startsWith("蛇神:"));
  ok("Serpent God casts Ritual of Judgment", sd.some((t: any) => t.chosen === "审判仪式"));
  ok("Orochi returns after a Ritual", tr.some((t: any) => t.t === "FORM_RETURN" && t.reason === "RITUAL"));
  ok("Corruption applied", tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.CORRUPTION_ID));
  ok("consecutive Power costs onibi", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === o.id && t.skill === "神堕之力" && t.cost > 0));
  ok("Orochi never casts Ritual from his own body before Bite", !tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === o.id && t.skill === "审判仪式") || E.phaseOf(o) === "FINAL");
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, o, installed, foes } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:383:upper-hand:" + o.id));
  ok("BASE: no Upper Hand serpent / seals", E.sealsOf(o) === 0 && !b.trace.some((t: any) => t.t === "SUBCAST" && t.ref === "383_02"));
  ok("BASE: hooks inert", E.KIT.damageHook!({ id: "383_03" }) === null && E.KIT.gate!(b, o, sk(o, "383_03")) === null
    && E.KIT.ruleSkill!(b, o, (s: any) => s.cost) === null && E.KIT.cost!(b, o, sk(o, "383_02"), 0) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26v: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
