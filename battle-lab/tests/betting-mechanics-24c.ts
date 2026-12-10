// tests/betting-mechanics-24c.ts — pool kit 季 392 Ki (betting-ki.ts), MAX (betting) mode:
//   no crit + crit DMG conversion, 四时一隅 (24% HP, Corner 3 turns, heal block but Spring, Turning Seasons +5% ATK and a
//   lethal-hit charge, Renewal on a season change, +1 onibi on the same season), Spring heals, Seasonal Renewal (undo +
//   L2), Seasonal Spirit (attach / 40% / Autumn 120% / 3 hits / max 3 / gone with Ki), 弥天叶唳 and 四季大葬 (+ L5),
//   KB AI and target rules, L5 Upper Hand Spring, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-24c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { TurnType, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage, healTarget } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { m7DamageHook, m7RuleSkill } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-ki.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, tol = 0.01) => Math.abs(a / b - 1) < tol;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 1, crid: 180, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t24c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const find = (charId: number, team = 0) => b.teams[team].members.find((e: any) => e.skills.some((s: any) => s.ir?.charId === charId));
  return { b, find, installed };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const has = (e: any, id: string) => e.statuses.some((s: any) => s.def.id === id);
const drop = (e: any, ids: string[]) => { for (const st of e.statuses.filter((s: any) => ids.includes(s.def.id))) e.expireStatus(st); };
/** Ki as if no Corner had ever been cast (the Upper Hand Spring undone). */
const reset = (m: any) => {
  drop(m, [E.CORNER_ID, E.STACK_ID, E.GUARD_ID, E.RENEWAL_ID]);
  m.notes = (m.notes ?? []).filter((n: string) => !n.startsWith("392:"));
  m.caps.receivesHeal = true;
  m.hp = m.maxHp;
};
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const ref = async (b: any, src: any, dst: any) => {
  const r = await dealDamage(b, { source: src, target: dst, base: src.prop("atk"), rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  return r.final;
};
const hit = async (b: any, src: any, dst: any, base: number) => {
  const r = await dealDamage(b, { source: src, target: dst, base, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  return r;
};
const wail = async (b: any, m: any) => {
  const hook = E.KIT.damageHook!(sk(m, "392_03").ir)!;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:392_03", type: "SKILL" }, () => hook.run(b, m, [], undefined));
  await b.drainEvents();
  return since(b, mk);
};
const dmgRows = (tr: any[], src: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("hub damage hook: 392_03 only", !!m7DamageHook({ id: "392_03" }) && !m7DamageHook({ id: "392_02" }));
  ok("coverage declares all three skills", ["392_01", "392_02", "392_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ki.ts"));
  ok("AI rule module declared", bettingAiRuleOf(392) === "betting-ki.ts", String(bettingAiRuleOf(392)));
}

sec("[1] 华落四时生 passive: no crit, crit DMG above 150% ⇒ damage dealt and crit RES");
{
  const { b, find, installed } = await match([unit(392, 60000)], [unit(220, 900000)]);
  const m = find(392, 0), foe = b.teams[1].members[0];
  ok("installed for her", installed.some((i: any) => i.entityId === m.id));
  ok("crit rate 0 (panel 100%)", m.prop("cri") === 0, String(m.prop("cri")));
  ok("+30% damage dealt from 180% crit DMG", near(m.prop("dmgDealtB"), 0.3, 1e-6), String(m.prop("dmgDealtB")));
  ok("+15% crit RES", near(m.prop("critRes"), 0.15, 1e-6), String(m.prop("critRes")));
  E.KIT.install!(b, b.allEntities());
  ok("installing twice does not double it", near(m.prop("dmgDealtB"), 0.3, 1e-6) && m.statuses.filter((s: any) => s.def.id === E.TRAIT_ID).length === 1);
  const mk = b.trace.length;
  for (let i = 0; i < 20; i++) await ref(b, m, foe);
  ok("never crits", dmgRows(since(b, mk), m.id).every((t: any) => t.crit === false));
  const { find: f2 } = await match([unit(392, 60000, { crid: 150 })], [unit(220, 900000)]);
  ok("150% crit DMG: no bonus", f2(392, 0).prop("dmgDealtB") === 0);
}

sec("[2] Upper Hand Spring, then Autumn: HP cost, Corner, stacks, Renewal, onibi, heal block");
{
  const { b, find } = await match([unit(392, 60000), unit(220, 60000)], [unit(220, 900000)]);
  const m = find(392, 0), ally = b.teams[0].members.find((e: any) => e.id !== m.id);
  ok("Upper Hand: Spring Corner open at battle start", E.seasonOf(m) === "spring", String(E.seasonOf(m)));
  ok("Upper Hand: 1 Turning Seasons", E.turningSeasons(m) === 1);
  ok("Upper Hand: 24% cost healed back by Spring (full HP)", near(m.hp, m.maxHp, 1e-6), `${m.hp}/${m.maxHp}`);
  ok("first cast: no Renewal", !E.hasRenewal(m));
  const atk1 = m.prop("atk");
  b.teams[0].orbs.orb = 4;
  await E.openCorner(b, m, "autumn", "test");
  const corner = () => m.statuses.find((s: any) => s.def.id === E.CORNER_ID);
  ok("Autumn: −24% max HP", near(m.hp, m.maxHp * 0.76, 1e-6), `${m.hp}/${m.maxHp}`);
  ok("Autumn Corner replaces Spring, 3 turns, sustained", E.seasonOf(m) === "autumn"
    && m.statuses.filter((s: any) => s.def.id === E.CORNER_ID).length === 1
    && corner().remaining === 3 && corner().def.durationPolicy === "SOURCE_TURN");
  ok("2 Turning Seasons, +5% ATK each", E.turningSeasons(m) === 2 && near(m.prop("atk") / atk1, 1.1 / 1.05, 1e-6), `${m.prop("atk")} vs ${atk1}`);
  ok("season changed ⇒ Renewal 2 turns", E.hasRenewal(m) && m.statuses.find((s: any) => s.def.id === E.RENEWAL_ID).remaining === 2);
  ok("season changed ⇒ no onibi", b.teams[0].orbs.current === 4);
  const hp = m.hp;
  const healed = await healTarget(b, ally, m, 5000);
  ok("Corner: other heals blocked", healed === 0 && m.hp === hp);
  ally.hp = ally.maxHp * 0.5;
  ok("Corner: allies still healable", (await healTarget(b, m, ally, 1000)) > 0);
  drop(m, [E.RENEWAL_ID]);
  await E.openCorner(b, m, "autumn", "test");
  ok("same season ⇒ +1 onibi", b.teams[0].orbs.current === 5, String(b.teams[0].orbs.current));
  ok("same season ⇒ no Renewal", !E.hasRenewal(m));
  ok("second Autumn: −24% max HP again", near(m.hp, m.maxHp * 0.52, 1e-6), `${m.hp}/${m.maxHp}`);
  m.hp = 100;
  await E.openCorner(b, m, "autumn", "test");
  ok("not enough HP: keeps 1", m.hp === 1 && m.alive, String(m.hp));
  await E.openCorner(b, m, "autumn", "test");
  ok("4 stacks max", E.turningSeasons(m) === 4 && near(m.prop("atk") / atk1, 1.2 / 1.05, 1e-6));
  m.expireStatus(corner());
  await dispatch(b, EV.STATUS_EXPIRE, { entity: m, status: E.CORNER_ID, reason: "DURATION" }, m);
  ok("Corner gone: heals land again", (await healTarget(b, ally, m, 500)) > 0 && E.seasonOf(m) === null);
}

sec("[3] Spring heals (opening, allied onmyo skills)");
{
  const { b, find } = await match([unit(392, 60000), unit(220, 60000)], [unit(220, 900000)]);
  const m = find(392, 0), ally = b.teams[0].members.find((e: any) => e.id !== m.id);
  reset(m);
  ally.hp = ally.maxHp * 0.5;
  m.hp = m.maxHp * 0.5;
  await E.openCorner(b, m, "spring", "test");
  ok("opening: Ki −24% then +24%", near(m.hp, m.maxHp * 0.5, 1e-6), `${m.hp / m.maxHp}`);
  ok("opening: ally +8%", near(ally.hp, ally.maxHp * 0.58, 1e-6), `${ally.hp / ally.maxHp}`);
  const s3 = ally.skills.find((s: any) => Number(s.cost) > 0 && /^\d+_0[23]$/.test(s.ir?.id ?? ""));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: ally, skill: s3, target: null, type: TurnType.NORMAL }, ally);
  ok("allied onmyo skill: ally +8%", near(ally.hp, ally.maxHp * 0.66, 1e-6), `${ally.hp / ally.maxHp}`);
  ok("allied onmyo skill: Ki +8% (Spring passes the block)", near(m.hp, m.maxHp * 0.58, 1e-6), `${m.hp / m.maxHp}`);
  const basic = sk(ally, "220_01");
  await dispatch(b, EV.SKILL_END, { battle: b, actor: ally, skill: basic, target: null, type: TurnType.NORMAL }, ally);
  ok("normal attack: no heal", near(ally.hp, ally.maxHp * 0.66, 1e-6));
  await E.openCorner(b, m, "autumn", "test");
  const hp = ally.hp;
  await dispatch(b, EV.SKILL_END, { battle: b, actor: ally, skill: s3, target: null, type: TurnType.NORMAL }, ally);
  ok("Autumn: no heal on allied skills", ally.hp === hp);
}

sec("[4] Turning Seasons: one lethal-hit charge per gain");
{
  const { b, find } = await match([unit(392, 60000)], [unit(220, 900000)]);
  const m = find(392, 0), foe = b.teams[1].members[0];
  m.hp = 500;
  const mk = b.trace.length;
  await hit(b, foe, m, 1e7);
  ok("lethal hit ignored, HP kept", m.alive && m.hp === 500 && since(b, mk).some((t: any) => t.t === "UNDYING" && t.id === m.id), String(m.hp));
  ok("charge used up", !has(m, E.GUARD_ID));
  await E.openCorner(b, m, "autumn", "test");
  await E.openCorner(b, m, "autumn", "test");
  ok("two gains: still one charge", m.statuses.filter((s: any) => s.def.id === E.GUARD_ID).length === 1 && m.statuses.find((s: any) => s.def.id === E.GUARD_ID).stacks === 1);
  drop(m, [E.RENEWAL_ID]);
  await hit(b, foe, m, 1e7);
  ok("refreshed charge saves her once", m.alive);
  await hit(b, foe, m, 1e7);
  ok("no charge left: she dies", !m.alive);
}

sec("[5] Seasonal Renewal: non-lethal hits undone, L2 damage reduction");
{
  const { b, find } = await match([unit(392, 60000)], [unit(220, 900000)]);
  const m = find(392, 0), foe = b.teams[1].members[0];
  await E.openCorner(b, m, "autumn", "test");
  ok("Renewal on (Spring → Autumn)", E.hasRenewal(m));
  const hp = m.hp;
  const r = await hit(b, foe, m, 20000);
  ok("non-lethal hit undone", r.final > 0 && Math.abs(m.hp - hp) < 1e-6, `${hp} → ${m.hp}`);
  drop(m, [E.RENEWAL_ID]);
  m.hp = m.maxHp * 0.5;
  const plain = (await hit(b, foe, m, 1000)).final;
  m.hp = m.maxHp * 0.5;
  m.addStatus(StatusBook.get(E.RENEWAL_ID), m.id, 1, 2, [], 1);
  const reduced = (await hit(b, foe, m, 1000)).final;
  ok("L2: 50% HP lost ⇒ 50% less damage", near(reduced, plain * 0.5, 1e-6), `${reduced} vs ${plain}`);
  drop(m, [E.GUARD_ID]);
  m.hp = 10;
  await hit(b, foe, m, 1e7);
  ok("lethal hit is not undone", !m.alive);
}

sec("[6] Seasonal Spirit: attach, 40% / Autumn 120%, 3 hits, max 3, gone with Ki");
{
  const foes = [unit(220, 900000), unit(220, 900000), unit(220, 900000), unit(220, 900000)];
  const { b, find } = await match([unit(392, 60000), unit(220, 60000)], foes);
  const m = find(392, 0), ally = b.teams[0].members.find((e: any) => e.id !== m.id);
  const [f1, f2, f3, f4] = b.teams[1].members;
  f2.hp = f2.maxHp * 0.3; f3.hp = f3.maxHp * 0.5;
  const s3 = ally.skills.find((s: any) => Number(s.cost) > 0 && /^\d+_0[23]$/.test(s.ir?.id ?? ""));
  const basic = sk(ally, "220_01");
  const castAndEnd = async (actor: any, skill: any, type: string = TurnType.NORMAL) => {
    const mk = b.trace.length;
    await dispatch(b, EV.SKILL_END, { battle: b, actor, skill, target: null, type }, actor);
    await dispatch(b, EV.ACTION_END, { actor, type }, actor);
    return since(b, mk);
  };
  ok("Spring Corner open (Upper Hand)", E.cornerOpen(m));
  await castAndEnd(ally, s3);
  ok("allied onmyo skill ⇒ Spirit on the lowest-ratio enemy", E.spiritHitsLeft(f2, m) === 3, String(E.spiritHitsLeft(f2, m)));
  const r1 = await castAndEnd(ally, basic);
  const sp = dmgRows(r1, m.id).filter((t: any) => t.dst === f2.id);
  const base = await ref(b, m, f2);
  ok("Spring: Spirit hits for 40% after an action", sp.length === 1 && near(sp[0].final, base * 0.4), `${sp[0]?.final} / ${base}`);
  ok("normal attack: no new Spirit", E.spiritHitsLeft(f3, m) === 0 && E.spiritHitsLeft(f2, m) === 2);
  await castAndEnd(ally, s3);
  ok("existing Spirit hits first, then a new one on the next-lowest enemy", E.spiritHitsLeft(f2, m) === 1 && E.spiritHitsLeft(f3, m) === 3);
  await castAndEnd(ally, s3, TurnType.PSEUDO_TURN);
  ok("free cast / counter: no Spirit hit, but a Spirit is attached", E.spiritHitsLeft(f2, m) === 1 && [f1, f4].some(f => E.spiritHitsLeft(f, m) === 3));
  ok("3 on the field: no 4th Spirit", E.attachSpirit(b, m, "test") === null);
  const mk = b.trace.length;
  await castAndEnd(ally, s3);
  const total = b.teams[1].members.filter((f: any) => E.spiritHitsLeft(f, m) > 0).length;
  const gone = since(b, mk).findIndex((t: any) => t.t === "STATUS_EXPIRE" && t.status === E.SPIRIT_ID && t.id === f2.id);
  const back = since(b, mk).findIndex((t: any) => t.t === "STATUS_APPLY" && t.status === E.SPIRIT_ID && t.dst === f2.id);
  ok("third hit removes the first Spirit, the freed slot takes a new one (still 3)", gone >= 0 && back > gone && E.spiritHitsLeft(f2, m) === 3 && total === 3, `${gone} ${back} ${total}`);
  await E.openCorner(b, m, "autumn", "test");
  const r2 = await castAndEnd(ally, basic);
  const auto = dmgRows(r2, m.id)[0];
  const base2 = await ref(b, m, b.allEntities().find((e: any) => e.id === auto?.dst));
  ok("Autumn: Spirit hits for 120%", !!auto && near(auto.final, base2 * 1.2), `${auto?.final} / ${base2}`);
  drop(m, [E.CORNER_ID]);
  await dispatch(b, EV.STATUS_EXPIRE, { entity: m, status: E.CORNER_ID, reason: "DURATION" }, m);
  const r3 = await castAndEnd(ally, s3);
  ok("Corner closed: Spirits keep hitting, no new one", dmgRows(r3, m.id).length > 0 && !r3.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.SPIRIT_ID));
  m.hp = 0; m.alive = false;
  await dispatch(b, EV.DEATH, { target: m, killerId: f1.id }, m);
  ok("Ki dies: her Spirits vanish", b.teams[1].members.every((f: any) => E.spiritHitsLeft(f, m) === 0));
}

sec("[7] 弥天叶唳 / 四季大葬 (+ L5)");
{
  // 328 (no counter / no ATK-down on the attacker, unlike 220), so every hit compares to one reference.
  const { b, find } = await match([unit(392, 60000)], [unit(328, 900000), unit(328, 900000), unit(328, 900000), unit(328, 900000)]);
  const m = find(392, 0);
  const ff = b.teams[1].members;
  const shape = () => { ff[0].hp = ff[0].maxHp; ff[1].hp = ff[1].maxHp * 0.2; ff[2].hp = ff[2].maxHp * 0.4; ff[3].hp = ff[3].maxHp * 0.6; };
  shape();
  reset(m);
  const base = await ref(b, m, ff[0]);
  let tr = await wail(b, m);
  let rows = dmgRows(tr, m.id);
  ok("full HP: 3 × 30% on each of 4 enemies, no extra hit", rows.length === 12 && rows.every((t: any) => near(t.final, base * 0.3)), String(rows.length));
  m.hp = m.maxHp * 0.5;
  shape();
  tr = await wail(b, m);
  rows = dmgRows(tr, m.id);
  const extra = rows.filter((t: any) => near(t.final, base * 1.2));
  ok("50% HP lost ⇒ 2 extra 120% hits on the lowest-ratio enemy", extra.length === 2 && extra.every((t: any) => t.dst === ff[1].id), extra.map((t: any) => t.dst).join(","));
  m.hp = m.maxHp * 0.04;
  const e4 = E.extraHits(m);
  m.hp = m.maxHp * 0.77;
  ok("extraHits: one per full 24% (96% lost ⇒ 4, 23% ⇒ 0)", e4 === 4 && E.extraHits(m) === 0, `${e4} / ${E.extraHits(m)}`);
  for (let i = 0; i < 4; i++) await E.openCorner(b, m, "autumn", "test");
  m.hp = m.maxHp * 0.5;
  shape();
  const base4 = await ref(b, m, ff[0]);
  shape();
  tr = await wail(b, m);
  rows = dmgRows(tr, m.id);
  ok("4 stacks ⇒ 四季大葬", tr.some((t: any) => t.t === "SKILL_FORM" && t.skill === "四季大葬"));
  ok("四季大葬: 3 × 40% on each enemy", rows.filter((t: any) => near(t.final, base4 * 0.4)).length === 12, String(rows.length));
  const ex = rows.filter((t: any) => near(t.final, base4 * 1.2));
  const tgt = new Set(ex.map((t: any) => t.dst));
  ok("四季大葬: per 24% lost, 120% on each of the 3 lowest-ratio enemies", ex.length === 6 && tgt.size === 3 && !tgt.has(ff[0].id), ex.map((t: any) => t.dst).join(","));
  E.attachSpirit(b, m, "test");
  const bearer = ff.find((f: any) => E.spiritHitsLeft(f, m) > 0);
  tr = await wail(b, m);
  ok("L5: the Spirit hits its bearer at the cast, no hit used", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "季灵" && t.target === bearer.id && t.consume === false) && E.spiritHitsLeft(bearer, m) === 3);
}

