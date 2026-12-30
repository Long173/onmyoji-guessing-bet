// compile/betting-ittanmomen320.ts — 一反木绵 (SR 320, Global "Ittan-momen") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 320_01..320_03 (+ upgrade lines), buffs.json 3201_1 / 3202_1, tips.json 3202 (束缚),
// vdlonmyoji hero 320 (no sub-skill; its awakened 雪织 text is the KB text, no line missing), KB AI row 320, duiyi.json
// ("开局先放二，所有敌方生命大于30%，对无缠绕目标施放三；存在敌方少于30%则攻击该对象").
// Before this module both debuffs were inert, 缠绕 vanished at the end of her own turn, 雪织 stole effect hit from every
// enemy for one turn, 绯夜散华 never hit the bound target nor refunded onibi, and the AI never cast it.
//   缠击 (320_01)            · 120% ATK (L4), 100% base chance 纠缠阻碍: damage dealt -15%, 2 bearer turns (L5).
//   雪织 (320_02, 1 onibi)   · target not bound: 80% ATK, then 束缚 with 3 缠绕. One bound target at a time (a new one drops the
//        old layers); no layer left = no longer bound. The bound target has -25 SPD and gets +1 layer at each of its turn
//        ends. While bound, 40% of its effect hit, effect RES and crit are moved to Ittan-momen (L5).
//        Target already bound: uses up every layer, 185% ATK +36% per layer (L4).
//        Normal attack damage taken by Ittan-momen: -1 layer. Defeating the bound enemy: the stolen stats are kept for good.
//   绯夜散华 (320_03, 3 onibi) · 45% x3 + 209% ATK (L4) on the target and on the bound target (once if they are the same), then
//        +1 layer on the bound target. L5: only 1 target attacked ⇒ 2 onibi back.
//   AI (hand-written, KB rows + duel note) · an enemy below 30% HP ⇒ 绯夜散华 on the lowest one; else no enemy has 缠绕 ⇒ 雪织;
//        else 绯夜散华 on an enemy without 缠绕; onibi short ⇒ 缠击 (an enemy below 20% HP, else one without 纠缠阻碍).
// Readings (unverified — listed in the coverage note):
//   · -25 SPD is flat, not per layer; 缠绕 has no layer cap and no duration; "回合结束时" = the bound target's own turn end.
//   · The steal moves 40% OF the target's current value (engine rule for 偷取), measured when the bind lands.
//   · 缠绕 is contested by effect RES (3 layers at once); the +1 layers are not contested.
//   · +36% per layer = percentage points of ATK (3 layers: 293%). The layers are gone before that hit.
//   · -1 layer per normal-attack damage instance (counters and assists included), not sealed by passive suppression.
//   · "击败被束缚的敌方": Ittan-momen must land the defeat; the stats kept are the ones stolen by the bind. The enemy does not get
//     them back if revived. Any other end of the bind (dispel, other killer, Ittan-momen defeated) returns them.
//   · KB target rules without a tie-break: random among the preferred enemies.
//   · Enemy below 30% HP but not enough onibi for 绯夜散华 ⇒ 缠击 (the 雪织 row only applies when every enemy is above 30%).
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, ensureGlobalHandler, foeUnits, gainOrbs, isSummonUnit, markDef, PERSIST, registerOwnerHandler,
  skillById, STATUS_TICK_TAG, untargetableInBetting,
} from "./betting-shared.ts";
import { currentSkillOf, installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";
import { isReflectDamage } from "./betting-hitotsume.ts";

export const ITTAN = Object.freeze({
  basic: 120, hinder: -0.15, hinderTurns: 2,
  bind: 80, layers: 3, bindSpd: -25, steal: 0.4, burst: 185, perLayer: 36,
  bloom: Object.freeze([45, 45, 45, 209]), refund: 2,
  aiBloomHp: 0.3, aiBasicHp: 0.2,
});
/** Own ids: the KB definitions are inert and expire on the source's turns. */
export const HINDER_ID = "bet:3201_1", TANGLE_ID = "bet:3202_1", STOLEN_ID = "bet:320_stolen", KEPT_ID = "bet:320_kept", LOST_ID = "bet:320_lost";
const BASIC_ID = "320_01", BIND_ID = "320_02", BLOOM_ID = "320_03";
const BIND = "雪织";
const STOLEN_PROPS = Object.freeze(["efh", "efr", "cri"]);

type Fixed = { prop: string; value: number; mode: "FIXED" };

const hinderDef = () => markDef({ id: HINDER_ID, name: "纠缠阻碍", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true,
  durationPolicy: "TARGET_TURN", desc: "【减益、状态】降低15%伤害。" }, StatusBook);
const tangleDef = () => markDef({ id: TANGLE_ID, name: "缠绕", category: StatusCategory.DEBUFF_MARK, dispellable: true, removable: true,
  desc: "【减益、印记】越缠越紧…被束缚目标降低25点速度，并在回合结束时，自动增加1层。" }, StatusBook);
const stolenDef = () => markDef({ id: STOLEN_ID, name: "束缚·偷取", category: StatusCategory.COMMON_MARK,
  desc: "束缚期间，偷取目标40%效果命中、效果抵抗、暴击。" }, StatusBook);
const keptDef = () => markDef({ id: KEPT_ID, name: "永久偷取", category: StatusCategory.COMMON_MARK,
  desc: "击败被束缚的敌方时，永久偷取其属性，直到回目结束。" }, StatusBook);
const lostDef = () => markDef({ id: LOST_ID, name: "被永久偷取", category: StatusCategory.COMMON_MARK,
  desc: "被束缚时遭击败，属性被永久偷取，直到回目结束。" }, StatusBook);

export const isIttan = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BIND_ID) && !!skillById(e, BLOOM_ID);

