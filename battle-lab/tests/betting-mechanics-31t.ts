// tests/betting-mechanics-31t.ts — pool kit 盗人神 558 Nusubitogami (betting-nusubitogami558.ts), MAX (betting) mode:
//   wiring + IR patches, Honor Among Thieves (4 x 52%, stat steal, 8 hits after a return), Steal (soul off / lent, 2 turns,
//   max 2), Slip Away (3 triggers, immunities, return heal, cooldown, last ally), KB AI, full battles; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31t.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, shiftBar } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-nusubitogami558.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

const SHADOW = 21, CAT = 7, BLADE = 56, WATCHER = 16, FIRE = 14, TREE = 17, KIMONO = 6;
const suit = (id: number) => Array.from({ length: 6 }, () => id);
const unit = (shikigamiId: number, hp: number, extra: any = {}, soul: number | null = null) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: soul === null ? [] : suit(soul),
});
const weak = (id: number, hp: number, extra: any = {}, soul: number | null = null) => unit(id, hp, { atk: 100, spd: 50, cri: 50, ...extra }, soul);
const FOES = (souls: Array<number | null> = [null, null, null]) => [weak(203, 900000, {}, souls[0]), weak(205, 800000, {}, souls[1]), weak(202, 700000, {}, souls[2])];
const RED = (extra: any = {}, soul: number | null = null) => [unit(558, 40000, extra, soul), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31t" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  await b.runStartup();
  const n = b.teams[0].members.find((e: any) => M.isNusubi(e));
  return { b, n, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, type: string, id: string, target: any) => { await b.runPseudoTurn(e, type, { skill: sk(e, id), target }); await b.drainEvents(); };
/** Runs `fn` as the action of `actor` (what the kit sees as the acting unit). */
const within = async (b: any, actor: any, fn: () => unknown) => {
  const probe = { name: "probe", cost: 0, ir: { id: "probe", damage: [] }, execute: async () => { await fn(); } };
  await b.runPseudoTurn(actor, "PSEUDO_TURN", { skill: probe, target: b.enemiesOf(actor.teamId)[0] });
  await b.drainEvents();
};
const push = (b: any, by: any, n: any) => within(b, by, () => shiftBar(b, n, -0.2, "test push"));
const hits = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const stolen = (v: any) => v.statuses.find((s: any) => s.def.id === M.STEAL_ID);
const soulOff = (b: any, e: any) => !!b.bus.suppressProvider(e.id)?.soul;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;

setSkillLevelMode("MAX");

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["558_01", "558_02", "558_03"].every(id => bettingKitSkillOf(id)?.module === "betting-nusubitogami558.ts"));
  ok("no hand-written AI rule (compiled KB row kept)", bettingAiRuleOf(558) === null && !M.KIT.ruleSkill);
  const { b, n, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === n.id);
  const count = b.bus.handlers.length, hook = b.timeline.shiftHook.after, add = n.addStatus;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === count && b.timeline.shiftHook.after === hook && n.addStatus === add);
  ok("IR: 125%, 52% x 4, cost 3, no compiled steal", sk(n, "558_01").ir.damage[0].ratioMax === 125 && sk(n, "558_03").ir.damage[0].ratioMax === 52
    && sk(n, "558_03").ir.orb.cost === 3 && sk(n, "558_03").ir.steals.length === 0);
}

