// compile/betting-omoikane.ts — 思金神 (SSR 601, Global "Omoikane") at max skill level. MAX mode only.
//
// Sources: data/kb/shikigami.full.json / apps/web/src/kb/shikigami-detail.json 601_01..601_03, buffs 6011_1 智识之火
// (Flame of Intellect) / 6012_1 信念 (Faith), tips_11 唯一效果, tips_6 护盾, tips_7 先机, tips_28 固定伤害,
// battle-lab/fixtures/ai-ir.json row 601; apps/web/src/kb/en-text.gen.ts (Global, same meaning). Before this module only
// the compiled actives ran: 智火长明 gave a 1-turn (caster-turn) 智识之火 with +30% crit damage as an ATK-style RATE,
// no HP loss / shield / onibi / 先机, and 警醒 (Faith) did nothing at all.
//   焰途 (601_01) · 120% ATK (compiled, unchanged); L5: +1 Faith.
//   警醒 (601_02, passive, 唯一效果: one Omoikane per side) · every turn that passes (any unit's NORMAL / NEW_TURN turn
//        end) in which no ally of Omoikane (himself included, summons excluded) cast a 妖术 (= any active skill except the
//        normal attack *_01, repo convention — betting-otakemaru.ts), +1 Faith. So his own 智火长明 turns and allied
//        S2/S3 turns give nothing; enemy turns and allied normal-attack turns do. Faith caps at 12: on reaching it, it is removed and every living ally gets an undispellable shield of 16% of
//        Omoikane's max HP for 2 of the bearer's turns; L4: the 智识之火 carrier with the highest ATK gets 1 extra turn.
//   智火长明 (601_03) · lose 24% of current HP (失去: not damage), then 智识之火 (+60% crit damage, L3; additive) on an ally;
//        L2 undispellable shield equal to the HP lost; L4 +3 onibi; L5 先机: cast at battle start on the allied
//        shikigami with the highest ATK.
//   AI (KB) · single unconditional row "3技能（即使友方单位仅存活自身）" + target "没有智识之火buff的、攻击最高的友方". Kept
//        as written (the generic AI already does it): the parenthetical "even when only he is alive" only makes sense
//        for an every-turn cast, and his tags/role are 鬼火 / 打火 (a 0-cost +3 onibi battery). So he never basic-attacks.
// Readings (unverified — noted in the report):
//   · 智识之火 has no duration in the text ⇒ lasts until dispelled (the KB target rule "no 智识之火 first" and L4 "the
//     carrier with the highest ATK" both presuppose several carriers). Re-granting refreshes it. Dispellable (a buff).
//   · Faith: not dispellable (a counter that is "removed" by its own cap rule).
//   · "每经过1个回合" = every unit's turn (summons included); a turn is spoiled by any allied 妖术 SKILL_END inside it
//     (pseudo-turn casts during that turn included).
//   · The 智火长明 self-shield has no duration ⇒ persists until broken; a new cast replaces the previous one.
//   『启蒙』 (Enlightenment; source: CN patch notes via onmyojicltl.wordpress.com 2026-04-22) · while 智识之火 is on his side
//     and he is alive: each damage instance dealt by an ally 智识之火 carrier or a Fire-type ally (601 / 592 平将门 /
//     255 阎魔 / 205 座敷童子 / 602 天火命铃彦姬 only) inside one of its 妖术 attacks ⇒ he assists with FIXED damage = 20%
//     (L5) of that instance on the same target; max 40 triggers per action; the assist on one target within one action is
//     capped at 2400% of his battle-start ATK (reading: per action per target, cumulative inside that action).
//     "Action" = the attacker's SKILL_START..SKILL_END frame (nested counters open their own frame).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { dealDamage } from "../kernel/damage.ts";
import { StatusBook } from "../kernel/status.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, PERSIST, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, gainOrbs,
  grantTimedShield, ensureShieldTicker, stacksOn, setStackedStatus, atkForTargeting, STATUS_TICK_TAG,
} from "./betting-shared.ts";

