// tests/betting-mechanics-24b.ts — pool kit 大夜摩天阎魔 385 Yamalord Enma (betting-enma.ts), MAX (betting) mode:
//   亡者裁决 125% + Eye, Eye (1 bearer turn) ×3 ⇒ permanent Sentence (normal attack only, Enma −5% SPD each, one per
//   unit), 安魂鬼域 single target + morph + AoE Eyes + L5 fallback Eye, 轮回之簿 (record / consume / free Realm /
//   controlled cleanse + bar / 5 per Enma turn / ally death), L5 Eye after enemy turns, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-24b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { TurnType, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { m7DamageHook } = await import(R + "compile/betting-m7.ts");
const { bettingGate } = await import(R + "compile/betting-mechanics.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-enma.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t24b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const find = (charId: number, team = 0) => b.teams[team].members.find((e: any) => e.skills.some((s: any) => s.ir?.charId === charId));
  return { b, find, installed };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const clear = (e: any, ids: string[]) => { for (const st of e.statuses.filter((s: any) => ids.includes(s.def.id))) e.expireStatus(st); };
const dispatch = async (b: any, code: string, actor: any) => {
  await b.bus.dispatch(code, { actor, type: TurnType.NORMAL }, actor.id, actor.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const ref = async (b: any, src: any, dst: any) => {
  const r = await dealDamage(b, { source: src, target: dst, base: src.prop("atk"), rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  return r.final;
};
const hit = async (b: any, src: any, dst: any, base: number) => {
  await dealDamage(b, { source: src, target: dst, base, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
};
const cast = async (b: any, m: any, id: string, target: any) => {
  const hook = E.KIT.damageHook!(sk(m, id).ir)!;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + id, type: "SKILL" }, () => hook.run(b, m, [], target));
  await b.drainEvents();
  return since(b, mk);
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("hub damage hooks: 385_01 / 385_03", !!m7DamageHook({ id: "385_01" }) && !!m7DamageHook({ id: "385_03" }));
  ok("385_03 patch drops the compiled control slot", JSON.stringify((E.KIT.patches as any)["385_03"].patch.controlRefs) === "[]");
  ok("coverage declares all three skills", ["385_01", "385_02", "385_03"].every(id => bettingKitSkillOf(id)?.module === "betting-enma.ts"));
}

sec("[1] 亡者裁决: 125% + 60% Eye (1 bearer turn)");
{
  const { b, find, installed } = await match([unit(385, 60000)], [unit(220, 900000)]);
  const m = find(385, 0), foe = b.teams[1].members[0];
  ok("installed for her", installed.some((i: any) => i.entityId === m.id));
  const tr = await cast(b, m, "385_01", foe);
  const d = tr.find((t: any) => t.t === "DAMAGE" && t.src === m.id && t.dst === foe.id);
  const r = await ref(b, m, foe);
  ok("125% ATK", !!d && Math.abs(d.final / r - 1.25) < 0.01, `${d?.final} / ${r}`);
  let landed = 0;
  for (let i = 0; i < 40; i++) {
    clear(foe, [E.EYE_ID]);
    if ((await cast(b, m, "385_01", foe)).some((t: any) => t.t === "STATUS_APPLY" && t.status === E.EYE_ID)) landed++;
  }
  ok("Eye lands ≈60%", landed >= 15 && landed <= 34, String(landed));
  const st = foe.statuses.find((s: any) => s.def.id === E.EYE_ID);
  ok("Eye ticks on the bearer's turns, 1 turn", !!st && st.def.durationPolicy === "TARGET_TURN" && st.remaining === 1);
}

sec("[2] 3 Eyes ⇒ permanent Sentence, Enma −5% SPD, one Sentence per unit");
{
  const { b, find } = await match([unit(385, 60000)], [unit(220, 900000), unit(220, 900000)]);
  const m = find(385, 0), [f1, f2] = b.teams[1].members;
  const spd0 = m.prop("spd");
  await E.addEyes(b, m, f1, 2, 1, "test");
  ok("2 stacks: no Sentence yet", E.eyesOn(f1, m) === 2 && !E.hasSentence(f1));
  await E.addEyes(b, m, f1, 1, 1, "test");
  ok("3rd stack: Eyes consumed, Sentence on", E.eyesOn(f1, m) === 0 && E.hasSentence(f1));
  const sent = f1.statuses.find((s: any) => s.def.id === E.SENTENCE_ID);
  ok("Sentence lasts until the bearer's turn ends, undispellable", sent.remaining === 1 && sent.def.durationPolicy === "TARGET_TURN" && sent.def.dispellable === false);
  ok("Enma −5% SPD", Math.abs(m.prop("spd") - spd0 * 0.95) < 1e-6, `${m.prop("spd")} vs ${spd0}`);
  await E.addEyes(b, m, f1, 3, 1, "test");
  ok("no second Sentence on the same unit", f1.statuses.filter((s: any) => s.def.id === E.SENTENCE_ID).length === 1 && E.eyesOn(f1, m) === 0);
  await E.addEyes(b, m, f2, 3, 1, "test");
  ok("two sentenced enemies: −10% SPD", Math.abs(m.prop("spd") - spd0 * 0.9) < 1e-6, String(m.prop("spd")));
  f2.hp = 0; f2.alive = false;
  await b.bus.dispatch(EV.DEATH, { target: f2, killerId: m.id }, f2.id, f2.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
  ok("a dead bearer no longer slows her", Math.abs(m.prop("spd") - spd0 * 0.95) < 1e-6, String(m.prop("spd")));
  const s3 = f1.skills.find((s: any) => Number(s.cost) > 0), basic = f1.skills.find((s: any) => Number(s.cost) === 0);
  ok("Sentence: skills gated", !!s3 && bettingGate(b, f1, s3) === "EVIL_SPIRIT_SENTENCE");
  ok("Sentence: normal attack allowed", bettingGate(b, f1, basic) === null);
  ok("no Sentence: skills allowed", bettingGate(b, m, sk(m, "385_03")) === null);
  const st1 = f1.statuses.find((s: any) => s.def.id === E.SENTENCE_ID);
  f1.expireStatus(st1);
  await b.bus.dispatch(EV.STATUS_EXPIRE, { entity: f1, status: E.SENTENCE_ID, reason: "DURATION" }, f1.id, f1.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
  ok("expired Sentence: skills free again", bettingGate(b, f1, s3) === null);
  ok("expired Sentence: Enma's SPD back", Math.abs(m.prop("spd") - spd0) < 1e-6, String(m.prop("spd")));
}

sec("[3] 安魂鬼域: one target, morph 70%, 2 Eyes on every enemy 60%, L5 fallback Eye");
{
  const { b, find } = await match([unit(385, 60000)], [unit(220, 900000), unit(220, 900000), unit(220, 900000)]);
  const m = find(385, 0), [f1, f2, f3] = b.teams[1].members;
  const tr = await cast(b, m, "385_03", f1);
  const dmg = tr.filter((t: any) => t.t === "DAMAGE" && t.src === m.id);
  const r = await ref(b, m, f1);
  ok("single target (compiled AoE fixed)", dmg.length === 1 && dmg[0].dst === f1.id, JSON.stringify(dmg.map((t: any) => t.dst)));
  ok("256% ATK", Math.abs(dmg[0].final / r - 2.56) < 0.01, `${dmg[0]?.final} / ${r}`);
  let morph = 0, fallbackOk = 0, fallbackBad = 0, aoe = 0, rolls = 0;
  for (let i = 0; i < 40; i++) {
    for (const e of [f1, f2, f3]) clear(e, [E.EYE_ID, E.SENTENCE_ID, "morph"]);
    const t2 = await cast(b, m, "385_03", f1);
    const morphed = t2.some((t: any) => t.t === "STATUS_APPLY" && t.status === "morph" && t.dst === f1.id);
    const fb = t2.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.EYE_ID && t.skill === "安魂鬼域·L5");
    if (morphed) { morph++; if (fb) fallbackBad++; } else if (fb) fallbackOk++;
    for (const e of [f2, f3]) { rolls++; if (t2.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.EYE_ID && t.dst === e.id && t.stacks === 2)) aoe++; }
  }
  ok("morph ≈70%", morph >= 20 && morph <= 36, String(morph));
  ok("fallback Eye only when morph missed (and then always)", fallbackBad === 0 && fallbackOk === 40 - morph, `${fallbackOk} / ${40 - morph}`);
  ok("2 Eyes on the other enemies ≈60%", aoe >= 32 && aoe <= 64, `${aoe}/${rolls}`);
}

sec("[4] 轮回之簿: record, consume, free Realm on the source, 5 per Enma turn");
{
  const { b, find } = await match([unit(385, 60000), unit(220, 40000)], [unit(220, 900000, { atk: 1 })]);
  const m = find(385, 0), ally = b.teams[0].members.find((e: any) => e.id !== m.id), foe = b.teams[1].members[0];
  ok("no book before her first turn", E.bookOf(m) === 0);
  await dispatch(b, EV.ACTION_END, m);
  ok("book = 30% of the allies' max HP", E.bookOf(m) === Math.round(0.3 * (m.maxHp + ally.maxHp)), `${E.bookOf(m)} of ${m.maxHp + ally.maxHp}`);
  let mk = b.trace.length;
  const book0 = E.bookOf(m);
  await hit(b, foe, ally, 1000);
  const d = since(b, mk).find((t: any) => t.t === "DAMAGE" && t.dst === ally.id);
  ok("enemy damage lowers it", Math.abs(E.bookOf(m) - (book0 - d.final)) < 1, String(E.bookOf(m)));
  mk = b.trace.length;
  // Enough to empty the book (final ≈ 43% of base here) without killing her (max HP ≈ 2× the book).
  await hit(b, foe, m, E.bookOf(m) * 3);
  ok("she survived the hit", m.alive, String(m.hp));
  ok("consumed ⇒ triggered, one use counted", E.bookUsesOf(m) === 1 && since(b, mk).some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "轮回之簿" && t.target === foe.id), String(E.bookUsesOf(m)));
  ok("no cast inside the enemy's turn", !since(b, mk).some((t: any) => t.t === "SUBCAST"));
  mk = b.trace.length;
  await dispatch(b, EV.TURN_START, ally);
  ok("next turn start ⇒ free 安魂鬼域 on the damage source", since(b, mk).some((t: any) => t.t === "SUBCAST" && t.ref === "385_03" && t.target === foe.id));
  ok("the free cast hits the source", since(b, mk).some((t: any) => t.t === "DAMAGE" && t.src === m.id && t.dst === foe.id));
  mk = b.trace.length;
  await dispatch(b, EV.TURN_START, ally);
  ok("the queue is emptied (no second cast)", !since(b, mk).some((t: any) => t.t === "SUBCAST"));
  mk = b.trace.length;
  await hit(b, foe, ally, 1e7);
  await dispatch(b, EV.TURN_START, m);
  ok("ally killed ⇒ another free cast after the turn", !ally.alive && since(b, mk).some((t: any) => t.t === "SUBCAST" && t.ref === "385_03"));
  ok("two uses before her turn reset", since(b, mk).some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "轮回之簿"));
  for (let i = 0; i < 6; i++) await E.bookTrigger(b, m, foe, "test");
  ok("capped at 5 per Enma turn", E.bookUsesOf(m) === 5);
  mk = b.trace.length;
  await dispatch(b, EV.TURN_START, m);
  ok("reset at her turn start", E.bookUsesOf(m) === 0);
  ok("the 5 queued casts run (the 6th was refused)", since(b, mk).filter((t: any) => t.t === "SUBCAST").length === 5, String(since(b, mk).filter((t: any) => t.t === "SUBCAST").length));
  m.addStatus(StatusBook.get("stun"), foe.id, 1, 2, [], 1);
  mk = b.trace.length;
  await E.bookTrigger(b, m, foe, "test");
  ok("controlled: controls removed, +30% bar, no cast", !m.statuses.some((s: any) => s.def.id === "stun")
    && since(b, mk).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === m.id && Math.abs(t.percent - 0.3) < 1e-9)
    && !since(b, mk).some((t: any) => t.t === "SUBCAST"));
}

sec("[5] L5: Eye after an enemy turn while no enemy has a Sentence");
{
  const { b, find } = await match([unit(385, 60000)], [unit(220, 900000), unit(220, 900000)]);
  const m = find(385, 0), [f1, f2] = b.teams[1].members;
  let n = 0;
  for (let i = 0; i < 40; i++) {
    clear(f1, [E.EYE_ID]);
    const mk = b.trace.length;
    await dispatch(b, EV.ACTION_END, f1);
    if (since(b, mk).some((t: any) => t.t === "STATUS_APPLY" && t.status === E.EYE_ID && t.dst === f1.id)) n++;
  }
  ok("≈60% Eye after the enemy's turn", n >= 15 && n <= 34, String(n));
  await E.addEyes(b, m, f2, 3, 1, "test");
  let after = 0;
  for (let i = 0; i < 10; i++) {
    const mk = b.trace.length;
    await dispatch(b, EV.ACTION_END, f1);
    if (since(b, mk).some((t: any) => t.t === "STATUS_APPLY" && t.status === E.EYE_ID)) after++;
  }
  ok("none once an enemy carries a Sentence", after === 0, String(after));
}

sec("[6] Full battle (real dispatch)");
{
  const { b, find } = await match([unit(385, 80000, { spd: 130 }), unit(220, 60000), unit(220, 60000)],
    [unit(220, 60000, { atk: 2500, spd: 120 }), unit(220, 60000), unit(220, 60000)], 3, false);
  const res = await b.run();
  const m = find(385, 0);
  ok("battle finished", res && res.turns > 0, JSON.stringify(res));
  const ms = b.turnLog.filter((l: any) => l.actorId === m.id).map((l: any) => l.skill);
  ok("she casts 安魂鬼域 via the KB AI", ms.includes(sk(m, "385_03").name), ms.join(","));
  ok("a Sentence lands in a real battle", b.trace.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.SENTENCE_ID));
  ok("the book records in a real battle", b.trace.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "轮回之簿"));
  const costOf = (id: number, name: string) => Number(b.allEntities().find((e: any) => e.id === id)?.skills.find((s: any) => s.name === name)?.cost);
  const casts = b.trace.map((t: any, i: number) => ({ t, i })).filter(({ t }: any) => t.t === "SKILL_CAST");
  ok("trace has SKILL_CAST rows", casts.length > 0, JSON.stringify(b.trace.find((t: any) => /CAST/.test(t.t))));
  const actorOf = (t: any) => t.actor ?? t.src ?? t.id;
  // A Sentence covers the bearer's next turn only: track each one from its landing to its expiry.
  const windows: Array<{ id: number; from: number; to: number }> = [];
  b.trace.forEach((t: any, i: number) => {
    if (t.t === "STATUS_APPLY" && t.status === E.SENTENCE_ID) windows.push({ id: t.dst, from: i, to: Infinity });
    if (t.t === "STATUS_EXPIRE" && t.status === E.SENTENCE_ID) { const w = windows.find(x => x.id === t.id && x.to === Infinity); if (w) w.to = i; }
  });
  ok("Sentences expire in a real battle", windows.some(w => w.to !== Infinity), JSON.stringify(windows.slice(0, 3)));
  const inWindow = casts.filter(({ t, i }: any) => windows.some(w => w.id === actorOf(t) && i > w.from && i < w.to)
    && (t.turnType ?? t.type ?? "NORMAL") !== "PSEUDO_TURN" && costOf(actorOf(t), t.skill ?? t.name) > 0);
  ok("no skill cast while a Sentence stands", inWindow.length === 0, JSON.stringify(inWindow.slice(0, 3).map((x: any) => x.t)));
  const afterwards = casts.filter(({ t, i }: any) => windows.some(w => w.id === actorOf(t) && w.to !== Infinity && i > w.to) && costOf(actorOf(t), t.skill ?? t.name) > 0);
  ok("skills come back after it expires", afterwards.length > 0 || windows.every(w => w.to === Infinity), String(afterwards.length));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, find, installed } = await match([unit(385, 30000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no hooks / gate", E.KIT.damageHook!({ id: "385_03" }) === null && E.KIT.gate!(b, find(385, 0), sk(find(385, 0), "385_03")) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-24b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
