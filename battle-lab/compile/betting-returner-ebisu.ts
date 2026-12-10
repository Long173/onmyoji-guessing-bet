// compile/betting-returner-ebisu.ts — 晨晖惠比寿 (SP 566, Global "Returner Ebisu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 566_01..566_03 (+ upgrade lines), tips_5663 打盹 (Nap), tips_15 维持, tips_20 恢复,
// tips_3 控制效果; data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 566 (cast 3技能; 3技能 target
// "优先选择攻击高的友方单位"). Not the same unit as 惠比寿 268 (betting-ebisu.ts).
// Before this module the compiled IR: Etiquette 125% (L5, correct); Blessings Descend compiled a 10% push that never ran
// (generic passives are off): no push, no onibi, no Nap; Entrusted compiled a heal slot (14% → 20% of the caster's max HP,
// a critable heal, not a recovery), a 99-count enemy DISPEL and a 1-count ally REMOVE — no soul transfer, no new turn.
//   Etiquette (566_01)            · 125% ATK (L5, compiled, kept).
//   Blessings Descend (566_02)    · passive (sealed by passive suppression). At the end of each of his own turns (normal
//        or new turn, also a turn he loses to a control): every enemy −15% action bar (L2); +2 onibi (L3); if he cast
//        Entrusted with Great Responsibility during that turn ⇒ Nap. L5: the first time he takes damage after the
//        battle starts ⇒ Nap (once per battle).
//   Nap (tips_5663)               · he falls asleep (control "sleep", wakes when he takes damage) for 1 turn sustained
//        (until the end of his next own turn; started inside his own turn ⇒ the current turn end does not count).
//        L4: starting a Nap gives +1 onibi. If the Sleep is removed before the Nap ends (damage, dispel, removal) ⇒
//        every non-summon ally (him included) recovers 14% of its own max HP (recovery: no crit, no heal reduction).
//   Entrusted (566_03, 2 onibi)   · recovers 20% (L4) of the target's max HP on a non-summon ally, then 100% (L5) transfers
//        his 4-piece soul effect to it for 1 turn sustained (his turns): the soul's handlers run for the target (same
//        installer as soul/custom-effects.ts, gated on the transfer) and his own are sealed meanwhile; while a transfer
//        is on, the target's total soul damage increase is capped at ×1.4 (souls' BEFORE_DAMAGE multipliers clamped).
//        A new transfer ends the previous one. Cast again on the target already under his transfer: every control
//        effect on it is dispelled or removed (frost stays: tips_3 "霜冻无法被解除"); if it had none, it gains a new
//        turn (kernel/extra-turn.ts) and the transfer ends when that turn ends.
//   AI (KB) · cast Entrusted whenever affordable (compiled, kept). Target (hand-written; the compiled rule could pick
//        himself): the non-summon ally with the highest ATK other than him (himself only when alone).
// Readings (unverified):
//   · Entrusted's heal is 20% of the TARGET's max HP (CN "恢复非召唤物友方目标生命上限14%的生命"); an older override note
//     quoted the EN wiki for the caster's max HP. Switch EBISU566.healOnCaster to flip it.
//   · "转移" moves the effect: his own 4-piece is sealed while it is lent. Only hand-written soul installers
//     (soul/custom-effects.ts, e.g. Shadow / Echo / Dice) can be lent; a generic one (Fortune Cat, Fire Spirit…) is not.
//   · Transfer is a non-dispellable state (the text gives no category); it ends if Ebisu dies.
//   · L4 "+1 onibi" is paid when a Nap starts (not when it is interrupted).
//   · A Nap that runs to its end heals nothing; only a removal "during" it does.
//   · The passive also runs at the end of a turn he loses to a control (Nap included).
//   · The recast branch runs after the heal and the (refreshed) transfer of that same cast.
// Not modelled: generic (non-hand-written) souls are not lent (trace SOUL_TRANSFER_UNSUPPORTED); the 140% cap clamps
// every priority-20 BEFORE_DAMAGE multiplier (the soul layer), not other damage bonuses.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import { customSoulFor } from "../soul/custom-effects.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  gainOrbs, shiftBar, controlsOn, passiveSuppressed, entityById, atkForTargeting, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn } from "./betting-scope.ts";

