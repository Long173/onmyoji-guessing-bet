// tests/betting-mechanics-27a.ts — pool kit 泷夜叉姬 338 Takiyashahime (betting-takiyashahime.ts), MAX (betting) mode:
//   wiring + compiled IR kept, Shadowless Setting Sun + Plunder (180 DEF ignored above 50% HP), the folded Moon Arcana
//   switch to Sleepless Hazy Moon + Swift Wind (5 x 63%, +30% below 50% HP) only when exactly 1 living non-summon enemy
//   remains (user) and its cooldown, Flowing Stream (dispel or
//   -5% bar, once per target per cast), Immovable (no soul trigger, Moon's Protection), onibi-short fallback, gate,
//   full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-27a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { EntityType } = await import(R + "kernel/entity.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested, ensureGlobalHandler } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const T = await import(R + "compile/betting-takiyashahime.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t27a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = T.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const t = b.teams[0].members.find((e: any) => T.isTakiyasha(e));
  return { b, t, installed, foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const sumOn = (tr: any[], src: number, dst: number) => dmgOn(tr, src, dst).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
const pos = (b: any, e: any) => b.timeline.get(e.id)?.pos;
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const kill = (e: any) => { e.hp = 0; e.alive = false; };
const revive = (e: any) => { e.hp = e.maxHp; e.alive = true; };
const switches = (tr: any[], id: number) => tr.filter((t: any) => t.t === "SUBCAST" && t.actor === id && t.ref === "338_02");
const buffDef2 = () => markDef({ id: "t27a:buff2", name: "测试增益2", category: StatusCategory.BUFF_STATE, dispellable: true, removable: true, desc: "test buff 2" } as any, StatusBook);
const buffDef = () => markDef({ id: "t27a:buff", name: "测试增益", category: StatusCategory.BUFF_STATE, dispellable: true, removable: true, desc: "test buff" } as any, StatusBook);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune. DEF 400.
const FOES3 = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const FOES2 = () => [weak(203, 900000), weak(205, 800000)];
const RED = () => [unit(338, 60000, { atk: 3000 }), unit(202, 30000), unit(203, 30000)];
const PLUNDER = 300 / (300 + 220), PLAIN = 300 / 700;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(T.KIT));
  ok("coverage declares all three skills", ["338_01", "338_02", "338_03"].every(id => bettingKitSkillOf(id)?.module === "betting-takiyashahime.ts"));
  ok("no hand-written AI rule (KB rule compiled, kept)", bettingAiRuleOf(338) === null && !T.KIT.ruleSkill);
  const { b, t, installed } = await match(RED(), FOES3());
  ok("installed once for Takiyashahime", installed.length === 1 && installed[0].entityId === t.id);
  const nHandlers = (b.bus as any).handlers.length;
  ok("install idempotent", T.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === nHandlers);
  ok("IR: 338_01 125% (compiled, kept)", sk(t, "338_01").ir.damage[0].ratioMax === 125);
  ok("IR: 338_03 segments 12/24/136 all enemies (generated patch, kept)",
    JSON.stringify(sk(t, "338_03").ir.damageSegments.map((s: any) => [s.ratio, s.scope])) === JSON.stringify([[12, "ENEMY_ALL"], [24, "ENEMY_ALL"], [136, "ENEMY_ALL"]]));
  ok("battle start: Setting Sun + Plunder, switch ready", T.formOf(t) === "SUN" && T.effectOf(t) === "PLUNDER" && T.switchCooldown(t) === 0);
  ok("gate: Moon Arcana never an action", T.KIT.gate!(b, t, sk(t, "338_02")) === "SWITCH_FOLDED_INTO_SKILL3" && T.KIT.gate!(b, t, sk(t, "338_03")) === null);
}

