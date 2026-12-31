// tests/betting-mechanics-33k.ts — pool kit 葛叶 597 Kuzunoha (betting-kuzunoha597.ts), MAX (betting) mode:
//   wiring + IR patches, Fox Clan Protection, +65 SPD, Nine-Tail Power, Return to Origin (illusion, demon form, new turn),
//   终式·破空 numbers, leaving the form, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33k.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook, findImmuneStatus, hasSuppression, BANISH_STATUS } = await import(R + "kernel/status.ts");
const { healTarget } = await import(R + "kernel/damage.ts");
const { pendingExtraTurns, clearExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-kuzunoha597.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t33k" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKuzunoha(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
/** Allies 1..4 have ATK 1000, 5000, 4000, 2000. */
const RED = (extra: any = {}) => [unit(597, 60000, extra), unit(200, 30000, { atk: 1000 }), unit(203, 30000, { atk: 5000 }), unit(205, 30000, { atk: 4000 }), unit(215, 30000, { atk: 2000 })];
const FOES = (extra: any = {}) => [203, 205, 215, 200, 203].map(id => weak(id, 900000, extra));
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
/** Return to Origin on each given ally, with 1 stack of Nine-Tail Power for each. */
const merge = async (b: any, k: any, list: any[]) => {
  for (const v of list) { M.setPower(b, k, 1, "test"); await M.originSkill.execute(b, k, v); }
  await b.drainEvents();
};
const down = (list: any[]) => list.forEach(f => { f.alive = false; f.dead = true; f.hp = 0; });
const testDebuff = () => markDef({ id: "t33k:debuff", name: "test debuff", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "test" } as any, StatusBook);
const testBuff = () => markDef({ id: "t33k:buff", name: "test buff", category: StatusCategory.BUFF_STATE, dispellable: true, removable: true, desc: "test" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["597_01", "597_02", "597_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kuzunoha597.ts"));
  ok("coverage declares the AI rule", !!bettingAiRuleOf(597));
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("compiled self pull and buff slots removed", sk(k, "597_02").ir.timeline.length === 0 && sk(k, "597_02").ir.statusRefConditionOnly.length === 2);
}

sec("[1] Fox Clan Protection and +65 SPD");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  ok("battle start: 1 stack and +65 SPD on Kuzunoha only", M.guardOn(k) === 1 && allies.slice(1).every(a => M.guardOn(a) === 0) && near(k.speed, 165), M.guardOn(k) + "/" + k.speed);
  const pos = b.timeline.get(allies[1].id).pos, own = b.timeline.get(k.id).pos;
  await act(b, k, "597_02", allies[1]);
  ok("渡灵: target +30% bar, Kuzunoha's bar unchanged", near(b.timeline.get(allies[1].id).pos - pos, 3000) && near(b.timeline.get(k.id).pos, own));
  ok("渡灵: 3 stacks on the target, +1 on Kuzunoha", M.guardOn(allies[1]) === 3 && M.guardOn(k) === 2);
  ok("three gains: +195 SPD", near(k.speed, 295), String(k.speed));
  await act(b, k, "597_02", allies[1]);
  ok("caps: 3 stacks, +195 SPD", M.guardOn(allies[1]) === 3 && M.guardOn(k) === 3 && near(k.speed, 295));
  const hp = allies[1].hp;
  await b.damage(foes[0], allies[1], 3000, "NORMAL", 1, null);
  await b.damage(foes[0], allies[1], 3000, "INDIRECT", 1, null);
  ok("each damage is nullified and costs 1 stack", allies[1].hp === hp && M.guardOn(allies[1]) === 1);
  const stun = StatusBook.get("stun")!;
  ok("a control is nullified, last stack spent", !(await applyContested(b, foes[0], allies[1], stun, null, 1, [], { skill: "t" })) && M.guardOn(allies[1]) === 0);
  await b.damage(foes[0], allies[1], 5000, "NORMAL", 1, null);
  ok("no stack left: damage lands", allies[1].hp < hp && !allies[1].hasStatus(M.GUARD_ID));
  ok("banishment is nullified", !!findImmuneStatus(k, BANISH_STATUS, true) && M.guardOn(k) === 2);
  await act(b, k, "597_02", allies[2]);
  await b.runPseudoTurn(foes[0], "NORMAL", { skill: sk(foes[0], "203_01"), target: k });
  ok("another unit's turn does not end it", M.guardOn(allies[2]) === 3);
  await b.runPseudoTurn(allies[2], "NORMAL", { skill: sk(allies[2], "203_01"), target: foes[0] });
  ok("ends with the bearer's own turn", M.guardOn(allies[2]) === 0);
}
{
  const { b, k, allies, foes } = await match(RED(), FOES());
  await act(b, k, "597_02", allies[1], "NORMAL");
  ok("cast in the own turn: Kuzunoha keeps stack and SPD until the next turn ends", M.guardOn(k) >= 1 && k.speed > 100, M.guardOn(k) + "/" + k.speed);
  await act(b, k, "597_01", foes[0], "NORMAL");
  ok("gone after the next own turn", M.guardOn(k) === 0 && near(k.speed, 100), M.guardOn(k) + "/" + k.speed);
}