sec("[1] 盗亦有道");
{
  const { b, n, foes } = await match(RED(), FOES());
  const v = foes[0];
  setOrbs(b, n, 8);
  const before: any = { atk: v.prop("atk"), def: v.prop("def"), cri: v.prop("cri"), spd: v.prop("spd") };
  const mine: any = { atk: n.prop("atk"), def: n.prop("def"), cri: n.prop("cri"), spd: n.prop("spd") };
  const mark = b.trace.length;
  await act(b, n, "NORMAL", "558_03", v);
  const tr = since(b, mark), h = hits(tr, n.id, v.id), st = tr.filter((t: any) => t.t === "STAT_STEAL");
  ok("4 hits, 4 steals, 3 onibi", h.length === 4 && st.length === 4 && orbs(b, n) <= 6, h.length + "/" + st.length);
  // 3000 × 52% × 300 / (300 + 400)
  ok("first hit = 52% ATK after DEF", near(Number(h[0].final), 3000 * 0.52 * 300 / 700, 1), String(h[0].final));
  const sum = (p: string) => st.filter((t: any) => t.prop === p).reduce((s: number, t: any) => s + t.toTarget, 0);
  ok("stats moved from the target to him", ["atk", "def", "cri", "spd"].every(p => near(before[p] - v.prop(p), sum(p), 1e-6) && near(n.prop(p) - mine[p], sum(p), 1e-6)), JSON.stringify(st.map((t: any) => [t.prop, t.toTarget])));
  const firstAtk = st.find((t: any) => t.prop === "atk"), firstDef = st.find((t: any) => t.prop === "def");
  ok("amounts: 15% ATK / 20% DEF / 0.15 crit / 10 SPD", (!firstAtk || near(firstAtk.toTarget, before.atk * 0.15)) && (!firstDef || near(firstDef.toTarget, before.def * 0.2))
    && st.every((t: any) => t.prop !== "cri" || near(t.toTarget, 0.15)) && st.every((t: any) => t.prop !== "spd" || t.toTarget === 10));
  ok("other enemies untouched", foes.slice(1).every(f => !f.statuses.some((s: any) => s.def.id.startsWith("steal_down_"))));
  const lost = v.statuses.filter((s: any) => s.def.id.startsWith("steal_down_")), gain = n.statuses.filter((s: any) => s.def.id.startsWith("steal_up_"));
  ok("2 turns left on both sides after his turn", lost.length > 0 && [...lost, ...gain].every((s: any) => s.remaining === 2), JSON.stringify([...lost, ...gain].map((s: any) => s.remaining)));
  for (let i = 0; i < 6; i++) { setOrbs(b, n, 8); await act(b, n, "PSEUDO_TURN", "558_03", v); }
  ok("each stat at most 3 times per target", v.statuses.filter((s: any) => s.def.id.startsWith("steal_down_")).every((s: any) => s.stacks === 3 && s.effects.length === 3)
    && near(before.spd - v.prop("spd"), 30) && near(n.prop("spd") - mine.spd, 30));
  for (let i = 0; i < 2; i++) { await act(b, v, "NORMAL", "203_01", b.teams[0].members[1]); }
  ok("the target has its stats back after 2 of its turns", ["atk", "def", "cri", "spd"].every(p => near(v.prop(p), before[p], 1e-6)));
}
{
  const { b, n, foes } = await match(RED(), FOES());
  foes[0].hp = 1000;
  setOrbs(b, n, 8);
  const mark = b.trace.length;
  await act(b, n, "NORMAL", "558_03", foes[0]);
  const tr = since(b, mark);
  ok("a defeating attack steals nothing", !foes[0].alive && tr.filter((t: any) => t.t === "STAT_STEAL").length === hits(tr, n.id, foes[0].id).length - 1);
}

