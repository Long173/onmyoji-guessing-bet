// compile/betting-kinnara.ts — 紧那罗 (SSR 353, Global "Kinnara") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 353_01..353_03 (+ upgrade lines), buff_3532_1 律之庇护 (Melody Protection),
// tips_19 孤立 (Isolation); data/kb/en-text.json (Global: Prelude / Development / Allegro, same meaning); KB AI row 353
// ("2技能出现本回目未施放的技能时 → 未施放技能", "2技能均出现本回目已施放的技能时 → 3技能", note "赤＞商＞角＞薰风＞澈").
// The KB never gives the five melodies' effects: they come from the Vietnamese translation
// onmyojicltl.wordpress.com/2024/03/20/ky-nang-khan-na-la/ and kamigame.jp 陰陽師/式神/緊那羅 (JP server), both read
// 2026-12-10. Before this module the compiled 353_02 did nothing (one unparsed sentence, cost 0 after L5) and the
// L5 lines of 353_01 / 353_03 were skipped.
//   序 Prelude (353_01) · 115% ATK (L4, compiled ratio). L5: the attack also carries the effect of the previously
//        played melody (after the hit).
//   破 Development (353_02, 1 onibi, L5 −1 ⇒ 0) · at her turn start 2 of the 5 melodies are offered at random (awakened);
//        the cast plays one of them:
//        宫·赤之霞 Gong · Crimson Mist   — 100% ATK to the target, 100% base chance (effect hit / RES contest) of 孤立
//                                          Isolation for 2 bearer turns (at most 1 isolated enemy: it moves).
//        商·山吹 Shang · Yamabuki        — 5 hits on random enemies, 90% ATK each, enemy souls not triggered.
//        角·神宫华辉 Jue · Shrine Blossom Glow — every ally +10% action bar and +40% Crit DMG for 2 turns.
//        徵·薰风 Zhi · Warm Breeze        — heals every ally 80% of her ATK, +40% DEF for 2 turns.
//        羽·澈 Yu · Clarity               — her side +1 onibi, dispels 1 debuff or control on every ally; fewer than 3
//                                          dispelled ⇒ +1 more onibi.
//        After playing (real casts only): L2 +35% own action bar; L3 1 of the 5 × 10% Crit-damage-taken cuts becomes
//        +20% Crit DMG (see below); L4 Melody Protection (blocks 1 control) for 1 of her turns.
//        L3: at every round (回目) start she has −50% damage from critical hits; each melody played this round converts
//        10% of it into +20% Crit DMG (max 5: 0% cut, +100% Crit DMG); both reset at the next round start.
//   急 Allegro (353_03, 3 onibi) · 5 × 60% ATK (L4, compiled ratio) on the target. L5: the attack also carries every
//        melody played this round (priority order, after the hits).
//   AI (KB, hand-written) · an offered melody not yet played this round ⇒ Development playing it (priority Gong > Shang >
//        Jue > Zhi > Yu); both offered melodies already played ⇒ Allegro if affordable, else Development replaying the
//        best offered melody (it costs 0); else Prelude.
// Readings (unverified, listed in the coverage note):
//   · Gong's coefficient: the Vietnamese page says 100%, kamigame 150% (its table merges cells, e.g. "15回攻撃" =
//     cost 1 + 5 hits, so "150%" may be "1" + "50%"); 100% kept (KINNARA.gongRatio).
//   · Yu's bonus onibi: "fewer than 3 dispelled" (Vietnamese "ít hơn 3"); kamigame reads "3 or fewer".
//   · 回目 = the betting referee round when the endgame runs referee rounds (same HYPOTHESIS as betting-fengyang.ts),
//     otherwise the whole battle is one round (as betting-ootengu.ts). The L3 Crit DMG gained resets with the cut.
//   · "Carries the melody effect" = the melody's own effect runs once after the attack's hits (Gong on the attack's
//     target), without the L2..L4 "after playing" riders and without counting as played. Allegro carries the melodies
//     played this round; Prelude carries the last melody played (any round).
//   · The offer is rolled once per turn (battle.turn) when her skill is chosen; awakened (2 offered) is assumed.
//   · Ally buffs (Jue / Zhi) count the bearer's turns (+1 for her own buff when cast in her own turn); summons excluded.
// Engine note: 破 has no damage slot, so no damage hook runs for it; the melody and its riders run in afterCast, with the
// cast target captured by an execute wrapper (same pattern as betting-koi.ts).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, shiftBar, gainOrbs, applyContested, ensureGlobalHandler,
  setStackedStatus, stacksOn, noteValue, setNote, untargetableInBetting, isControlDef, isDebuffOrControl,
  withEnemiesSuppressed,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const KINNARA = Object.freeze({
  basicRatio: 115, ultRatio: 60, ultHits: 5, offered: 2,
  gongRatio: 1.0, isolateChance: 1, isolateTurns: 2,
  shangHits: 5, shangRatio: 0.9,
  jueBar: 0.1, jueCrid: 0.4, zhiHeal: 0.8, zhiDef: 0.4, buffTurns: 2,
  yuOrbs: 1, yuBonusOrbs: 1, yuBonusBelow: 3,
  l2Bar: 0.35, critCut: 0.5, convStep: 0.1, convCrid: 0.2, convCap: 5, protectTurns: 1,
});

