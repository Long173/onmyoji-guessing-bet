// tests/betting-mechanics-33o.ts — regressions found by random battles, MAX (betting) mode:
//   [1] Shouzu 234 against Hana 367: Hana's transfer answered the parts of Shouzu's life link, which were split again (endless loop).
//       Hana's text only transfers non-transfer damage (非传导伤害), and the parts of the link are transfer damage.
//   [2] Kaoru 298: re-applying the owl mark settles the old record; a lethal settlement left the bearer alive at 0 HP.
//   [3] Hana 367 against a damage sharer (Amezaiku 368): the shared part was transferred, the transfer shared again.
//   [4] Engine: damage reductions above 100% healed the target, healing reductions above 100% took HP below 0.
//   [5] Onikiri Reforged 343 blocks a basic attack: a damage sharer must not take a part of it.
//   [6] Syaoran's max HP cut on Kuzunoha 597 around the Great Demon Form: the real max HP comes back.
//   [7] Ibaraki Doji 265: a lethal save announced by an ally guard (a notice without target) crashed the battle.
//   [8] Otakemaru 333 hidden by an allied Kuzunoha never ended a turn: the prison stayed open.
//   [9] Shakubana Momo 598: an ally defeated at an enemy's turn end counts for the free revive.
//   [10] Panharmonic Kinnara 579: the biwa follows the strongest ally on the field. [11] Two Jinkougyou 391: one DEF loss cap.
// Run: node battle-lab/tests/betting-mechanics-33o.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { setNote } = await import(R + "compile/betting-shared.ts");
const { gainOrbs } = await import(R + "compile/betting-shared.ts");
const { dealDamage, healTarget } = await import(R + "kernel/damage.ts");
const { DamageType, EV } = await import(R + "kernel/types.ts");
const { CUT_ID, setTalismans } = await import(R + "compile/betting-syaoran588.ts");
const { isImprisoned } = await import(R + "compile/betting-otakemaru333.ts");
const { LOSS_ID } = await import(R + "compile/betting-jinkougyou391.ts");
const { ILLUSION_ID, inForm, powerOf, originSkill } = await import(R + "compile/betting-kuzunoha597.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const TRACE_LIMIT = 40000;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 4000, hp, def: 500, spd: 100 + shikigamiId % 37, cri: 40, crid: 200, efh: 30, efr: 30, ...extra }, soulIds: [] as number[],
});
async function match(red: any[], blue: any[], seed: number) {
  const b: any = (await assembleGuessingMatch({ _meta: { title: "t33o" }, red, blue } as any, { seed, traceLevel: "FULL" })).battle;
  const push = b.trace.push.bind(b.trace);
  b.trace.push = (...a: any[]) => { const n = push(...a); if (n > TRACE_LIMIT) throw new Error("endless loop"); return n; };
  return b;
}
const find = (b: any, id: number) => b.allEntities().find((e: any) => e.skills.some((s: any) => s.ir?.id === id + "_03"));
const act = async (b: any, e: any, id: string, target: any) => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: e.skills.find((s: any) => s.ir?.id === id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};

sec("[1] Shouzu's life link against Hana's transfer");
{
  const red = [234, 200, 205, 206].map(i => unit(i, 22000)), blue = [367, 201, 208, 209].map(i => unit(i, 20000));
  for (const seed of [1, 2, 3]) {
    const b = await match(red, blue, seed);
    let error = "";
    try { await b.run(); } catch (e: any) { error = e.message; }
    ok("battle " + seed + " ends", !error && b.winner !== null && b.winner !== undefined, error);
  }
  const b = await match(red.map(u => ({ ...u, stats: { ...u.stats, hp: 90000 } })), blue, 4);
  await b.runStartup();
  const hana = find(b, 367), shouzu = find(b, 234);
  await act(b, hana, "367_03", shouzu);
  const marked = b.teams[0].members.find((e: any) => e.statuses.some((s: any) => s.def.id === "bet:3674_1"));
  const other = b.teams[0].members.find((e: any) => e.id !== marked?.id);
  const hit = async (type: any) => {
    const mark = b.trace.length;
    await dealDamage(b, { source: hana, target: other, base: 1000, rate: 1, type });
    await b.drainEvents();
    return (b.trace as any[]).slice(mark).filter(t => t.t === "DAMAGE" && t.dst === marked.id).length;
  };
  ok("a normal hit on another enemy is transferred once", !!marked && await hit(DamageType.NORMAL) === 1);
  ok("transfer damage is not transferred again", !!marked && await hit(DamageType.CONDUCTION) === 0);
}