sec("[2] 遁离: pushed back");
{
  const { b, n, foes, allies } = await match(RED(), FOES([SHADOW, null, null]));
  const debuff = markDef({ id: "t31t:slow", name: "减速", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "test slow" } as any, StatusBook);
  n.addStatus(debuff, foes[0].id, 1, 5, [{ prop: "spd", value: -20, mode: "FIXED" }], 1);
  n.hp = n.maxHp * 0.5;
  b.timeline.get(n.id).pos = GOAL * 0.6;
  await push(b, foes[0], n);
  ok("push lands, then he is away, debuff removed", near(pos(b, n), GOAL * 0.4) && M.isAway(n) && !n.hasStatus("t31t:slow"));
  ok("Steal on the pusher: 2 turns, soul off", stolen(foes[0])?.remaining === 2 && soulOff(b, foes[0]) && !soulOff(b, foes[1]));
  ok("he holds its soul", M.stolenSouls(b, n).join() === "破势");
  ok("enemies cannot pick him", !b.enemiesOf(1).includes(n) && b.enemiesOf(1).length === 2);
  const hp = n.hp;
  await b.damage(foes[0], n, 99999, DamageType.TRUE ?? DamageType.NORMAL, 1, null);
  await b.heal(allies[1], n, 5000);
  ok("no damage, no heal", n.hp === hp);
  n.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 2);
  n.addStatus(markDef({ id: "t31t:buff", name: "增益", category: StatusCategory.BUFF_STATE, dispellable: true, desc: "test buff" } as any, StatusBook), allies[1].id, 1, 2);
  shiftBar(b, n, -0.2, "t"); shiftBar(b, n, 0.2, "t");
  ok("no control, no buff, no bar change", !n.hasStatus("stun") && !n.hasStatus("t31t:buff") && near(pos(b, n), GOAL * 0.4));
  let mark = b.trace.length;
  await act(b, n, "PSEUDO_TURN", "558_01", foes[0]);
  ok("no counter / assist while away", hits(since(b, mark), n.id, foes[0].id).length === 0 && M.isAway(n));

  setOrbs(b, n, 3);
  mark = b.trace.length;
  await act(b, n, "NORMAL", "558_03", foes[0]);
  const tr = since(b, mark), h = hits(tr, n.id, foes[0].id);
  ok("back at his turn, +25% max HP", !M.isAway(n) && b.enemiesOf(1).includes(n) && near(n.hp, hp + n.maxHp * 0.25, 1));
  ok("8 attacks, 2 onibi back", h.length === 8 && tr.some((t: any) => t.t === "ORB_GAIN" && t.skill === "盗亦有道" && t.requested === 2), String(h.length));
  ok("stolen Shadow boosts his hits x1.4", near(Number(h[0].final), 3000 * 0.52 * 300 / 700 * 1.4, 1.5), String(h[0].final));
  ok("cooldown 1 after the coming-back turn", M.cooldownOf(n) === 1);
  await push(b, foes[1], n);
  ok("on cooldown: Steal, no Slip Away", !!stolen(foes[1]) && !M.isAway(n));
  setOrbs(b, n, 3);
  mark = b.trace.length;
  await act(b, n, "NORMAL", "558_03", foes[2]);
  ok("next turn: 4 attacks again, cooldown over", hits(since(b, mark), n.id, foes[2].id).length === 4 && M.cooldownOf(n) === 0);
  await push(b, foes[1], n);
  ok("Slip Away again", M.isAway(n));
  for (let i = 0; i < 2; i++) await act(b, foes[0], "NORMAL", "203_01", allies[1]);
  ok("Steal over after 2 turns of its bearer", !stolen(foes[0]) && !soulOff(b, foes[0]) && M.stolenSouls(b, n).length === 0);
}
{
  const { b, n, foes, allies } = await match(RED(), FOES([SHADOW, WATCHER, KIMONO]));
  shiftBar(b, n, 0.1, "t");
  ok("a bar increase does nothing", !M.isAway(n));
  await within(b, allies[1], () => shiftBar(b, n, -0.1, "t"));
  ok("push during an ally's action: away, nobody robbed", M.isAway(n) && !allies[1].statuses.some((s: any) => s.def.id === M.STEAL_ID) && foes.every(f => !stolen(f)));
  await act(b, n, "NORMAL", "558_01", foes[0]);
  for (const f of foes) await push(b, f, n);
  ok("at most 2 different souls; the third target keeps its soul", M.stolenSouls(b, n).length === 2 && !stolen(foes[2]) && !soulOff(b, foes[2]));
  const seal = markDef({ id: "t31t:seal", name: "压制", category: StatusCategory.COMMON_MARK, suppressPassive: true, removable: true, desc: "test seal" } as any, StatusBook);
  await act(b, n, "NORMAL", "558_01", foes[0]);
  n.addStatus(seal, foes[0].id, 1, 9);
  foes[0].expireStatus(stolen(foes[0]));
  await push(b, foes[0], n);
  ok("passive suppression seals it", !stolen(foes[0]) && !M.isAway(n));
}

