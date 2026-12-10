// tests/betting-mechanics-22b.ts — 思金神 Omoikane 601 kit (betting-omoikane.ts), MAX (betting) mode:
//   · 智火长明: −24% current HP (失去), equal undispellable shield (replaces the previous one), +3 onibi, persistent
//     智识之火 (+60% crit damage, additive) on the target; L5 先机 at battle start on the top-ATK ally;
//   · 警醒: +1 Faith per turn passing (any unit) in which no ally cast a 妖术, 焰途 L5 +1; cap 12 ⇒ removed, 16% max-HP shields (2 bearer turns,
//     undispellable) for every ally, L4 extra turn for the top-ATK 智识之火 carrier; 唯一效果 (one per side);
//   · 『启蒙』: 20% fixed assist on 妖术 hits of 智识之火 carriers / Fire-type allies, cap 2400% start ATK per target per action;
//   · KB AI kept: always 3技能, target "no 智识之火 first, highest ATK";
//   · a real battle with the kit installed; BASE mode: nothing installed.
// The kit runs through the hub (betting-m16.ts M16_KITS → betting-m7.ts): patches, afterCast and install are not
// called by hand; [6] checks that a real battle counts HP loss / onibi / Faith exactly once.
// Run: node battle-lab/tests/betting-mechanics-22b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, TurnType, DamageType } = await import(R + "kernel/types.ts");
const { pendingExtraTurns, clearExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { KIT, OMOIKANE, FLAME_ID, FAITH_ID, FIRE_TYPE, faithOn, hasFlame, isOmoikane } = await import(R + "compile/betting-omoikane.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, install = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t22b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  // The hub (betting-m16.ts → betting-m7.ts) installs the kit at assembly; this call is idempotent and only
  // returns the install list (handler ids are registered once).
  const installed = install ? KIT.install!(b, b.allEntities()) : [];
  await b.runStartup();
  const find = (charId: number, team = 0) => b.teams[team].members.find((e: any) => e.skills.some((s: any) => s.ir?.charId === charId));
  return { b, find, installed };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = (b: any, e: any, id: string, target: any) => { const s = sk(e, id); return b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, e, target)); };
const disp = (b: any, code: string, e: any, type = TurnType.NORMAL) => b.bus.dispatch(code, { actor: e, type }, e.id, e.teamId, (id: number) => b.teamOf(id));
const selfShield = (o: any) => (o.shields as any[]).filter((s: any) => !s.broken && String(s.id).startsWith("sh_601_03_"));
const faithShield = (a: any) => (a.shields as any[]).filter((s: any) => !s.broken && String(s.id).startsWith("sh_601_faith_"));

sec("[0] Kit shape");
{
  ok("patch removes the compiled 1-turn 智识之火", (KIT.patches?.["601_03"]?.patch as any)?.statusRefConditionOnly?.[0] === 0);
  ok("hub carries the patch", (M7_PATCHES["601_03"]?.patch as any)?.statusRefConditionOnly?.[0] === 0);
  ok("no hand-written skill rule (KB AI kept)", KIT.ruleSkill === undefined);
}

sec("[1] 先机 (L5) at battle start: 智火长明 on the top-ATK ally");
{
  const { b, find, installed } = await match([unit(601, 30000), unit(220, 30000, { atk: 6000 }), unit(220, 30000)], [unit(220, 90000)]);
  const o = find(601, 0), [, top, other] = b.teams[0].members;
  ok("installed once", installed.length === 1 && installed[0].entityId === o.id);
  ok("先机 SUBCAST on the top-ATK ally", b.trace.some((t: any) => t.t === "SUBCAST" && t.ref === "601_03" && t.target === top.id));
  ok("智识之火 on the top-ATK ally only", hasFlame(top) && !hasFlame(other) && !hasFlame(o));
  ok("Omoikane lost 24% HP", Math.abs(o.hp - o.maxHp * 0.76) < 1, `${o.hp} / ${o.maxHp}`);
  ok("self shield = HP lost, undispellable", selfShield(o).length === 1 && Math.abs(selfShield(o)[0].value - o.maxHp * 0.24) < 1 && selfShield(o)[0].dispellable === false);
  ok("+3 onibi traced", b.trace.some((t: any) => t.t === "ORB_GAIN" && t.src === o.id && t.requested === 3));
}