sec("[8] KB AI rule and 四色堇 target rule");
{
  const { b, find } = await match([unit(392, 60000)], [unit(220, 900000), unit(220, 900000)]);
  const m = find(392, 0);
  const costOf = (s: any) => Number(s.cost);
  b.teams[0].orbs.orb = 8;
  ok("< 4 stacks ⇒ Corner: Autumn", m7RuleSkill(b, m, costOf)?.skill === sk(m, "392_02"));
  for (let i = 0; i < 3; i++) await E.openCorner(b, m, "autumn", "test");
  b.teams[0].orbs.orb = 8;
  ok("4 stacks + Corner ⇒ skill 3", m7RuleSkill(b, m, costOf)?.skill === sk(m, "392_03"));
  drop(m, [E.CORNER_ID]);
  ok("4 stacks, no Corner ⇒ Corner: Autumn", m7RuleSkill(b, m, costOf)?.skill === sk(m, "392_02"));
  b.teams[0].orbs.orb = 1;
  ok("onibi short ⇒ 四色堇", m7RuleSkill(b, m, costOf)?.skill === sk(m, "392_01"));
  const [f1, f2] = b.teams[1].members;
  ok("no enemy < 20%: default target", E.KIT.target!(m, sk(m, "392_01").ir, [f1, f2]) === null);
  f2.hp = f2.maxHp * 0.1;
  ok("enemy < 20% targeted first", E.KIT.target!(m, sk(m, "392_01").ir, [f1, f2])?.target === f2);
}