export const EBISU566 = Object.freeze({
  basicRatio: 1.25, push: 0.15, turnOrbs: 2, napOrbs: 1, napHeal: 0.14, napTurns: 1,
  entrustHeal: 0.2, transferChance: 1.0, transferTurns: 1, soulCap: 1.4, healOnCaster: false,
});
export const TRANSFER_ID = "566_transfer";
export const LENT_ID = "566_lent";
export const SLEEP_ID = "sleep";
const N_NAP = "ebisu566:nap=", N_CAST = "ebisu566:cast=", N_FIRST = "ebisu566:first-hit=";
const N_LEND = "ebisu566:lend=", N_LEND_SOUL = "ebisu566:lend-soul=", N_LEND_NEW = "ebisu566:lend-new-turn=";
const SKILL2 = "洪福降临", SKILL3 = "委以重任", NAP = "打盹";

const transferDef = () => markDef({ id: TRANSFER_ID, name: "御魂转移", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL",
  desc: "【增益、状态】晨晖惠比寿的御魂4件套效果转移至此单位（维持1回合，以惠比寿的回合计算）；总御魂造成伤害提升至多为140%。" }, StatusBook);
const lentDef = () => markDef({ id: LENT_ID, name: "御魂转出", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  suppressSoul: true, desc: "【印记】晨晖惠比寿的御魂4件套效果已转移给友方，自身的御魂效果暂不生效。" }, StatusBook);
/** Nap's Sleep: same control id as tips_102, duration run by this module (no engine tick). */
let napSleep: StatusDef | null = null;
const napSleepDef = (): StatusDef => (napSleep ??= { ...StatusBook.get(SLEEP_ID)!, durationPolicy: "GLOBAL" as const });

export const isReturnerEbisu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "566_02") && !!skillById(e, "566_03");
const num = (e: Entity, prefix: string): number => Number(noteValue(e, prefix) ?? 0);
export const napTurnsLeft = (e: Entity): number => num(e, N_NAP);
export const lendTargetOf = (battle: any, e: Entity): Entity | null => {
  const v = noteValue(e, N_LEND);
  return v === null ? null : entityById(battle, Number(v.split(":")[0]));
};

// ───────────────────────── soul transfer ─────────────────────────