sec("[2] 智火长明 cast: HP loss, replaced shield, onibi, persistent +60% crit damage (additive)");
{
  const { b, find } = await match([unit(601, 30000), unit(220, 30000)], [unit(220, 90000)]);
  const o = find(601, 0), ally = b.teams[0].members.find((e: any) => e.id !== o.id);
  for (const m of [o, ally]) for (const st of [...m.statuses]) if (st.def.id === FLAME_ID) m.expireStatus(st);
  const crid0 = ally.prop("crid");
  b.teams[0].orbs.orb = 0;
  const hp0 = o.hp;
  const mark = b.trace.length;
  await cast(b, o, "601_03", ally);
  ok("loses 24% of current HP", Math.abs(o.hp - hp0 * 0.76) < 1, `${hp0} → ${o.hp}`);
  ok("HP_LOSS (not DAMAGE)", since(b, mark).some((t: any) => t.t === "HP_LOSS" && t.dst === o.id) && !since(b, mark).some((t: any) => t.t === "DAMAGE"));
  ok("one live self shield (previous replaced), value = loss", selfShield(o).length === 1 && Math.abs(selfShield(o)[0].value - hp0 * 0.24) < 1);
  ok("+3 onibi", b.teams[0].orbs.current === 3, String(b.teams[0].orbs.current));
  ok("智识之火: crit damage +0.60 (additive)", Math.abs(ally.prop("crid") - (crid0 + OMOIKANE.flameCrid)) < 1e-9, `${crid0} → ${ally.prop("crid")}`);
  ok("one 智识之火 on the ally (compiled copy replaced)", ally.statuses.filter((s: any) => s.def.id === FLAME_ID).length === 1);
  for (let k = 0; k < 4; k++) { await disp(b, EV.TURN_END, o); await disp(b, EV.TURN_END, ally); }
  ok("智识之火 persists across turns", hasFlame(ally));
}

sec("[3] KB AI: always 智火长明; target = no 智识之火 first, then highest ATK");
{
  const { b, find } = await match([unit(601, 30000, { spd: 300 }), unit(220, 30000, { atk: 6000 }), unit(220, 30000, { atk: 4000 })], [unit(220, 900000)]);
  const o = find(601, 0), [, top, second] = b.teams[0].members;
  ok("top-ATK ally already has 智识之火 (先机)", hasFlame(top) && !hasFlame(second));
  b.teams[0].orbs.orb = 0;
  const mark = b.trace.length;
  await b.runPartial?.(1) ?? null;
  const dec = since(b, mark).find((t: any) => t.t === "AI_DECISION" && t.actor === o.id);
  const tgt = since(b, mark).find((t: any) => t.t === "AI_TARGET" && t.actor === o.id);
  ok("AI chose 智火长明 with 0 onibi", dec?.chosen === "智火长明", JSON.stringify(dec?.chosen));
  ok("target = the ally without 智识之火", tgt?.chosen === second.id, JSON.stringify(tgt?.chosen));
  ok("…which now carries it", hasFlame(second));
}

sec("[4] 警醒: +1 Faith per turn (any unit); cap 12 ⇒ shields 16% max HP (2 bearer turns) + extra turn for the top-ATK carrier");
{
  const { b, find } = await match([unit(601, 30000), unit(220, 30000, { atk: 6000 }), unit(220, 30000, { atk: 4000 })], [unit(220, 90000)]);
  const o = find(601, 0), [, top, second] = b.teams[0].members, foe = b.teams[1].members[0];
  ok("starts at 0 Faith", faithOn(o) === 0);
  await disp(b, EV.TURN_END, foe);
  ok("enemy turn end ⇒ +1", faithOn(o) === 1);
  await disp(b, EV.TURN_END, second);
  ok("ally turn end ⇒ +1", faithOn(o) === 2);
  await disp(b, EV.TURN_END, foe, TurnType.PSEUDO_TURN);
  ok("pseudo turn does not count", faithOn(o) === 2);
  await cast(b, o, "601_01", foe);
  ok("焰途 L5 ⇒ +1", faithOn(o) === 3);
  // the second ally gets 智识之火 too: the extra turn must still go to the top-ATK carrier.
  await cast(b, o, "601_03", second);
  for (let k = 0; k < 8; k++) await disp(b, EV.TURN_END, foe);
  ok("11 stacks", faithOn(o) === 11);
  clearExtraTurns(b);
  const mark = b.trace.length;
  await disp(b, EV.TURN_END, second);
  ok("cap reached ⇒ Faith removed", faithOn(o) === 0 && !o.statuses.some((s: any) => s.def.id === FAITH_ID));
  const team = [o, top, second];
  ok("every ally: one 16% max-HP shield", team.every((a: any) => faithShield(a).length === 1 && Math.abs(faithShield(a)[0].value - o.maxHp * OMOIKANE.faithShield) < 1));
  ok("shields undispellable", team.every((a: any) => faithShield(a)[0]?.dispellable === false));
  ok("shield made at the second ally's turn end keeps 2 turns", faithShield(second)[0]?.ttl === 2, String(faithShield(second)[0]?.ttl));
  const g = since(b, mark).find((t: any) => t.t === "EXTRA_TURN_GRANTED");
  ok("L4: extra turn queued for the top-ATK carrier", pendingExtraTurns(b) === 1 && g?.actor === top.id, JSON.stringify(g));
  clearExtraTurns(b);
  await disp(b, EV.TURN_END, top);
  ok("top's shield after 1 of its turns: still there", faithShield(top).length === 1);
  await disp(b, EV.TURN_END, top);
  ok("…gone after 2", faithShield(top).length === 0);
  ok("Faith counting resumed (the turn ends above)", faithOn(o) === 2);
  // 妖术 rule: a turn in which an ally cast a 妖术 gives nothing; a normal-attack turn counts.
  const skEnd = (a: any, id: string) => b.bus.dispatch(EV.SKILL_END, { battle: b, actor: a, skill: sk(a, id), target: foe, type: TurnType.NORMAL }, a.id, a.teamId, (x: number) => b.teamOf(x));
  b.turn++;
  await skEnd(second, "220_03");
  await disp(b, EV.TURN_END, second);
  ok("ally cast a 妖术 this turn ⇒ no Faith", faithOn(o) === 2);
  b.turn++;
  await skEnd(o, "601_03");
  await disp(b, EV.TURN_END, o);
  ok("Omoikane's own 智火长明 turn ⇒ no Faith", faithOn(o) === 2);
  b.turn++;
  await skEnd(second, "220_01");
  await disp(b, EV.TURN_END, second);
  ok("ally normal-attack turn ⇒ +1", faithOn(o) === 3);
  b.turn++;
  await skEnd(foe, "220_03");
  await disp(b, EV.TURN_END, foe);
  ok("enemy 妖术 turn ⇒ +1", faithOn(o) === 4);
}

