// tests/betting-mechanics-32l.ts — pool kit 赤影妖刀姬 328 Crimson Yoto (betting-crimson-yoto328.ts), MAX (betting) mode:
//   wiring + IR patches, Lock (end of turn, 115% before the next turn, target's souls / passives silent, not shared),
//   Isolation, live damage / SPD from the lowest HP ratio, kill => Breath stack + new turn (free, +30%, no Lock), seal,
//   AI (lowest HP ratio), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32l.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { pendingExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-crimson-yoto328.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32l" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isCrimsonYoto(e));
  return { b, k, installed, foes: b.teams[1].members as any[] };
}
const RED = (extra: any = {}) => [unit(328, 60000, { efh: 10000, ...extra }), unit(202, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 900000, extra), weak(202, 900000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** ATK percent of a traced hit without DEF, with every damage bonus. */
const total = (t: any, k: any) => t.breakdown.final / t.breakdown.defense.multiplier / k.prop("atk") * 100;
const setHp = (e: any, ratio: number) => { e.hp = e.maxHp * ratio; };
/** Plays one turn of `e` and the extra turns it grants; returns the trace rows. */
const turn = async (b: any, e: any, type = "NORMAL", extra = true) => {
  const mark = b.trace.length;
  await b.runTurn(e, type);
  if (extra) await b.runExtraTurns();
  return (b.trace as any[]).slice(mark);
};
const locked = (foes: any[]) => foes.filter(f => f.hasStatus(M.LOCK_ID));
const breath = (k: any) => k.statuses.find((s: any) => s.def.id === M.BREATH_ID)?.stacks ?? 0;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["328_01", "328_02", "328_03"].every(id => bettingKitSkillOf(id)?.module === "betting-crimson-yoto328.ts"));
  ok("cast rule stays in betting-ai-rules.ts", bettingAiRuleOf(328) === "betting-ai-rules.ts" && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("nothing changes at full HP", k.prop("dmgDealtB") === 0 && near(k.prop("spd"), k.base.spd));
}

sec("[1] Lock: end of turn, lowest HP ratio, 115% before the next turn");
{
  const { b, k, foes } = await match(RED(), FOES());
  setOrbs(b, k, 0);
  setHp(foes[2], 0.5);
  await turn(b, k);
  ok("Lock on the lowest-ratio enemy only", locked(foes).length === 1 && foes[2].hasStatus(M.LOCK_ID), locked(foes).map(f => f.id).join());
  const st = foes[2].statuses.find((s: any) => s.def.id === M.LOCK_ID);
  ok("general mark, cannot be dispelled", st.def.category === StatusCategory.COMMON_MARK && !st.def.dispellable && !foes[2].dispel(M.LOCK_ID));
  const enemyTurn = await turn(b, foes[0]);
  ok("no strike in an enemy turn", hits(enemyTurn, k, foes[2]).length === 0 && foes[2].hasStatus(M.LOCK_ID));
  setOrbs(b, k, 0);
  const ratio = 1 - Math.floor((1 - foes[2].hp / foes[2].maxHp) * 100 + 1e-9) / 100;
  let startedBefore = -1;
  b.bus.register({ id: "t32l:start", ownerId: 0, code: EV.TURN_START, range: "ALL", priority: 0, passive: false, fn: async () => { startedBefore = b.trace.length; } });
  const mark = b.trace.length;
  const tr = await turn(b, k);
  const strike = hits(tr, k, foes[2])[0];
  ok("115% x (1 + missing HP)", !!strike && near(total(strike, k), 115 * (2 - ratio), 0.01), strike ? String(total(strike, k)) : "none");
  ok("before the other turn-start effects", b.trace.indexOf(strike) < startedBefore && b.trace.indexOf(strike) >= mark);
  ok("mark consumed, then placed again at the end", locked(foes).length === 1);
  setHp(foes[0], 0.1);
  await turn(b, k);
  ok("the Lock follows the new lowest enemy", locked(foes).length === 1 && foes[0].hasStatus(M.LOCK_ID));
}

sec("[2] Lock strike: target's souls / passives silent, not shared, own souls allowed");
{
  const { b, k, foes } = await match(RED(), FOES());
  const seen: string[] = [];
  for (const [i, f] of [foes[0], foes[1]].entries()) for (const source of ["SOUL", "PASSIVE"]) {
    b.bus.register({ id: "t32l:" + source + i, ownerId: f.id, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: source === "PASSIVE", source,
      fn: async (c: any) => { if (c.input.source.id === k.id) seen.push(source + i); } });
  }
  let last: any = null;
  b.bus.register({ id: "t32l:share", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: 0, passive: false,
    fn: async (c: any) => { if (c.input.source.id === k.id) last = { share: c.result.canBeShared, soul: c.result.triggersSoul }; } });
  setHp(foes[0], 0.5);
  M.placeLock(b, k);
  await M.lockStrike(b, k);
  ok("target silent, the other enemy is not", seen.join() === "SOUL1,PASSIVE1", seen.join());
  ok("not shared, still an attack for the attacker's souls", last?.share === false && last?.soul === true, JSON.stringify(last));
  const n = hits(b.trace, k, foes[0]).length;
  await M.lockStrike(b, k);
  ok("consumed: no second strike", hits(b.trace, k, foes[0]).length === n);
  seen.length = 0;
  await b.damage(k, foes[0], 100, "NORMAL", 1, null);
  ok("other attacks trigger the target again", seen.includes("SOUL0") && seen.includes("PASSIVE0"));
}

sec("[3] Isolation (L5)");
{
  const { b, k, foes } = await match(RED(), FOES());
  setHp(foes[0], 0.5);
  M.placeLock(b, k);
  await M.lockStrike(b, k);
  const st = foes[0].statuses.find((s: any) => s.def.id === M.ISOLATE_ID);
  ok("Isolation applied by the strike", !!st && st.def.name === "孤立" && st.remaining === 1);
  let share: any = null;
  b.bus.register({ id: "t32l:iso", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: 0, passive: false, fn: async (c: any) => { share = c.result.canBeShared; } });
  await b.damage(b.teams[0].members[1], foes[0], 10, "NORMAL", 1, null);
  ok("an ally's hit on the bearer is not shareable", share === false);
  await b.damage(b.teams[0].members[1], foes[1], 10, "NORMAL", 1, null);
  ok("others stay shareable", share === true);
  setHp(foes[1], 0.2);
  M.placeLock(b, k);
  await M.lockStrike(b, k);
  ok("at most one isolated enemy", !foes[0].hasStatus(M.ISOLATE_ID) && foes[1].hasStatus(M.ISOLATE_ID));
  await turn(b, foes[1]);
  ok("gone after the bearer's turn", !foes[1].hasStatus(M.ISOLATE_ID));
  M.placeLock(b, k);
  await b.runPseudoTurn(k, "PSEUDO_TURN", { skill: sk(k, "328_01"), target: foes[1] });
  ok("a counter / assist on the locked enemy isolates too, Lock kept", foes[1].hasStatus(M.ISOLATE_ID) && foes[1].hasStatus(M.LOCK_ID));
  const r = await match(RED({ efh: 0 }), FOES({ efr: 1000000 }));
  M.placeLock(r.b, r.k);
  await M.lockStrike(r.b, r.k);
  ok("effect RES can stop it", !r.foes.some(f => f.hasStatus(M.ISOLATE_ID)) && hits(r.b.trace, r.k, r.foes[0]).length === 1);
}

sec("[4] +1% damage and +1 SPD per missing 1%, live");
{
  const { b, k, foes } = await match(RED(), FOES());
  const spd = k.prop("spd");
  const other = b.teams[0].members[1];
  setHp(foes[1], 0.701);
  await b.damage(other, foes[1], 1, "NORMAL", 1, null);
  const lost = Math.floor((1 - foes[1].hp / foes[1].maxHp) * 100);
  ok("follows an ally's damage at once", lost === 29 || lost === 30 ? near(k.prop("dmgDealtB"), lost / 100) && near(k.prop("spd"), spd + lost) : false, k.prop("dmgDealtB") + " / " + (k.prop("spd") - spd));
  ok("the lowest counts, not the sum", (setHp(foes[0], 0.9), await b.damage(other, foes[0], 1, "NORMAL", 1, null), near(k.prop("dmgDealtB"), lost / 100)));
  await b.heal(foes[1], foes[1], foes[1].maxHp, { crit: false });
  await b.drainEvents();
  ok("follows healing", near(k.prop("dmgDealtB"), Math.floor((1 - foes[0].hp / foes[0].maxHp) * 100 + 1e-9) / 100), String(k.prop("dmgDealtB")));
  await b.damage(other, foes[0], 1e12, "NORMAL", 1, null);
  ok("a defeated enemy does not count", foes[0].dead && near(k.prop("dmgDealtB"), 0) && near(k.prop("spd"), spd), String(k.prop("dmgDealtB")));
}

sec("[5] 328_03: kill => Breath, new turn, free, +30%, target silent, no Lock");
{
  const { b, k, foes } = await match(RED(), [weak(203, 900000), weak(205, 900000), weak(202, 900000), weak(207, 900000)]);
  setOrbs(b, k, 3);
  foes[0].hp = 1; setHp(foes[1], 0.5);
  const mark = b.trace.length;
  await b.runPseudoTurn(k, "PSEUDO_TURN", { skill: sk(k, "328_03"), target: foes[0] });
  ok("1 Breath stack (+15%), 1 new turn queued", breath(k) === 1 && pendingExtraTurns(b) === 1 && b.teams[0].orbs.current === 0);
  ok("no onibi: skill 3 costs 3 outside the new turn", M.KIT.cost!(b, k, sk(k, "328_03"), 3) === 3);
  let share: any = null; const seen: string[] = [];
  b.bus.register({ id: "t32l:ns", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: 0, passive: false, fn: async (c: any) => { if (c.input.source.id === k.id) share = c.result.canBeShared; } });
  for (const f of foes.slice(1)) b.bus.register({ id: "t32l:nsoul" + f.id, ownerId: f.id, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: false, source: "SOUL", fn: async (c: any) => { if (c.input.target.id === f.id) seen.push(String(f.id)); } });
  await b.runExtraTurns();
  const tr = b.trace.slice(mark) as any[];
  const cast = tr.filter(t => t.t === "SKILL_CAST" && t.actor === k.id);
  ok("the new turn casts skill 3 for free", cast.length === 2 && cast[1].skill === "赤影一瞬" && cast[1].cost === 0 && !tr.some(t => t.t === "SKILL_FALLBACK"), JSON.stringify(cast.map(c => [c.skill, c.cost])));
  const second = tr.filter(t => t.t === "DAMAGE" && t.src === k.id).at(-1);
  ok("295% x (1 + 50% missing HP + 15% Breath + 30%)", near(total(second, k), 295 * 1.95, 0.05), String(total(second, k)));
  ok("not shared, target's souls silent", share === false && seen.length === 0, share + " " + seen.join());
  ok("no Lock after the new turn", locked(foes).length === 0);
  ok("the new turn is over: cost 3 again", M.KIT.cost!(b, k, sk(k, "328_03"), 3) === 3);
  setOrbs(b, k, 0);
  await turn(b, k);
  ok("a normal turn locks again", locked(foes).length === 1);
}
{
  // The kill inside her own turn: neither that turn nor the new one locks; kills chain.
  const { b, k, foes } = await match(RED(), [weak(203, 900000), weak(205, 900000), weak(202, 900000), weak(207, 900000)]);
  foes.slice(0, 3).forEach(f => { f.hp = 1; });
  setOrbs(b, k, 3);
  const tr = await turn(b, k);
  // Lowest HP ratio each time: the three 1-HP enemies in lineup order, then foes[3] (it loses less than 1%).
  ok("3 kills in a row on 3 onibi", foes.slice(0, 3).every(f => f.dead) && foes[3].hp < foes[3].maxHp && breath(k) === 3, String(breath(k)));
  ok("live bonus: 3 Breath stacks, nothing from an enemy missing less than 1%", near(k.prop("dmgDealtB"), 0.45), String(k.prop("dmgDealtB")));
  ok("3 new turns, no Lock at any end", tr.filter(t => t.t === "EXTRA_TURN" && t.actor === k.id).length === 3 && !tr.some(t => t.t === "STATUS_APPLY" && t.status === M.LOCK_ID));
}
{
  const { b, k, foes } = await match(RED(), FOES());
  for (let i = 0; i < 8; i++) M.gainBreath(b, k);
  ok("Breath caps at 6 stacks = +90%", breath(k) === 6 && near(k.prop("dmgDealtB"), 0.9));
  const st = k.statuses.find((s: any) => s.def.id === M.BREATH_ID);
  ok("Breath is a buff state (dispellable)", st.def.category === StatusCategory.BUFF_STATE && k.dispel(M.BREATH_ID) && near(k.prop("dmgDealtB"), 0));
  foes[0].hp = 1;
  await b.runPseudoTurn(k, "PSEUDO_TURN", { skill: sk(k, "328_01"), target: foes[0] });
  ok("a basic-attack kill gives neither Breath nor a turn", foes[0].dead && breath(k) === 0 && pendingExtraTurns(b) === 0);
  setOrbs(b, k, 0);
  foes[1].hp = 1;
  await b.runPseudoTurn(k, "PSEUDO_TURN", { skill: sk(k, "328_03"), target: foes[1] });
  ok("onibi-short fallback kill: nothing either", foes[1].dead && breath(k) === 0 && pendingExtraTurns(b) === 0);
  setOrbs(b, k, 3);
  const mark = b.trace.length;
  await b.runPseudoTurn(k, "PSEUDO_TURN", { skill: sk(k, "328_03"), target: foes[2] });
  const h = hits(b.trace.slice(mark), k, foes[2])[0];
  ok("outside a new turn: 295%, no +30%, one hit", near(total(h, k), 295, 0.05) && hits(b.trace.slice(mark), k, foes[2]).length === 1, String(total(h, k)));
}

sec("[6] A Soultaker-like new turn locks and strikes; passive seal");
{
  const { b, k, foes } = await match(RED(), FOES());
  setOrbs(b, k, 0);
  await turn(b, k);
  const tr = await turn(b, k, "NEW_TURN");
  ok("strike at the start of an ordinary extra turn", hits(tr, k, foes[0]).some(t => near(t.breakdown.base / k.prop("atk"), 1.15)));
  ok("no free skill 3 and it locks at its end", tr.find(t => t.t === "SKILL_CAST").skill === "炎刃" && locked(foes).length === 1);
  const seal = markDef({ id: "t32l:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  setHp(foes[0], 0.4);
  setOrbs(b, k, 0);
  const sealed = await turn(b, k);
  ok("sealed: the Lock already placed still strikes", hits(sealed, k, foes[0]).filter(t => near(t.breakdown.base / k.prop("atk"), 1.15)).length === 1);
  ok("sealed: no new Lock, no bonus", locked(foes).length === 0 && near(k.prop("dmgDealtB"), 0) && near(k.prop("spd"), k.base.spd));
}

sec("[7] AI and full battle");
{
  const { b, k, foes } = await match(RED(), FOES());
  const pick = (id: string) => sk(k, id).pickTarget(b, k, foes)?.id;
  ok("all full HP => lineup order", pick("328_03") === foes[0].id && pick("328_01") === foes[0].id);
  setHp(foes[1], 0.4); setHp(foes[2], 0.6);
  ok("lowest HP ratio, both skills", pick("328_03") === foes[1].id && pick("328_01") === foes[1].id);
  ok("one enemy left => that one", sk(k, "328_03").pickTarget(b, k, [foes[1]])?.id === foes[1].id);
  const choose = async (orbs: number) => { setOrbs(b, k, orbs); return (await turn(b, k)).find(t => t.t === "AI_DECISION" && t.actor === k.id)?.chosen; };
  ok("3 onibi => 赤影一瞬, 2 => 炎刃", await choose(3) === "赤影一瞬" && await choose(2) === "炎刃");

  const full = await match([unit(328, 20000, { spd: 130, atk: 7000, cri: 80, crid: 250, efh: 100 }), unit(202, 20000), unit(203, 20000), unit(205, 20000), unit(201, 20000)],
    [unit(203, 20000), unit(205, 20000), unit(202, 20000), unit(201, 20000), unit(207, 20000)], 3, false);
  await full.b.run();
  const tr = full.b.trace as any[];
  ok("battle finishes", full.b.winner === 0 || full.b.winner === 1, String(full.b.winner));
  const missing = [M.LOCK_ID, M.ISOLATE_ID, M.BREATH_ID].filter(id => !tr.some(t => t.status === id));
  ok("Lock, Isolation, Breath and a new turn all occur", [M.LOCK_ID, M.ISOLATE_ID, M.BREATH_ID].every(id => tr.some(t => t.status === id))
    && tr.some(t => t.t === "EXTRA_TURN" && t.actor === full.k.id), missing.join() + " turns " + full.b.turn);
  ok("the compiled inert Lock is never applied", !tr.some(t => t.t === "STATUS_APPLY" && t.status === "3283_1"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, foes, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:328:")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "328_03").ir) === null && M.KIT.target!(k, sk(k, "328_03").ir, foes) === null && M.KIT.cost!(b, k, sk(k, "328_03"), 3) === 3);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32l: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