/** His 4-piece soul: name from the factory note (battleEffects=…), id from soulIds (≥ 4 pieces). */
export function fourPieceOf(e: Entity): { id: number; name: string } | null {
  const note = (e.notes ?? []).find(n => n.includes("battleEffects="));
  const name = note ? note.slice(note.indexOf("battleEffects=") + "battleEffects=".length).split("/")[0].trim() : "";
  if (!name) return null;
  const counts = new Map<number, number>();
  for (const id of (e as any).soulIds ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  const id = [...counts].find(([, n]) => n >= 4)?.[0] ?? 0;
  return { id, name };
}
const wearsSoul = (e: Entity, name: string): boolean => (e.notes ?? []).some(n => n.includes("battleEffects=") && n.includes(name));

/** Transfer on `t` from Ebisu `eb` (and Ebisu alive). */
export const transferActive = (battle: any, eb: Entity, t: Entity): boolean =>
  eb.alive && t.alive && t.statuses.some(s => s.def.id === TRANSFER_ID && s.sourceId === eb.id);

const lentInstalled = new WeakMap<object, Set<string>>();
/** Registers the soul installer for `t`, each handler gated on the transfer. Once per (Ebisu, target, soul). */
function lendSoulHandlers(battle: any, eb: Entity, t: Entity, soul: { id: number; name: string }): boolean {
  const installer = customSoulFor(soul.name);
  if (!installer) return false;
  const done = lentInstalled.get(battle) ?? new Set<string>();
  lentInstalled.set(battle, done);
  const key = eb.id + ":" + t.id + ":" + soul.name;
  if (done.has(key)) return true;
  done.add(key);
  const bus = battle.bus;
  const own = Object.prototype.hasOwnProperty.call(bus, "register");
  const orig = bus.register;
  bus.register = function (h: any) {
    return orig.call(this, { ...h, id: h.id + ":ebisu566-" + eb.id,
      fn: (ctx: any) => (transferActive(battle, eb, t) ? h.fn(ctx) : undefined) });
  };
  try { installer({ battle, owner: t, soulId: soul.id, name: soul.name, fired: () => {} }); }
  finally { if (own) bus.register = orig; else delete bus.register; }
  return true;
}

function endTransfer(battle: any, eb: Entity, reason: string): void {
  const t = lendTargetOf(battle, eb);
  setNote(eb, N_LEND, null); setNote(eb, N_LEND_SOUL, null); setNote(eb, N_LEND_NEW, null);
  for (const st of eb.statuses.filter(s => s.def.id === LENT_ID)) eb.expireStatus(st);
  if (!t) return;
  for (const st of t.statuses.filter(s => s.def.id === TRANSFER_ID && s.sourceId === eb.id)) t.expireStatus(st);
  battle.trace.push({ t: "STATUS_EXPIRE", id: t.id, status: TRANSFER_ID, reason, src: eb.id, skill: SKILL3 });
}

function startTransfer(battle: any, eb: Entity, t: Entity): void {
  battle.rng.expect("ebisu566:transfer:" + eb.id);
  const hit = battle.rng.testHit(EBISU566.transferChance);
  battle.trace.push({ t: "PASSIVE_ROLL", src: eb.id, skill: SKILL3, dst: t.id, probability: EBISU566.transferChance, hit });
  if (!hit) return;
  const prev = lendTargetOf(battle, eb);
  if (prev && prev.id !== t.id) endTransfer(battle, eb, "REPLACED");
  const turns = EBISU566.transferTurns + (inOwnTurn(battle, eb) ? 1 : 0);
  if (!transferActive(battle, eb, t)) {
    const a = t.addStatus(transferDef(), eb.id, 1, PERSIST, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: eb.id, dst: t.id, status: TRANSFER_ID, name: "御魂转移", category: StatusCategory.BUFF_STATE, duration: EBISU566.transferTurns, ref: "566_03", known: true, tag: (a as any)?.tag ?? null, skill: SKILL3 });
  }
  setNote(eb, N_LEND, t.id + ":" + turns);
  setNote(eb, N_LEND_NEW, null);
  const soul = fourPieceOf(eb);
  if (!soul || wearsSoul(t, soul.name)) {
    battle.trace.push({ t: "SOUL_TRANSFER", src: eb.id, dst: t.id, soul: soul?.name ?? null, moved: false, reason: soul ? "TARGET_WEARS_IT" : "NO_4PIECE" });
    return;
  }
  if (!lendSoulHandlers(battle, eb, t, soul)) {
    battle.trace.push({ t: "SOUL_TRANSFER_UNSUPPORTED", src: eb.id, dst: t.id, soul: soul.name, reason: "GENERIC_SOUL" });
    return;
  }
  setNote(eb, N_LEND_SOUL, soul.name);
  if (!eb.hasStatus(LENT_ID)) eb.addStatus(lentDef(), eb.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "SOUL_TRANSFER", src: eb.id, dst: t.id, soul: soul.name, moved: true, turns });
}

// ───────────────────────── Nap ─────────────────────────