sec("[1] Shadowless Setting Sun + Plunder");
{
  const { b, t, foes } = await match(RED(), FOES3());
  foes[2].hp = foes[2].maxHp * 0.4;   // below 50%: no Plunder; 3 foes ⇒ the AI keeps the AoE form
  setOrbs(b, t, 3);
  const mk = b.trace.length;
  await cast(b, t, "338_03", foes[0]);
  const tr = since(b, mk);
  ok("no switch (3 enemies)", switches(tr, t.id).length === 0 && T.formOf(t) === "SUN");
  ok("3 hits on every enemy", foes.every((f: any) => dmgOn(tr, t.id, f.id).length === 3));
  const full = 3000 * 1.72 * PLUNDER, low = 3000 * 1.72 * PLAIN;
  ok("above 50% HP: 172% with 180 DEF ignored", near(sumOn(tr, t.id, foes[0].id), full, 1.5) && near(sumOn(tr, t.id, foes[1].id), full, 1.5), sumOn(tr, t.id, foes[0].id).toFixed(2) + " vs " + full.toFixed(2));
  ok("below 50% HP: full DEF", near(sumOn(tr, t.id, foes[2].id), low, 1.5), sumOn(tr, t.id, foes[2].id).toFixed(2) + " vs " + low.toFixed(2));
  ok("9 hits in all", tr.filter((x: any) => x.t === "DAMAGE" && x.src === t.id).length === 9);
}

sec("[2] Switch: Sleepless Hazy Moon + Swift Wind (exactly 1 enemy left), cooldown");
{
  const { b, t, foes } = await match(RED(), FOES2());
  foes[1].hp = foes[1].maxHp * 0.4;
  setOrbs(b, t, 3);
  let mk = b.trace.length;
  await cast(b, t, "338_03", foes[0]);
  let tr = since(b, mk);
  ok("2 enemies (one below 50%): no switch, Setting Sun", switches(tr, t.id).length === 0 && T.formOf(t) === "SUN" && foes.every((f: any) => dmgOn(tr, t.id, f.id).length === 3));
  ok("wantedStance: 2 enemies => Setting Sun + Plunder", JSON.stringify(T.wantedStance(b, t)) === JSON.stringify({ form: "SUN", effect: "PLUNDER" }));
  const typ0 = foes[0].type;
  foes[0].type = EntityType.SUMMON;
  ok("wantedStance: 1 shikigami + 1 summon => Hazy Moon + Swift Wind", JSON.stringify(T.wantedStance(b, t)) === JSON.stringify({ form: "MOON", effect: "SWIFT" }));
  foes[0].type = typ0;
  kill(foes[0]);
  foes[1].hp = foes[1].maxHp * 0.4;
  setOrbs(b, t, 3);
  mk = b.trace.length;
  await cast(b, t, "338_03", foes[1]);
  tr = since(b, mk);
  ok("1 enemy left: switched to Hazy Moon + Swift Wind", switches(tr, t.id).length === 1 && T.formOf(t) === "MOON" && T.effectOf(t) === "SWIFT");
  ok("cooldown 1 (outside her turn)", T.switchCooldown(t) === 1);
  ok("5 hits on the last enemy", dmgOn(tr, t.id, foes[1].id).length === 5);
  const exp = 5 * 3000 * 0.63 * PLAIN * 1.3;
  ok("5 x 63% +30% Swift Wind", near(sumOn(tr, t.id, foes[1].id), exp, 2.5), sumOn(tr, t.id, foes[1].id).toFixed(2) + " vs " + exp.toFixed(2));
  // Cooldown blocks the switch back (2 enemies again).
  revive(foes[0]);
  foes[1].hp = foes[1].maxHp;
  setOrbs(b, t, 3);
  mk = b.trace.length;
  await cast(b, t, "338_03", foes[0]);
  tr = since(b, mk);
  ok("cooldown: no switch back, Hazy Moon on the chosen target, no Swift Wind above 50%",
    switches(tr, t.id).length === 0 && dmgOn(tr, t.id, foes[0].id).length === 5 && near(sumOn(tr, t.id, foes[0].id), 5 * 3000 * 0.63 * PLAIN, 2.5));
  // Her own turn ends: cooldown over; with 0 onibi she basic-attacks.
  setOrbs(b, t, 0);
  await b.runTurn(t, "NORMAL");
  ok("own turn end: cooldown over", T.switchCooldown(t) === 0);
  setOrbs(b, t, 3);
  mk = b.trace.length;
  await cast(b, t, "338_03", foes[0]);
  tr = since(b, mk);
  ok("switch back to Setting Sun + Plunder", switches(tr, t.id).length === 1 && T.formOf(t) === "SUN" && T.effectOf(t) === "PLUNDER"
    && foes.every((f: any) => dmgOn(tr, t.id, f.id).length === 3));
  // Switch in her own turn: cooldown counts that turn.
  setOrbs(b, t, 0);
  await b.runTurn(t, "NORMAL");
  kill(foes[0]);
  foes[1].hp = foes[1].maxHp * 0.3;
  setOrbs(b, t, 3);
  mk = b.trace.length;
  await b.runTurn(t, "NORMAL");
  tr = since(b, mk);
  const dec = tr.find((x: any) => x.t === "AI_DECISION" && x.actor === t.id);
  ok("own turn: AI casts skill 3 and switches to Hazy Moon", dec?.chosen === "残阳无影" && switches(tr, t.id).length === 1 && T.formOf(t) === "MOON", String(dec?.chosen));
  ok("own-turn switch: cooldown 1 left after her turn end", T.switchCooldown(t) === 1);
}