sec("[2] Kaoru: a lethal settlement on re-application");
{
  const b = await match([unit(298, 30000), unit(200, 30000), unit(205, 30000)], [unit(203, 900000, { atk: 1 }), unit(205, 900000, { atk: 1 })], 1);
  await b.runStartup();
  const k = find(b, 298);
  await act(b, k, "298_03", k);
  const ward = b.allEntities().find((e: any) => e.statuses.some((s: any) => String(s.def.name) === "鸮之守"));
  ok("setup: the owl guards an ally", !!ward);
  setNote(ward, "kaoru298:owl=", 30000);
  ward.hp = 100;
  await act(b, k, "298_03", ward);
  ok("never alive at 0 HP", !(ward.alive && ward.hp <= 0), `alive ${ward.alive} hp ${ward.hp}`);
  ok("the loss is lethal: defeated, no new owl", !ward.alive && !ward.statuses.some((s: any) => String(s.def.name) === "鸮之守"));
}

sec("[3] Hana's transfer against a damage sharer");
{
  const blue = [367, 201, 208, 209].map(i => unit(i, 60000, { atk: 8000 }));
  let overflow = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = await match([368, 200, 205, 203].map(i => unit(i, 60000)), blue, seed);
    try { await b.run(); } catch { overflow++; }
    if (b.trace.some((t: any) => t.t === "EVENT_OVERFLOW")) overflow++;
  }
  ok("no battle floods the event bus", overflow === 0, overflow + " of 6");
}

sec("[4] Reductions above 100%");
{
  const b = await match([unit(200, 40000), unit(203, 40000)], [unit(205, 40000), unit(215, 40000)], 1);
  await b.runStartup();
  const [v, healer] = b.teams[0].members, foe = b.teams[1].members[0];
  const mod = (e: any, prop: string, value: number) => e.addModifier({ prop, value, mode: "FIXED", source: "t33o:" + prop + value });
  mod(v, "dmgTakenD", -0.75); mod(v, "dmgTakenD", -0.5);
  v.hp = v.maxHp;
  await dealDamage(b, { source: foe, target: v, base: 3000, rate: 1, type: DamageType.NORMAL });
  ok("damage never heals", v.hp === v.maxHp, v.hp + " / " + v.maxHp);
  mod(v, "healDown", 0.75); mod(v, "healDown", 0.6);
  v.hp = 500;
  healTarget(b, healer, v, 10000);
  ok("healing never hurts", v.hp === 500 && v.alive, String(v.hp));
}

sec("[5] A blocked basic attack is not shared");
{
  const b = await match([unit(343, 60000), unit(368, 60000)], [unit(203, 60000), unit(205, 60000)], 1);
  await b.runStartup();
  const o = find(b, 343), candy = find(b, 368), foe = b.teams[1].members[0];
  let blocks = 0, leaks = 0;
  for (let i = 0; i < 30; i++) {
    o.hp = o.maxHp * 0.3; candy.hp = candy.maxHp;
    const tr = await act(b, foe, "203_01", o);
    if (!tr.some(t => t.t === "BLOCK")) continue;
    blocks++;
    if (tr.some(t => t.t === "DAMAGE_SHARED")) leaks++;
  }
  ok("blocks seen, nothing shared", blocks > 5 && leaks === 0, leaks + " of " + blocks);
}