async function startNap(battle: any, eb: Entity, why: string): Promise<void> {
  if (!eb.alive) return;
  const turns = EBISU566.napTurns + (inOwnTurn(battle, eb) ? 1 : 0);
  setNote(eb, N_NAP, null);                         // a Nap replacing a Nap is not a removal
  if (!eb.hasStatus(SLEEP_ID)) {
    const a = eb.addStatus(napSleepDef(), eb.id, 1, PERSIST, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: eb.id, dst: eb.id, status: SLEEP_ID, name: "沉睡", category: StatusCategory.DEBUFF_STATE, duration: EBISU566.napTurns, ref: "tips_5663", known: true, tag: (a as any)?.tag ?? null, skill: NAP, reason: why });
  }
  setNote(eb, N_NAP, turns);
  gainOrbs(battle, eb, eb.teamId, EBISU566.napOrbs, NAP);   // L4
}

/** Sleep gone while a Nap is running ⇒ removed during it: every non-summon ally recovers 14% of its max HP. */
async function checkNap(battle: any, eb: Entity): Promise<void> {
  if (napTurnsLeft(eb) <= 0 || eb.hasStatus(SLEEP_ID)) return;
  setNote(eb, N_NAP, null);
  if (!eb.alive) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: eb.id, skill: NAP, effect: "沉睡被移除：全体非召唤物友方恢复生命上限14%" });
  for (const m of (battle.teams[eb.teamId].members as Entity[]).filter(x => x.alive && !isSummonUnit(x)))
    await battle.heal(eb, m, m.maxHp * EBISU566.napHeal, { recover: true });
}

function wake(battle: any, eb: Entity): void {
  for (const st of eb.statuses.filter(s => s.def.id === SLEEP_ID)) {
    if (!eb.expireStatus(st)) continue;
    battle.trace.push({ t: "STATUS_REMOVE", id: eb.id, status: SLEEP_ID, name: st.def.name, by: "WAKE", side: "ALLY", what: "CONTROL", src: eb.id, skill: "沉睡" });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: eb, status: SLEEP_ID, name: st.def.name, by: "WAKE", side: "ALLY", what: "CONTROL", src: eb.id, skill: "沉睡" }, eb.id, eb.teamId);
  }
}

// ───────────────────────── turn end ─────────────────────────

async function ownTurnEnd(battle: any, eb: Entity): Promise<void> {
  await checkNap(battle, eb);
  const nap = napTurnsLeft(eb);
  if (nap > 0) {
    if (nap - 1 > 0) setNote(eb, N_NAP, nap - 1);
    else {
      setNote(eb, N_NAP, null);
      for (const st of eb.statuses.filter(s => s.def.id === SLEEP_ID)) eb.expireStatus(st);
      battle.trace.push({ t: "STATUS_EXPIRE", id: eb.id, status: SLEEP_ID, reason: "DURATION", skill: NAP });
    }
  }
  const lend = noteValue(eb, N_LEND);
  if (lend !== null) {
    const [tid, left] = lend.split(":").map(Number);
    if (left - 1 > 0) setNote(eb, N_LEND, tid + ":" + (left - 1));
    else endTransfer(battle, eb, "DURATION");
  }
  const cast = num(eb, N_CAST) > 0;
  setNote(eb, N_CAST, null);
  if (!eb.alive || passiveSuppressed(eb)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: eb.id, skill: SKILL2, effect: "回合结束：击退全体敌方15%行动条，获得2点鬼火" + (cast ? "，开始打盹" : "") });
  for (const v of (battle.enemiesOf(eb.teamId) as Entity[]).filter(x => x.alive)) shiftBar(battle, v, -EBISU566.push, SKILL2);
  gainOrbs(battle, eb, eb.teamId, EBISU566.turnOrbs, SKILL2);
  if (cast) await startNap(battle, eb, "CAST_566_03");
}

// ───────────────────────── Entrusted with Great Responsibility ─────────────────────────