{
  // 225% of Kuzunoha's initial ATK (3000) = 6750.
  const { b, k, foes, allies } = await match(RED(), FOES());
  await act(b, k, "597_02", allies[1]);
  const v = allies[1], hp = v.hp;
  await b.damage(foes[0], v, 6000, "TRUE", 1, null);
  ok("6000 of 6750 absorbed: 2 stacks left", v.hp === hp && M.guardOn(v) === 2, hp - v.hp + "/" + M.guardOn(v));
  await b.damage(foes[0], v, 2000, "TRUE", 1, null);
  ok("only 750 more: 1250 passes, Protection used up", near(hp - v.hp, 1250) && !v.hasStatus(M.GUARD_ID), hp - v.hp + "/" + M.guardOn(v));
  await act(b, k, "597_02", v);
  const hp2 = v.hp;
  await b.damage(foes[0], v, 20000, "TRUE", 1, null);
  ok("a single big hit: 6750 absorbed", near(hp2 - v.hp, 13250) && !v.hasStatus(M.GUARD_ID), String(hp2 - v.hp));
}
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  await act(b, k, "597_02", allies[1]);
  await act(b, foes[0], "203_01", allies[2]);
  ok("an action that did not hit the bearer keeps the stacks", M.guardOn(allies[1]) === 3);
  await b.damage(foes[0], allies[1], 10, "NORMAL", 1, null);
  await act(b, foes[0], "203_01", allies[2]);
  ok("used in an action: all stacks go after that action", !allies[1].hasStatus(M.GUARD_ID) && M.guardOn(k) === 2, M.guardOn(allies[1]) + "/" + M.guardOn(k));
}
{
  const { b, k, allies } = await match(RED(), FOES());
  for (const v of allies.slice(1, 4)) await act(b, k, "597_02", v);
  ok("at most 2 other allies: the oldest one loses it", M.guardOn(allies[1]) === 0 && M.guardOn(allies[2]) === 3 && M.guardOn(allies[3]) === 3 && M.guardOn(k) === 3, allies.map(M.guardOn).join());
}

sec("[2] Nine-Tail Power: 渡灵 and 狐影阵, not the basic; cap 3");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  await act(b, k, "597_01", foes[0]);
  ok("basic: none", M.powerOf(k) === 0);
  await act(b, k, "597_02", allies[1]);
  ok("渡灵: 1", M.powerOf(k) === 1);
  setOrbs(b, k, 3);
  const tr = await act(b, k, "597_03", foes[0]);
  ok("狐影阵: 240% on every enemy, 2 stacks", foes.every(f => hitsOn(tr, k, f).map(t => pct(t, k)).join() === "240") && M.powerOf(k) === 2);
  setOrbs(b, k, 0);
  const fb = await act(b, k, "597_03", foes[0]);
  ok("onibi-short: basic, no stack", hitsOn(fb, k, foes[0]).map(t => pct(t, k)).join() === "125" && M.powerOf(k) === 2);
  for (let i = 0; i < 3; i++) await act(b, k, "597_02", allies[1]);
  ok("cap 3", M.powerOf(k) === 3);
}

