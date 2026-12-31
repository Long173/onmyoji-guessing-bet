// tests/betting-mechanics-25b.ts — pool kit 鲤鱼精 206 Koi (betting-koi.ts), MAX (betting) mode:
//   Tail Whip (115%, L3 dispel 1 buff, KB target), Bubble Shield (18% of Koi's max HP, Effect HIT +10%, shield and buff
//   end together, L5 indirect −50%), Bubble Prison (Bind on the bearer's turns, −20% crit, 180% ATK cage that frees the
//   target when broken, Bind removed ⇒ cage gone, L2/L4 63% after the bound enemy's turn, KB highest-crit target),
//   KB AI rule, patches, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-25b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const E = await import(R + "compile/betting-koi.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t25b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKoi(e));
  return { b, k, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const cast = async (b: any, self: any, id: string, target: any) => {
  b.teams[self.teamId].orbs.orb = 8;
  await b.withinResolution({ id: "SKILL:t", type: "SKILL" }, () => sk(self, id).execute(b, self, target));
  await b.drainEvents();
};
const hit = async (b: any, src: any, dst: any, base: number, type = DamageType.NORMAL) => {
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type });
  await b.drainEvents();
  return r;
};
const dmgRows = (tr: any[], src: number, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
const testBuff = () => markDef({ id: "t25b:buff", name: "测试增益", category: StatusCategory.BUFF_STATE, dispellable: true, desc: "test buff" }, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["206_01", "206_02", "206_03"].every(id => bettingKitSkillOf(id)?.module === "betting-koi.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(206) === "betting-koi.ts");
  const p: any = M7_PATCHES;
  ok("patches: 206_02 compiled shield removed, 206_03 compiled Bind + self-shield removed",
    Array.isArray(p["206_02"]?.patch?.shield) && p["206_02"].patch.shield.length === 0
    && Array.isArray(p["206_03"]?.patch?.controlRefs) && p["206_03"].patch.controlRefs.length === 0 && p["206_03"].patch.shield.length === 0);
  const { k, installed } = await match([unit(206, 20000)], [unit(328, 30000)]);
  ok("installed once for Koi", installed.length === 1 && installed[0].entityId === k.id);
  ok("IR after patches: 206_02 no shield, 206_03 no control rows", sk(k, "206_02").ir.shield.length === 0 && (sk(k, "206_03").ir.controlRefs ?? []).length === 0);
}

sec("[1] 尾鞭 Tail Whip: 115% + L3 dispel 1 buff");
{
  const { b, k, foes } = await match([unit(206, 20000)], [unit(328, 30000)]);
  const v = foes[0];
  const ref = await hit(b, k, v, k.prop("atk"));
  v.hp = v.maxHp;
  v.addStatus(testBuff(), v.id, 1, 5, [{ prop: "atk", value: 100, mode: "FIXED" }], 1);
  v.addStatus(testBuff(), 999, 1, 5, [], 1);
  const atk0 = v.prop("atk");
  const mk = b.trace.length;
  await cast(b, k, "206_01", v);
  const rows = dmgRows(since(b, mk), k.id, v.id);
  ok("one hit on the target", rows.length === 1, String(rows.length));
  ok("115% of ATK", near(v.maxHp - v.hp, 1.15 * ref.final), `${v.maxHp - v.hp} vs ${1.15 * ref.final}`);
  ok("exactly one buff dispelled (the first mounted)", v.statuses.filter((s: any) => s.def.id === "t25b:buff").length === 1 && v.statuses.find((s: any) => s.def.id === "t25b:buff")?.sourceId === 999);
  ok("its effect recycled (ATK −100)", v.prop("atk") === atk0 - 100, `${atk0} → ${v.prop("atk")}`);
  ok("STATUS_REMOVE traced", since(b, mk).some((t: any) => t.t === "STATUS_REMOVE" && t.by === "DISPEL" && t.id === v.id));
  const mk2 = b.trace.length;
  await cast(b, k, "206_01", v);
  await cast(b, k, "206_01", v);
  ok("no buff left ⇒ nothing more removed", !has(v, "t25b:buff") && since(b, mk2).filter((t: any) => t.t === "STATUS_REMOVE").length === 1);
}

sec("[2] Tail Whip KB target: below 20% HP (buffed units count 20% lower)");
{
  const { k, foes } = await match([unit(206, 20000)], [unit(328, 30000), unit(220, 30000), unit(306, 30000)]);
  const t = (cands: any[]) => E.KIT.target!(k, sk(k, "206_01").ir, cands);
  ok("nobody low ⇒ no override", t(foes) === null);
  foes[1].hp = foes[1].maxHp * 0.35;
  ok("35% HP, no buff ⇒ no override", t(foes) === null);
  foes[1].addStatus(testBuff(), foes[1].id, 1, 5, [], 1);
  ok("35% HP with a buff (counts 15%) ⇒ chosen", t(foes)?.target === foes[1]);
  foes[2].hp = foes[2].maxHp * 0.1;
  ok("10% HP beats buffed 35% (15%)", t(foes)?.target === foes[2]);
}

sec("[3] 泡泡之盾 Bubble Shield: 18% of Koi's max HP, Effect HIT +10%, 2 bearer turns");
{
  const { b, k, allies, foes } = await match([unit(206, 20000), unit(220, 40000), unit(328, 30000)], [unit(328, 30000)]);
  const efh0 = allies[1].prop("efh");
  const mk = b.trace.length;
  await cast(b, k, "206_02", k);
  const tr = since(b, mk);
  const nonSummon = allies.filter((a: any) => a.alive);
  ok("every non-summon ally has the bubble", nonSummon.every((a: any) => E.hasBubble(a) && has(a, E.BUBBLE_ID)));
  ok("shield = 18% of Koi's max HP on everyone (not their own)", nonSummon.every((a: any) => near(E.liveShield(a, E.BUBBLE_TAG).value, 0.18 * k.maxHp)),
    nonSummon.map((a: any) => Math.round(E.liveShield(a, E.BUBBLE_TAG).value)).join(","));
  ok("only one shield per ally (compiled one removed)", nonSummon.every((a: any) => a.shields.filter((s: any) => !s.broken).length === 1));
  ok("Effect HIT +10%", near(allies[1].prop("efh") - efh0, 0.1), String(allies[1].prop("efh") - efh0));
  const st = allies[1].statuses.find((s: any) => s.def.id === E.BUBBLE_ID);
  ok("2 turns on the bearer's turns", st?.remaining === 2 && st?.def.durationPolicy === "TARGET_TURN");
  ok("SHIELD_APPLY traced ×3", tr.filter((t: any) => t.t === "SHIELD_APPLY" && t.src === k.id).length === 3);
  // recast replaces
  await cast(b, k, "206_02", k);
  ok("recast replaces (still one live bubble, one status)", nonSummon.every((a: any) => a.shields.filter((s: any) => !s.broken).length === 1 && a.statuses.filter((s: any) => s.def.id === E.BUBBLE_ID).length === 1));
  ok("Effect HIT not stacked", near(allies[1].prop("efh") - efh0, 0.1));
  // break the shield ⇒ buff gone
  const a = allies[1];
  await hit(b, foes[0], a, 0.18 * k.maxHp * 3);
  ok("shield broken by damage", !E.hasBubble(a));
  ok("⇒ bubble buff removed, Effect HIT back", !has(a, E.BUBBLE_ID) && near(a.prop("efh") + 1, efh0 + 1));
  // dispel the buff ⇒ shield gone
  const c = allies[2];
  c.dispel(E.BUBBLE_ID);
  b.queueEvent(EV.STATUS_REMOVE, { battle: b, entity: c, status: E.BUBBLE_ID, by: "DISPEL" }, c.id, c.teamId);
  await b.drainEvents();
  ok("buff dispelled ⇒ shield broken", !E.hasBubble(c));
  // duration expiry ⇒ shield gone
  const st2 = k.statuses.find((s: any) => s.def.id === E.BUBBLE_ID);
  k.expireStatus(st2);
  b.queueEvent(EV.STATUS_EXPIRE, { battle: b, entity: k, status: E.BUBBLE_ID, reason: "DURATION" }, k.id, k.teamId);
  await b.drainEvents();
  ok("buff expired ⇒ shield broken", !E.hasBubble(k));
}

sec("[4] Bubble Shield L5: indirect damage −50% while the bubble lasts");
{
  const { b, k, allies, foes } = await match([unit(206, 20000), unit(220, 40000)], [unit(328, 30000)]);
  const a = allies[1];
  const base = await hit(b, foes[0], a, 2000, DamageType.INDIRECT);
  a.hp = a.maxHp;
  await cast(b, k, "206_02", k);
  const cut = await hit(b, foes[0], a, 2000, DamageType.INDIRECT);
  ok("indirect −50%", near(cut.final, base.final * 0.5), `${cut.final} vs ${base.final}`);
  const n0 = await hit(b, foes[0], a, 100, DamageType.NORMAL);
  a.hp = a.maxHp;
  for (const s of a.shields) s.broken = true;
  await dispatch(b, EV.ACTION_END, { actor: foes[0], type: "NORMAL" }, foes[0]);
  const n1 = await hit(b, foes[0], a, 100, DamageType.NORMAL);
  ok("direct damage not cut", near(n0.final, n1.final), `${n0.final} vs ${n1.final}`);
  const after = await hit(b, foes[0], a, 2000, DamageType.INDIRECT);
  ok("bubble gone ⇒ full indirect damage", near(after.final, base.final), `${after.final} vs ${base.final}`);
}

sec("[5] 泡泡之牢 Bubble Prison: Bind 2 bearer turns, −20% crit, cage 180% ATK");
{
  const { b, k, foes } = await match([unit(206, 20000)], [unit(328, 30000, { cri: 50 }), unit(220, 30000)]);
  const v = foes[0];
  const cri0 = v.prop("cri");
  const mk = b.trace.length;
  await cast(b, k, "206_03", v);
  const tr = since(b, mk);
  const bind = E.prisonBind(v, k);
  ok("Bind on the target", !!bind);
  ok("Bind counted on the bearer's turns, 2 turns", bind?.def.durationPolicy === "TARGET_TURN" && bind?.remaining === 2);
  ok("Bind prevents skills (normal attacks only)", bind?.def.preventsSkill === true);
  ok("crit −20%", near(cri0 - v.prop("cri"), 0.2), `${cri0} → ${v.prop("cri")}`);
  const cage = E.liveShield(v, E.CAGE_TAG, k.id);
  ok("cage = 180% of Koi's ATK", !!cage && near(cage.value, 1.8 * k.prop("atk")), String(cage?.value));
  ok("cage cannot be dispelled", cage?.dispellable === false);
  ok("no self-shield on Koi (generated patch kept)", !k.shields.some((s: any) => !s.broken));
  ok("no compiled Koi-turn Bind", !v.statuses.some((s: any) => s.def.id === "bind" && s.def.durationPolicy === "SOURCE_TURN"));
  ok("cage SHIELD_APPLY traced", tr.some((t: any) => t.t === "SHIELD_APPLY" && t.dst === v.id && t.base === "atk"));
  // damage the target: absorbed by the cage
  const hp0 = v.hp;
  await hit(b, k, v, 1000);
  ok("damage on the target is absorbed by the cage", v.hp === hp0 && !!E.prisonBind(v, k));
  // break it
  const mk2 = b.trace.length;
  await hit(b, k, v, 20000);
  ok("cage broken ⇒ Bind removed", !E.prisonBind(v, k) && !E.liveShield(v, E.CAGE_TAG));
  ok("⇒ crit restored", near(v.prop("cri") + 1, cri0 + 1));
  ok("STATUS_REMOVE by CAGE_BROKEN traced", since(b, mk2).some((t: any) => t.t === "STATUS_REMOVE" && t.by === "CAGE_BROKEN"));
  // Bind removed some other way ⇒ cage goes
  await cast(b, k, "206_03", v);
  ok("re-cast: Bind + cage back", !!E.prisonBind(v, k) && !!E.liveShield(v, E.CAGE_TAG, k.id));
  v.dispel("bind");
  b.queueEvent(EV.STATUS_REMOVE, { battle: b, entity: v, status: "bind", by: "DISPEL" }, v.id, v.teamId);
  await b.drainEvents();
  ok("Bind dispelled ⇒ cage broken", !E.liveShield(v, E.CAGE_TAG));
  // recast on a bound target does not stack the crit cut
  await cast(b, k, "206_03", v);
  await cast(b, k, "206_03", v);
  ok("recast: one Bind, one cage, crit cut not stacked",
    v.statuses.filter((s: any) => s.def.id === "bind").length === 1 && v.shields.filter((s: any) => !s.broken).length === 1 && near(cri0 - v.prop("cri"), 0.2));
}

sec("[6] Bubble Prison L2/L4: 63% after each bound enemy turn");
{
  const { b, k, foes } = await match([unit(206, 20000)], [unit(328, 30000), unit(220, 30000)]);
  const v = foes[0];
  const ref = await hit(b, k, v, k.prop("atk") * 0.63);
  v.hp = v.maxHp;
  await cast(b, k, "206_03", v);
  const cage = E.liveShield(v, E.CAGE_TAG, k.id);
  const before = cage.value;
  const mk = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: v, type: "NORMAL" }, v);
  const rows = dmgRows(since(b, mk), k.id, v.id);
  ok("one 63% hit at the bound enemy's turn end", rows.length === 1 && near(before - cage.value, ref.final), `${before - cage.value} vs ${ref.final}`);
  const mk2 = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: foes[1], type: "NORMAL" }, foes[1]);
  ok("an unbound enemy's turn end: nothing", dmgRows(since(b, mk2), k.id).length === 0);
  const mk3 = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: k, type: "NORMAL" }, k);
  ok("Koi's own turn end: nothing", dmgRows(since(b, mk3), k.id).length === 0);
  k.hp = 0; k.hpZero = true; k.alive = false;
  const mk4 = b.trace.length;
  await dispatch(b, EV.TURN_END, { actor: v, type: "NORMAL" }, v);
  ok("Koi dead ⇒ no turn-end hit", dmgRows(since(b, mk4), k.id).length === 0);
}