export const OMOIKANE = Object.freeze({
  hpLoss: 0.24, flameCrid: 0.6, orbs: 3, faithCap: 12, faithShield: 0.16, faithShieldTurns: 2,
  assistRatio: 0.2, assistMaxPerAction: 40, assistCapAtk: 24,
});
/** Fire-type shikigami for 『启蒙』 (coordinator list; the KB "火系" party tag is broader and not used). */
export const FIRE_TYPE: ReadonlySet<number> = new Set<number>([601, 592, 255, 205, 602]);
export const ASSIST_TAG = "assist:601_enlightenment";
export const FLAME_ID = "6011_1", FAITH_ID = "6012_1";
const SELF_SHIELD_TAG = "601_03", FAITH_SHIELD_TAG = "601_faith";

const flameDef = () => markDef({ id: FLAME_ID, name: "智识之火", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  dispellable: true, removable: true, desc: "【增益、印记】提升60%暴击伤害（L3）。" }, StatusBook);
const faithDef = () => markDef({ id: FAITH_ID, name: "信念", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  dispellable: false, removable: false,
  desc: "【增益、印记】唯一生效。至多叠加12层，达到上限时移除，并使友方全体获得思金神生命上限16%的护盾（不可驱散），持续2回合。" }, StatusBook);

export const isOmoikane = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "601_02") && !!skillById(e, "601_03");
const allies = (battle: any, e: Entity): Entity[] =>
  (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
export const hasFlame = (e: Entity): boolean => e.statuses.some(s => s.def.id === FLAME_ID);
export const faithOn = (o: Entity): number => stacksOn(o, FAITH_ID, o.id);
const topAtk = (pool: Entity[]): Entity => pool.reduce((a, b) => (atkForTargeting(b) > atkForTargeting(a) ? b : a));

/** 智识之火 on `t` (replaces any earlier copy, e.g. the compiled 1-turn one when the IR patch is not applied). */
export function giveFlame(battle: any, o: Entity, t: Entity, skill: string): void {
  if (!t?.alive) return;
  for (const st of [...t.statuses]) if (st.def.id === FLAME_ID) t.expireStatus(st);
  const def = flameDef();
  t.addStatus(def, o.id, 1, PERSIST, [{ prop: "crid", value: OMOIKANE.flameCrid, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: t.id, status: FLAME_ID, name: def.name, category: def.category, duration: null, ref: FLAME_ID, known: true, skill, note: "crit damage +60%" });
}

/** 智火长明 effects: HP loss, L2 shield, L4 onibi, 智识之火 on the target. */
export async function eternalFlame(battle: any, o: Entity, target: Entity | null, skill: string): Promise<void> {
  if (!o.alive) return;
  const lost = battle.lose(o, o.hp * OMOIKANE.hpLoss);
  for (const sh of (o.shields ?? []) as any[]) {
    if (sh.broken || sh.sourceId !== o.id || !String(sh.id).startsWith("sh_" + SELF_SHIELD_TAG + "_")) continue;
    sh.broken = true;
    battle.trace.push({ t: "SHIELD_EXPIRE", id: o.id, shield: sh.id, remaining: GameMath.display(sh.value), reason: "REPLACED" });
  }
  if (lost > 0) {
    o.addShield({ value: lost, sourceId: o.id, dispellable: false, tag: SELF_SHIELD_TAG });
    battle.trace.push({ t: "SHIELD_APPLY", src: o.id, dst: o.id, value: GameMath.display(lost), base: "hpLost", ratio: 1, skill, reason: "L2：获得失去生命等量的护盾（不可驱散）", duration: null });
  }
  gainOrbs(battle, o, o.teamId, OMOIKANE.orbs, skill);
  const t = target?.alive && target.teamId === o.teamId ? target : null;
  if (t) giveFlame(battle, o, t, skill);
}

/** Target of the cast that just ended (the SKILL_CAST trace of this actor). */
function lastCastTarget(battle: any, o: Entity): Entity | null {
  const tr = battle.trace as any[];
  for (let i = tr.length - 1; i >= 0; i--) {
    const t = tr[i];
    if (t?.t === "SKILL_CAST" && t.actor === o.id) return battle.allEntities().find((e: Entity) => e.id === t.target) ?? null;
  }
  return null;
}

/** +n Faith; at the cap: removed, shields for every ally, L4 extra turn for the top-ATK 智识之火 carrier. */
export function addFaith(battle: any, o: Entity, n: number, why: string): void {
  if (!o.alive) return;
  const next = Math.min(OMOIKANE.faithCap, faithOn(o) + n);
  setStackedStatus(o, faithDef(), next, OMOIKANE.faithCap, o.id, []);
  battle.trace.push({ t: "STACKS", id: o.id, status: FAITH_ID, name: "信念", stacks: next, reason: why });
  if (next < OMOIKANE.faithCap) return;
  setStackedStatus(o, faithDef(), 0, OMOIKANE.faithCap, o.id, []);
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "警醒", effect: "信念达到12层：移除，友方全体获得16%生命上限护盾" });
  const team = allies(battle, o);
  for (const a of team) {
    grantTimedShield(battle, o, a, o.maxHp * OMOIKANE.faithShield, OMOIKANE.faithShieldTurns,
      { tag: FAITH_SHIELD_TAG, skill: "警醒", reason: "信念移除", base: "maxHp", ratio: OMOIKANE.faithShield, dispellable: false });
  }
  const carriers = team.filter(hasFlame);
  if (!carriers.length) return;
  const c = topAtk(carriers);
  grantExtraTurn(battle, c, "警醒·信念移除");
}

