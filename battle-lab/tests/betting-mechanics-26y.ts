// tests/betting-mechanics-26y.ts — pool kit 猫川 569 Nekogawa (betting-nekogawa.ts), MAX (betting) mode:
//   wiring + IR patches, L5 Upper Hand spring, basic ×2 and allies' basic damage +50%, passing the spring (pull,
//   natural advance, push back, passive seal), L3 bar jump, Spring Cat (6 basics ⇒ 6 × 125% + resummon), recast,
//   AI, owner death, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26y.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { removeSummon } = await import(R + "kernel/summon.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, shiftBar } = await import(R + "compile/betting-shared.ts");
const N = await import(R + "compile/betting-nekogawa.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}, soulIds: number[] = []) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds,
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26y" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = N.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => N.isNekogawa(e));
  return { b, k, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgBy = (tr: any[], src: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src);
const sumDmg = (tr: any[], src: number) => dmgBy(tr, src).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
const pos = (b: any, e: any) => b.timeline.get(e.id)?.pos;
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const debuffDef = () => markDef({ id: "t26y:debuff", name: "测试减益", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "test debuff" } as any, StatusBook);
const sealDef = () => markDef({ id: "t26y:seal", name: "测试压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test passive seal" } as any, StatusBook);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const RED = () => [unit(569, 40000, { atk: 3000 }), unit(202, 30000, { atk: 6000 }), unit(203, 25000, { atk: 1000 })];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(N.KIT));
  ok("coverage declares all three skills", ["569_01", "569_02", "569_03"].every(id => bettingKitSkillOf(id)?.module === "betting-nekogawa.ts"));
  ok("hand-written AI rule registered", bettingAiRuleOf(569) === "betting-nekogawa.ts" && !!N.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once for Nekogawa", installed.length === 1 && installed[0].entityId === k.id);
  const nHandlers = (b.bus as any).handlers.length;
  const adv = b.timeline.advance;
  ok("install idempotent", N.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === nHandlers && b.timeline.advance === adv);
  ok("IR: 569_01 62% x2 (compiled, kept)", sk(k, "569_01").ir.damage[0].ratioMax === 62 && sk(k, "569_01").ir.hits === 2);
  ok("IR: 569_02 compiled dispels removed", sk(k, "569_02").ir.purge.length === 0);
  ok("IR: 569_03 compiled placement removed", sk(k, "569_03").ir.forms.length === 0);
}

sec("[1] L5 Upper Hand: the spring at battle start");
{
  const { b, k } = await match(RED(), FOES());
  const s = N.springOf(b, k);
  ok("spring summoned at battle start (free)", !!s && b.teams[0].orbs.current >= 0 && b.trace.some((t: any) => t.t === "SUBCAST" && t.reason === "先机"));
  ok("HP 550% of his ATK, 100% DEF", s && s.maxHp === 16500 && s.base.def === 400, s ? s.maxHp + " / " + s.base.def : "none");
  ok("immune to debuffs and controls, no action, not on the bar", s && s.hasStatus("summon_immune_debuff") && s.hasStatus("summon_immune_control") && !b.timeline.has(s.id));
  ok("basic count starts at 0", N.basicsCounted(s) === 0);
}

sec("[2] Aura: his basic x2, allies' basic damage +50%");
{
  const { b, k, allies, foes } = await match(RED(), FOES());
  const dps = allies[1];
  let m = b.trace.length;
  await cast(b, k, "569_01", foes[0]);
  const withSpring = since(b, m);
  m = b.trace.length;
  await cast(b, dps, "202_01", foes[0]);
  const dpsWith = sumDmg(since(b, m), dps.id);
  ok("his basic: 2 hits", dmgBy(withSpring, k.id).length === 2);
  await removeSummon(b, N.springOf(b, k), "test");
  m = b.trace.length;
  await cast(b, k, "569_01", foes[0]);
  const plain = since(b, m);
  m = b.trace.length;
  await cast(b, dps, "202_01", foes[0]);
  const dpsPlain = sumDmg(since(b, m), dps.id);
  const r = sumDmg(withSpring, k.id) / sumDmg(plain, k.id);
  ok("his basic with the spring = x2 coefficient x1.5 basic damage = x3", near(r, 3, 0.01), r.toFixed(3));
  ok("ally basic with the spring x1.5", near(dpsWith / dpsPlain, 1.5, 0.01), dpsPlain + " → " + dpsWith);
}

sec("[3] Passing the spring by a bar pull");
{
  const { b, k, allies, foes } = await match(RED(), FOES());
  const ally = allies[2];
  ally.hp = ally.maxHp * 0.5;
  ally.addStatus(StatusBook.get("silence"), foes[0].id, 1, 2, [], 1);
  ally.addStatus(debuffDef(), foes[0].id, 1, 2, [], 1);
  setPos(b, ally, 6000);
  shiftBar(b, ally, 0.2, "test");
  await N.flushSpring(b);
  ok("ally recovered 98% of his ATK (2940)", near(ally.hp - ally.maxHp * 0.5, 2940, 1), String(ally.hp - ally.maxHp * 0.5));
  ok("control dispelled first, debuff kept", !ally.hasStatus("silence") && ally.hasStatus("t26y:debuff"));
  ok("ally bar not jumped", near(pos(b, ally), 8000, 1), String(pos(b, ally)));
  // Pushed back below and pulled across again: heals again (the debuff goes now).
  shiftBar(b, ally, -0.3, "test");
  await N.flushSpring(b);
  const hp1 = ally.hp;
  ok("push back: no heal", near(hp1, ally.maxHp * 0.5 + 2940, 1));
  shiftBar(b, ally, 0.3, "test");
  await N.flushSpring(b);
  ok("crossing again: heals again + debuff dispelled", near(ally.hp - hp1, 2940, 1) && !ally.hasStatus("t26y:debuff"));
  // Himself: recovery x2 and L3 jump to the end of the bar.
  k.hp = k.maxHp * 0.5;
  setPos(b, k, 6000);
  shiftBar(b, k, 0.2, "test");
  await N.flushSpring(b);
  ok("L3: his bar jumps to the end", near(pos(b, k), GOAL, 1e-6), String(pos(b, k)));
  ok("L2: he recovers x2 (5880)", near(k.hp - k.maxHp * 0.5, 5880, 1), String(k.hp - k.maxHp * 0.5));
  // Passive sealed: no heal for the ally, L3 jump still.
  k.addStatus(sealDef(), foes[0].id, 1, 99999, [], 1);
  const hp2 = ally.hp;
  setPos(b, ally, 6000); setPos(b, k, 6000);
  const mk = b.trace.length;
  shiftBar(b, ally, 0.2, "test"); shiftBar(b, k, 0.2, "test");
  await N.flushSpring(b);
  ok("passive sealed: no passing heal", ally.hp === hp2 && since(b, mk).some((t: any) => t.t === "PASSIVE_SKIPPED" && t.skill === "泉涌"));
  ok("passive sealed: L3 jump still", near(pos(b, k), GOAL, 1e-6));
}

sec("[4] Natural advance: crossing and L3 arrival");
{
  const { b, k, allies, foes } = await match([unit(569, 40000), unit(202, 30000, { spd: 50 }), unit(203, 25000, { spd: 50 })], FOES());
  const [, a1, a2] = allies;
  a1.hp = a1.maxHp * 0.5;
  setPos(b, k, 0); setPos(b, a1, 5000); setPos(b, a2, 0);
  for (const f of foes) setPos(b, f, 0);
  const id = b.timeline.advance();
  ok("he arrives when he reaches 70% (t = 70)", id === k.id && near(b.timeline.lastDt, 70, 1e-6), id + " dt=" + b.timeline.lastDt);
  ok("others moved for 70", near(pos(b, a1), 8500, 1e-6) && near(pos(b, a2), 3500, 1e-6), pos(b, a1) + " / " + pos(b, a2));
  await N.flushSpring(b);
  ok("ally that crossed 70% healed, the other not", near(a1.hp - a1.maxHp * 0.5, 2940, 1) && a2.hp === a2.maxHp);
  const id2 = b.timeline.advance();
  ok("next: the ally arrives first (no jump)", id2 === a1.id && near(pos(b, k), 3000, 1e-6), id2 + " k=" + pos(b, k));
}

sec("[5] Spring Cat: 6 ally basics ⇒ 6 × 125%, then resummon");
{
  const { b, k, allies, foes } = await match(RED(), FOES());
  const s = N.springOf(b, k);
  const helper = allies[2];
  for (let i = 0; i < 5; i++) await cast(b, helper, "203_01", foes[0]);
  ok("5 basics counted, no cat yet", N.basicsCounted(s) === 5 && !b.trace.some((t: any) => t.skill === "泉水化猫"));
  for (const a of allies) a.hp = a.maxHp * 0.5;
  const mk = b.trace.length;
  await cast(b, helper, "203_01", foes[0]);
  const tr = since(b, mk);
  const cats = dmgBy(tr, k.id);
  ok("6th basic: 6 hits from Nekogawa", cats.length === 6 && tr.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "泉水化猫"), String(cats.length));
  ok("counter reset, spring kept", N.basicsCounted(s) === 0 && N.springOf(b, k) === s);
  ok("resummon: every ally healed 2940 (not doubled)", allies.every((a: any) => near(a.hp - a.maxHp * 0.5, 2940, 1)), allies.map((a: any) => Math.round(a.hp - a.maxHp * 0.5)).join(","));
  // 125% vs his 62% basic hit on a target with the same DEF (spring removed for the plain hit).
  await removeSummon(b, s, "test");
  const m2 = b.trace.length;
  await cast(b, k, "569_01", foes[0]);
  const hit = Number(dmgBy(since(b, m2), k.id)[0].final);
  ok("cat hit = 125/62 of a plain basic hit", near(Number(cats[0].final) / hit, 125 / 62, 0.01), (Number(cats[0].final) / hit).toFixed(3));
}

