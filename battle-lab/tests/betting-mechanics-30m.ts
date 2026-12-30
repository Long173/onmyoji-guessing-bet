// tests/betting-mechanics-30m.ts — pool kit 铃鹿御前 351 Suzuka Gozen (betting-suzuka-gozen351.ts), MAX (betting) mode:
//   wiring, 麓魂·极 (211%, Heart of Duty shield / RES / target lock / forced new turn, awakened ward, ally bar), onibi stacks of
//   万羽浪行, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30m.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType } = await import(R + "kernel/types.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { pendingExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs, kbBaseAtk } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const S = await import(R + "compile/betting-suzuka-gozen351.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(351, 60000, extra), unit(202, 60000), unit(203, 60000)];
const FOES = (extra: any = {}) => [203, 205, 202].map(id => unit(id, 900000, { spd: 50, ...extra }));
async function match(red = RED(), blue = FOES(), seed = 1) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30m" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = S.KIT.install!(b, b.allEntities());
  await b.runStartup();
  const allies = b.teams[0].members as any[];
  return { b, installed, allies, o: allies.find((e: any) => S.isSuzuka351(e)), foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const sumOn = (tr: any[], src: number, dst: number) => dmgOn(tr, src, dst).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const ward = (e: any) => e.statuses.find((s: any) => s.def.id === S.WARD_ID);
const dropWard = (e: any) => { const w = ward(e); if (w) e.expireStatus(w); };
const hit = (b: any, src: any, dst: any, base: number, type: any = DamageType.NORMAL) => b.damage(src, dst, base, type, 1, null);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(S.KIT));
  ok("coverage declares all three skills", ["351_01", "351_02", "351_03"].every(id => bettingKitSkillOf(id)?.module === "betting-suzuka-gozen351.ts"));
  const { b, o, installed } = await match();
  ok("installed for Suzuka only", installed.length === 1 && installed[0].entityId === o.id);
  const n = (b.bus as any).handlers.length;
  S.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  const d3 = sk(o, "351_03").ir;
  ok("IR kept: 125%, 211% / 2 onibi, 5 x 53% / 4 onibi / 10% lifesteal", sk(o, "351_01").ir.damage[0].ratioMax === 125 && sk(o, "351_02").ir.damage[0].ratio === 211
    && sk(o, "351_02").cost === 2 && d3.damage[0].ratioMax === 53 && d3.hits === 5 && d3.cost === 4 && d3.lifesteal.ratio === 0.1);
}

sec("[1] 麓魂·极 cast");
{
  const { b, o, allies, foes } = await match();
  setOrbs(b, o, 0);
  let mk = b.trace.length;
  await cast(b, o, "351_01", foes[0]);
  const basic = sumOn(b.trace.slice(mk), o.id, foes[0].id);
  setOrbs(b, o, 2);
  for (const m of allies) b.timeline.get(m.id).pos = GOAL * 0.3;
  const efr = o.prop("efr"), atk = o.prop("atk");
  mk = b.trace.length;
  await cast(b, o, "351_02", foes[0]);
  ok("damage ratio 211 / 125", near(sumOn(b.trace.slice(mk), o.id, foes[0].id) / basic, 211 / 125, 1e-3));
  ok("Heart of Duty up, shield = 115% ATK", !!S.heartOf(o) && near(S.heartShieldOf(o)?.value, atk * 1.15, 1e-3), String(S.heartShieldOf(o)?.value));
  ok("+50% effect RES, +100% crit RES", near(o.prop("efr") - efr, 0.5) && near(o.prop("critRes"), 1));
  ok("ward on every ally, 1 turn", allies.every((m: any) => ward(m)?.remaining === 1 && ward(m).def.durationPolicy === "TARGET_TURN"));
  ok("every ally +10% bar", allies.every((m: any) => near(pos(b, m), GOAL * 0.4, 1e-6)));
  ok("one new turn queued for the target", pendingExtraTurns(b) === 1);
  ok("2 onibi spent => 2 stacks", S.onibiStacksOf(o) === 2);

  const r = await match();
  setOrbs(r.b, r.o, 1);
  await cast(r.b, r.o, "351_02", r.foes[0]);
  ok("onibi-short: fallback basic, no Heart, ward or new turn", !S.heartOf(r.o) && !ward(r.o) && pendingExtraTurns(r.b) === 0);
}