sec("[3] Flowing Stream");
{
  const { b, t, foes } = await match(RED(), FOES3());
  T.switchArcana(b, t, "SUN", "STREAM", "test");
  foes[0].addStatus(buffDef(), foes[0].id, 1, 5, [], 1);
  foes[0].addStatus(buffDef2(), foes[0].id, 1, 5, [], 1);
  const nBuffs = () => foes[0].statuses.filter((s: any) => String(s.def.id).startsWith("t27a:buff")).length;
  for (const f of foes) setPos(b, f, 5000);
  setOrbs(b, t, 3);
  await cast(b, t, "338_03", foes[0]);
  ok("buffed enemy: 1 buff dispelled (once per cast), bar kept", nBuffs() === 1 && pos(b, foes[0]) === 5000, nBuffs() + " pos " + pos(b, foes[0]));
  ok("no buff: bar -5% once (3 hits)", near(pos(b, foes[1]), 5000 - 0.05 * GOAL) && near(pos(b, foes[2]), 5000 - 0.05 * GOAL), String(pos(b, foes[1])));
  foes[0].addStatus(buffDef(), foes[0].id, 1, 5, [], 1);
  T.switchArcana(b, t, "MOON", "STREAM", "test");
  setOrbs(b, t, 3);
  await cast(b, t, "338_03", foes[0]);
  ok("Hazy Moon: 1 dispel over 5 hits", nBuffs() === 1 && pos(b, foes[0]) === 5000, String(nBuffs()));
}

