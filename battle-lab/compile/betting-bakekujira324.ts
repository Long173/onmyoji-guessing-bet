// compile/betting-bakekujira324.ts — 化鲸 (SR 324, Bakekujira) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 324_01..324_03 (+ upgrade lines), tips_3242 齿甲 (Tooth Armor) / tips_3243 体甲 (Body
// Armor), tips_10 / 7 / 18; data/kb/en-text.json; data/kb/ai.json row 324; the duel note (duiyi.json). vdlonmyoji hero/324: same
// text, its awakened Tooth Armor line (先机) is already in the KB. kamigame.jp 陰陽師/式神/化鯨 (JP server, older kit version,
// read 2026-12-24) for what the KB leaves open: Tooth Armor also fires after a counterattack and when the bearer is controlled,
// never after a Challenge / assist; each armor exists once at a time, giving it to another ally removes the old one.
// Before this module: 水袭 only dealt its 105%, 齿甲 was an immediate 12% ATK true hit, 体甲 healed 6% twice at the cast; no
// armor, bar gain, 先机 or Challenge existed.
//   水袭 Water Assault (324_01) · 105% ATK (L5); every ally with Body Armor is healed for the damage dealt; then 1 ally with Tooth
//        Armor (another ally before herself) is Challenged: basic attack on the same target.
//   齿甲 Tooth Armor (324_02, 2 onibi — L5) · on herself and the target ally, 3 triggers. After the bearer acts: true damage to
//        every enemy, 15% (L4) of its max HP, at most 100% of the bearer's ATK, no souls / passives of the bearer or the enemies.
//        先机: she and the other ally with the highest ATK get both armors.
//   体甲 Body Armor (324_03, 2 onibi — L5) · on herself and the target ally, 3 triggers; heals every ally 10% (L5) of her max HP.
//        A crit on the bearer deals 50% less (1 trigger); before the bearer's turn it is healed 10% of her max HP.
//   Either armor: +20% bar after the bearer's turn (one time with both).
//   AI (hand-written, KB rows) · an ally below 40% HP => 体甲; no ally with Tooth Armor => 齿甲; otherwise (or onibi short) 水袭.
//        Targets (hand-written, the KB rows did not compile): highest ATK / lowest HP ratio among the other allies.
// Readings (unverified — listed in the coverage note):
//   · The armors outlive her (the text ties them to 3 triggers only); a recast restarts the 3 triggers.
//   · The bearer is the source of the whale's damage (its ATK is the cap, its souls are the ones excluded).
//   · The turn that spends the last trigger still gives the +20% bar.
//   · A cast on herself in her turn already fires at the end of that turn.
//   · Only crits spend Body Armor (the heal does not); one trigger per crit hit; the whole crit hit is halved.
//   · "治疗生命上限" of the cast heal = her max HP. The armors are special mechanics: neither dispellable nor removable.
//   · She can Challenge herself when nobody else has Tooth Armor; a Challenge never starts another of hers.
//   · Follow-up casts other than counterattacks do not fire Tooth Armor (the engine cannot tell them from assists).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  targetableFoes, shiftBar, entityById, atkForTargeting, STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";

export const BAKEKUJIRA = Object.freeze({
  basicRatio: 105, triggers: 3, whaleHp: 0.15, whaleCapAtk: 1, bar: 0.2, heal: 0.1, critCut: 0.5, aiHp: 0.4,
});
export const TOOTH_ID = "bet:tips_3242", BODY_ID = "bet:tips_3243";
const TOOTH = "齿甲", BODY = "体甲", BASIC = "水袭";
const WHALE_TAG = STATUS_TICK_TAG + "324";

const toothDef = () => markDef({ id: TOOTH_ID, name: TOOTH, category: StatusCategory.COMMON_MARK,
  desc: "化鲸特殊机制，触发3次后消失。携带者行动后对敌方全体造成生命上限15%真实伤害（不超过携带者攻击100%）；回合结束后增加20%行动条，不与体甲叠加。" }, StatusBook);
const bodyDef = () => markDef({ id: BODY_ID, name: BODY, category: StatusCategory.COMMON_MARK,
  desc: "化鲸特殊机制，触发3次后消失。受到的暴击伤害降低50%；行动前治疗化鲸生命上限10%；回合结束后增加20%行动条，不与齿甲叠加。" }, StatusBook);

export const isBakekujira = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "324_02") && !!skillById(e, "324_03");
export const hasTooth = (e: Entity): boolean => stacksOn(e, TOOTH_ID) > 0;
export const hasBody = (e: Entity): boolean => stacksOn(e, BODY_ID) > 0;
const livingAllies = (battle: any, k: Entity): Entity[] =>
  (battle.teams[k.teamId].members as Entity[]).filter(e => e.alive && !isSummonUnit(e));

// ───────────────────────── the armors ─────────────────────────