export type Melody = "GONG" | "SHANG" | "JUE" | "ZHI" | "YU";
/** KB AI priority order (赤＞商＞角＞薰风＞澈). */
export const MELODIES: readonly Melody[] = Object.freeze(["GONG", "SHANG", "JUE", "ZHI", "YU"]);
export const MELODY_NAME: Readonly<Record<Melody, string>> = Object.freeze({
  GONG: "宫·赤之霞", SHANG: "商·山吹", JUE: "角·神宫华辉", ZHI: "徵·薰风", YU: "羽·澈",
});

export const ISOLATE_ID = "353_isolate", PROTECT_ID = "3532_1", CONV_ID = "353_conv", JUE_ID = "353_jue", ZHI_ID = "353_zhi";
const N_OFFER = "353:offer=", N_PLAYED = "353:played=", N_LAST = "353:last=", N_ROUND = "353:round=";

const isolateDef = () => markDef({ id: ISOLATE_ID, name: "孤立", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true,
  desc: "【减益、状态】孤立（tips_19）：最多只有1个敌方目标被孤立；自身无法被其他友方选中；受到的伤害无法被分担、代替承受。" }, StatusBook);
const protectDef = () => markDef({ id: PROTECT_ID, name: "律之庇护", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  immuneTo: ["CONTROL"], consumeOnImmune: true, desc: "【增益、印记】可抵挡1次控制效果" }, StatusBook);
const convDef = () => markDef({ id: CONV_ID, name: "律音·暴伤", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】破L3：本回目每弹奏1次律音，受到暴击伤害降低效果中的10%转化为提升20%暴击伤害（上限5次），回目开始时重置。" }, StatusBook);
const jueDef = () => markDef({ id: JUE_ID, name: "暴击伤害提升", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】角·神宫华辉：暴击伤害提升40%，持续2回合。" }, StatusBook);
const zhiDef = () => markDef({ id: ZHI_ID, name: "防御提升", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】徵·薰风：防御提升40%，持续2回合。" }, StatusBook);

export const isKinnara = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "353_02") && !!skillById(e, "353_03");
const foesOf = (battle: any, e: Entity): Entity[] => (battle.enemiesOf(e.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
const alliesOf = (battle: any, e: Entity): Entity[] => (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const parseList = (s: string): Melody[] => s.split(",").filter((m): m is Melody => (MELODIES as readonly string[]).includes(m));

// ───────────────────────── rounds, offer, played melodies ─────────────────────────

/** 回目: the referee round under REFEREE_ROUNDS, otherwise the whole battle (reading). */
export function roundKey(battle: any): string {
  return battle?.policies?.endgame?.mode === "REFEREE_ROUNDS" ? "r" + Number(battle.environment?.round ?? 0) : "all";
}

/** Round start: the L3 conversion resets (the −50% crit cut is whole again). */
export function syncRound(battle: any, k: Entity): void {
  const key = roundKey(battle);
  if (noteValue(k, N_ROUND) === key) return;
  setNote(k, N_ROUND, key);
  const had = stacksOn(k, CONV_ID, k.id);
  if (had > 0) {
    setStackedStatus(k, convDef(), 0, KINNARA.convCap, k.id, []);
    battle.trace.push({ t: "STACKS_CONSUMED", id: k.id, status: CONV_ID, name: "律音·暴伤", from: had, to: 0, reason: "ROUND_START", skill: "破" });
  }
}

export const conversionsOf = (k: Entity): number => stacksOn(k, CONV_ID, k.id);
/** Crit-damage-taken cut right now (L3). */
export const critCutOf = (battle: any, k: Entity): number => {
  syncRound(battle, k);
  return Math.max(0, KINNARA.critCut - KINNARA.convStep * conversionsOf(k));
};

/** The 2 melodies offered this turn (rolled once per battle.turn). */
export function offerOf(battle: any, k: Entity): Melody[] {
  const turn = String(battle.turn ?? 0);
  const raw = noteValue(k, N_OFFER);
  if (raw !== null && raw.startsWith(turn + "|")) return parseList(raw.slice(turn.length + 1));
  battle.rng.expect("kinnara:offer");
  const first = MELODIES[battle.rng.int(0, MELODIES.length - 1)];
  const rest = MELODIES.filter(m => m !== first);
  battle.rng.expect("kinnara:offer");
  const second = rest[battle.rng.int(0, rest.length - 1)];
  const offer = MELODIES.filter(m => m === first || m === second);
  setOffer(battle, k, offer);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "破", effect: "回合开始：谱出律音 " + offer.map(m => MELODY_NAME[m]).join(" / ") });
  return offer;
}
export function setOffer(battle: any, k: Entity, offer: readonly Melody[]): void {
  setNote(k, N_OFFER, String(battle.turn ?? 0) + "|" + offer.join(","));
}

/** Melodies played this round. */
export function playedOf(battle: any, k: Entity): Melody[] {
  const key = roundKey(battle);
  const raw = noteValue(k, N_PLAYED);
  return raw !== null && raw.startsWith(key + "|") ? parseList(raw.slice(key.length + 1)) : [];
}
function markPlayed(battle: any, k: Entity, m: Melody): void {
  const played = playedOf(battle, k);
  const next = MELODIES.filter(x => x === m || played.includes(x));
  setNote(k, N_PLAYED, roundKey(battle) + "|" + next.join(","));
  setNote(k, N_LAST, m);
}
export const lastMelodyOf = (k: Entity): Melody | null => {
  const raw = noteValue(k, N_LAST);
  return raw && (MELODIES as readonly string[]).includes(raw) ? (raw as Melody) : null;
};

/** Offered melody not yet played this round, best priority first (null = both already played). */
export function freshMelody(battle: any, k: Entity): Melody | null {
  const played = playedOf(battle, k);
  return offerOf(battle, k).find(m => !played.includes(m)) ?? null;
}
/** The melody a Development cast plays now. */
export const melodyForCast = (battle: any, k: Entity): Melody => freshMelody(battle, k) ?? offerOf(battle, k)[0] ?? "GONG";

// ───────────────────────── melody effects ─────────────────────────

function timedBuff(battle: any, k: Entity, m: Entity, def: any, effects: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>, skill: string): void {
  for (const st of [...m.statuses]) if (st.def.id === def.id && st.sourceId === k.id) m.expireStatus(st);
  const turns = KINNARA.buffTurns + (inOwnTurn(battle, m) ? 1 : 0);
  const a = m.addStatus(def, k.id, 1, turns, effects, 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: m.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: def.id, known: true, tag: (a as any)?.tag ?? null, skill });
}

function dispelOne(battle: any, k: Entity, m: Entity, skill: string): boolean {
  const pool = m.statuses.filter(s => s.def.dispellable && isDebuffOrControl(s.def));
  const st = pool.find(s => isControlDef(s.def)) ?? pool[0];
  if (!st || !m.dispel(st.def.id)) return false;
  const what = isControlDef(st.def) ? "CONTROL" : "DEBUFF";
  battle.trace.push({ t: "STATUS_REMOVE", id: m.id, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what, src: k.id, skill });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: m, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what, src: k.id, skill }, m.id, m.teamId);
  return true;
}

async function gong(battle: any, k: Entity, primary: Entity | undefined, hurt: Entity[], skill: string): Promise<void> {
  const foes = foesOf(battle, k);
  const v = primary && primary.alive && primary.teamId !== k.teamId ? primary : foes[0];
  if (!v) return;
  if (!hurt.includes(v)) hurt.push(v);
  await battle.withinResolution({ id: "HIT:" + skill, type: "HIT" }, async () => {
    await battle.damage(k, v, k.prop("atk") * KINNARA.gongRatio, DamageType.NORMAL, 1, null);
  });
  if (!v.alive || !k.alive) return;
  const landed = await applyContested(battle, k, v, isolateDef(), KINNARA.isolateChance,
    KINNARA.isolateTurns + (inOwnTurn(battle, v) ? 1 : 0), [], { skill, ref: "tips_19" });
  if (!landed) return;
  for (const o of battle.teams[v.teamId].members as Entity[]) {
    if (o.id === v.id) continue;
    for (const st of o.statuses.filter(s => s.def.id === ISOLATE_ID)) o.expireStatus(st);
  }
}

async function shang(battle: any, k: Entity, hurt: Entity[], skill: string): Promise<void> {
  await withEnemiesSuppressed(battle, k, { soul: true, passive: false }, async () => {
    for (let i = 0; i < KINNARA.shangHits; i++) {
      const pool = foesOf(battle, k);
      if (!pool.length || !k.alive) break;
      battle.rng.expect("kinnara:shang");
      const v: Entity = pool.length === 1 ? pool[0] : battle.rng.pick(pool);
      if (!hurt.includes(v)) hurt.push(v);
      await battle.withinResolution({ id: "HIT:" + skill + "#" + (i + 1), type: "HIT" }, async () => {
        await battle.damage(k, v, k.prop("atk") * KINNARA.shangRatio, DamageType.NORMAL, 1, null);
      });
    }
  });
}

async function zhi(battle: any, k: Entity, skill: string): Promise<void> {
  const amount = k.prop("atk") * KINNARA.zhiHeal;
  for (const m of alliesOf(battle, k)) {
    await healTarget(battle, k, m, amount);
    timedBuff(battle, k, m, zhiDef(), [{ prop: "def", value: KINNARA.zhiDef, mode: "ADD_RATE" }], skill);
  }
}

function yu(battle: any, k: Entity, skill: string): number {
  gainOrbs(battle, k, k.teamId, KINNARA.yuOrbs, skill);
  let n = 0;
  for (const m of alliesOf(battle, k)) if (dispelOne(battle, k, m, skill)) n++;
  if (n < KINNARA.yuBonusBelow) gainOrbs(battle, k, k.teamId, KINNARA.yuBonusOrbs, skill);
  return n;
}

/** One melody's effect (played or carried). */
export async function playMelody(battle: any, k: Entity, m: Melody, primary: Entity | undefined, hurt: Entity[], carried: boolean): Promise<void> {
  if (!k.alive) return;
  const skill = MELODY_NAME[m];
  battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "353_02", skill, target: primary?.id ?? null,
    clause: carried ? "攻击附加律音效果（L5）" : "弹奏律音" });
  if (m === "GONG") return gong(battle, k, primary, hurt, skill);
  if (m === "SHANG") return shang(battle, k, hurt, skill);
  if (m === "JUE") {
    for (const a of alliesOf(battle, k)) {
      shiftBar(battle, a, KINNARA.jueBar, skill);
      timedBuff(battle, k, a, jueDef(), [{ prop: "crid", value: KINNARA.jueCrid, mode: "FIXED" }], skill);
    }
    return;
  }
  if (m === "ZHI") return zhi(battle, k, skill);
  yu(battle, k, skill);
}

// ───────────────────────── casts ─────────────────────────

/** Target of the running Development cast (afterCast has none; same wrapper as betting-koi.ts). */
const DEV_TARGET = new WeakMap<Entity, Entity>();

/** Captures the target of 破 (afterCast has none). Idempotent. */
function wrapDevelopment(k: Entity): void {
  const sk = skillById(k, "353_02");
  if (!sk || sk.__kinnara || typeof sk.execute !== "function") return;
  Object.defineProperty(sk, "__kinnara", { value: true, enumerable: false });
  const orig = sk.execute;
  sk.execute = async (b: any, self: Entity, tgt: Entity, ctx?: any, opts?: any) => {
    if (tgt) DEV_TARGET.set(self, tgt);
    try { return await orig(b, self, tgt, ctx, opts); } finally { DEV_TARGET.delete(self); }
  };
}

async function hits(battle: any, k: Entity, x: any, primary: Entity | undefined, hurt: Entity[], fallbackRatio: number): Promise<Entity | undefined> {
  const v = primary && primary.alive && primary.teamId !== k.teamId ? primary : foesOf(battle, k)[0];
  if (!v) return undefined;
  const d = x.damage?.[0];
  const ratio = Number(d?.ratioMax ?? d?.ratio ?? fallbackRatio) / 100;
  if (!hurt.includes(v)) hurt.push(v);
  for (let h = 0; h < Math.max(1, Number(x.hits) || 1); h++) {
    await battle.withinResolution({ id: "HIT:" + (x.name ?? x.id) + "#" + (h + 1), type: "HIT" }, async () => {
      if (v.alive && k.alive) await battle.damage(k, v, k.prop("atk") * ratio, d?.type ?? DamageType.NORMAL, 1, x.lifesteal ?? null);
    });
  }
  return v;
}

/** Prelude / Allegro: the compiled hits, then the L5 carried melodies. (破 has no damage slot: it runs in afterCast.) */
function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "353_01") {
    return { kind: "KINNARA_PRELUDE", run: async (battle, k, hurt, primary) => {
      if (!isKinnara(k)) return;
      const v = await hits(battle, k, x, primary, hurt, KINNARA.basicRatio);
      const last = lastMelodyOf(k);
      if (last && k.alive) await playMelody(battle, k, last, v, hurt, true);
    } };
  }
  if (x?.id === "353_03") {
    return { kind: "KINNARA_ALLEGRO", run: async (battle, k, hurt, primary) => {
      if (!isKinnara(k)) return;
      const v = await hits(battle, k, x, primary, hurt, KINNARA.ultRatio);
      for (const m of playedOf(battle, k)) if (k.alive) await playMelody(battle, k, m, v, hurt, true);
    } };
  }
  return null;
}