sec("[5] 唯一效果: one Faith per side; dead Omoikane stops counting");
{
  const { b, installed } = await match([unit(601, 30000), unit(601, 30000)], [unit(601, 30000)]);
  const [o1, o2] = b.teams[0].members, e1 = b.teams[1].members[0];
  ok("3 installs, one marked inactive", installed.length === 3 && installed.filter((x: any) => /inactive/.test(x.mechanic)).length === 1);
  await disp(b, EV.TURN_END, e1);
  ok("first Omoikane per side counts, the second does not", faithOn(o1) === 1 && faithOn(o2) === 0 && faithOn(e1) === 1);
  await b.withinResolution({ id: "SKILL:t22b", type: "SKILL" }, () => dealDamage(b, { source: e1, target: o1, base: 1e9, rate: 1, type: DamageType.TRUE, skillTag: "t22b" }));
  await b.drainEvents?.();
  ok("o1 dead", !o1.alive);
  await disp(b, EV.TURN_END, e1);
  ok("dead Omoikane no longer gains Faith", faithOn(o1) <= 1 && faithOn(e1) === 2);
}

sec("[6] Real battle with the kit: onibi battery, Faith cap shields, extra turns");
{
  const { b, find } = await match(
    [unit(601, 40000, { spd: 120 }), unit(220, 40000, { atk: 6000, cri: 50 }), unit(220, 40000, { atk: 4000 }), unit(220, 40000), unit(220, 40000)],
    [unit(220, 60000), unit(220, 60000), unit(220, 60000), unit(220, 60000), unit(220, 60000)], 7);
  const o = find(601, 0);
  const r = await b.run();
  const casts = b.trace.filter((t: any) => t.t === "SKILL_CAST" && t.actor === o.id);
  ok("battle finished", r.winner === 0 || r.winner === 1, JSON.stringify(r));
  ok("Omoikane cast only 智火长明 (KB AI)", casts.length > 0 && casts.every((t: any) => t.skill === "智火长明"), String(casts.length));
  const gains = b.trace.filter((t: any) => t.t === "ORB_GAIN" && t.src === o.id && t.requested === 3).length;
  const losses = b.trace.filter((t: any) => t.t === "HP_LOSS" && t.dst === o.id).length;
  ok("exactly one +3 onibi per cast (+1 for 先机)", gains === casts.length + 1, `${gains} vs ${casts.length}+1`);
  ok("exactly one HP loss per cast (+1 for 先机)", losses === casts.length + 1, `${losses} vs ${casts.length}+1`);
  const st = b.trace.filter((t: any) => t.t === "STACKS" && t.id === o.id && t.status === FAITH_ID).map((t: any) => t.stacks);
  ok("Faith rises by exactly 1 per step (no double counting)", st.length > 12 && st.every((v: number, i: number) => i === 0 ? v === 1 : v === (st[i - 1] === OMOIKANE.faithCap ? 1 : st[i - 1] + 1)), st.slice(0, 15).join(","));
  ok("one Faith step per battle turn (normal + extra; S1 never cast)", st.length <= r.turns, `${st.length} steps / ${r.turns} turns`);
  ok("no Faith from Omoikane's own (智火长明) turns", !b.trace.some((t: any) => t.t === "STACKS" && t.id === o.id && String(t.reason).endsWith("(actor " + o.id + ")")));
  const assists = b.trace.filter((t: any) => t.t === "DAMAGE" && t.src === o.id && t.type === "FIXED").length;
  ok("『启蒙』 assisted in the battle", assists > 0, String(assists));
  ok("Faith reached the cap at least once", b.trace.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === o.id && /信念达到12层/.test(t.effect)));
  ok("Faith shields applied", b.trace.some((t: any) => t.t === "SHIELD_APPLY" && t.skill === "警醒"));
  ok("extra turn played for a 智识之火 carrier", b.trace.some((t: any) => t.t === "EXTRA_TURN" && t.reason === "警醒·信念移除"));
  ok("several allies carried 智识之火", b.trace.filter((t: any) => t.t === "STATUS_APPLY" && t.status === FLAME_ID && t.src === o.id).map((t: any) => t.dst).filter((v: any, i: number, a: any[]) => a.indexOf(v) === i).length >= 2);
}