// ───────────────────────── 束缚 / 缠绕 ─────────────────────────

const tangleOn = (v: Entity, owner: Entity): any => v.statuses.find(s => s.def.id === TANGLE_ID && s.sourceId === owner.id) ?? null;
const isTangled = (v: Entity): boolean => v.statuses.some(s => s.def.id === TANGLE_ID);
export const layersOn = (v: Entity, owner: Entity): number => tangleOn(v, owner)?.stacks ?? 0;
/** The living enemy she binds, or null. */
export const boundBy = (battle: any, owner: Entity): Entity | null => foeUnits(battle, owner).find(v => tangleOn(v, owner)) ?? null;

const stolenStatus = (owner: Entity): any => owner.statuses.find(s => s.def.id === STOLEN_ID) ?? null;

/** Ends the bind on `v`; the stolen stats go back. */
function release(battle: any, owner: Entity, v: Entity | null, reason: string): void {
  const st = v ? tangleOn(v, owner) : null;
  if (v && st && v.expireStatus(st)) {
    battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: TANGLE_ID, name: "缠绕", reason });
    battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: v, status: TANGLE_ID, name: "缠绕", reason }, v.id, v.teamId);
  }
  const gain = stolenStatus(owner);
  if (gain) owner.expireStatus(gain);
}

function addLayers(battle: any, owner: Entity, v: Entity, n: number, reason: string): void {
  const st = tangleOn(v, owner);
  if (!st) return;
  const before = st.stacks;
  if (before + n <= 0) { release(battle, owner, v, reason); return; }
  st.stacks = before + n;   // the effects are flat: only the count changes
  battle.trace.push({ t: "STACKS", id: v.id, status: TANGLE_ID, name: "缠绕", before, stacks: st.stacks, skill: BIND, reason, ref: "buff_3202_1" });
}

async function bind(battle: any, owner: Entity, v: Entity): Promise<void> {
  const stolen: Fixed[] = STOLEN_PROPS
    .map(prop => ({ prop, value: Math.max(0, Number(v.prop(prop as any)) || 0) * ITTAN.steal, mode: "FIXED" as const }))
    .filter(s => s.value > 0);
  const taken: Fixed[] = stolen.map(s => ({ ...s, value: -s.value }));
  const old = boundBy(battle, owner);
  const landed = await applyContested(battle, owner, v, tangleDef(), null, PERSIST,
    [{ prop: "spd", value: ITTAN.bindSpd, mode: "FIXED" }, ...taken], { skill: BIND, ref: "3202_1", stacks: ITTAN.layers, cap: PERSIST });
  if (!landed) return;
  release(battle, owner, old, "NEW_TARGET");
  if (!stolen.length) return;
  owner.addStatus(stolenDef(), owner.id, 1, PERSIST, stolen, 1);
  for (const s of stolen) battle.trace.push({ t: "STAT_STEAL", src: owner.id, dst: v.id, prop: s.prop, toTarget: s.value, toActor: s.value, skill: BIND });
}

/** 缠绕 can leave by a dispel or another kit: the stolen stats go with it. */
function syncBind(battle: any, owner: Entity): void {
  if (stolenStatus(owner) && !boundBy(battle, owner)) release(battle, owner, null, "BIND_GONE");
}