/** After a real Development cast: the melody, then L2 bar, L3 conversion, L4 Melody Protection. */
export async function playDevelopment(battle: any, k: Entity, target: Entity | undefined): Promise<Melody> {
  const m = melodyForCast(battle, k);
  markPlayed(battle, k, m);
  await playMelody(battle, k, m, target, [], false);
  if (!k.alive) return m;
  shiftBar(battle, k, KINNARA.l2Bar, "破");
  syncRound(battle, k);
  const n = setStackedStatus(k, convDef(), conversionsOf(k) + 1, KINNARA.convCap, k.id, [{ prop: "crid", value: KINNARA.convCrid, mode: "FIXED" }]);
  battle.trace.push({ t: "STACKS", id: k.id, status: CONV_ID, name: "律音·暴伤", stacks: n, skill: "破", note: "L3: crit cut " + Math.round(critCutOf(battle, k) * 100) + "%, Crit DMG +" + Math.round(n * KINNARA.convCrid * 100) + "%" });
  for (const st of k.statuses.filter(s => s.def.id === PROTECT_ID)) k.expireStatus(st);
  const turns = KINNARA.protectTurns + (inOwnTurn(battle, k) ? 1 : 0);
  const a = k.addStatus(protectDef(), k.id, 1, turns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: PROTECT_ID, name: "律之庇护", category: StatusCategory.BUFF_MARK, duration: turns, ref: "buff_3532_1", known: true, tag: (a as any)?.tag ?? null, skill: "破" });
  return m;
}