sec("[8] 『启蒙』: 20% fixed assist on 妖术 hits of a 智识之火 carrier; not on normal attacks / non-carriers; cap 2400% start ATK");
{
  const { b, find } = await match([unit(601, 40000), unit(220, 40000, { atk: 6000 }), unit(220, 40000, { atk: 4000 })], [unit(220, 1e8)]);
  const o = find(601, 0), [, carrier, plain] = b.teams[0].members, foe = b.teams[1].members[0];
  const atk0 = o.prop("atk");
  ok("carrier has 智识之火, the other ally not", hasFlame(carrier) && !hasFlame(plain));
  ok("Fire-type list", [601, 592, 255, 205, 602].every((id: number) => FIRE_TYPE.has(id)) && !FIRE_TYPE.has(220));
  const act = async (a: any, id: string) => {
    const mark = b.trace.length;
    await b.runPseudoTurn(a, TurnType.PSEUDO_TURN, { skill: sk(a, id), target: foe, free: true });
    const tr = since(b, mark);
    return { hits: tr.filter((t: any) => t.t === "DAMAGE" && t.src === a.id && t.dst === foe.id), fixed: tr.filter((t: any) => t.t === "DAMAGE" && t.src === o.id && t.type === "FIXED") };
  };
  const s3 = await act(carrier, "220_03");
  ok("one assist per 妖术 hit", s3.hits.length > 0 && s3.fixed.length === s3.hits.length, `${s3.hits.length} hits / ${s3.fixed.length} assists`);
  ok("assist = 20% of each hit", s3.fixed.every((f: any, i: number) => Math.abs(f.final - s3.hits[i].final * OMOIKANE.assistRatio) <= 1), s3.fixed.map((f: any) => f.final).join(","));
  ok("assist is FIXED (no crit)", s3.fixed.every((f: any) => !f.crit));
  const s1 = await act(carrier, "220_01");
  ok("normal attack ⇒ no assist", s1.hits.length > 0 && s1.fixed.length === 0);
  const p3 = await act(plain, "220_03");
  ok("non-carrier, non-Fire ally ⇒ no assist", p3.hits.length > 0 && p3.fixed.length === 0);
  carrier.base.atk = 5e6;
  const big = await act(carrier, "220_03");
  const sum = big.fixed.reduce((s: number, f: any) => s + f.final, 0);
  ok("per target per action ≤ 2400% of his battle-start ATK", Math.abs(sum - atk0 * OMOIKANE.assistCapAtk) <= 2, `${sum} vs ${atk0 * 24}`);
  const again = await act(carrier, "220_03");
  ok("cap resets with the next action", again.fixed.length > 0);
  for (const m of b.teams[0].members) for (const st of [...m.statuses]) if (st.def.id === FLAME_ID) m.expireStatus(st);
  carrier.base.atk = 6000;
  const none = await act(carrier, "220_03");
  ok("no 智识之火 on his side ⇒ no 『启蒙』", none.fixed.length === 0);
}

sec("[7] BASE mode: nothing installed / handled");
{
  setSkillLevelMode("BASE");
  const { b, find, installed } = await match([unit(601, 30000), unit(220, 30000, { atk: 6000 })], [unit(220, 30000)]);
  const o = find(601, 0);
  ok("BASE: no install", installed.length === 0);
  ok("BASE: no 先机", !b.trace.some((t: any) => t.t === "SUBCAST" && t.ref === "601_03"));
  ok("BASE: afterCast declines", (await KIT.afterCast!(b, o, sk(o, "601_03").ir)) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-22b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