sec("[6] AI and recast");
{
  const { b, k, allies, foes } = await match(RED(), FOES());
  setOrbs(b, k, 4);
  let mk = b.trace.length;
  await b.runTurn(k, "NORMAL");
  let dec = since(b, mk).find((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
  ok("spring on the field: basic", dec?.chosen === "探温", JSON.stringify(dec?.rule));
  await removeSummon(b, N.springOf(b, k), "test");
  setOrbs(b, k, 2);
  mk = b.trace.length;
  await b.runTurn(k, "NORMAL");
  dec = since(b, mk).find((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
  ok("no spring: Marrow Cleansing, spring back", dec?.chosen === "洗筋伐髓" && !!N.springOf(b, k), JSON.stringify(dec?.rule));
  await removeSummon(b, N.springOf(b, k), "test");
  setOrbs(b, k, 0);
  mk = b.trace.length;
  await b.runTurn(k, "NORMAL");
  dec = since(b, mk).find((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
  ok("no spring, no onibi: basic", dec?.chosen === "探温" && !N.springOf(b, k));
  // Recast with the spring on the field.
  setOrbs(b, k, 2);
  await cast(b, k, "569_03", allies[1]);
  const s = N.springOf(b, k);
  for (const a of allies) a.hp = a.maxHp * 0.5;
  setOrbs(b, k, 2);
  mk = b.trace.length;
  await cast(b, k, "569_03", allies[1]);
  ok("recast: same spring, allies healed 2940", N.springOf(b, k) === s && allies.every((a: any) => near(a.hp - a.maxHp * 0.5, 2940, 1))
    && since(b, mk).some((t: any) => t.t === "SUBCAST" && /再次召唤/.test(String(t.clause))));
  // Owner death removes the spring.
  k.hp = 1;
  await b.damage(foes[2], k, 1e7, "NORMAL", 1, null);
  await b.drainEvents();
  ok("Nekogawa dies ⇒ spring removed", !k.alive && !s.alive && b.trace.some((t: any) => t.t === "SUMMON_REMOVE" && t.reason === "OWNER_DEATH"));
}

sec("[7] Full battle");
{
  const { b, k } = await match([unit(569, 60000, { spd: 120 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 2, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
  // The spring is a targetable summon (engine: enemies can target summons): when enemies destroy it, his next
  // decision summons it again (Marrow Cleansing); otherwise he basic-attacks while it stands.
  const springIds = new Set(tr.filter((t: any) => t.t === "SUMMON_CREATE" && t.tipsId === N.SPRING_TIPS).map((t: any) => t.summon));
  const springDeaths = tr.filter((t: any) => t.t === "DEATH" && springIds.has(t.id)).length;
  const recasts = dec.filter((t: any) => t.chosen === "洗筋伐髓").length;
  ok("AI: basic with the spring, Marrow Cleansing only after the spring fell",
    dec.length > 0 && dec.every((t: any) => t.chosen === "探温" || t.chosen === "洗筋伐髓") && recasts <= springDeaths,
    "recasts " + recasts + " / spring deaths " + springDeaths + " · " + dec.map((t: any) => t.chosen).join(","));
  ok("basic target rule (<40% HP) compiled", tr.some((t: any) => t.t === "AI_TARGET" && t.actor === k.id && t.rule === "优先选择血量低于40%的敌方单位"));
  ok("passing heals", tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.skill === "泉涌").length > 5);
  ok("L3 jumps", tr.some((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "洗筋伐髓·L3"));
  ok("Spring Cat fired", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "泉水化猫"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, allies } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler, timeline not wrapped", !b.bus.hasHandler("betting:569:count") && !Object.prototype.hasOwnProperty.call(b.timeline, "advance"));
  ok("BASE: no spring at battle start", !N.springOf(b, k));
  ok("BASE: hooks inert", N.KIT.ruleSkill!(b, k, () => 0) === null && N.KIT.damageHook!(sk(k, "569_01").ir) === null);
  ok("BASE: compiled IR unpatched", sk(k, "569_03").ir.forms.length === 1 && sk(k, "569_02").ir.purge.length === 2);
  ok("BASE: afterCast inert", (await N.KIT.afterCast!(b, k, sk(k, "569_03").ir)) === false && allies.length === 3);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26y: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