sec("[7] Bubble Prison target: highest crit (KB); resisted ⇒ no cage");
{
  const { b, k, foes } = await match([unit(206, 20000)], [unit(328, 30000, { cri: 10 }), unit(220, 30000, { cri: 60 }), unit(306, 30000, { cri: 30 })]);
  ok("highest crit chosen", E.KIT.target!(k, sk(k, "206_03").ir, foes)?.target === foes[1]);
  ok("no rule for Bubble Shield", E.KIT.target!(k, sk(k, "206_02").ir, foes) === null);
  let landed = 0, cagedWithoutBind = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const m = await match([unit(206, 20000)], [unit(328, 30000, { efr: 100 })], seed);
    const v = m.foes[0];
    await cast(m.b, m.k, "206_03", v);
    if (E.prisonBind(v, m.k)) landed++;
    else if (E.liveShield(v, E.CAGE_TAG)) cagedWithoutBind++;
  }
  ok("100% RES target resists sometimes", landed < 10, String(landed));
  ok("no cage without the Bind", cagedWithoutBind === 0);
}

sec("[8] KB AI: shield missing ⇒ Bubble Shield; all shielded ⇒ Bubble Prison; short ⇒ Tail Whip");
{
  const { b, k } = await match([unit(206, 20000), unit(220, 30000)], [unit(328, 30000)]);
  const costOf = (s: any) => s.cost;
  b.teams[0].orbs.orb = 8;
  ok("nobody shielded ⇒ 泡泡之盾", E.KIT.ruleSkill!(b, k, costOf)?.skill?.ir?.id === "206_02");
  await cast(b, k, "206_02", k);
  b.teams[0].orbs.orb = 8;
  ok("all shielded ⇒ 泡泡之牢", E.KIT.ruleSkill!(b, k, costOf)?.skill?.ir?.id === "206_03");
  for (const s of b.teams[0].members[1].shields) s.broken = true;
  ok("one ally lost it ⇒ 泡泡之盾", E.KIT.ruleSkill!(b, k, costOf)?.skill?.ir?.id === "206_02");
  b.teams[0].orbs.orb = 2;
  ok("onibi short ⇒ 尾鞭", E.KIT.ruleSkill!(b, k, costOf)?.skill?.ir?.id === "206_01");
}