const charIdOf = (e: Entity): number => Number((e as any)?.shikigamiId ?? (e?.skills ?? []).find((sk: any) => sk?.ir?.charId)?.ir?.charId);
/** 妖术 = a KB active skill other than the normal attack (*_01); passives (cost −1) and synthetic counter skills
 *  (ids with a suffix, e.g. 220_02c 守护·反击 — a passive-triggered counter, not a cast 妖术) excluded. */
export const isOnmyojutsu = (sk: any): boolean => {
  const id = String(sk?.ir?.id ?? "");
  return !!sk && Number(sk.cost) >= 0 && /^\d+_\d+$/.test(id) && !id.endsWith("_01");
};

/** Per battle: last turn spoiled by an allied 妖术 (by Omoikane id), open attack frames, battle-start ATK. */
interface Frame { actor: number; jutsu: boolean; triggers: number; perTarget: Map<number, number> }
const spoiled = new WeakMap<object, Map<number, number>>();
const frames = new WeakMap<object, Frame[]>();
const startAtk = new WeakMap<object, Map<number, number>>();
const frameStack = (battle: any): Frame[] => {
  const f = frames.get(battle) ?? [];
  frames.set(battle, f);
  return f;
};

/** 『启蒙』 assist after one damage instance (AFTER_DAMAGE). */
async function enlighten(battle: any, o: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  const tag = String(ctx?.input?.skillTag ?? "");
  if (!src || !dst?.alive || !o.alive || src.teamId !== o.teamId || dst.teamId === o.teamId || isSummonUnit(src)) return;
  if (tag === ASSIST_TAG || tag.startsWith("soul:") || tag.startsWith("reflect:") || tag.startsWith(STATUS_TICK_TAG)) return;
  const fs = frameStack(battle), f = fs[fs.length - 1];
  if (!f || f.actor !== src.id || !f.jutsu) return;
  if (!allies(battle, o).some(hasFlame)) return;   // the skill exists only while 智识之火 is on his side
  if (!hasFlame(src) && !FIRE_TYPE.has(charIdOf(src))) return;
  const dealt = Number(ctx?.result?.final ?? 0);
  if (!(dealt > 0) || f.triggers >= OMOIKANE.assistMaxPerAction) return;
  const cap = (startAtk.get(battle)?.get(o.id) ?? o.prop("atk")) * OMOIKANE.assistCapAtk;
  const used = f.perTarget.get(dst.id) ?? 0;
  const amt = Math.min(dealt * OMOIKANE.assistRatio, cap - used);
  if (!(amt > 0)) return;
  f.triggers++;
  f.perTarget.set(dst.id, used + amt);
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "启蒙", effect: "协战：造成该次伤害20%的固定伤害", target: dst.id, ally: src.id, base: GameMath.display(dealt), assist: GameMath.display(amt) });
  await dealDamage(battle, { source: o, target: dst, base: amt, rate: 1, type: DamageType.FIXED, skillTag: ASSIST_TAG });
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isOmoikane(self)) return false;
  if (x?.id === "601_03") { await eternalFlame(battle, self, lastCastTarget(battle, self), x.name); return true; }
  if (x?.id === "601_01") { if (faithActive(battle, self)) addFaith(battle, self, 1, "焰途 L5"); return true; }
  return false;
}

