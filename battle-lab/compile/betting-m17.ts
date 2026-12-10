// compile/betting-m17.ts — match-17 kits (2026-11-24i), MAX (betting) mode only.
//
// The match-17 kits plug into betting-mechanics.ts through the match-7 hub (betting-m7.ts appends M17_KITS to its own
// list, so every BettingKit hook is dispatched the same way).
// Every kit checks `bettingActive()` and its own unit (skill ids) itself. In BASE mode nothing here is consulted.
import type { BettingKit } from "./betting-m7.ts";
// KIT-IMPORTS
import { KIT as HOTARUGUSA } from "./betting-hotarugusa.ts";
import { KIT as MIKETSU } from "./betting-miketsu.ts";
import { KIT as MOMIJI231 } from "./betting-momiji231.ts";
import { KIT as VAMPIRA599 } from "./betting-vampira599.ts";

export const M17_KITS: readonly BettingKit[] = Object.freeze([
  // KIT-LIST
  HOTARUGUSA, MIKETSU,
  MOMIJI231, VAMPIRA599,
]);
