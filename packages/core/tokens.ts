/**
 * The game's tokens an event may pay every attendee (issue #325), and what each is worth in the budgets.
 *
 * A token is a row of the game's own tables, never a new item: the live-event badges of
 * `datatables/collection/collection.tab`, and the holiday currencies of `datatables/item/master_item/master_item.tab`
 * (each stacks and cannot be traded: `object.autostack`, `item.special.nomove`). The gear tokens are listed so that they
 * can be refused: they buy gear with stats from the game's vendors, which is what the reward table protects.
 *
 * Each worth is data here, read by `creditValue` (budget.ts), the event's check and the pages: change a number in this
 * table and every budget counts it so. The numbers are the research's on issue #325 (owner's question 3, recommended:
 * 100 for a holiday coin, 1,000 for a badge); every other object still counts `ITEM_VALUE`.
 *
 * Pure: no I/O.
 */
import type { Holiday } from "./holidays.js";

export type TokenKind = "badge" | "static_item";

export interface EventToken {
  kind: TokenKind;
  /** The game's name: a badge's collection slot, or a static item's row. */
  name: string;
  /** What a person reads. */
  label: string;
  /** What one is counted as in the budgets, in credits' worth. */
  worth: number;
  /** A holiday currency: paid only by an event that runs this holiday (its `data.holiday`), so only while it runs. */
  holiday?: Holiday;
}

/** A holiday currency's worth in the budgets: its vendors sell holiday decorations and cosmetics. */
export const HOLIDAY_COIN_WORTH = 100;
/** A badge's worth in the budgets: it has no market value and is held once, but it is counted so that it shows. */
export const BADGE_WORTH = 1_000;

/** What an event may pay: the game's live-event badges, and its holiday currencies while their holiday runs. */
export const EVENT_TOKENS: readonly EventToken[] = [
  { kind: "badge", name: "bdg_community_live_event", label: "Live event badge (community)", worth: BADGE_WORTH },
  { kind: "badge", name: "bdg_community_live_event_2", label: "Live event badge (community, second)", worth: BADGE_WORTH },
  { kind: "badge", name: "bdg_accolade_live_event", label: "Live event accolade badge", worth: BADGE_WORTH },
  { kind: "static_item", name: "item_event_halloween_coin", label: "Galactic Moon Festival coin", worth: HOLIDAY_COIN_WORTH, holiday: "halloween" },
  { kind: "static_item", name: "item_event_lifeday_rebel_token", label: "Life Day token (Rebel)", worth: HOLIDAY_COIN_WORTH, holiday: "lifeday" },
  { kind: "static_item", name: "item_event_lifeday_imperial_token", label: "Life Day token (Imperial)", worth: HOLIDAY_COIN_WORTH, holiday: "lifeday" },
  { kind: "static_item", name: "item_empire_day_imperial_token", label: "Empire Day token (Imperial)", worth: HOLIDAY_COIN_WORTH, holiday: "empireday_ceremony" },
  { kind: "static_item", name: "item_empire_day_rebel_token", label: "Remembrance Day token (Rebel)", worth: HOLIDAY_COIN_WORTH, holiday: "empireday_ceremony" },
  { kind: "static_item", name: "item_event_loveday_chak_heart", label: "Love Day chak heart", worth: HOLIDAY_COIN_WORTH, holiday: "loveday" },
];

/**
 * The game's gear tokens: each buys gear with stats (or a respec) from the game's own vendors. Refused as an event's
 * reward under Official, and paid with a warning under the other rulesets. Each counts `ITEM_VALUE` in the budgets.
 */
export const GEAR_TOKENS: ReadonlyArray<{ name: string; buys: string }> = [
  ...["axkva", "tusken", "ig88", "marauder", "exar", "black_sun", "echo_base"].map((h) => ({ name: `item_heroic_token_${h}_01_01`, buys: "heroic jewellery with stats" })),
  ...["rebel", "imperial"].flatMap((side) => ["battlefield2", "battlefield3", "battlefield4", "massassi_isle"].map((bf) => ({ name: `item_battlefield_${side}_token_${bf}`, buys: "battlefield gear" }))),
  { name: "item_gcw_rebel_token", buys: "Galactic Civil War weapons and armour" },
  { name: "item_gcw_imperial_token", buys: "Galactic Civil War weapons and armour" },
  { name: "item_rebel_station_token_01_01", buys: "Galactic Civil War gear" },
  { name: "item_imperial_station_token_01_01", buys: "Galactic Civil War gear" },
  ...["01", "02", "03"].map((n) => ({ name: `item_pgc_token_${n}`, buys: "Chronicles rewards" })),
  ...["1", "2", "3", "4", "5"].map((n) => ({ name: `item_wod_token_${n}`, buys: "Witches of Dathomir gear" })),
  { name: "item_token_duty_space_01_01", buys: "space duty gear" },
  { name: "item_restuss_rebel_commendation_02_01", buys: "Restuss gear" },
  { name: "item_restuss_imperial_commendation_02_01", buys: "Restuss gear" },
  { name: "item_respec_token_01_01", buys: "an expertise respec" },
];

/** The token of this kind and name; undefined when it is not one an event may pay. */
export const tokenOf = (kind: string, name: string | undefined): EventToken | undefined => (name ? EVENT_TOKENS.find((t) => t.kind === kind && t.name === name) : undefined);

/** The gear token of this name; undefined when it is not one. */
export const gearTokenOf = (kind: string, name: string | undefined): { name: string; buys: string } | undefined => (kind === "static_item" && name ? GEAR_TOKENS.find((t) => t.name === name) : undefined);

/** What one object of this kind and name is worth in the budgets, when the table gives it its own; undefined otherwise. */
export const tokenWorth = (kind: string, name: string | undefined): number | undefined => tokenOf(kind, name)?.worth;