sec("[3] Return to Origin: illusion of the ally, demon form");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const v = allies[2];
  k.hp = 50000;
  const maxHp = k.maxHp;
  v.addStatus(testDebuff(), foes[0].id, 1, 9, [], 1);
  v.addStatus(testBuff(), k.id, 1, 9, [], 1);
  k.addStatus(testBuff(), k.id, 1, 9, [], 1);
  k.addStatus(testDebuff(), foes[0].id, 1, 9, [], 1);
  k.addShield({ id: "t33k", value: 700, sourceId: k.id });
  b.timeline.shift(v.id, 0.3);
  const pos = b.timeline.get(v.id).pos;
  await merge(b, k, [v]);
  ok("ally: debuffs removed, buffs kept, off the bar, untargetable, cannot act", !v.hasStatus("t33k:debuff") && v.hasStatus("t33k:buff") && !b.timeline.has(v.id) && !v.caps.canBeTargeted && !b.enemiesOf(1).includes(v));
  ok("ally: souls and passives sealed", hasSuppression(v.statusDefs(), "SOUL") && hasSuppression(v.statusDefs(), "PASSIVE"));
  ok("form: shields kept", k.shields.some((s: any) => s.id === "t33k" && !s.broken));
  k.shields = k.shields.filter((s: any) => s.id !== "t33k");
  const hp = v.hp;
  v.hp = hp - 5000;
  await b.damage(foes[0], v, 5000, "NORMAL", 1, null);
  await healTarget(b, k, v, 1000, {});
  v.addStatus(testDebuff(), foes[0].id, 1, 9, [], 1);
  ok("ally: immune to damage, healing, buffs and debuffs", v.hp === hp - 5000 && !v.hasStatus("t33k:debuff"));
  ok("form: every status except Nine-Tail Power removed", !k.hasStatus("t33k:buff") && !k.hasStatus("t33k:debuff") && M.guardOn(k) === 0);
  ok("归源术 uses up 1 Nine-Tail Power", M.powerOf(k) === 0, String(M.powerOf(k)));
  ok("form HP: 225% ATK x 1.2, full", near(k.maxHp, 3000 * 2.25 * 1.2) && near(k.hp, k.maxHp), String(k.maxHp));
  ok("+20% ATK, +20% DEF, +10% crit damage, +15% SPD", near(k.prop("atk"), 3600) && near(k.prop("def"), 480) && near(k.prop("crid"), 1.6) && near(k.speed, 115), [k.prop("atk"), k.prop("def"), k.prop("crid"), k.speed].join());
  ok("a new turn is queued", pendingExtraTurns(b) === 1);
  clearExtraTurns(b);
  const stun = StatusBook.get("stun")!;
  ok("above 50% HP: immune to controls and banishment, not to other debuffs", !!findImmuneStatus(k, stun, true) && !!findImmuneStatus(k, BANISH_STATUS, true) && !findImmuneStatus(k, testDebuff(), true));
  k.hp = k.maxHp * 0.51;
  await b.damage(foes[0], k, 500, "NORMAL", 1, null);
  ok("at 50% or below: no immunity", k.hp / k.maxHp < 0.5 && !findImmuneStatus(k, stun, true) && !findImmuneStatus(k, BANISH_STATUS, true));
  k.hp = k.maxHp * 0.4;
  await M.originSkill.execute(b, k, allies[3]);
  ok("no stack left: no second ally", M.illusionedBy(b, k).length === 1);
  M.setPower(b, k, 2, "test");
  await M.originSkill.execute(b, k, allies[3]);
  ok("2 allies: max HP x 1.4, HP ratio kept, ATK +40%", near(k.maxHp, 3000 * 2.25 * 1.4) && near(k.hp / k.maxHp, 0.4) && near(k.prop("atk"), 4200) && near(k.speed, 130));
  await b.damage(foes[0], k, 1e9, "NORMAL", 1, null);
  ok("lethal: back to the normal form with the HP held before", k.alive && !k.dead && !M.inForm(k) && near(k.maxHp, maxHp) && near(k.hp, 50000), k.hp + "/" + k.maxHp);
  ok("stats back, the unused Nine-Tail Power kept", near(k.prop("atk"), 3000) && near(k.speed, 100) && M.powerOf(k) === 1);
  ok("allies released at their bar position", M.illusionedBy(b, k).length === 0 && near(b.timeline.get(v.id).pos, pos) && v.caps.canBeTargeted && !(v.notes ?? []).some((n: string) => n.startsWith("offField:")));
  await b.damage(foes[0], v, 5000, "NORMAL", 1, null);
  ok("released ally takes damage again", v.hp < hp - 5000);
  await b.damage(foes[0], k, 1e9, "NORMAL", 1, null);
  ok("lethal in the normal form: defeated", k.dead);
}
{
  const { b, k, allies } = await match(RED(), FOES());
  await merge(b, k, [allies[2], allies[3], allies[4]]);
  setOrbs(b, k, 0);
  await b.runPseudoTurn(k, "NEW_TURN", { skill: sk(k, "597_01"), target: b.teams[1].members[0] });
  ok("3 illusions: +3 onibi before the action", b.teams[0].orbs.current === 3, String(b.teams[0].orbs.current));
  M.setPower(b, k, 3, "test");
  await M.originSkill.execute(b, k, allies[1]);
  ok("at most 3 allies", M.illusionedBy(b, k).length === 3);
}