function onDeath(battle: any, owner: Entity, ctx: any): void {
  const v: Entity = ctx.target;
  if (v === owner) { release(battle, owner, boundBy(battle, owner), "OWNER_DEFEATED"); return; }
  if (!tangleOn(v, owner)) return;
  const gain = stolenStatus(owner);
  const kept: Fixed[] = ctx.killerId === owner.id && gain ? gain.effects.map((f: any) => ({ prop: f.prop, value: f.value, mode: "FIXED" as const })) : [];
  release(battle, owner, v, "DEFEATED");
  if (!kept.length) return;
  owner.addStatus(keptDef(), owner.id, 1, PERSIST, kept);
  v.addStatus(lostDef(), owner.id, 1, PERSIST, kept.map(k => ({ ...k, value: -k.value })));
  battle.trace.push({ t: "PASSIVE_PROC", actor: owner.id, skill: BIND, effect: "击败被束缚的敌方 ⇒ 永久偷取其属性", target: v.id });
}

/** Damage of a normal attack (a cast that fell back to the normal attack still runs under its own name). */
function isBasicDamage(battle: any, ctx: any): boolean {
  const { input, result } = ctx;
  const tag = String(input.skillTag ?? "");
  if (input.type !== DamageType.NORMAL || !(result?.final > 0) || tag.startsWith("soul:") || tag.startsWith(STATUS_TICK_TAG) || isReflectDamage(ctx)) return false;
  const sk = currentSkillOf(battle, input.source);
  return !!sk && (/_01$/.test(String(sk.ir?.id ?? "")) || castRecordOf(input.source, sk.name)?.fellBack === true);
}

function onDamageTaken(battle: any, owner: Entity, ctx: any): void {
  if (ctx?.input?.target?.id !== owner.id || !ctx.input.source || ctx.input.source.teamId === owner.teamId) return;
  const v = boundBy(battle, owner);
  if (v && isBasicDamage(battle, ctx)) addLayers(battle, owner, v, -1, "BASIC_ATTACK_TAKEN");
}

// ───────────────────────── skills ─────────────────────────

async function strike(battle: any, self: Entity, name: string, n: number, victims: readonly Entity[], ratio: number): Promise<void> {
  await battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" }, async () => {
    for (const v of victims) if (self.alive && v.alive) await battle.damage(self, v, self.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null);
  });
}

async function basic(battle: any, self: Entity, v: Entity, name: string): Promise<void> {
  await strike(battle, self, name, 1, [v], ITTAN.basic);
  // addStatus appends the effects it receives: a refresh keeps the single -15%.
  const has = v.statuses.some(s => s.def.id === HINDER_ID && s.sourceId === self.id);
  await applyContested(battle, self, v, hinderDef(), 1, ITTAN.hinderTurns + (inOwnTurn(battle, v) ? 1 : 0),
    has ? [] : [{ prop: "dmgDealtB", value: ITTAN.hinder, mode: "FIXED" }], { skill: name, ref: "3201_1" });
}

async function snowWeave(battle: any, self: Entity, v: Entity, name: string): Promise<void> {
  const layers = layersOn(v, self);
  if (layers > 0) {
    release(battle, self, v, "CONSUMED");
    await strike(battle, self, name, 1, [v], ITTAN.burst + ITTAN.perLayer * layers);
    return;
  }
  await strike(battle, self, name, 1, [v], ITTAN.bind);
  if (self.alive && v.alive) await bind(battle, self, v);
}

async function nightBloom(battle: any, self: Entity, v: Entity, name: string, hurt: Entity[]): Promise<void> {
  const bound = boundBy(battle, self);
  const victims = bound && bound !== v && !untargetableInBetting(bound) ? [v, bound] : [v];
  if (victims.length > 1) hurt.push(victims[1]);
  for (const [i, ratio] of ITTAN.bloom.entries()) await strike(battle, self, name, i + 1, victims, ratio);
  const still = boundBy(battle, self);
  if (still) addLayers(battle, self, still, 1, "CRIMSON_NIGHT_BLOOM");
  if (victims.length === 1) gainOrbs(battle, self, self.teamId, ITTAN.refund, name);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || ![BASIC_ID, BIND_ID, BLOOM_ID].includes(x?.id)) return null;
  return {
    kind: "ITTAN320",
    run: async (battle, self, hurt, primary) => {
      if (!primary?.alive) return;
      if (!hurt.includes(primary)) hurt.push(primary);
      if (x.id === BASIC_ID) await basic(battle, self, primary, x.name);
      else if (x.id === BIND_ID) await snowWeave(battle, self, primary, x.name);
      else await nightBloom(battle, self, primary, x.name, hurt);
    },
  };
}

// ───────────────────────── AI ─────────────────────────

