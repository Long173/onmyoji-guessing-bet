// tests/betting-mechanics-26r.ts — pool kit 灵海蝶 382 Uminochou (betting-uminochou.ts), MAX (betting) mode:
//   Spirit Patrol (Sea Spirit on self + 2 random allies at her turn end, L5 Upper Hand), Sea Spirit (3 uses, once per enemy
//   per turn, 80% random ATK / SPD / DEF down, Seal, Freeze on the attacker), Sea Heart Falls (2 lowest-ratio allies 16%
//   max HP +10% per Sea Spirit, L3 self heal, L5 +20% DEF), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26r.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { markDef, STATUS_TICK_TAG } = await import(R + "compile/betting-shared.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-uminochou.ts");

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
const UMI = (extra: any = {}) => unit(382, 30000, { efh: 100, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26r" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const u = b.teams[0].members.find((e: any) => E.isUminochou(e));
  return { b, u, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
async function cast(b: any, k: any, id: string, target: any, orbs = 8) {
  const s = sk(k, id);
  b.teams[k.teamId].orbs.orb = orbs;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, k, target));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: s, target, type: "NORMAL" }, k);
  return since(b, mk);
}
const turnStart = (b: any, a: any) => dispatch(b, EV.TURN_START, { battle: b, actor: a, type: "NORMAL", turn: b.turn }, a);
const turnEnd = (b: any, a: any) => dispatch(b, EV.TURN_END, { battle: b, actor: a, type: "NORMAL" }, a);
const actionEnd = (b: any, a: any) => dispatch(b, EV.ACTION_END, { battle: b, actor: a, type: "NORMAL" }, a);
/** An enemy hit (direct damage) on `dst`. */
async function hit(b: any, src: any, dst: any, o: any = {}) {
  const mk = b.trace.length;
  const hp = dst.hp;
  await dealDamage(b, { source: src, target: dst, base: 100, rate: 1, type: DamageType.NORMAL, ...o });
  await b.drainEvents();
  dst.hp = hp;
  return since(b, mk);
}
/** Forces the Sea Spirit effect draw (index into SEA_EFFECTS) and records status chances. */
function force(b: any, effect: string | null, land: boolean | null = null): { probs: number[] } {
  const seen = { probs: [] as number[] };
  const oInt = (b.rng.__int ??= b.rng.int.bind(b.rng));
  const oHit = (b.rng.__testHit ??= b.rng.testHit.bind(b.rng));
  b.rng.int = (lo: number, hi: number) => {
    if (effect === null || b.rng.pending !== "uminochou:sea") return oInt(lo, hi);
    b.rng.pending = null;
    return E.SEA_EFFECTS.indexOf(effect);
  };
  b.rng.testHit = (p: number) => {
    if (!String(b.rng.pending ?? "").startsWith("status_prob:")) return oHit(p);
    seen.probs.push(p);
    if (land === null) return oHit(p);
    b.rng.pending = null;
    return land;
  };
  return seen;
}
const seaOf = (e: any) => e.statuses.find((s: any) => s.def.id === E.SEA_ID);
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const procs = (tr: any[]) => tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.skill === "海灵");

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["382_01", "382_02", "382_03"].every(id => bettingKitSkillOf(id)?.module === "betting-uminochou.ts"));
  ok("no hand-written AI rule (compiled KB row kept)", bettingAiRuleOf(382) === null);
  const p2 = (M7_PATCHES as any)["382_02"]?.patch?.statusRefConditionOnly;
  ok("patch: 382_02 compiled 3822_1 slot removed", Array.isArray(p2) && p2.join() === "0", JSON.stringify(p2));
  const p3 = (M7_PATCHES as any)["382_03"]?.patch?.heal;
  ok("patch: 382_03 compiled heal slot removed", Array.isArray(p3) && p3.length === 0);
  const { b, u, installed } = await match([UMI(), unit(243, 30000)], [unit(237, 30000)]);
  ok("installed once for Uminochou", installed.length === 1 && installed[0].entityId === u.id);
  ok("second install keeps the handlers (idempotent)", (E.KIT.install!(b, b.allEntities()), b.bus.hasHandler("betting:382:patrol:" + u.id) && b.bus.hasHandler("betting:382:sea")));
  ok("Ripple Adornment compiled 125% kept", sk(u, "382_01").ir.damage?.[0]?.ratioMax === 125);
}