sec("[3] 遁离: control and heavy damage");
{
  const { b, n, foes } = await match(RED(), FOES([SHADOW, null, null]));
  n.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1);
  ok("control: Steal on its source, control gone, away", !!stolen(foes[0]) && !n.hasStatus("stun") && M.isAway(n));
}
{
  const { b, n, foes } = await match(RED(), FOES());
  ok("maxHp 96800", n.maxHp === 96800);
  await b.damage(foes[0], n, 96800 * 0.29 * 700 / 300, DamageType.NORMAL, 1, null);
  ok("29% max HP: nothing", !M.isAway(n) && !stolen(foes[0]), String(1 - n.hp / n.maxHp));
  await b.damage(foes[0], n, 96800 * 0.31 * 700 / 300, DamageType.NORMAL, 1, null);
  ok("31% max HP: Steal and away", M.isAway(n) && !!stolen(foes[0]));
  const hp = n.hp;
  await b.damage(foes[0], n, 50000, DamageType.NORMAL, 1, null);
  ok("the rest of the attack misses", n.hp === hp);
}
{
  const { b, n, foes } = await match(RED(), FOES());
  const hit = (by: any) => b.damage(by, n, 96800 * 0.13 * 700 / 300, DamageType.NORMAL, 1, null);
  await within(b, foes[0], async () => { await hit(foes[0]); await hit(foes[0]); });
  ok("one cast, 2 hits of 13%: nothing", !M.isAway(n) && !stolen(foes[0]));
  n.hp = n.maxHp;
  await within(b, foes[0], async () => { await hit(foes[0]); });
  ok("another cast starts from 0", !M.isAway(n) && !stolen(foes[0]));
  n.hp = n.maxHp;
  let left = -1;
  await within(b, foes[1], async () => { for (let i = 0; i < 5; i++) { await hit(foes[1]); if (i === 2) left = n.hp; } });
  ok("5 hits of 13%: away at the 3rd, the rest misses", M.isAway(n) && !!stolen(foes[1]) && left > 0 && n.hp === left);
}
{
  const { b, n, foes } = await match(RED(), FOES());
  await b.damage(foes[0], n, 9999999, DamageType.NORMAL, 1, null);
  ok("a lethal hit is lethal", !n.alive && !M.isAway(n));
}

sec("[4] Last ally");
{
  const { b, n, foes, allies } = await match(RED(), FOES());
  await push(b, foes[0], n);
  n.hp = 1000;
  await b.damage(foes[0], allies[1], 9999999, DamageType.NORMAL, 1, null);
  ok("still away with one ally left", M.isAway(n));
  await b.damage(foes[0], allies[2], 9999999, DamageType.NORMAL, 1, null);
  await b.drainEvents();
  ok("last ally falls: back at once, healed", !M.isAway(n) && n.caps.canBeTargeted && near(n.hp, 1000 + n.maxHp * 0.25, 1));
  for (let i = 0; i < 2; i++) await act(b, n, "NORMAL", "558_01", foes[0]);
  foes[1].statuses.filter((s: any) => s.def.id === M.STEAL_ID).forEach((s: any) => foes[1].expireStatus(s));
  await push(b, foes[1], n);
  ok("alone: Steal, but no Slip Away", M.cooldownOf(n) === 0 && !M.isAway(n) && !!stolen(foes[1]));
}