sec("[2] Heart of Duty: end conditions");
{
  const enter = async () => { const m = await match(); setOrbs(m.b, m.o, 2); await cast(m.b, m.o, "351_02", m.foes[0]); m.allies.forEach(dropWard); return m; };
  const a = await enter();
  for (let i = 0; i < 4; i++) await hit(a.b, a.foes[0], a.o, 10);
  await hit(a.b, a.foes[0], a.o, 10, DamageType.INDIRECT);
  ok("4 attacks + 1 indirect: still up, HP untouched", !!S.heartOf(a.o) && a.o.hp === a.o.maxHp);
  await hit(a.b, a.foes[0], a.o, 10);
  ok("5th attack: shield and state gone, RES back", !S.heartOf(a.o) && !S.heartShieldOf(a.o) && a.o.prop("critRes") === 0);
  const c = await enter();
  await hit(c.b, c.foes[0], c.o, 30000);
  ok("shield broken: state ends at once", !S.heartOf(c.o) && c.o.hp < c.o.maxHp);
  const d = await enter();
  await d.b.runTurn(d.allies[1], "NORMAL");
  ok("an ally's turn does not end it", !!S.heartOf(d.o));
  await d.b.bus.dispatch("TURN_START", { actor: d.o, type: "NORMAL" }, d.o.id, d.o.teamId, (id: number) => d.b.teamOf(id));
  ok("her next turn start ends it with its shield", !S.heartOf(d.o) && !S.heartShieldOf(d.o));
}

sec("[3] Target lock");
{
  const { b, o, allies, foes } = await match();
  allies[1].hp = allies[1].maxHp * 0.1;
  await b.runTurn(foes[0], "NORMAL");   // wraps the picks of foe 0
  const s = sk(foes[0], "203_01");
  allies[1].alive = true; allies[1].hp = allies[1].maxHp * 0.1;
  const free = s.pickTarget(b, foes[0], b.enemiesOf(1));
  ok("no Heart: the KB rule picks the low ally", free.id === allies[1].id, String(free.id));
  setOrbs(b, o, 2);
  await cast(b, o, "351_02", foes[1]);
  ok("Heart: the pick lands on Suzuka", s.pickTarget(b, foes[0], b.enemiesOf(1)).id === o.id);
  S.endHeart(b, o, "TEST");
  ok("Heart over: free again", s.pickTarget(b, foes[0], b.enemiesOf(1)).id === allies[1].id);
}

sec("[4] L5: new turn with a forced basic on her");
{
  const play = async (stun: boolean, dies = false) => {
    const m = await match();
    setOrbs(m.b, m.o, 2);
    setOrbs(m.b, m.foes[0], 8);
    if (stun) m.foes[0].addStatus(bearerTurnControl("stun"), m.o.id, 1, 5, [], 1);
    await cast(m.b, m.o, "351_02", m.foes[0]);
    const mk = m.b.trace.length;
    if (dies) m.b.bus.register({ id: "t30m:dot", ownerId: 0, code: "TURN_START", range: "ALL", passive: false, fn: async (ctx: any) => {
      if (ctx.actor?.id !== m.foes[0].id || !m.foes[0].alive) return;
      m.foes[0].hp = 0; m.foes[0].hpZero = true;
      await m.b.resolveLethal(m.foes[0], m.o.id);
    } });
    await m.b.runExtraTurns();
    return { ...m, tr: m.b.trace.slice(mk) as any[] };
  };
  const p = await play(false);
  const casts = p.tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === p.foes[0].id);
  ok("extra turn: basic attack on Suzuka", p.tr.some((t: any) => t.t === "EXTRA_TURN" && t.actor === p.foes[0].id) && casts[0]?.skill === sk(p.foes[0], "203_01").name && casts[0]?.target === p.o.id, JSON.stringify(casts));
  ok("her ward used up, Heart still up", !ward(p.o) && !!S.heartOf(p.o) && !!ward(p.allies[1]));
  const d = await play(false, true);
  ok("target defeated at the start of the new turn: no attack", !d.foes[0].alive && d.tr.some((t: any) => t.t === "EXTRA_TURN" && t.actor === d.foes[0].id)
    && !d.tr.some((t: any) => (t.t === "SKILL_CAST" && t.actor === d.foes[0].id) || (t.t === "DAMAGE" && t.src === d.foes[0].id)), JSON.stringify(d.tr.map((t: any) => t.t)));
  const q = await play(true);
  ok("stunned target: turn lost, no attack", q.tr.some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === q.foes[0].id) && !q.tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === q.foes[0].id));
}