const CAST_TARGET = new WeakMap<Entity, Entity>();
function wrapEntrust(eb: Entity): void {
  const sk = skillById(eb, "566_03");
  if (!sk || sk.__ebisu566 || typeof sk.execute !== "function") return;
  Object.defineProperty(sk, "__ebisu566", { value: true, enumerable: false });
  const orig = sk.execute;
  sk.execute = async (b: any, self: Entity, tgt: Entity, ctx?: any, opts?: any) => {
    if (tgt) CAST_TARGET.set(self, tgt);
    return orig(b, self, tgt, ctx, opts);
  };
}

/** Dispels or removes every control on `t` (frost cannot be removed: tips_3). Returns how many went. */
function clearAllControls(battle: any, eb: Entity, t: Entity): number {
  let n = 0;
  for (const st of controlsOn(t)) {
    const by = st.def.dispellable ? "DISPEL" : st.def.removable !== false ? "REMOVE" : null;
    if (!by || !t.expireStatus(st)) continue;
    n++;
    battle.trace.push({ t: "STATUS_REMOVE", id: t.id, status: st.def.id, name: st.def.name, by, side: "ALLY", what: "CONTROL", src: eb.id, skill: SKILL3 });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: t, status: st.def.id, name: st.def.name, by, side: "ALLY", what: "CONTROL", src: eb.id, skill: SKILL3 }, t.id, t.teamId);
  }
  return n;
}

export async function entrust(battle: any, eb: Entity, t: Entity): Promise<void> {
  if (!t?.alive || isSummonUnit(t) || t.teamId !== eb.teamId) return;
  const recast = transferActive(battle, eb, t);
  const base = EBISU566.healOnCaster ? eb.maxHp : t.maxHp;
  await battle.heal(eb, t, base * EBISU566.entrustHeal, { recover: true });
  if (t.id !== eb.id) startTransfer(battle, eb, t);
  if (!recast || !t.alive) return;
  const had = controlsOn(t).length > 0;
  if (had) {
    const n = clearAllControls(battle, eb, t);
    battle.trace.push({ t: "PASSIVE_PROC", actor: eb.id, skill: SKILL3, effect: "再次施放：驱散或解除全部控制效果（" + n + "）", target: t.id });
    return;
  }
  setNote(eb, N_LEND_NEW, t.id);
  grantExtraTurn(battle, t, SKILL3);
}

