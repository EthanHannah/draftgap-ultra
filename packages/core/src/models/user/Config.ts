import type { LolalyticsTier } from "../../dataset-generation/lolalytics-tiers";

/**
 * Only facts DraftGap cannot know belong here. How picks are scored is fixed in
 * the model, not a preference.
 */
export type DraftGapConfig = {
    language: string;
    /** Downloaded dataset to use, or null for the DraftGap cloud dataset. */
    localDatasetTier: LolalyticsTier | null;
    /** Name#TAG of the user, whose own results adjust the suggestions. */
    riotId: string | null;
    /** Whether DraftGap may change its own rune page and item set unasked. */
    /** Ban the best ban by itself when the time is almost up. */
    autoBan: boolean;
    /** Lock in the best pick by itself when the time is almost up. */
    autoLockIn: boolean;
    autoPushRunes: boolean;
    autoPushBuild: boolean;
    autoPushSpells: boolean;
    flashKey: "D" | "F";
};