sec("[4] Immovable");
{
  const { b, t, foes } = await match(RED(), FOES3());
  const souls: boolean[] = [];
  ensureGlobalHandler(b, "t27a:soul", EV.AFTER_DAMAGE, (ctx: any) => { if (ctx?.input?.source?.id === t.id) souls.push(ctx?.result?.triggersSoul); });
  T.switchArcana(b, t, "SUN", "IMMOVABLE", "test");   // cooldown 1: her turn keeps Immovable
  setOrbs(b, t, 3);
  const mk = b.trace.length;
  await b.runTurn(t, "NORMAL");
  const tr = since(b, mk);
  ok("own turn: AI casts skill 3 under Immovable", tr.some((x: any) => x.t === "AI_DECISION" && x.actor === t.id && x.chosen === "残阳无影") && switches(tr, t.id).length === 0);
  ok("Moon Arcana damage triggers no soul", souls.length === 9 && souls.every(s => s === false), JSON.stringify(souls));
  ok("no Plunder: full DEF", near(sumOn(tr, t.id, foes[0].id), 3000 * 1.72 * PLAIN, 1.5), sumOn(tr, t.id, foes[0].id).toFixed(2));
  ok("Moon's Protection applied for 2 (cast in her own turn)", tr.some((x: any) => x.t === "STATUS_APPLY" && x.dst === t.id && x.status === T.PROTECT_ID && x.duration === 2));
  const pr = t.statuses.find((s: any) => s.def.id === T.PROTECT_ID);
  ok("Moon's Protection: 1 turn left after her turn, blocks control", !!pr && pr.remaining === 1 && pr.def.immuneTo.includes("CONTROL") && pr.def.consumeOnImmune === true, JSON.stringify({ rem: pr?.remaining, st: t.statuses.map((s: any) => s.def.id) }));
  const landed = await applyContested(b, foes[0], t, bearerTurnControl("stun"), 1, 1, [], { skill: "t27a" });
  ok("blocks one Stun, then spent (0 stacks)", !landed && !t.statuses.some((s: any) => s.def.id === "stun" || (s.def.id === T.PROTECT_ID && Number(s.stacks) > 0)), JSON.stringify({ landed, st: t.statuses.map((s: any) => s.def.id) }));
  souls.length = 0;
  T.switchArcana(b, t, "SUN", "PLUNDER", "test");
  setOrbs(b, t, 0);
  await cast(b, t, "338_01", foes[0]);
  ok("basic attack still triggers souls", souls.length === 1 && souls[0] === true, JSON.stringify(souls));
}

sec("[5] Onibi-short fallback, forced Moon Arcana");
{
  const { b, t, foes } = await match(RED(), FOES2());
  foes[1].hp = foes[1].maxHp * 0.4;
  setOrbs(b, t, 0);
  let mk = b.trace.length;
  await cast(b, t, "338_03", foes[0]);
  ok("onibi-short: no switch, no Moon Arcana hits", switches(since(b, mk), t.id).length === 0 && T.formOf(t) === "SUN" && dmgOn(since(b, mk), t.id, foes[1].id).length === 0);
  mk = b.trace.length;
  await cast(b, t, "338_02", foes[0]);
  ok("forced Moon Arcana cast, 2 enemies: no switch", switches(since(b, mk), t.id).length === 0 && T.formOf(t) === "SUN");
  kill(foes[0]);
  mk = b.trace.length;
  await cast(b, t, "338_02", foes[1]);
  ok("forced Moon Arcana cast, 1 enemy left: switches the same way", switches(since(b, mk), t.id).length === 1 && T.formOf(t) === "MOON" && T.effectOf(t) === "SWIFT" && T.switchCooldown(t) === 1);
}

sec("[6] Full battle");
{
  const { b, t } = await match([unit(338, 60000, { spd: 130 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === t.id);
  ok("AI: skill 3 or basic, never Moon Arcana as an action", dec.length > 0 && dec.some((x: any) => x.chosen === "残阳无影") && dec.every((x: any) => x.chosen !== "月之奥义"), [...new Set(dec.map((x: any) => x.chosen))].join(","));
  ok("basic target rule (<20% HP) compiled", tr.some((x: any) => x.t === "AI_TARGET" && x.actor === t.id && x.rule === "优先选择血量低于20%的单位"));
  ok("Setting Sun dealt damage", tr.some((x: any) => x.t === "DAMAGE" && x.src === t.id));
  ok("switched to Hazy Moon late in the fight", switches(tr, t.id).length >= 1 && tr.some((x: any) => x.t === "SKILL_SWAP" && x.actor === t.id && x.to === "胧月无眠"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, t, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:338:arcana-dmg:" + t.id));
  ok("BASE: hooks inert", T.KIT.damageHook!(sk(t, "338_03").ir) === null && T.KIT.gate!(b, t, sk(t, "338_02")) === null
    && (await T.KIT.afterCast!(b, t, sk(t, "338_02").ir)) === false && T.switchCooldown(t) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-27a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