/** 唯一效果: only the first Omoikane of each side runs 警醒 (Faith). */
const faithOwners = new WeakMap<object, Set<number>>();
const faithActive = (battle: any, o: Entity): boolean => !!faithOwners.get(battle)?.has(o.id);

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isOmoikane);
  if (!units.length) return out;
  ensureShieldTicker(battle);   // before the Faith handler: a shield made at an ally's turn end keeps both turns
  // Attack frames for 『启蒙』 (SKILL_START fires for damaging skills only; SKILL_END closes the actor's latest frame).
  ensureGlobalHandler(battle, "betting:601:frame-open", EV.SKILL_START, (ctx: any) => {
    if (ctx?.actor) frameStack(battle).push({ actor: ctx.actor.id, jutsu: isOnmyojutsu(ctx.skill), triggers: 0, perTarget: new Map() });
  });
  ensureGlobalHandler(battle, "betting:601:frame-close", EV.SKILL_END, (ctx: any) => {
    const fs = frameStack(battle);
    const i = fs.map(f => f.actor).lastIndexOf(ctx?.actor?.id);
    if (i >= 0) fs.splice(i, 1);
  });
  const owners = faithOwners.get(battle) ?? new Set<number>();
  faithOwners.set(battle, owners);
  const sides = new Set<number>();
  for (const o of units) {
    const unique = !sides.has(o.teamId);
    sides.add(o.teamId);
    // L5 先机 (智火长明 is an active skill: not a passive, seals do not stop it).
    registerOwnerHandler(battle, "betting:601:first:" + o.id, o.id, EV.BATTLE_START, async () => {
      const pool = allies(battle, o);
      if (!pool.length || !o.alive) return;
      const top = topAtk(pool);
      battle.trace.push({ t: "SUBCAST", actor: o.id, ref: "601_03", skill: "智火长明", target: top.id, clause: "先机：对攻击最高的友方式神施放" });
      await eternalFlame(battle, o, top, "智火长明");
    }, "SELF", { passive: false });
    if (unique) {
      owners.add(o.id);
      const sp = spoiled.get(battle) ?? new Map<number, number>();
      spoiled.set(battle, sp);
      const atk0 = startAtk.get(battle) ?? new Map<number, number>();
      startAtk.set(battle, atk0);
      if (!atk0.has(o.id)) atk0.set(o.id, o.prop("atk"));
      registerOwnerHandler(battle, "betting:601:jutsu:" + o.id, o.id, EV.SKILL_END, (ctx: any) => {
        const a: Entity | undefined = ctx?.actor;
        if (!a || a.teamId !== o.teamId || isSummonUnit(a) || !isOnmyojutsu(ctx?.skill)) return;
        sp.set(o.id, battle.turn);
      }, "ALL");
      registerOwnerHandler(battle, "betting:601:faith:" + o.id, o.id, EV.TURN_END, (ctx: any) => {
        if (!ctx?.actor || (ctx.type && ctx.type !== "NORMAL" && ctx.type !== "NEW_TURN")) return;
        if (sp.get(o.id) === battle.turn) return;   // an ally cast a 妖术 during this turn
        addFaith(battle, o, 1, "每经过1个回合 (actor " + ctx.actor.id + ")");
      }, "ALL");
      registerOwnerHandler(battle, "betting:601:enlighten:" + o.id, o.id, EV.AFTER_DAMAGE, (ctx: any) => enlighten(battle, o, ctx), "ALL");
    }
    out.push({ entityId: o.id, mechanic: "智火长明 (−24% current HP, equal undispellable shield, +3 onibi, 智识之火 +60% crit damage until dispelled, L5 先机)"
      + (unique ? " · 警醒 Faith (+1 per turn with no allied 妖术 / 焰途, cap 12 ⇒ 16% max-HP shields 2 turns + extra turn for the top-ATK carrier) · 『启蒙』 assist (20% fixed, 40 per action, 2400% start ATK per target per action)" : " · 警醒 inactive (唯一效果: another Omoikane on this side)")
      + " · KB AI (always 3技能)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "601_03": { note: "智火长明: HP loss, L2 shield, L4 onibi and a persistent 智识之火 (+60% crit damage, additive) run by betting-omoikane.ts (compiled 1-turn RATE buff removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  afterCast,
  install,
};