async function afterCast(battle: any, eb: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "566_03" || !isReturnerEbisu(eb)) return false;
  setNote(eb, N_CAST, 1);
  const t = CAST_TARGET.get(eb);
  CAST_TARGET.delete(eb);
  if (t && eb.alive) await entrust(battle, eb, t);
  return true;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "566_03" || !isReturnerEbisu(self)) return null;
  const pool = cands.filter(c => c.alive && c.teamId === self.teamId && !isSummonUnit(c));
  const others = pool.filter(c => c.id !== self.id);
  const from = others.length ? others : pool;
  if (!from.length) return null;
  const best = from.reduce((a, b) => (atkForTargeting(b) > atkForTargeting(a) ? b : a));
  return { target: best, rule: "晨晖惠比寿: 委以重任优先选择攻击高的友方单位（自身除外）(KB)" };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isReturnerEbisu);
  if (!units.length) return out;
  transferDef(); lentDef(); napSleepDef();
  for (const eb of units) {
    wrapEntrust(eb);
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "ALL") =>
      registerOwnerHandler(battle, "betting:566:" + code + ":" + eb.id, eb.id, code, fn, range, { passive: false });
    reg(EV.TURN_START, async (ctx: any) => {
      if (ctx?.actor?.id === eb.id) setNote(eb, N_CAST, null);
      await checkNap(battle, eb);
    });
    reg(EV.TURN_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a) return;
      if (a.id === eb.id && (ctx.type === TurnType.NORMAL || ctx.type === TurnType.NEW_TURN)) { await ownTurnEnd(battle, eb); return; }
      await checkNap(battle, eb);
      // Recast branch: the transfer ends once the target's new turn is over.
      if (ctx.type === TurnType.NEW_TURN && Number(noteValue(eb, N_LEND_NEW) ?? NaN) === a.id) endTransfer(battle, eb, "NEW_TURN_OVER");
    });
    reg(EV.ACTION_END, () => checkNap(battle, eb));
    reg(EV.STATUS_REMOVE, (ctx: any) => { if (ctx?.entity?.id === eb.id) return checkNap(battle, eb); });
    reg(EV.AFTER_DAMAGE, async (ctx: any) => {
      if (ctx?.input?.target?.id !== eb.id || !(Number(ctx?.result?.final ?? 0) > 0) || !eb.alive) return;
      if (napTurnsLeft(eb) > 0 && eb.hasStatus(SLEEP_ID)) { wake(battle, eb); await checkNap(battle, eb); }
      if (num(eb, N_FIRST) > 0) return;
      setNote(eb, N_FIRST, 1);
      if (passiveSuppressed(eb)) return;
      battle.trace.push({ t: "PASSIVE_PROC", actor: eb.id, skill: SKILL2, effect: "L5 首次受到伤害：开始打盹" });
      await startNap(battle, eb, "FIRST_DAMAGE");
    });
    // 140% cap on the total soul damage increase of the transfer target (souls run at priority 20).
    const pre = new WeakMap<object, number>();
    const capped = (ctx: any) => {
      const t = lendTargetOf(battle, eb);
      return !!t && ctx?.input?.source?.id === t.id && !!ctx?.result && !ctx.result.ignoresModifiers && transferActive(battle, eb, t);
    };
    for (const [suffix, priority, fn] of [
      ["cap-pre", 21, (ctx: any) => { if (capped(ctx)) pre.set(ctx, Number(ctx.result.final)); }],
      ["cap-post", 19, (ctx: any) => {
        const p = pre.get(ctx);
        if (p === undefined || !capped(ctx) || !(ctx.result.final > p * EBISU566.soulCap)) return;
        battle.trace.push({ t: "SOUL_CAP", src: ctx.input.source.id, dst: ctx.input.target?.id ?? null, before: ctx.result.final, cap: EBISU566.soulCap, skill: SKILL3 });
        ctx.result.final = p * EBISU566.soulCap;
      }],
    ] as const) {
      const id = "betting:566:" + suffix + ":" + eb.id;
      if (!battle.bus.hasHandler(id)) battle.bus.register({ id, ownerId: eb.id, code: EV.BEFORE_DAMAGE, range: "ALL", priority, passive: false, fn });
    }
    out.push({ entityId: eb.id, mechanic: "Blessings Descend own turn end: enemies −15% bar, +2 onibi, Nap after Entrusted; L5 first damage ⇒ Nap · Nap: Sleep 1 turn, +1 onibi, removed early ⇒ allies recover 14% · Entrusted: 20% recovery, 4-piece soul lent 1 turn (×1.4 cap), recast ⇒ controls cleared or new turn · target highest-ATK ally" });
  }
  // Ebisu dead ⇒ his transfer ends.
  ensureGlobalHandler(battle, "betting:566:lend-death", EV.TURN_END, () => {
    for (const eb of battle.allEntities() as Entity[])
      if (!eb.alive && isReturnerEbisu(eb) && noteValue(eb, N_LEND) !== null) endTransfer(battle, eb, "SOURCE_DEAD");
  });
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "566_02": { note: "洪福降临 Blessings Descend: push / onibi / Nap run in betting-returner-ebisu.ts (compiled 10% push slot removed)", patch: { timeline: [] } },
    "566_03": { note: "委以重任 Entrusted with Great Responsibility: 20% recovery, soul transfer, recast controls / new turn run in betting-returner-ebisu.ts (compiled heal slot, enemy DISPEL x99 and ally REMOVE removed)", patch: { heal: [], purge: [] } },
  }),
  afterCast,
  target,
  install,
};