sec("[6] Syaoran's cut and Kuzunoha's form");
{
  const setup = async () => {
    const b = await match([unit(588, 60000, { atk: 500 }), unit(200, 60000)], [unit(597, 60000), unit(203, 60000), unit(205, 60000)], 1);
    await b.runStartup();
    const kuzu = b.allEntities().find((e: any) => e.skills.some((s: any) => s.ir?.id === "597_02"));
    return { b, syaoran: find(b, 588), kuzu, ally: b.teams[1].members.find((e: any) => e !== kuzu), max: kuzu.maxHp };
  };
  const thunder = async (m: any) => { gainOrbs(m.b, m.syaoran, 0, 8, "test"); dropWard(m.kuzu); await act(m.b, m.syaoran, "588_03", m.kuzu); };
  const dropWard = (k: any) => { for (const st of [...k.statuses]) if (String(st.def.name).includes("狐族庇护")) k.expireStatus(st); };
  const lift = async (m: any) => { for (const st of [...m.kuzu.statuses]) if (st.def.id === CUT_ID) { m.kuzu.expireStatus(st); m.b.queueEvent(EV.STATUS_EXPIRE, { entity: m.kuzu, status: CUT_ID }, m.kuzu.id, m.kuzu.teamId); } await m.b.drainEvents(); };
  const enter = async (m: any) => { if (!powerOf(m.kuzu)) await act(m.b, m.kuzu, "597_02", m.ally); await originSkill.execute(m.b, m.kuzu, m.ally); await m.b.drainEvents(); };
  const leave = async (m: any) => { m.kuzu.hp = 1; await dealDamage(m.b, { source: m.syaoran, target: m.kuzu, base: 1e7, rate: 1, type: DamageType.TRUE }); await m.b.drainEvents(); };

  const first = await setup();
  await thunder(first);
  ok("setup: the cut landed", first.kuzu.maxHp < first.max, first.kuzu.maxHp + " < " + first.max);
  await enter(first);
  ok("setup: in the form", inForm(first.kuzu));
  const plain = await setup();
  await enter(plain);
  const formMax = plain.kuzu.maxHp;
  ok("the form has its own max HP", Math.abs(first.kuzu.maxHp - plain.kuzu.maxHp) < 1, first.kuzu.maxHp + " / " + plain.kuzu.maxHp);
  await leave(first);
  ok("cut before the form: full max HP afterwards", !inForm(first.kuzu) && Math.abs(first.kuzu.maxHp - first.max) < 1, first.kuzu.maxHp + " / " + first.max);

  dropWard(plain.kuzu);
  plain.kuzu.hp = plain.kuzu.maxHp;
  await dealDamage(plain.b, { source: plain.syaoran, target: plain.kuzu, base: plain.kuzu.maxHp * 0.55, rate: 1, type: DamageType.FIXED });
  await plain.b.drainEvents();
  setTalismans(plain.syaoran, 1);
  await thunder(plain);
  ok("cut inside the form", inForm(plain.kuzu) && plain.kuzu.maxHp < formMax && plain.kuzu.statuses.some((s: any) => s.def.id === CUT_ID));
  await leave(plain);
  ok("the cut goes on outside the form", !inForm(plain.kuzu) && plain.kuzu.maxHp < plain.max && plain.kuzu.hp <= plain.kuzu.maxHp, plain.kuzu.maxHp + " / " + plain.max);
  await lift(plain);
  ok("and gives back exactly what it took", Math.abs(plain.kuzu.maxHp - plain.max) < 1, plain.kuzu.maxHp + " / " + plain.max);
}

sec("[7] A lethal-save notice with Ibaraki Doji in the battle");
{
  const b = await match([unit(265, 40000), unit(200, 40000)], [unit(203, 40000), unit(205, 40000)], 1);
  await b.runStartup();
  const saved = b.teams[1].members[0], hp = saved.hp;
  let error = "";
  try { b.queueEvent(EV.DEATH_PREVENTION, { battle: b, entity: saved, owner: saved, kind: "ALLY_GUARD", hpAfter: hp }, saved.id, saved.teamId); await b.drainEvents(); } catch (e: any) { error = e.message; }
  ok("no crash, nobody hurt", !error && saved.hp === hp, error);
}

