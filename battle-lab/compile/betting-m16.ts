// compile/betting-m16.ts — match-16 kits (2026-11-24h), MAX (betting) mode only.
//
// The match-16 kits plug into betting-mechanics.ts through the match-7 hub (betting-m7.ts appends M16_KITS to its own
// list, so every BettingKit hook is dispatched the same way):
//   天火命铃彦姬 Ignis Suzuhikohime 602 (betting-suzuhiko602.ts) / Omoikane 601 (betting-omoikane.ts).
// Every kit checks `bettingActive()` and its own unit (skill ids) itself. In BASE mode nothing here is consulted.
import type { BettingKit } from "./betting-m7.ts";
import { KIT as SUZU602 } from "./betting-suzuhiko602.ts";
import { KIT as OMOIKANE } from "./betting-omoikane.ts";

export const M16_KITS: readonly BettingKit[] = Object.freeze([SUZU602, OMOIKANE]);