/** Gives one armor (3 triggers) to her and `ally`; any other ally loses it (one bearer besides herself). */
export function grantArmor(battle: any, k: Entity, ally: Entity | undefined, id: string): void {
  const def = id === TOOTH_ID ? toothDef() : bodyDef();
  const bearers = new Set<Entity>(ally?.alive && ally.teamId === k.teamId ? [k, ally] : [k]);
  // Casting on herself alone moves nothing.
  if (bearers.size > 1) for (const e of battle.teams[k.teamId].aliveAll() as Entity[]) {
    if (!bearers.has(e)) setStackedStatus(e, def, 0, BAKEKUJIRA.triggers, k.id, []);
  }
  for (const e of bearers) {
    setStackedStatus(e, def, BAKEKUJIRA.triggers, BAKEKUJIRA.triggers, k.id, []);
    battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: e.id, status: id, name: def.name, category: def.category, known: true, stacks: BAKEKUJIRA.triggers, skill: def.name });
  }
}
const armorOf = (e: Entity, id: string) => e.statuses.find(s => s.def.id === id);

/** Uses up one trigger of `id` on `e`. */
function spend(battle: any, e: Entity, id: string): void {
  const st = armorOf(e, id);
  if (!st) return;
  const left = setStackedStatus(e, st.def, st.stacks - 1, BAKEKUJIRA.triggers, st.sourceId, []);
  battle.trace.push({ t: "STACKS", id: e.id, status: id, name: st.def.name, stacks: left, skill: st.def.name, reason: "触发" });
}

/** Whale damage on `v` for a Tooth Armor bearer (before modifiers). */
export const whaleDamage = (bearer: Entity, v: Entity): number =>
  Math.min(v.maxHp * BAKEKUJIRA.whaleHp, bearer.prop("atk") * BAKEKUJIRA.whaleCapAtk);

/** Runs `fn` with the souls and passives of the bearer and of its enemies silenced. */
async function withoutReactions(battle: any, bearer: Entity, fn: () => Promise<void>): Promise<void> {
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => {
    const isSilenced = id === bearer.id || (id !== 0 && battle.teamOf(id) !== bearer.teamId);
    return isSilenced ? { passive: true, soul: true } : prev?.(id) ?? { passive: false, soul: false };
  };
  try { await fn(); } finally { bus.suppressProvider = prev; }
}

/** Tooth Armor trigger: the whale hits every enemy. */
async function whale(battle: any, bearer: Entity): Promise<void> {
  if (!bearer.alive || !hasTooth(bearer)) return;
  const foes = targetableFoes(battle, bearer);
  if (!foes.length) return;
  spend(battle, bearer, TOOTH_ID);
  battle.trace.push({ t: "PASSIVE_PROC", actor: bearer.id, skill: TOOTH, effect: "行动后：巨鲸攻击敌方全体" });
  await withoutReactions(battle, bearer, async () => {
    for (const v of foes) {
      if (v.alive) await dealDamage(battle, { source: bearer, target: v, base: whaleDamage(bearer, v), rate: 1, type: DamageType.TRUE, skillTag: WHALE_TAG, noSoul: true });
    }
  });
}

/** End of a bearer's own turn: whale, then +20% bar (once with both armors). */
async function onTurnEnd(battle: any, e: Entity | undefined): Promise<void> {
  if (!e?.alive) return;
  const armor = hasTooth(e) ? TOOTH : hasBody(e) ? BODY : null;
  await whale(battle, e);
  if (armor && e.alive) shiftBar(battle, e, BAKEKUJIRA.bar, armor);
}

/** Start of a bearer's own turn: Body Armor heals 10% of her max HP. */
async function onTurnStart(battle: any, e: Entity | undefined): Promise<void> {
  const st = e?.alive ? armorOf(e, BODY_ID) : undefined;
  const k = st ? entityById(battle, st.sourceId) : null;
  if (e && k) await battle.heal(k, e, k.maxHp * BAKEKUJIRA.heal, { crit: false });
}

function softenCrit(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (ctx?.cancelled || !v?.alive || !res?.isCrit || !(Number(res.final) > 0) || !hasBody(v)) return;
  res.final *= 1 - BAKEKUJIRA.critCut;
  spend(battle, v, BODY_ID);
}

const COUNTER_WRAPPED = new WeakSet<object>();
/** A counterattack is an action of the bearer: Tooth Armor fires after it. */
function trackCounters(battle: any): void {
  if (COUNTER_WRAPPED.has(battle)) return;
  COUNTER_WRAPPED.add(battle);
  const orig = battle.counterAttack.bind(battle);
  battle.counterAttack = async (defender: Entity, attackerId: number): Promise<boolean> => {
    const done = await orig(defender, attackerId);
    if (done && bettingActive()) await whale(battle, defender);
    return done;
  };
}

// ───────────────────────── Water Assault ─────────────────────────

/** Bakekujiras whose Challenge is running (it never starts another one). */
const challenging = new WeakSet<Entity>();

