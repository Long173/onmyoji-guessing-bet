// tests/betting-mechanics-24a.ts — pool kit 稻荷神御馔津 326 (betting-inari.ts), MAX (betting) mode:
//   先机 月影界 (+30% ATK / DEF, self +30 SPD / +30% RES), 狐铃 counter after an enemy turn (95%, 2-turn debuff, no soul),
//   barrier ends at her next turn start / her death, 日曜界 (+20 SPD / +20% RES, front-most other ally +25% bar +
//   dispel 1), 狐铃 (95% + one of 4 debuffs, 1 turn), <10% HP targeting, full battle through the real dispatch
//   (betting-pool.ts → betting-m7.ts hub); BASE mode: nothing.
// Run: node battle-lab/tests/betting-mechanics-24a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { TurnType, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { m7DamageHook, m7Target } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const I = await import(R + "compile/betting-inari.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t24a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = I.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const find = (charId: number, team = 0) => b.teams[team].members.find((e: any) => e.skills.some((s: any) => s.ir?.charId === charId));
  return { b, find, installed };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const dispatch = async (b: any, code: string, actor: any) => {
  await b.bus.dispatch(code, { actor, type: TurnType.NORMAL }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
/** final damage of a 100%-ATK reference hit src → dst (same modifiers), to compare skill ratios. */
const ref = async (b: any, src: any, dst: any) => {
  const r = await dealDamage(b, { source: src, target: dst, base: src.prop("atk"), rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  return r.final;
};
const BELL_IDS = ["silence", "bet:326_seal", "bet:326_suppress", "boundFeet"];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(I.KIT));
  ok("hub damage hook: 326_01", !!m7DamageHook({ id: "326_01" }));
  ok("326_02 patch drops the compiled field and the cast-time bar", (I.KIT.patches as any)["326_02"].patch.field === null
    && JSON.stringify((I.KIT.patches as any)["326_02"].patch.timeline) === "[]");
  ok("326_03 patch drops the compiled field", (I.KIT.patches as any)["326_03"].patch.field === null);
  ok("coverage declares all three skills", ["326_01", "326_02", "326_03"].every(id => bettingKitSkillOf(id)?.module === "betting-inari.ts"));
}

sec("[1] 先机 月影界 at battle start");
{
  const { b, find, installed } = await match([unit(326, 60000), unit(220, 60000)], [unit(220, 900000)]);
  const m = find(326, 0), ally = b.teams[0].members.find((e: any) => e.id !== m.id);
  ok("installed for her", installed.some((i: any) => i.entityId === m.id));
  ok("barrier = moon", I.barrierOf(m) === "moon");
  ok("ally ATK +30%", Math.abs(ally.prop("atk") - 3000 * 1.3) < 1, String(ally.prop("atk")));
  ok("ally DEF +30%", Math.abs(ally.prop("def") - 400 * 1.3) < 1, String(ally.prop("def")));
  ok("self +30 SPD", Math.abs(m.prop("spd") - 130) < 1e-6, String(m.prop("spd")));
  ok("self +30% RES", Math.abs(m.prop("efr") - 0.3) < 1e-6, String(m.prop("efr")));
  ok("ally has no self aura", Math.abs(ally.prop("spd") - 100) < 1e-6, String(ally.prop("spd")));
}

sec("[2] 月影界 counter after an enemy turn");
{
  const { b, find } = await match([unit(326, 60000)], [unit(220, 900000)]);
  const m = find(326, 0), foe = b.teams[1].members[0];
  let mk = b.trace.length;
  await dispatch(b, EV.ACTION_END, foe);
  const tr = since(b, mk);
  const d = tr.find((t: any) => t.t === "DAMAGE" && t.src === m.id && t.dst === foe.id);
  const r = await ref(b, m, foe);
  ok("counter strikes the enemy that acted", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "狐狩·月影界" && t.target === foe.id));
  ok("counter = 95% ATK", !!d && Math.abs(d.final / r - 0.95) < 0.01, `${d?.final} / ${r}`);
  const ap = tr.find((t: any) => t.t === "STATUS_APPLY" && t.dst === foe.id);
  // 2 of the bearer's turns, landed at its own turn end (whose tick takes one) ⇒ 3 (see betting-mechanics-27g.ts [2]).
  ok("one of the 4 debuffs, 2 bearer turns (3 incl. the running one)", !!ap && BELL_IDS.includes(ap.status) && ap.duration === 3, JSON.stringify(ap));
  ok("only one debuff per strike", tr.filter((t: any) => t.t === "STATUS_APPLY" && t.dst === foe.id).length === 1);
  mk = b.trace.length;
  await dispatch(b, EV.ACTION_END, m);
  ok("no counter after an ally turn", !since(b, mk).some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "狐狩·月影界"));
  m.addStatus(StatusBook.get("stun"), foe.id, 1, 1, [], 1);
  mk = b.trace.length;
  await dispatch(b, EV.ACTION_END, foe);
  ok("no counter while she cannot act", !since(b, mk).some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "狐狩·月影界"));
}