const BATTLE_OF = new WeakMap<Entity, any>();
const hpRatio = (e: Entity): number => e.hp / e.maxHp;
const lowest = (pool: readonly Entity[]): Entity => pool.reduce((a, b) => (hpRatio(b) < hpRatio(a) ? b : a));
const pickable = (battle: any, self: Entity): Entity[] => foeUnits(battle, self).filter(v => !untargetableInBetting(v));

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isIttan(self)) return null;
  const hit = skillById(self, BASIC_ID), weave = skillById(self, BIND_ID), bloom = skillById(self, BLOOM_ID);
  const can = (sk: any): boolean => !(costOf(sk) > 0) || battle.teams[self.teamId].orbs.canPay(costOf(sk));
  const foes = pickable(battle, self);
  const isLow = foes.some(v => hpRatio(v) < ITTAN.aiBloomHp);
  if (isLow && can(bloom)) return { skill: bloom, rule: "一反木绵: 敌方单位血量低于30% → 绯夜散华 (KB AI)" };
  if (!isLow && !foes.some(isTangled) && can(weave)) return { skill: weave, rule: "一反木绵: 敌方全体均没有缠绕 → 雪织 (KB AI)" };
  if (!isLow && foes.some(isTangled) && can(bloom)) return { skill: bloom, rule: "一反木绵: 存在敌方单位拥有缠绕 → 绯夜散华 (KB AI)" };
  return hit ? { skill: hit, rule: "一反木绵: 鬼火不足 → 缠击" } : null;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || ![BASIC_ID, BIND_ID, BLOOM_ID].includes(x?.id) || !isIttan(self)) return null;
  const battle = BATTLE_OF.get(self);
  const pool = cands.filter(v => v.alive && v.teamId !== self.teamId);
  if (!battle || !pool.length) return null;
  const isBasic = x.id === BASIC_ID;
  const limit = isBasic ? ITTAN.aiBasicHp : ITTAN.aiBloomHp;
  const low = pool.filter(v => hpRatio(v) < limit);
  if (low.length) return { target: lowest(low), rule: `一反木绵: 优先选择血量低于${isBasic ? 20 : 30}%的单位 (KB AI, duel note)` };
  const free = pool.filter(v => (isBasic ? !v.hasStatus(HINDER_ID) : !isTangled(v)));
  const from = free.length ? free : pool;
  battle.rng.expect("ittan320_target");
  return { target: battle.rng.pick(from) ?? from[0], rule: `一反木绵: 优先选择没有${isBasic ? "纠缠阻碍" : "缠绕"}的单位 (KB AI)` };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isIttan);
  if (units.length) installTurnTracker(battle);
  for (const o of units) {
    BATTLE_OF.set(o, battle);
    // Rules of an active skill: passive suppression does not stop them.
    for (const code of [EV.STATUS_REMOVE, EV.STATUS_EXPIRE, EV.SKILL_START, EV.TURN_START]) {
      ensureGlobalHandler(battle, "betting:320:sync:" + code + ":" + o.id, code, () => syncBind(battle, o));
    }
    ensureGlobalHandler(battle, "betting:320:turn-end:" + o.id, EV.TURN_END, ctx => {
      if (ctx?.actor?.alive && tangleOn(ctx.actor, o)) addLayers(battle, o, ctx.actor, 1, "TURN_END");
      syncBind(battle, o);
    });
    ensureGlobalHandler(battle, "betting:320:death:" + o.id, EV.DEATH, ctx => { if (ctx?.target) onDeath(battle, o, ctx); });
    registerOwnerHandler(battle, "betting:320:basic-taken:" + o.id, o.id, EV.AFTER_DAMAGE, ctx => onDamageTaken(battle, o, ctx), "ALL", { passive: false });
  }
  return units.map(o => ({
    entityId: o.id,
    mechanic: "束缚 one enemy: 缠绕 (3 layers, +1 per own turn end, -1 per normal attack Ittan-momen takes), -25 SPD, 40% effect hit / RES / crit stolen, kept for good if she defeats it · 绯夜散华 also hits the bound enemy, 2 onibi back on a single target",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BASIC_ID]: { note: "缠击: 纠缠阻碍 (-15% damage, 2 bearer turns) is applied by betting-ittanmomen320.ts", patch: { statusRefConditionOnly: [0] } },
    [BIND_ID]: { note: "雪织: 束缚, 缠绕 and the steal (bound target only) run in betting-ittanmomen320.ts", patch: { statusRefConditionOnly: [0, 1, 2], steals: [] } },
    [BLOOM_ID]: { note: "绯夜散华: hits on the target and the bound target, +1 缠绕 and the onibi refund run in betting-ittanmomen320.ts", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  ruleSkill,
  target,
  install,
};