sec("[4] 终式·破空: 3 x 300% split, last hit 400 / 500 / 660%, -12% per missing enemy, +100% initial ATK HP");
{
  for (const [n, last] of [[1, 80], [2, 100], [3, 132]] as const) {
    const { b, k, foes, allies } = await match(RED(), FOES());
    await merge(b, k, allies.slice(1, 1 + n));
    k.hp = 1000;
    setOrbs(b, k, 3);
    const tr = await act(b, k, "597_03", foes[0]);
    const seq = hitsOn(tr, k, foes[4]).map(t => pct(t, k)).join();
    ok(`${n} illusion(s): 60, 60, ${last}`, seq === [60, 60, last].join() && foes.every(f => hitsOn(tr, k, f).length === 3), seq);
    ok("heals 100% of initial ATK, 3 onibi, +1 stack", near(k.hp, 4000) && b.teams[0].orbs.current === 0 && M.powerOf(k) === 1, k.hp + "/" + M.powerOf(k));
  }
  const { b, k, foes, allies } = await match(RED(), FOES());
  await merge(b, k, [allies[1]]);
  down(foes.slice(2));
  setOrbs(b, k, 3);
  const tr = await act(b, k, "597_03", foes[0]);
  ok("2 enemies: x (1 - 36%) / 2 = 96, 96, 128", hitsOn(tr, k, foes[1]).map(t => pct(t, k)).join() === "96,96,128", hitsOn(tr, k, foes[1]).map(t => pct(t, k)).join());
}

sec("[5] AI");
{
  const pick = async (orbs: number, power: number, prep?: (m: any) => Promise<void> | void) => {
    const m = await match(RED(), FOES());
    await prep?.(m);
    if (power) M.setPower(m.b, m.k, power, "test");
    setOrbs(m.b, m.k, orbs);
    const mark = m.b.trace.length;
    await m.b.runTurn(m.k, "NORMAL");
    const tr = m.b.trace.slice(mark) as any[];
    return { ...m, tr, chosen: tr.find(t => t.t === "AI_DECISION" && t.actor === m.k.id)?.chosen };
  };
  const names = { s2: "渡灵", s3: "狐影阵", origin: "归源术" };
  ok("3 onibi, no stack => 狐影阵", (await pick(3, 0)).chosen === names.s3);
  ok("2 onibi => 渡灵", (await pick(2, 0)).chosen === names.s2);
  const o = await pick(3, 1);
  ok("1 stack => 归源术 on the ally with the highest ATK", o.chosen === names.origin && M.illusionedBy(o.b, o.k)[0] === o.allies[2]);
  ok("归源术 gives no Nine-Tail Power and spends its stack (the new turn's 狐影阵 may add 1)", M.powerOf(o.k) <= 1);
  const seen = new Set<number>();
  for (let s = 0; s < 1; s++) for (let i = 0; i < 12; i++) {
    const p = await match(RED(), FOES(), i + 1);
    setOrbs(p.b, p.k, 0);
    await p.b.runTurn(p.k, "NORMAL");
    p.allies.forEach((a, n) => { if (M.guardOn(a) === 3) seen.add(n); });
  }
  ok("渡灵 target: random ally", seen.size >= 3 && !seen.has(0), [...seen].join());
  const alone = await pick(0, 0, m => down(m.allies.slice(1)));
  ok("no other ally: 渡灵 on Kuzunoha", alone.chosen === names.s2 && M.guardOn(alone.k) === 3, alone.chosen + "/" + M.guardOn(alone.k));
}

sec("[6] Two copies keep separate state; full battle");
{
  const { b, foes, allies } = await match(RED(), [weak(597, 900000), ...FOES().slice(1)]);
  const k = allies[0], q = foes[0];
  await merge(b, k, [allies[1]]);
  await merge(b, q, [foes[1]]);
  await b.damage(foes[2], k, 1e9, "NORMAL", 1, null);
  ok("one form ends, the other stays", !M.inForm(k) && M.inForm(q) && M.illusionedBy(b, q).length === 1 && allies[1].caps.canBeTargeted);
  for (let seed = 1; seed <= 3; seed++) {
    const r = await match(RED({ spd: 130 }), [203, 205, 215, 200, 203].map(id => unit(id, 30000)), seed, false);
    await r.b.run();
    const tr = r.b.trace as any[];
    const used = new Set(tr.filter(x => x.t === "AI_DECISION" && x.actor === r.k.id).map(x => x.chosen));
    ok(`seed ${seed}: battle finishes, 归源术 and 狐影阵 used`, r.b.winner !== undefined && r.b.winner !== null && used.has("归源术") && used.has("狐影阵"), r.b.winner + " " + [...used].join());
    ok(`seed ${seed}: extra turns played`, tr.some(x => x.t === "EXTRA_TURN" && x.actor === r.k.id));
  }
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:597:death") && M.guardOn(k) === 0);
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "597_03").ir) === null && M.KIT.ruleSkill!(b, k, () => 0) === null
    && await M.KIT.afterCast!(b, k, sk(k, "597_02").ir, k) === false && M.powerOf(k) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33k: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
