// tests/betting-mechanics-25f.ts — pool kit 镰鼬 261 Kamaitachi (betting-kamaitachi.ts), MAX (betting) mode:
//   Beatdown 120% + 20% base random rider (DEF −30% 2 turns / Stun 1 turn / 5% max-HP tick 2 turns, bearer turns),
//   Strength in Numbers 30% new turn at his turn end (chains, sealed by passive suppression), Brotherly Bond
//   +25% ATK / +20% RES 2 bearer turns + 30% bar to every ally (compiled slots removed), hand-written KB AI,
//   full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-25f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { pendingExtraTurns, clearExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-kamaitachi.ts");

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
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t25f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKamaitachi(e));
  return { b, k, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const stOf = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const ref = async (b: any, src: any, dst: any) => {
  const hp = dst.hp;
  const r = await dealDamage(b, { source: src, target: dst, base: src.prop("atk"), rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  dst.hp = hp;
  return r.final;
};
const dmgRows = (tr: any[], src: number, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
async function cast(b: any, k: any, id: string, target: any) {
  const s = sk(k, id);
  b.teams[k.teamId].orbs.orb = 8;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, k, target));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: s, target, type: "NORMAL" }, k);
  return since(b, mk);
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["261_01", "261_02", "261_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kamaitachi.ts"));
  ok("hand-written AI rule registered (compiled row unresolved)", bettingAiRuleOf(261) === "betting-kamaitachi.ts");
  const p = (M7_PATCHES as any)["261_03"]?.patch?.statusRefConditionOnly;
  ok("patch: 261_03 compiled Whistle slots removed", Array.isArray(p) && p.join() === "0,1", JSON.stringify(p));
  const { k, installed } = await match([unit(261, 30000)], [unit(328, 30000)]);
  ok("installed once for Kamaitachi", installed.length === 1 && installed[0].entityId === k.id);
}

sec("[1] Beatdown: 120% ATK");
{
  const { b, k, foes } = await match([unit(261, 30000)], [unit(328, 60000)]);
  const r = await ref(b, k, foes[0]);
  const tr = await cast(b, k, "261_01", foes[0]);
  const d = dmgRows(tr, k.id, foes[0].id);
  ok("one hit of 120%", d.length === 1 && near(Number(d[0].final), 1.2 * r), `${d[0]?.final} ref ${r}`);
}

sec("[2] Beatdown riders (numbers, bearer-turn durations)");
{
  const { b, k, foes } = await match([unit(261, 30000, { efh: 1000 })], [unit(328, 60000), unit(328, 60000), unit(328, 60000)]);
  const [v1, v2, v3] = foes;
  const def0 = v1.prop("def");
  ok("DEF Down lands", await E.applyRider(b, k, v1, "defDown", "胖揍", 1));
  const dd = stOf(v1, E.DEF_DOWN_ID);
  ok("DEF −30%", near(v1.prop("def"), def0 * 0.7), `${v1.prop("def")} vs ${def0}`);
  ok("DEF Down: 2 turns of the bearer, dispellable debuff", dd?.remaining === 2 && dd.def.durationPolicy === "TARGET_TURN" && dd.def.dispellable && String(dd.def.category).startsWith("DEBUFF"));
  await E.applyRider(b, k, v1, "defDown", "胖揍", 1);
  ok("refresh keeps a single −30%", near(v1.prop("def"), def0 * 0.7), String(v1.prop("def")));
  ok("Stun lands", await E.applyRider(b, k, v2, "stun", "胖揍", 1));
  const s = stOf(v2, "stun");
  ok("Stun: 1 turn of the bearer, undispellable", s?.remaining === 1 && s.def.durationPolicy === "TARGET_TURN" && !s.def.dispellable && s.def.preventsAction);
  ok("tick lands", await E.applyRider(b, k, v3, "dot", "胖揍", 1));
  const t = stOf(v3, E.DOT_ID);
  ok("tick status: 2 turns of the bearer", t?.remaining === 2 && t.def.durationPolicy === "TARGET_TURN");
  const mk = b.trace.length;
  await dispatch(b, EV.TURN_START, { actor: v3, type: "NORMAL" }, v3);
  const td = dmgRows(since(b, mk), k.id, v3.id);
  const want = 0.05 * v3.maxHp * 300 / (300 + v3.prop("def"));
  ok("turn start: 5% of the bearer's max HP (indirect, DEF applies as every engine indirect)", td.length === 1 && near(Number(td[0].final), want, 0.02), `${td[0]?.final} vs ${Math.round(want)}`);
  const mk2 = b.trace.length;
  await dispatch(b, EV.TURN_START, { actor: v3, type: "PSEUDO_TURN" }, v3);
  ok("no tick outside a real turn", dmgRows(since(b, mk2), k.id, v3.id).length === 0);
  // Landing in the bearer's own turn (TURN_START NORMAL above set v3's own turn) ⇒ one more turn.
  await E.applyRider(b, k, v3, "stun", "胖揍", 1);
  ok("Stun landing in the bearer's own turn lasts 2", stOf(v3, "stun")?.remaining === 2, String(stOf(v3, "stun")?.remaining));
  // Resisted with no effect hit vs high RES.
  const m2 = await match([unit(261, 30000)], [unit(328, 60000, { efr: 5000 })]);
  let landed = 0;
  for (let i = 0; i < 40; i++) if (await E.applyRider(m2.b, m2.k, m2.foes[0], "stun", "胖揍", 0.2)) landed++;
  ok("20% vs 5000% RES almost never lands (p ≈ 0.4%)", landed <= 2, landed + "/40");
}