async function challenge(battle: any, k: Entity, target: Entity): Promise<void> {
  if (!k.alive || !target.alive || challenging.has(k)) return;
  const able = livingAllies(battle, k).filter(a => hasTooth(a) && !isActionPrevented(a.statusDefs()));
  const others = able.filter(a => a.id !== k.id);
  const ally = others.length > 1 ? battle.rng.pick(others) as Entity : others[0] ?? able[0];
  const basic = ally?.skills.find((s: any) => Number(s.cost) === 0);
  if (!ally || !basic) return;
  battle.trace.push({ t: "CHALLENGE", src: k.id, actor: ally.id, target: target.id, skill: BASIC });
  challenging.add(k);
  try { await battle.runPseudoTurn(ally, TurnType.PSEUDO_TURN, { skill: basic, target }); } finally { challenging.delete(k); }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "324_01") return null;
  return {
    kind: "BAKEKUJIRA324_WATER",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? BAKEKUJIRA.basicRatio) / 100;
      const res = await battle.withinResolution({ id: "HIT:" + (x.name ?? BASIC) + "#1", type: "HIT" }, () =>
        battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null));
      const dealt = Number(res?.applied ?? 0) + Number(res?.absorbed ?? 0);
      if (dealt > 0) for (const a of livingAllies(battle, k)) if (hasBody(a)) await battle.heal(k, a, dealt, { crit: false });
      await challenge(battle, k, v);
    },
  };
}

// ───────────────────────── casts ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || (x?.id !== "324_02" && x?.id !== "324_03") || !isBakekujira(self)) return false;
  grantArmor(battle, self, target, x.id === "324_02" ? TOOTH_ID : BODY_ID);
  if (x.id === "324_03") for (const a of livingAllies(battle, self)) await battle.heal(self, a, self.maxHp * BAKEKUJIRA.heal, { crit: false });
  return true;
}

/** KB AI row 324. */
function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isBakekujira(k)) return null;
  const canCast = (sk: any): boolean => !!sk && battle.teams[k.teamId].orbs.canPay(costOf(sk));
  const tooth = skillById(k, "324_02"), body = skillById(k, "324_03"), basic = skillById(k, "324_01");
  const allies = livingAllies(battle, k);
  if (allies.some(a => a.hp / a.maxHp < BAKEKUJIRA.aiHp) && canCast(body)) return { skill: body, rule: "化鲸: 友方血量低于40% → 体甲 (KB AI)" };
  const isToothUp = allies.some(hasTooth);
  if (!isToothUp && canCast(tooth)) return { skill: tooth, rule: "化鲸: 全体均无齿甲 → 齿甲 (KB AI)" };
  return basic ? { skill: basic, rule: "化鲸: " + (isToothUp ? "友方存在齿甲" : "鬼火不足") + " → 水袭 (KB AI)" } : null;
}

/** KB target rows (she always gets the armor herself; `cands` = the other living allies, or her alone). */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || (x?.id !== "324_02" && x?.id !== "324_03") || !isBakekujira(self) || !cands.length) return null;
  const isTooth = x.id === "324_02";
  const score = (e: Entity): number => (isTooth ? atkForTargeting(e) : -e.hp / e.maxHp);
  return {
    target: cands.reduce((best, e) => (score(e) > score(best) ? e : best)),
    rule: isTooth ? "化鲸: 齿甲 → 攻击最高的友方 (KB AI)" : "化鲸: 体甲 → 生命比例最低的友方 (KB AI)",
  };
}

// ───────────────────────── install ─────────────────────────

/** 先机: both armors on her and the other ally with the highest ATK. */
function upperHand(battle: any, k: Entity): void {
  const best = livingAllies(battle, k).filter(a => a.id !== k.id)
    .reduce<Entity | undefined>((b, a) => (!b || atkForTargeting(a) > atkForTargeting(b) ? a : b), undefined);
  grantArmor(battle, k, best, TOOTH_ID);
  grantArmor(battle, k, best, BODY_ID);
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isBakekujira);
  if (!units.length) return [];
  trackCounters(battle);
  ensureGlobalHandler(battle, "betting:324:turn-start", EV.TURN_START, (ctx: any) => onTurnStart(battle, ctx?.actor));
  ensureGlobalHandler(battle, "betting:324:turn-end", EV.TURN_END, (ctx: any) => onTurnEnd(battle, ctx?.actor));
  ensureGlobalHandler(battle, "betting:324:crit", EV.BEFORE_DAMAGE, (ctx: any) => softenCrit(battle, ctx));
  return units.map(k => {
    registerOwnerHandler(battle, "betting:324:upper-hand:" + k.id, k.id, EV.BATTLE_START, () => upperHand(battle, k), "SELF", { passive: false });
    return { entityId: k.id, mechanic: "先机 both armors (self + highest ATK ally) · 齿甲 3 × whale 15% max HP true (≤100% bearer ATK) after the bearer acts · 体甲 3 × crit −50%, pre-turn heal 10% · +20% bar per turn · 水袭 105%, heals Body Armor allies, Challenge · KB AI (hand-written)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "324_02": { note: "齿甲: armor, whale damage and 先机 run in betting-bakekujira324.ts (compiled immediate 12% ATK true hit removed); targets one ally", patch: { damage: [], targeting: ["友方目标"] } },
    "324_03": { note: "体甲: armor, cast heal and pre-turn heal run in betting-bakekujira324.ts (compiled 6% + 6% cast heals removed); targets one ally", patch: { heal: [], targeting: ["友方目标"] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