sec("[8] Otakemaru leaves the field with an open prison");
{
  const b = await match([unit(333, 60000), unit(597, 60000, { atk: 1000 }), unit(200, 60000, { atk: 900 })], [unit(203, 90000, { atk: 1 }), unit(205, 90000, { atk: 1 }), unit(215, 90000, { atk: 1 })], 1);
  await b.runStartup();
  const o = find(b, 333), kuzu = find(b, 597), foe = b.teams[1].members[0];
  gainOrbs(b, o, 0, 8, "test");
  await b.runPseudoTurn(o, "NORMAL", { skill: o.skills.find((s: any) => s.ir?.id === "333_03"), target: foe });
  const jailed = b.teams[1].members.find((e: any) => isImprisoned(e));
  ok("setup: one enemy banished", !!jailed);
  if (!powerOf(kuzu)) await act(b, kuzu, "597_02", o);
  await b.runPseudoTurn(kuzu, "NORMAL", { skill: originSkill, target: o });
  await b.drainEvents();
  ok("setup: Otakemaru is hidden", o.statuses.some((s: any) => s.def.id === ILLUSION_ID));
  ok("the prison is closed", !!jailed && !isImprisoned(jailed));
  ok("the borrowed stats are gone", Math.abs(o.prop("atk") - o.base.atk) < 1, String(o.prop("atk")));
}

sec("[9] Free revive after a defeat at the end of an enemy turn");
{
  const b = await match([unit(598, 60000), unit(200, 60000), unit(205, 60000)], [unit(203, 90000, { atk: 1 }), unit(215, 90000, { atk: 1 })], 1);
  await b.runStartup();
  const [, victim] = b.teams[0].members, foe = b.teams[1].members[0];
  let done = false;
  b.bus.register({ id: "t33o:late-kill", ownerId: 0, code: EV.TURN_END, range: "ALL", priority: 0, passive: false,
    fn: async (ctx: any) => { if (done || ctx.actor !== foe) return; done = true; await b.damage(foe, victim, 1e9, "NORMAL", 1, null); } });
  const mark = b.trace.length;
  await b.runPseudoTurn(foe, "NORMAL", { skill: foe.skills.find((s: any) => s.ir?.id === "203_01"), target: b.teams[0].members[2] });
  await b.drainEvents();
  ok("the ally is back", done && victim.alive && b.trace.slice(mark).some((t: any) => t.t === "SUBCAST" && t.ref === "598_03"));
}

sec("[10] The biwa and an ally off the field");
{
  const b = await match([unit(579, 60000, { atk: 1000 }), unit(200, 60000, { atk: 9000 }), unit(205, 60000, { atk: 5000 })], [unit(203, 90000, { atk: 1 }), unit(215, 90000, { atk: 1 })], 1);
  await b.runStartup();
  const [k, top, second] = b.teams[0].members, foe = b.teams[1].members[0];
  const played = async (e: any, id: string) => {
    const mark = b.trace.length;
    await b.runPseudoTurn(e, "NORMAL", { skill: e.skills.find((s: any) => s.ir?.id === id), target: foe });
    return b.trace.slice(mark).some((t: any) => t.t === "PASSIVE_PROC" && t.actor === k.id && t.ally === e.id);
  };
  ok("the second strongest does not wake it", !await played(second, "205_01"));
  setNote(top, "offField:form:", "5976");
  ok("the strongest ally off the field: the next one plays", await played(second, "205_01"));
}

sec("[11] DEF loss cap over two Jinkougyou");
{
  const b = await match([unit(391, 60000, { efh: 100000 }), unit(391, 60000, { efh: 100000 }), unit(200, 60000)], [unit(203, 9e6, { atk: 1, efr: 0 }), unit(205, 9e6, { atk: 1 })], 1);
  await b.runStartup();
  const [first, second] = b.teams[0].members, foe = b.teams[1].members[0];
  const loss = () => foe.statuses.filter((s: any) => s.def.id === LOSS_ID).reduce((n: number, s: any) => n + s.stacks, 0);
  for (let i = 0; i < 40; i++) await act(b, first, "391_01", foe);
  const afterFirst = loss();
  await b.damage(foe, first, 1e9, "NORMAL", 1, null);
  await b.drainEvents();
  gainOrbs(b, second, 0, 8, "test");
  await act(b, second, "391_02", second);
  for (let i = 0; i < 40; i++) await act(b, second, "391_01", foe);
  ok("5 stacks at most", afterFirst === 5 && loss() === 5, afterFirst + " then " + loss());
}

console.log(`\nbetting-mechanics-33o: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