sec("[9] Full battle (real dispatch)");
{
  const { b, find } = await match([unit(392, 120000, { spd: 140 }), unit(220, 120000), unit(220, 120000)],
    [unit(220, 90000, { atk: 1500 }), unit(220, 90000, { atk: 1500 }), unit(220, 90000, { atk: 1500 })], 5, false);
  const res = await b.run();
  const m = find(392, 0);
  ok("battle finished", res && res.turns > 0, JSON.stringify(res));
  const ms = b.turnLog.filter((l: any) => l.actorId === m.id).map((l: any) => l.skill);
  ok("Upper Hand Spring at battle start", b.trace.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.CORNER_ID && /春/.test(t.name)));
  ok("she opens with 华落四时生 (Autumn)", ms[0] === sk(m, "392_02").name, ms.join(","));
  ok("Turning Seasons reach 4", b.trace.some((t: any) => t.t === "STACKS" && t.status === E.STACK_ID && t.stacks === 4));
  ok("四季大葬 cast in a real battle", b.trace.some((t: any) => t.t === "SKILL_FORM" && t.skill === "四季大葬"), ms.join(","));
  ok("Seasonal Spirits hit in a real battle", b.trace.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "季灵"));
  ok("Ki never crits", dmgRows(b.trace, m.id).every((t: any) => t.crit === false));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, find, installed } = await match([unit(392, 30000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no hooks / rule", E.KIT.damageHook!({ id: "392_03" }) === null && m7RuleSkill(b, find(392, 0), (s: any) => Number(s.cost)) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-24c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