sec("[3] Beatdown cast: random pick, 20% base");
{
  const kinds = new Set<string>();
  let casts = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { b, k, foes } = await match([unit(261, 30000, { efh: 1000 })], [unit(328, 90000)], seed);
    const tr = await cast(b, k, "261_01", foes[0]);
    casts++;
    for (const r of tr.filter((x: any) => x.t === "STATUS_APPLY" && x.src === k.id)) kinds.add(r.status);
  }
  ok("all three effects appear (efh 1000%)", kinds.has(E.DEF_DOWN_ID) && kinds.has("stun") && kinds.has(E.DOT_ID), [...kinds].join(","));
  let hits = 0;
  const N = 60;
  for (let seed = 1; seed <= N; seed++) {
    const { b, k, foes } = await match([unit(261, 30000)], [unit(328, 90000)], seed);
    const tr = await cast(b, k, "261_01", foes[0]);
    if (tr.some((x: any) => x.t === "STATUS_APPLY" && x.src === k.id)) hits++;
  }
  ok("0 effect hit: lands sometimes, not always (~20%)", hits >= 3 && hits <= 25, `${hits}/${N}`);
}

sec("[4] Strength in Numbers: 30% new turn at his turn end");
{
  let granted = 0;
  const N = 80;
  for (let seed = 1; seed <= N; seed++) {
    const { b, k } = await match([unit(261, 30000)], [unit(328, 30000)], seed);
    const before = pendingExtraTurns(b);
    await dispatch(b, EV.TURN_END, { actor: k, type: seed % 2 ? "NORMAL" : "NEW_TURN" }, k);
    if (pendingExtraTurns(b) > before) {
      granted++;
      ok("grant traced", (b.trace as any[]).some((t: any) => t.t === "EXTRA_TURN_GRANTED" && t.actor === k.id && t.reason === "人多势众"));
    }
    clearExtraTurns(b);
  }
  ok("≈30% of turn ends", granted >= 12 && granted <= 38, `${granted}/${N}`);
  let other = 0, sealed = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { b, k, foes } = await match([unit(261, 30000)], [unit(328, 30000)], seed);
    await dispatch(b, EV.TURN_END, { actor: foes[0], type: "NORMAL" }, foes[0]);
    other += pendingExtraTurns(b);
    clearExtraTurns(b);
    k.addStatus({ id: "t_suppress", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, durationPolicy: "GLOBAL", desc: "test" } as any, foes[0].id, 1, 99, [], 1);
    await dispatch(b, EV.TURN_END, { actor: k, type: "NORMAL" }, k);
    sealed += pendingExtraTurns(b);
    clearExtraTurns(b);
  }
  ok("another unit's turn end: nothing", other === 0, String(other));
  ok("passive suppressed: nothing", sealed === 0, String(sealed));
}