sec("[5] Ward 麓障");
{
  ok("pure: -60%, cut capped at 40% of Suzuka's ATK", near(S.wardedDamage(1000, 3000), 400) && near(S.wardedDamage(10000, 3000), 8800));
  const { b, o, allies, foes } = await match();
  const v = allies[1];
  const plain = (await hit(b, foes[0], v, 1000)).final;
  setOrbs(b, o, 2);
  await cast(b, o, "351_02", foes[0]);
  const ind = (await hit(b, foes[0], v, 100, DamageType.INDIRECT)).final;
  ok("indirect damage reduced, ward kept", ind > 0 && !!ward(v));
  const cut = (await hit(b, foes[0], v, 1000)).final;
  ok("first attack -60%, ward gone", near(cut / plain, 0.4, 1e-6) && !ward(v), String(cut / plain));
  ok("second attack full", near((await hit(b, foes[0], v, 1000)).final, plain, 1e-6));
  const c = await match([unit(351, 60000, { atk: 10000 }), unit(202, 900000, { atk: 1000 }), unit(203, 60000)]);
  const t = c.allies[1];
  const full = (await hit(c.b, c.foes[0], t, 20000)).final;
  setOrbs(c.b, c.o, 2);
  await cast(c.b, c.o, "351_02", c.foes[0]);
  const cap = c.o.prop("atk") * 0.4;
  const kept = (await hit(c.b, c.foes[0], t, 20000)).final;
  ok("low-ATK ally: the cap is 40% of Suzuka's ATK", cap >= 4000 && near(full - kept, Math.min(full * 0.6, cap), 1), [full, kept, cap].join(","));
  const w = allies[2];
  await b.runTurn(w, "NORMAL");
  ok("expires at the end of the bearer's turn", !ward(w));
}

sec("[6] Onibi stacks");
{
  const { b, o, allies, foes } = await match();
  const atk = o.prop("atk"), def = o.prop("def");
  const spend = async (team: number, amount: number) => { b.queueEvent("ORB_COST", { battle: b, team, actor: 0, amount }, allies[1].id, team); await b.drainEvents(); };
  await spend(0, 3);
  ok("3 ally onibi: +6% ATK and DEF", S.onibiStacksOf(o) === 3 && near(o.prop("atk") / atk, 1.06, 0.02) && near(o.prop("def") / def, 1.06, 1e-6), JSON.stringify({ atk: o.prop("atk") / atk, kb: kbBaseAtk(o) }));
  await spend(1, 3);
  ok("enemy onibi: nothing", S.onibiStacksOf(o) === 3);
  await spend(0, 60);
  ok("capped at 50 (+100%)", S.onibiStacksOf(o) === 50 && near(o.prop("def") / def, 2, 1e-6));
  setOrbs(b, o, 4);
  const mk = b.trace.length;
  await cast(b, o, "351_03", foes[0]);
  ok("万羽浪行: 5 hits on each enemy", foes.every((f: any) => dmgOn(b.trace.slice(mk), o.id, f.id).length === 5));
}

sec("[7] AI + full battle");
{
  const { b, o, foes } = await match();
  const pick = () => sk(o, "351_02").pickTarget(b, o, b.enemiesOf(0)).id;
  const seen = new Set<number>();
  for (let i = 0; i < 40; i++) seen.add(pick());
  ok("麓魂·极: random target when nobody is below 20%", seen.size === 3, String(seen.size));
  foes[2].hp = foes[2].maxHp * 0.15;
  ok("麓魂·极: below 20% first", Array.from({ length: 10 }, pick).every(id => id === foes[2].id));
  const choose = (n: number) => { setOrbs(b, o, n); return b.skillSelector(b, o, b.enemiesOf(0)).ir.id; };
  ok("4 onibi => skill 3, 3 => skill 2, 1 => basic", choose(4) === "351_03" && choose(3) === "351_02" && choose(1) === "351_01", [choose(4), choose(3), choose(1)].join(","));

  const f = await match(RED({ spd: 130 }), [203, 205, 202].map(id => unit(id, 40000)), 3);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== null && f.b.winner !== undefined, String(f.b.winner));
  const chosen = new Set(tr.filter((x: any) => x.t === "SKILL_CAST" && x.actor === f.o.id).map((x: any) => x.skill));
  ok("both onibi skills cast", chosen.has("麓魂·极") && chosen.has("万羽浪行"), [...chosen].join(","));
  ok("forced attacks played", tr.some((x: any) => x.t === "SKILL_FORCED" && x.by === S.HEART_ID));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, o, installed, foes } = await match();
  ok("BASE: nothing installed, hooks inert", installed.length === 0 && !b.bus.hasHandler("betting:351:select")
    && S.KIT.afterCast!(b, o, sk(o, "351_02").ir, foes[0]) === false && S.KIT.target!(o, sk(o, "351_02").ir, foes) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30m: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