async function afterCast(battle: any, k: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "353_02" || !isKinnara(k)) return false;
  if (k.alive) await playDevelopment(battle, k, DEV_TARGET.get(k));
  return true;
}

/** KB AI row 353 (hand-written). */
function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isKinnara(k)) return null;
  const basic = skillById(k, "353_01"), dev = skillById(k, "353_02"), ult = skillById(k, "353_03");
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || battle.teams[k.teamId].orbs.canPay(costOf(sk)));
  syncRound(battle, k);
  const fresh = freshMelody(battle, k);
  if (fresh && can(dev)) return { skill: dev, rule: "紧那罗: 2技能出现本回目未施放的律音 → " + MELODY_NAME[fresh] + " (KB AI)" };
  if (can(ult)) return { skill: ult, rule: "紧那罗: 2技能均为本回目已施放的律音 → 急 (KB AI)" };
  if (can(dev)) return { skill: dev, rule: "紧那罗: 鬼火不足以施放急 → 破（" + MELODY_NAME[melodyForCast(battle, k)] + "）" };
  return basic ? { skill: basic, rule: "紧那罗: 鬼火不足 → 序" } : null;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isKinnara);
  if (!units.length) return out;
  isolateDef(); protectDef(); convDef(); jueDef(); zhiDef();
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:353:round", EV.TURN_START, () => {
    for (const k of battle.allEntities() as Entity[]) if (k.alive && isKinnara(k)) syncRound(battle, k);
  });
  // L3: −50% damage from critical hits, minus 10 points per conversion this round.
  ensureGlobalHandler(battle, "betting:353:crit-cut", EV.BEFORE_DAMAGE, (ctx: any) => {
    const dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
    if (!dst?.alive || !res?.isCrit || !isKinnara(dst) || !(Number(res.final ?? 0) > 0)) return;
    res.final *= 1 - critCutOf(battle, dst);
  });
  for (const k of units) {
    syncRound(battle, k);
    wrapDevelopment(k);
    out.push({ entityId: k.id, mechanic: "Development: 2 of 5 melodies offered per turn (Gong 100% + Isolation, Shang 5 x 90% random no souls, Jue +10% bar +40% Crit DMG, Zhi 80% ATK heal +40% DEF, Yu +1(+1) onibi + dispel) · L2 +35% bar · L3 crit cut 50% → +20% Crit DMG per melody per round · L4 Melody Protection · Prelude / Allegro L5 carry melodies · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "353_02": { note: "破: the five melodies, offer, L2..L4 riders and the per-round played set run in betting-kinnara.ts (compiled skill did nothing; aimed at an enemy for Gong)", patch: { targeting: ["敌方目标"] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