sec("[5] Brotherly Bond: +25% ATK / +20% RES 2 bearer turns, +30% bar to every ally");
{
  const { b, k, team } = await match([unit(261, 30000), unit(220, 30000), unit(306, 30000)], [unit(328, 30000)]);
  const atk0 = team.map((a: any) => a.prop("atk")), efr0 = team.map((a: any) => a.prop("efr"));
  team.forEach((a: any) => { b.timeline.get(a.id).pos = 1000; });
  const tr = await cast(b, k, "261_03", team[1]);
  ok("no compiled 15% / 10% Whistle", !team.some((a: any) => stOf(a, "2613_1") || stOf(a, "2614_1")));
  ok("every ally +25% ATK", team.every((a: any, i: number) => near(a.prop("atk"), atk0[i] * 1.25)), team.map((a: any) => Math.round(a.prop("atk"))).join(","));
  ok("every ally +20% RES (flat)", team.every((a: any, i: number) => Math.abs(a.prop("efr") - efr0[i] - 0.2) < 1e-9), team.map((a: any) => a.prop("efr")).join(","));
  const w = stOf(team[1], E.WHISTLE2_ID);
  ok("Whistles: 2 turns of the bearer, dispellable buffs", w?.remaining === 2 && w.def.durationPolicy === "TARGET_TURN" && w.def.dispellable && stOf(team[1], E.WHISTLE3_ID)?.remaining === 2);
  ok("every ally +30% bar (himself included)", team.every((a: any) => near(b.timeline.get(a.id).pos, 1000 + 0.3 * GOAL)), team.map((a: any) => b.timeline.get(a.id).pos).join(","));
  ok("bar shifts traced", tr.filter((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "兄弟之绊").length === 3);
  await cast(b, k, "261_03", team[1]);
  ok("recast: still +25% (no double bonus)", team.every((a: any, i: number) => near(a.prop("atk"), atk0[i] * 1.25)));
}

sec("[6] KB AI (hand-written): no ally with Second Brother's Whistle ⇒ Brotherly Bond, else Beatdown");
{
  const { b, k, team } = await match([unit(261, 30000), unit(220, 30000)], [unit(328, 30000)]);
  b.teams[0].orbs.orb = 8;
  const p = b.skillSelector(b, k, b.enemiesOf(k.teamId));
  ok("no Whistle, 8 onibi ⇒ Brotherly Bond", p?.ir?.id === "261_03", String(p?.ir?.id));
  ok("decided by the betting rule", (b.trace as any[]).some((t: any) => t.t === "AI_DECISION" && t.reason === "BETTING_RULE" && t.actor === k.id));
  b.teams[0].orbs.orb = 2;
  ok("no Whistle, 2 onibi ⇒ Beatdown", b.skillSelector(b, k, b.enemiesOf(k.teamId))?.ir?.id === "261_01");
  E.brotherlyBond(b, k, "兄弟之绊");
  const w = stOf(k, E.WHISTLE2_ID);
  k.expireStatus(w);
  b.teams[0].orbs.orb = 8;
  ok("an ally (not him) has the Whistle ⇒ Beatdown", b.skillSelector(b, k, b.enemiesOf(k.teamId))?.ir?.id === "261_01" && !!stOf(team[1], E.WHISTLE2_ID));
}

sec("[7] Full battle");
{
  let bonds = 0, extras = 0, finished = 0, foreign = 0, riders = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const { b, k } = await match([unit(261, 30000, { spd: 130, efh: 100 }), unit(220, 30000), unit(306, 30000)], [unit(220, 30000), unit(306, 30000), unit(328, 30000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    bonds += tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "兄弟之绊").length;
    extras += tr.filter((t: any) => t.t === "EXTRA_TURN" && t.actor === k.id && t.reason === "人多势众").length;
    foreign += tr.filter((t: any) => t.t === "EXTRA_TURN" && t.actor === k.id && t.reason !== "人多势众").length;
    riders += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.src === k.id && [E.DEF_DOWN_ID, "stun", E.DOT_ID].includes(t.status)).length;
  }
  ok("battles finish", finished === 4, String(finished));
  ok("Kamaitachi casts Brotherly Bond", bonds > 0, String(bonds));
  ok("Strength in Numbers grants new turns", extras > 0, String(extras));
  ok("no other new-turn source on him", foreign === 0, String(foreign));
  ok("Beatdown riders land", riders > 0, String(riders));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(261, 30000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, b.teams[0].members[0], { id: "261_03" })) === false);
  ok("BASE: no damage hook", E.KIT.damageHook!({ id: "261_01" }) === null);
  ok("BASE: no AI rule", E.KIT.ruleSkill!(b, b.teams[0].members[0], () => 0) === null);
  ok("BASE: no extra-turn handler", !b.bus.hasHandler("betting:261:extra-turn:" + b.teams[0].members[0].id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
