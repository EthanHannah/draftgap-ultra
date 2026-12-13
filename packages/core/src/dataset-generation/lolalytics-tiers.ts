// Values Lolalytics accepts for its `tier` query parameter. "Plus" tiers
// include that rank and every rank above it; Lolalytics only offers these
// particular cut-offs (there is no silver_plus or bronze_plus).
export const LOLALYTICS_EXACT_TIERS = [
    "iron",
    "bronze",
    "silver",
    "gold",
    "platinum",
    "emerald",
    "diamond",
    "master",
    "grandmaster",
    "challenger",
] as const;

export const LOLALYTICS_PLUS_TIERS = [
    "gold_plus",
    "platinum_plus",
    "emerald_plus",
    "diamond_plus",
    "d2_plus",
    "master_plus",
    "grandmaster_plus",
] as const;

export const LOLALYTICS_TIERS = [
    "all",
    ...LOLALYTICS_PLUS_TIERS,
    ...LOLALYTICS_EXACT_TIERS,
] as const;

export type LolalyticsTier = (typeof LOLALYTICS_TIERS)[number];

/** The tier the cloud datasets are built from. */
export const DEFAULT_LOLALYTICS_TIER: LolalyticsTier = "emerald_plus";

export const displayNameByLolalyticsTier: Record<LolalyticsTier, string> = {
    all: "All ranks",
    iron: "Iron",
    bronze: "Bronze",
    silver: "Silver",
    gold: "Gold",
    platinum: "Platinum",
    emerald: "Emerald",
    diamond: "Diamond",
    master: "Master",
    grandmaster: "Grandmaster",
    challenger: "Challenger",
    gold_plus: "Gold+",
    platinum_plus: "Platinum+",
    emerald_plus: "Emerald+",
    diamond_plus: "Diamond+",
    d2_plus: "Diamond 2+",
    master_plus: "Master+",
    grandmaster_plus: "Grandmaster+",
};

export function isLolalyticsTier(value: unknown): value is LolalyticsTier {
    return LOLALYTICS_TIERS.includes(value as LolalyticsTier);
}