sec("[3] Barrier ends at her next turn start and at her death");
{
  const { b, find } = await match([unit(326, 60000), unit(220, 60000)], [unit(220, 900000)]);
  const m = find(326, 0), ally = b.teams[0].members.find((e: any) => e.id !== m.id);
  await dispatch(b, EV.TURN_START, ally);
  ok("an ally's turn start keeps it", I.barrierOf(m) === "moon");
  await dispatch(b, EV.TURN_START, m);
  ok("her turn start closes it", I.barrierOf(m) === null);
  ok("auras removed", !has(ally, I.MOON_ID) && !has(m, I.MOON_SELF_ID) && Math.abs(ally.prop("atk") - 3000) < 1);
  I.openBarrier(b, m, "sun", "test");
  m.hp = 0; m.alive = false;
  await b.bus.dispatch(EV.DEATH, { target: m }, m.id, m.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
  ok("her death closes it", I.barrierOf(m) === null && !has(ally, I.SUN_ID));
}

sec("[4] 日曜界: auras, front-most other ally +25% bar, dispel 1");
{
  const { b, find } = await match([unit(326, 60000), unit(220, 60000), unit(220, 60000)], [unit(220, 900000)]);
  const m = find(326, 0), [a1, a2] = b.teams[0].members.filter((e: any) => e.id !== m.id), foe = b.teams[1].members[0];
  ok("afterCast(326_02) handled", await I.KIT.afterCast!(b, m, sk(m, "326_02").ir) === true);
  ok("sun replaced moon", I.barrierOf(m) === "sun" && !has(a1, I.MOON_ID) && has(a1, I.SUN_ID));
  ok("ally +20 SPD / +20% RES", Math.abs(a1.prop("spd") - 120) < 1e-6 && Math.abs(a1.prop("efr") - 0.2) < 1e-6, `${a1.prop("spd")} ${a1.prop("efr")}`);
  ok("her own sun aura too (no moon self aura)", Math.abs(m.prop("spd") - 120) < 1e-6, String(m.prop("spd")));
  b.timeline.get(m.id).pos = 100; b.timeline.get(a1.id).pos = 300; b.timeline.get(a2.id).pos = 600;
  a2.addStatus(StatusBook.get("silence"), foe.id, 1, 2, [], 1);
  let mk = b.trace.length;
  await dispatch(b, EV.ACTION_END, a1);
  const sh = since(b, mk).find((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "狐狩·日曜界");
  ok("front-most other ally pulled +25%", !!sh && sh.id === a2.id && sh.direction === "pull" && Math.abs(sh.percent - 0.25) < 1e-9, JSON.stringify(sh));
  ok("its bar moved forward", !!sh && sh.posAfter > sh.posBefore, JSON.stringify(sh));
  ok("its control dispelled", !has(a2, "silence") && since(b, mk).some((t: any) => t.t === "STATUS_REMOVE" && t.id === a2.id && t.by === "DISPEL"));
  mk = b.trace.length;
  await dispatch(b, EV.ACTION_END, a2);
  const sh2 = since(b, mk).find((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "狐狩·日曜界");
  ok("the acting ally is skipped", !!sh2 && sh2.id !== a2.id, JSON.stringify(sh2));
  mk = b.trace.length;
  await dispatch(b, EV.ACTION_END, foe);
  ok("no push after an enemy turn", !since(b, mk).some((t: any) => t.skill === "狐狩·日曜界"));
  ok("no counter under the sun barrier", !since(b, mk).some((t: any) => t.t === "PASSIVE_PROC"));
}

sec("[5] 狐铃 active: 95% + one debuff for 1 turn; <10% HP target first");
{
  const { b, find } = await match([unit(326, 60000)], [unit(220, 900000), unit(220, 900000)]);
  const m = find(326, 0), [f1, f2] = b.teams[1].members;
  const hook = I.KIT.damageHook!(sk(m, "326_01").ir)!;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:狐铃", type: "SKILL" }, () => hook.run(b, m, [], f1));
  await b.drainEvents();
  const tr = since(b, mk);
  const d = tr.find((t: any) => t.t === "DAMAGE" && t.src === m.id && t.dst === f1.id);
  const r = await ref(b, m, f1);
  ok("95% ATK", !!d && Math.abs(d.final / r - 0.95) < 0.01, `${d?.final} / ${r}`);
  const ap = tr.find((t: any) => t.t === "STATUS_APPLY" && t.dst === f1.id);
  ok("one of the 4 debuffs, 1 turn", !!ap && BELL_IDS.includes(ap.status) && ap.duration === 1, JSON.stringify(ap));
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const x = b.teams[1].members[i % 2];
    const m2 = b.trace.length;
    await b.withinResolution({ id: "SKILL:狐铃", type: "SKILL" }, () => hook.run(b, m, [], x));
    await b.drainEvents();
    for (const t of since(b, m2)) if (t.t === "STATUS_APPLY" || t.t === "STATUS_MISS" || t.t === "RESIST" || t.t === "IMMUNE") seen.add(t.status);
  }
  ok("all four debuffs come up", BELL_IDS.every(id => seen.has(id)), [...seen].join(","));
  ok("no low-HP enemy → default target", m7Target(m, sk(m, "326_01").ir, [f1, f2]) === null);
  f2.hp = f2.maxHp * 0.05;
  ok("<10% HP enemy targeted", m7Target(m, sk(m, "326_01").ir, [f1, f2])?.target === f2);
}

sec("[6] Full battle (real dispatch)");
{
  const { b, find } = await match([unit(326, 60000, { spd: 130 }), unit(220, 60000), unit(220, 60000)],
    // One enemy faster than her: it acts while the 先机 月影界 still stands (the barrier ends at her first turn).
    [unit(220, 60000, { atk: 2000, spd: 200 }), unit(220, 60000), unit(220, 60000)], 3, false);
  const res = await b.run();
  const m = find(326, 0);
  ok("battle finished", res && res.turns > 0, JSON.stringify(res));
  ok("先机 月影界 in a real battle", b.trace.some((t: any) => t.t === "FIELD_APPLY" && t.src === m.id && t.name === "月影结界"));
  const ms = b.turnLog.filter((l: any) => l.actorId === m.id).map((l: any) => l.skill);
  ok("she casts 日曜界 via the KB AI", ms.includes(sk(m, "326_02").name), ms.join(","));
  ok("日曜界 pushes in a real battle", b.trace.some((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "狐狩·日曜界"));
  ok("月影界 counters in a real battle", b.trace.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "狐狩·月影界"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, find, installed } = await match([unit(326, 30000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no barrier", I.barrierOf(find(326, 0)) === null);
  ok("BASE: no hooks", I.KIT.damageHook!({ id: "326_01" }) === null && await I.KIT.afterCast!(b, find(326, 0), { id: "326_02" }) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-24a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