sec("[9] Full battle");
{
  // The KB rule casts the prison only when every ally is shielded and 3+ onibi are left: rare and seed-dependent.
  // Use the first seed (1..12) whose prison lasts until the turn end (an ally's counterattack can break the cage first).
  const prisonHit = (bb: any, kk: any) => (bb.trace as any[]).some((t: any) => t.t === "PASSIVE_PROC" && t.actor === kk.id && t.skill === "泡泡之牢·L2");
  let found: any = null;
  for (let seed = 1; seed <= 12 && !found; seed++) {
    const m = await match([unit(206, 30000, { spd: 130 }), unit(220, 30000)], [unit(220, 30000, { atk: 600 }), unit(306, 30000, { atk: 600 }), unit(205, 30000, { atk: 600 })], seed, false);
    await m.b.run();
    if (prisonHit(m.b, m.k) || seed === 12) found = { ...m, seed };
  }
  const { b, k } = found;
  const tr = b.trace as any[];
  console.log("  (seed " + found.seed + ")");
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Koi casts 泡泡之盾", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "泡泡之盾"));
  ok("Koi casts 泡泡之牢", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "泡泡之牢"));
  ok("cage placed", tr.some((t: any) => t.t === "SHIELD_APPLY" && t.src === k.id && t.base === "atk"));
  ok("turn-end prison hit happens", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === k.id && t.skill === "泡泡之牢·L2"));
  ok("no SOURCE_TURN Bind from Koi", !tr.some((t: any) => t.t === "STATUS_APPLY" && t.src === k.id && t.status === "bind" && String(t.ref ?? "").startsWith("CONTROL:")));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match([unit(206, 20000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, k, { id: "206_02" })) === false);
  ok("BASE: no damage hook", E.KIT.damageHook!({ id: "206_01", damage: [{ ratio: 100 }] }) === null);
  ok("BASE: no AI rule", E.KIT.ruleSkill!(b, k, (s: any) => s.cost) === null);
  ok("BASE: compiled shield kept", sk(k, "206_02").ir.shield.length === 1);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