sec("[1] Upper Hand + Spirit Patrol");
{
  const { b, u, team, foes } = await match([UMI(), unit(243, 30000), unit(237, 30000), unit(201, 30000)], [unit(237, 30000)]);
  ok("Upper Hand: Sea Spirit on herself at battle start, 1 turn", seaOf(u)?.remaining === 1 && seaOf(u)?.sourceId === u.id, String(seaOf(u)?.remaining));
  ok("no ally marked at battle start", team.slice(1).every((a: any) => !seaOf(a)));
  await turnEnd(b, foes[0]);
  ok("an enemy turn end: no patrol", team.slice(1).every((a: any) => !seaOf(a)));
  await turnEnd(b, team[1]);
  ok("an ally turn end: no patrol", team.slice(2).every((a: any) => !seaOf(a)));
  await turnEnd(b, u);
  const marked = team.slice(1).filter((a: any) => seaOf(a));
  ok("her turn end: exactly 2 other allies marked", marked.length === 2, String(marked.length));
  ok("allies' marks last 1 of their turns", marked.every((a: any) => seaOf(a).remaining === 1));
  ok("her own mark re-applied for 2 (ticked right after her TURN_END)", seaOf(u)?.remaining === 2, String(seaOf(u)?.remaining));
  ok("Sea Spirit is a general mark, not dispellable", seaOf(u).def.category === StatusCategory.COMMON_MARK && !seaOf(u).def.dispellable);
  ok("full uses on a fresh mark", E.seaUsesLeft(u) === 3);
  ok("seaCount counts the 3 bearers", E.seaCount(b, u) === 3);
  // passive suppressed: no patrol
  for (const a of team) for (const st of [...a.statuses]) if (st.def.id === E.SEA_ID) a.expireStatus(st);
  const seal = markDef({ id: "t26r:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, durationPolicy: "GLOBAL", suppressPassive: true, desc: "test seal" }, StatusBook);
  u.addStatus(seal, foes[0].id, 1, 5, [], 1);
  await turnEnd(b, u);
  ok("passive suppressed: no patrol", team.every((a: any) => !seaOf(a)));
}
{
  const { b, u } = await match([UMI()], [unit(237, 30000)]);
  await turnEnd(b, u);
  ok("alone: only herself marked, no error", !!seaOf(u));
}

sec("[2] Sea Spirit: once per enemy per turn, 3 uses, 80% random effect on the attacker");
{
  const { b, u, team, foes } = await match([UMI(), unit(243, 30000)], [unit(237, 30000), unit(201, 30000), unit(243, 30000)]);
  const ally = team[1];
  E.attachSea(b, u, ally, 1, "test");
  let f = force(b, "ATK", null);
  const atk0 = foes[0].prop("atk");
  let tr = await hit(b, foes[0], ally);
  ok("enemy hit: one use", procs(tr).length === 1 && E.seaUsesLeft(ally) === 2);
  ok("chance asked = 80% base x (1 + 100% effect hit)", f.probs.length === 1 && near(f.probs[0], 1.6), JSON.stringify(f.probs));
  ok("ATK -30% on the attacker", has(foes[0], E.ATK_DOWN_ID) && near(foes[0].prop("atk"), atk0 * 0.7), `${foes[0].prop("atk")} vs ${atk0}`);
  tr = await hit(b, foes[0], ally);
  ok("same enemy again in the same turn: no use", procs(tr).length === 0 && E.seaUsesLeft(ally) === 2);
  tr = await hit(b, foes[1], ally);
  ok("another enemy in the same turn: one use", procs(tr).length === 1 && E.seaUsesLeft(ally) === 1);
  tr = await hit(b, team[0], ally);
  ok("allied damage: no use", procs(tr).length === 0);
  tr = await hit(b, foes[2], ally, { type: DamageType.INDIRECT });
  ok("indirect damage: no use", procs(tr).length === 0);
  tr = await hit(b, foes[2], ally, { skillTag: STATUS_TICK_TAG + "x" });
  ok("status tick: no use", procs(tr).length === 0);
  b.turn++;
  tr = await hit(b, foes[0], ally);
  ok("next turn, same enemy: third use, the mark disappears", procs(tr).length === 1 && !seaOf(ally) && tr.some((t: any) => t.t === "STATUS_REMOVE" && t.status === E.SEA_ID));
  tr = await hit(b, foes[1], ally);
  ok("no mark: no use", procs(tr).length === 0);
  E.attachSea(b, u, ally, 1, "test");
  ok("re-applied mark: uses reset", E.seaUsesLeft(ally) === 3);
  f = force(b, "DEF", false);
  tr = await hit(b, foes[2], ally);
  ok("failed 80% roll: use spent, no debuff", procs(tr).length === 1 && !has(foes[2], E.DEF_DOWN_ID) && E.seaUsesLeft(ally) === 2);
  // marks keep working after her death
  u.hp = 0; u.alive = false;
  force(b, "DEF", true);
  b.turn++;
  const def0 = foes[2].prop("def");
  tr = await hit(b, foes[2], ally);
  ok("works while she is defeated (status of the bearer); DEF -30%", has(foes[2], E.DEF_DOWN_ID) && near(foes[2].prop("def"), def0 * 0.7), `${foes[2].prop("def")} vs ${def0}`);
}
{
  const { b, u, foes } = await match([UMI()], [unit(237, 30000), unit(201, 30000), unit(243, 30000)]);
  const v = foes[0];
  const check = async (eff: string, id: string, what: (st: any) => boolean) => {
    E.attachSea(b, u, u, 1, "test");
    for (const st of [...v.statuses]) v.expireStatus(st);
    force(b, eff, true);
    b.turn++;
    await hit(b, v, u);
    const st = v.statuses.find((s: any) => s.def.id === id);
    return !!st && what(st);
  };
  const spd0 = v.prop("spd");
  ok("SPD -25%", await check("SPD", E.SPD_DOWN_ID, () => near(v.prop("spd"), spd0 * 0.75)), `${v.prop("spd")} vs ${spd0}`);
  ok("Seal: souls suppressed (L2)", await check("SEAL", E.SEAL_ID, (st: any) => st.def.suppressSoul === true && st.def.category === StatusCategory.DEBUFF_STATE));
  ok("Freeze: cannot act (L3)", await check("FREEZE", "freeze", (st: any) => st.def.preventsAction === true && st.def.durationPolicy === "TARGET_TURN"));
  ok("outside the attacker's own turn: 1 turn", v.statuses.find((s: any) => s.def.id === "freeze")?.remaining === 1);
  await turnStart(b, v);
  ok("attack in its own turn: 2 (reaches its next turn)", await check("ATK", E.ATK_DOWN_ID, (st: any) => st.remaining === 2));
  await actionEnd(b, v);
  const draws = new Set<string>();
  b.rng.int = b.rng.__int;
  for (let i = 0; i < 60; i++) {
    E.attachSea(b, u, u, 1, "test");
    b.turn++;
    const tr = await hit(b, foes[1], u);
    const m = String(procs(tr)[0]?.effect ?? "").match(/随机效果 (\w+)/);
    if (m) draws.add(m[1]);
  }
  ok("all 5 effects drawn at random", draws.size === 5, [...draws].join(","));
}

sec("[3] Sea Heart Falls: 2 lowest ratio 16% max HP (+10% per Sea Spirit), self 16%, +20% DEF");
{
  const { b, u, team, foes } = await match([UMI(), unit(243, 30000), unit(237, 30000), unit(201, 30000)], [unit(237, 90000)]);
  const [, a1, a2, a3] = team;
  for (const a of team) for (const st of [...a.statuses]) if (st.def.id === E.SEA_ID) a.expireStatus(st);
  a1.hp = a1.maxHp * 0.5; a2.hp = a2.maxHp * 0.3; a3.hp = a3.maxHp * 0.9; u.hp = u.maxHp * 0.8;
  E.attachSea(b, u, u, 2, "test"); E.attachSea(b, u, a3, 1, "test");
  const def1 = a1.prop("def"), def3 = a3.prop("def");
  const tr = await cast(b, u, "382_03", a3);
  const heals = tr.filter((t: any) => t.t === "HEAL" && t.src === u.id);
  const want = u.maxHp * 0.16 * 1.2;
  ok("3 heals: the 2 lowest-ratio allies, then herself", heals.length === 3 && heals[0].dst === a2.id && heals[1].dst === a1.id && heals[2].dst === u.id, heals.map((h: any) => h.dst).join(","));
  ok("16% of her max HP x 1.2 (2 Sea Spirits)", heals.every((h: any) => near(Number(h.amount), want)), `${heals.map((h: any) => h.amount).join(",")} vs ${want}`);
  ok("L5: healed targets +20% DEF for 2 turns", has(a1, E.DEF_UP_ID) && near(a1.prop("def"), def1 * 1.2) && a1.statuses.find((s: any) => s.def.id === E.DEF_UP_ID).remaining === 2);
  ok("no DEF buff on the unhealed ally / on her (self heal only)", !has(a3, E.DEF_UP_ID) && a3.prop("def") === def3 && !has(u, E.DEF_UP_ID));
  ok("cast paid 2 onibi", tr.some((t: any) => t.t === "ORB_PAY" && t.amount === 2));
  // snapshot at her turn start
  a1.hp = a1.maxHp * 0.2; a2.hp = a2.maxHp * 0.2; u.hp = u.maxHp * 0.1;
  E.attachSea(b, u, a1, 1, "test");
  b.turn++;
  await turnStart(b, u);
  ok("turn-start snapshot = 3 bearers", E.castCount(b, u) === 3);
  for (const st of [...a1.statuses]) if (st.def.id === E.SEA_ID) a1.expireStatus(st);
  const tr2 = await cast(b, u, "382_03", a1);
  const h2 = tr2.filter((t: any) => t.t === "HEAL" && t.src === u.id);
  ok("bonus uses the turn-start count (x1.3) after a mark is gone", h2.length === 3 && h2.every((h: any) => near(Number(h.amount), u.maxHp * 0.16 * 1.3)), h2.map((h: any) => h.dst + ":" + h.amount).join(","));
  ok("tie on HP ratio: team order (her first at 10%, then the first 20% ally)", h2[0]?.dst === u.id && h2[1]?.dst === a1.id);
  ok("she is among the 2 lowest: healed twice (target + L3 self) and gets the DEF buff", h2.filter((h: any) => h.dst === u.id).length === 2 && has(u, E.DEF_UP_ID));
  // no Sea Spirit ⇒ x1.0
  for (const a of team) for (const st of [...a.statuses]) if (st.def.id === E.SEA_ID) a.expireStatus(st);
  b.turn++;
  for (const a of team) a.hp = a.maxHp * 0.3;
  const tr3 = await cast(b, u, "382_03", a1);
  ok("no Sea Spirit: plain 16%", tr3.filter((t: any) => t.t === "HEAL" && t.src === u.id).every((h: any) => near(Number(h.amount), u.maxHp * 0.16)));
  ok("summons never targeted / dead allies skipped", (a2.hp = 0, a2.alive = false, E.healTargetsOf(b, u).every((m: any) => m.alive)));
  // onibi short ⇒ falls back to the basic attack, heals nothing
  const tr4 = await cast(b, u, "382_03", foes[0], 0);
  ok("onibi short: basic attack, no heal", !tr4.some((t: any) => t.t === "HEAL" && t.src === u.id) && tr4.some((t: any) => t.t === "DAMAGE" && t.src === u.id));
}

sec("[4] KB AI (compiled): Sea Heart Falls when an ally is below 75% HP, else Ripple Adornment (<20% first)");
{
  const { b, u, team, foes } = await match([UMI(), unit(243, 30000)], [unit(237, 40000), unit(243, 90000)]);
  b.teams[0].orbs.orb = 8;
  const p0 = b.skillSelector(b, u, b.enemiesOf(u.teamId));
  ok("all allies healthy ⇒ Ripple Adornment", p0?.ir?.id === "382_01", String(p0?.ir?.id));
  foes[1].hp = foes[1].maxHp * 0.1;
  ok("Ripple Adornment target: enemy below 20% HP first", p0?.pickTarget?.(b, u, b.enemiesOf(u.teamId))?.id === foes[1].id);
  team[1].hp = team[1].maxHp * 0.6;
  ok("an ally below 75% ⇒ Sea Heart Falls", b.skillSelector(b, u, b.enemiesOf(u.teamId))?.ir?.id === "382_03");
  team[1].hp = team[1].maxHp; u.hp = u.maxHp * 0.6;
  ok("herself below 75% ⇒ Sea Heart Falls", b.skillSelector(b, u, b.enemiesOf(u.teamId))?.ir?.id === "382_03");
  b.teams[0].orbs.orb = 1;
  ok("1 onibi ⇒ Ripple Adornment", b.skillSelector(b, u, b.enemiesOf(u.teamId))?.ir?.id === "382_01");
}

sec("[5] Full battle");
{
  let finished = 0, falls = 0, bonus = 0, uses = 0, landed = 0, allyMarks = 0, defUps = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const { b, u } = await match([UMI({ spd: 130 }), unit(243, 30000), unit(237, 30000), unit(201, 30000)], [unit(243, 30000), unit(237, 30000), unit(201, 30000), unit(262, 30000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    falls += tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === u.id && t.skill === "海心落").length;
    bonus += tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.actor === u.id && t.skill === "海心落" && !/ 0 个/.test(String(t.effect))).length;
    uses += procs(tr).length;
    landed += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.src === u.id && t.skill === "海灵").length;
    allyMarks += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.SEA_ID && t.dst !== u.id).length;
    defUps += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.DEF_UP_ID).length;
  }
  ok("battles finish", finished === 4, String(finished));
  ok("Sea Heart Falls cast", falls > 0, String(falls));
  ok("Sea Heart Falls gets the Sea Spirit bonus", bonus > 0, String(bonus));
  ok("allies receive Sea Spirits", allyMarks > 0, String(allyMarks));
  ok("Sea Spirits take effect", uses > 0, String(uses));
  ok("Sea Spirit effects land on attackers", landed > 0, String(landed));
  ok("L5 DEF buffs applied", defUps > 0, String(defUps));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(382, 30000)], [unit(237, 20000)]);
  const u = b.teams[0].members[0];
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handlers", !b.bus.hasHandler("betting:382:patrol:" + u.id) && !b.bus.hasHandler("betting:382:sea"));
  ok("BASE: no Upper Hand mark", !seaOf(u));
  ok("BASE: afterCast ignored", (await E.KIT.afterCast!(b, u, { id: "382_03" })) === false);
  ok("BASE: no coverage entry", bettingKitSkillOf("382_02") === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26r: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