sec("[5] Lent souls");
{
  const { b, n, foes } = await match(RED(), FOES([BLADE, CAT, FIRE]));
  await push(b, foes[0], n);
  await act(b, n, "NORMAL", "558_01", foes[1]);
  ok("无刀取: +15% at his turn end", near(n.prop("dmgDealtB"), 0.15), String(n.prop("dmgDealtB")));
  const v = foes[0].prop("dmgDealtB");
  await act(b, foes[0], "NORMAL", "203_01", b.teams[0].members[1]);
  ok("its owner no longer stacks", foes[0].prop("dmgDealtB") === v);
  await act(b, foes[0], "NORMAL", "203_01", b.teams[0].members[1]);
  ok("stacks gone with the Steal", !stolen(foes[0]) && near(n.prop("dmgDealtB"), 0));
  await push(b, foes[1], n);
  let gains = 0;
  for (let i = 0; i < 40; i++) {
    stolen(foes[1]).remaining = 5; n.hp = n.maxHp; setOrbs(b, n, 0);
    const mark = b.trace.length;
    await act(b, n, "NORMAL", "558_01", foes[1]);
    if (since(b, mark).some((t: any) => t.t === "ORB_GAIN" && t.src === n.id && String(t.skill).startsWith("招财猫") && t.requested === 2)) gains++;
  }
  ok("招财猫: about half of his turn starts give 2 onibi", gains >= 11 && gains <= 29, gains + "/40");
  await push(b, foes[2], n);
  ok("火灵 is only switched off", soulOff(b, foes[2]) && !b.trace.some((t: any) => t.t === "SOUL_STEAL" && t.soul === "火灵" && t.moved));
}
{
  const { b, n, foes } = await match(RED({}, SHADOW), FOES([SHADOW, TREE, null]));
  const count = b.bus.handlers.length;
  await push(b, foes[0], n);
  ok("same soul as his: switched off, not doubled", soulOff(b, foes[0]) && b.bus.handlers.length === count && M.stolenSouls(b, n).length === 0);
  await act(b, n, "NORMAL", "558_01", foes[2]);
  await push(b, foes[1], n);
  const ally = b.teams[0].members[1];
  const healed = async () => { ally.hp = ally.maxHp * 0.5; const h0 = ally.hp; await b.heal(n, ally, 1000); return ally.hp - h0; };
  const on = await healed();
  foes[1].expireStatus(stolen(foes[1]));
  const off = await healed();
  ok("树妖 boosts his heals only while held", near(on, off * 1.2, 1e-6), on + " / " + off);
}

sec("[6] AI and full battles");
{
  const { b, n } = await match([unit(558, 40000, { spd: 140 }), unit(202, 30000), unit(203, 30000)], [unit(203, 40000, {}, SHADOW), unit(205, 40000), unit(202, 40000)]);
  await b.run();
  const rows = b.trace.filter((t: any) => t.t === "AI_DECISION" && t.actor === n.id);
  console.log("    " + JSON.stringify(rows.slice(0, 2)).slice(0, 700));
  ok("KB AI: 盗亦有道 cast in a real battle", b.trace.some((t: any) => t.t === "ORB_PAY" && t.actor === n.id && t.skill === "盗亦有道"));
  ok("battle ends", b.winner !== null || !!b.endReason, b.endReason);
}
{
  // 10 battles against pushers, controllers and heavy hitters.
  let away = 0, done = 0, stuck = 0, robbed = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const { b, n } = await match([unit(558, 30000, { spd: 130 }), unit(202, 20000), unit(248, 20000)],
      [unit(215, 25000, { spd: 125, efh: 100 }, SHADOW), unit(384, 25000, { atk: 6000 }, WATCHER), unit(252, 25000, { atk: 6000, cri: 60 }, CAT)], seed);
    await b.run();
    if (b.trace.some((t: any) => t.t === "PASSIVE_PROC" && t.effect === "遁离战场")) away++;
    if (b.trace.some((t: any) => t.t === "SOUL_STEAL" && t.moved)) robbed++;
    if (b.endReason) done++;
    if (n.caps.canBeTargeted === false && !M.isAway(n)) stuck++;
  }
  ok("10 battles end; he slips away and steals souls in real play; never stuck off the field", done === 10 && away >= 5 && robbed >= 5 && stuck === 0, JSON.stringify({ done, away, robbed, stuck }));
}

sec("[7] BASE mode");
{
  setSkillLevelMode("BASE");
  const { b, n, installed, foes } = await match(RED(), FOES());
  ok("nothing installed, no hook", installed.length === 0 && M.KIT.damageHook!({ id: "558_03" }) === null && !b.bus.hasHandler("betting:558:return:" + n.id));
  await push(b, foes[0], n);
  ok("push does nothing", !M.isAway(n) && !stolen(foes[0]));
  setSkillLevelMode("MAX");
}

console.log("\nbetting-mechanics-31t: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
