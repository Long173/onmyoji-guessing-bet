// tests/betting-mechanics-26a.ts — pool kit 灶门祢豆子 360 Nezuko Kamado (betting-nezuko.ts), MAX (betting) mode:
//   Leg Kick (100%, damage to shields doubled, L5 Sleep recovery / wake), Blood Burst (10% sacrifice, +50% bar on the
//   ally target, 1 control removed, +50% Crit DMG, Tanjiro new turn), Demonization (2 turns incl. the cast, +100% Crit
//   DMG / Crit RES, Punch and Kick after every enemy turn on the front enemy, L4 control removal, end ⇒ Sleep + L5 −40%
//   bar), hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const E = await import(R + "compile/betting-nezuko.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t26a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const n = b.teams[0].members.find((e: any) => E.isNezuko(e));
  return { b, n, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const costOf = (b: any, self: any) => (s: any) => bettingCostOf(b, self, s);
const turnEnd = async (b: any, e: any, type = "NORMAL") => {
  await b.bus.dispatch(EV.TURN_END, { actor: e, type }, e.id, e.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const turnStart = async (b: any, e: any) => {
  await b.bus.dispatch(EV.TURN_START, { actor: e, type: "NORMAL" }, e.id, e.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const demonize = async (b: any, n: any) => { await E.KIT.afterCast!(b, n, sk(n, "360_03").ir); };
const pos = (b: any, e: any) => b.timeline.get(e.id).pos;
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const dmgTo = (b: any, mark: number, src: any, dst: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const debuffDef = () => markDef({ id: "t26a:debuff", name: "测试减益", category: StatusCategory.DEBUFF_MARK, desc: "test debuff" } as any, StatusBook);
const pinDef = () => markDef({ id: "t26a:pin", name: "测试无法行动", category: StatusCategory.COMMON_MARK, preventsAction: true, desc: "test pin (not a control)" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["360_01", "360_02", "360_03"].every(id => bettingKitSkillOf(id)?.module === "betting-nezuko.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(360) === "betting-nezuko.ts", String(bettingAiRuleOf(360)));
  const p: any = M7_PATCHES;
  ok("patches: 360_01 / 360_03 marks condition-only, 360_02 compiled pull removed",
    JSON.stringify(p["360_01"]?.patch?.statusRefConditionOnly) === "[0]" && JSON.stringify(p["360_03"]?.patch?.statusRefConditionOnly) === "[0,1,2]"
    && p["360_02"]?.patch?.timeline?.length === 0);
  const { b, n, installed } = await match([unit(360, 20000), unit(220, 20000)], [weak(220, 30000)]);
  ok("installed once for Nezuko", installed.length === 1 && installed[0].entityId === n.id);
  ok("install idempotent (handlers registered once)", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:360:" + EV.TURN_END + ":" + n.id));
  ok("IR: 360_01 100%, 360_02 cost 0 no timeline, 360_03 cost 3",
    sk(n, "360_01").ir.damage[0].ratioMax === 100 && sk(n, "360_02").cost === 0 && sk(n, "360_02").ir.timeline.length === 0 && sk(n, "360_03").cost === 3);
}

sec("[1] Leg Kick: 100% ATK, damage to shields doubled; no self mark");
{
  ok("shieldBonus: big shield doubles, small shield adds half of it, none = same",
    E.shieldBonus(1000, 1e6) === 2000 && E.shieldBonus(1000, 600) === 1300 && E.shieldBonus(1000, 0) === 1000);
  const { b, n, foes } = await match([unit(360, 20000)], [weak(220, 300000)]);
  const v = foes[0];
  let m = b.trace.length;
  await cast(b, n, "360_01", v);
  const plain = dmgTo(b, m, n, v)[0]?.final ?? 0;
  ok("Leg Kick hits once", dmgTo(b, m, n, v).length === 1 && plain > 0, String(plain));
  ok("Leg Kick puts no Demonization mark on her", !E.isDemonized(n));
  v.addShield({ value: 1e7, sourceId: v.id, dispellable: true, tag: "t26a" });
  m = b.trace.length;
  await cast(b, n, "360_01", v);
  const big = dmgTo(b, m, n, v)[0]?.final ?? 0;
  ok("big shield: damage doubled", near(big, plain * 2), plain + " → " + big);
  for (const s of v.shields as any[]) s.broken = true;
  v.addShield({ value: 500, sourceId: v.id, dispellable: true, tag: "t26a2" });
  m = b.trace.length;
  await cast(b, n, "360_01", v);
  const small = dmgTo(b, m, n, v)[0]?.final ?? 0;
  ok("500 shield: +250", Math.abs(small - (plain + 250)) < 2, plain + " → " + small);
  for (const s of v.shields as any[]) s.broken = true;
  const ally = foes[0];
  m = b.trace.length;
  const r = await dealDamage(b, { source: ally, target: n, base: 1000, rate: 1, type: "NORMAL" });
  ok("other sources get no shield bonus (sanity)", r.final > 0 && !since(b, m).some((t: any) => t.t === "SKILL_VARIANT"));
}

sec("[2] Demonization: state, crit bonuses, gate, AI");
{
  const { b, n } = await match([unit(360, 20000), unit(220, 20000)], [weak(220, 300000), weak(306, 300000)]);
  const crid0 = n.prop("crid"), cr0 = n.prop("critRes");
  await demonize(b, n);
  ok("Demonization applied", E.isDemonized(n));
  ok("+100% Crit DMG, +100% Crit RES", near(n.prop("crid") - crid0, 1) && near(n.prop("critRes") - cr0, 1), (n.prop("crid") - crid0) + " / " + (n.prop("critRes") - cr0));
  ok("gate: Demonization not castable while demonized", E.KIT.gate!(b, n, sk(n, "360_03")) === "IN_DEMONIZATION" && E.KIT.gate!(b, n, sk(n, "360_02")) === null);
  await demonize(b, n);
  ok("recast does not stack", n.statuses.filter((s: any) => s.def.id === E.DEMON_ID).length === 1);
}

sec("[3] Punch and Kick after enemy turns");
{
  const { b, n, allies, foes } = await match([unit(360, 20000), unit(220, 20000)], [weak(220, 300000), weak(306, 300000), weak(328, 300000)]);
  const [a, c, d] = foes;
  await demonize(b, n);
  setPos(b, a, 0); setPos(b, c, 6000); setPos(b, d, 8000);
  let m = b.trace.length;
  const marker = markDef({ id: "t26a:tick", name: "测试计时", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", desc: "tick probe" } as any, StatusBook);
  n.addStatus(marker, n.id, 1, 3, [], 1);
  await turnEnd(b, a);
  const v1 = since(b, m).find((t: any) => t.t === "SKILL_VARIANT" && t.actor === n.id);
  ok("after an enemy turn: Punch and Kick on the front enemy (highest bar)", v1?.variant === E.PUNCH && v1?.target === d.id && dmgTo(b, m, n, d).length === 1, JSON.stringify(v1));
  ok("her statuses are not ticked by the pseudo turn", n.statuses.find((s: any) => s.def.id === "t26a:tick")?.remaining === 3);
  setPos(b, d, 9000);
  m = b.trace.length;
  await turnEnd(b, d);
  ok("the enemy that just acted is excluded (another enemy)", since(b, m).find((t: any) => t.t === "SKILL_VARIANT")?.target === c.id);
  m = b.trace.length;
  await turnEnd(b, a, "PSEUDO_TURN");
  await turnEnd(b, allies[1]);
  ok("enemy pseudo turn / ally turn: no attack", !since(b, m).some((t: any) => t.t === "SKILL_VARIANT"));
  const pin = n.addStatus(pinDef(), n.id, 1, 99, [], 1);
  m = b.trace.length;
  await turnEnd(b, a);
  ok("unable to act (not a control): no attack", !since(b, m).some((t: any) => t.t === "SKILL_VARIANT"));
  n.expireStatus(pin);
  // L4: a control while demonized ⇒ 1 removed, no attack this time.
  n.addStatus(bearerTurnControl("stun"), a.id, 1, 2, [], 1);
  m = b.trace.length;
  await turnEnd(b, a);
  ok("L4: Stun removed, no attack", !n.hasStatus("stun") && !since(b, m).some((t: any) => t.t === "SKILL_VARIANT")
    && since(b, m).some((t: any) => t.t === "STATUS_REMOVE" && t.status === "stun" && t.id === n.id));
  n.addStatus(StatusBook.get("frost"), a.id, 1, 2, [], 1);
  m = b.trace.length;
  await turnEnd(b, a);
  ok("L4: Frost (not removable) stays, still no attack", n.hasStatus("frost") && !since(b, m).some((t: any) => t.t === "SKILL_VARIANT"));
  for (const s of [...n.statuses]) if (s.def.id === "frost") n.expireStatus(s);
  // Only the acting enemy left ⇒ nothing.
  c.hp = 0; c.alive = false; d.hp = 0; d.alive = false;
  m = b.trace.length;
  await turnEnd(b, a);
  ok("only the acting enemy alive: no attack", !since(b, m).some((t: any) => t.t === "SKILL_VARIANT"));
}

sec("[4] Demonization end: 2 turns incl. the cast, Sleep, L5 push, Sleep recovery / wake");
{
  const { b, n, foes } = await match([unit(360, 20000), unit(220, 20000)], [weak(220, 300000), weak(306, 300000), weak(328, 300000)]);
  const [a, c, d] = foes;
  await demonize(b, n);
  setPos(b, a, 0); setPos(b, c, 2000); setPos(b, d, 7000);
  await turnEnd(b, a);                      // kicks d
  await turnEnd(b, n);                      // casting turn counted: 1 left
  ok("after the casting turn: still demonized", E.isDemonized(n));
  setPos(b, c, 2000); setPos(b, d, 7000);
  const m = b.trace.length;
  await turnEnd(b, n);                      // her next turn end: ends
  ok("ends at the end of her next turn", !E.isDemonized(n));
  ok("Sleep applied on her", n.hasStatus("sleep") && since(b, m).some((t: any) => t.t === "STATUS_APPLY" && t.status === "sleep" && t.dst === n.id));
  ok("L5: the attacked enemy pushed back 40%", pos(b, d) === 3000, String(pos(b, d)));
  ok("L5: an enemy she never attacked keeps its bar", pos(b, c) === 2000, String(pos(b, c)));
  n.hp = n.maxHp * 0.5;
  const hp0 = n.hp;
  await turnEnd(b, a);
  ok("asleep: every turn end recovers 10% max HP", near(n.hp - hp0, n.maxHp * 0.1), (n.hp - hp0) + " / " + n.maxHp);
  ok("asleep: no Punch and Kick", !E.isDemonized(n));
  await turnStart(b, n);
  ok("L5: Sleep removed before her turn starts", !n.hasStatus("sleep"));
  n.addStatus(bearerTurnControl("sleep"), n.id, 1, 2, [], 1);
  await dealDamage(b, { source: a, target: n, base: 5000, rate: 1, type: "NORMAL" });
  await b.drainEvents();
  ok("Sleep ends when she takes damage", !n.hasStatus("sleep"));
}

sec("[5] Blood Burst");
{
  const { b, n, allies } = await match([unit(360, 20000), unit(220, 20000), unit(306, 20000)], [weak(220, 300000)]);
  const x = allies[1];
  x.addStatus(bearerTurnControl("stun"), b.teams[1].members[0].id, 1, 2, [], 1);
  x.addStatus(debuffDef(), b.teams[1].members[0].id, 1, 3, [], 1);
  setPos(b, x, 1000); setPos(b, n, 0);
  const hp0 = n.hp, cr0 = x.prop("crid");
  const m = b.trace.length;
  await cast(b, n, "360_02", x);
  ok("sacrifices 10% of current HP", near(hp0 - n.hp, hp0 * 0.1), String(hp0 - n.hp));
  ok("ally target +50% bar, Nezuko's bar unchanged", pos(b, x) === 6000 && pos(b, n) === 0, pos(b, x) + " / " + pos(b, n));
  ok("L3: 1 control removed from the ally", !x.hasStatus("stun") && x.hasStatus("t26a:debuff"));
  ok("L4: +50% Crit DMG on the ally", near(x.prop("crid") - cr0, 0.5), String(x.prop("crid") - cr0));
  ok("no extra turn for a non-Tanjiro target", !since(b, m).some((t: any) => t.t === "EXTRA_TURN_GRANTED"));
  const bst = x.statuses.find((s: any) => s.def.id === E.BURST_BUFF_ID);
  ok("Crit DMG buff: 1 turn counted on the bearer's turns", bst?.remaining === 1 && bst?.def.durationPolicy === "TARGET_TURN");
  const t = await match([unit(360, 20000), unit(359, 20000)], [weak(220, 300000)]);
  const tanjiro = t.allies.find((e: any) => e !== t.n);
  const m2 = t.b.trace.length;
  await cast(t.b, t.n, "360_02", tanjiro);
  ok("target Tanjiro Kamado: new turn granted", since(t.b, m2).some((r: any) => r.t === "EXTRA_TURN_GRANTED" && r.actor === tanjiro.id));
}

sec("[6] KB AI (hand-written) and target");
{
  const { b, n, allies } = await match([unit(360, 20000), unit(220, 20000), unit(306, 20000)], [weak(220, 300000)]);
  const orbs = b.teams[0].orbs;
  orbs.orb = 3;
  ok("3 onibi, not demonized ⇒ Demonization", E.KIT.ruleSkill!(b, n, costOf(b, n))?.skill === sk(n, "360_03"));
  orbs.orb = 2;
  ok("short of onibi ⇒ Blood Burst", E.KIT.ruleSkill!(b, n, costOf(b, n))?.skill === sk(n, "360_02"));
  orbs.orb = 8;
  await demonize(b, n);
  ok("demonized ⇒ Blood Burst", E.KIT.ruleSkill!(b, n, costOf(b, n))?.skill === sk(n, "360_02"));
  const [, x, y] = allies;
  y.addStatus(debuffDef(), b.teams[1].members[0].id, 1, 3, [], 1);
  ok("target: ally with the most debuffs", E.KIT.target!(n, sk(n, "360_02").ir, [x, y])?.target === y);
  ok("target: none debuffed ⇒ first candidate", E.KIT.target!(n, sk(n, "360_02").ir, [x])?.target === x);
  x.hp = 0; x.alive = false; y.hp = 0; y.alive = false;
  ok("no other living ally ⇒ Leg Kick", E.KIT.ruleSkill!(b, n, costOf(b, n))?.skill === sk(n, "360_01"));
}

sec("[7] Full battle");
{
  const { b, n } = await match([unit(360, 30000, { spd: 150, cri: 60 }), unit(220, 30000), unit(306, 30000)],
    [unit(220, 30000, { cri: 60 }), unit(306, 30000, { cri: 60 }), unit(328, 30000, { cri: 60 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Demonization cast", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === n.id && t.skill === sk(n, "360_03").name));
  ok("Blood Burst cast on an ally", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === n.id && t.skill === sk(n, "360_02").name && t.target !== n.id));
  ok("Punch and Kick used", tr.some((t: any) => t.t === "SKILL_VARIANT" && t.actor === n.id && t.variant === E.PUNCH));
  ok("Sleep after Demonization", tr.some((t: any) => t.t === "STATUS_APPLY" && t.dst === n.id && t.status === "sleep"));
  ok("Nezuko decides through the hand-written rule", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === n.id && t.reason === "BETTING_RULE"));
  ok("no Demonization cast while demonized", !tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.DEMON_ID && t.ref !== "buff_" + E.DEMON_ID));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, n, installed } = await match([unit(360, 20000), unit(220, 20000)], [weak(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, n, { id: "360_03" })) === false);
  ok("BASE: no rule / gate / target", E.KIT.ruleSkill!(b, n, costOf(b, n)) === null && E.KIT.gate!(b, n, sk(n, "360_03")) === null
    && E.KIT.target!(n, { id: "360_02" }, b.teams[0].members) === null);
  ok("BASE: compiled pull kept", sk(n, "360_02").ir.timeline.length === 1);
  ok("BASE: no Nezuko handler", !b.bus.hasHandler("betting:360:" + EV.TURN_END + ":" + n.id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
