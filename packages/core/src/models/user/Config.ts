import { RiskLevel } from "../../risk/risk-level";
import type { LolalyticsTier } from "../../dataset-generation/lolalytics-tiers";

export const DEFAULT_RECOMMENDATION_MIN_GAMES = 5000;

export type StatsSite = "op.gg" | "u.gg" | "lolalytics";
export type LolalyticsTimeRange = "current-patch" | "30-days";

export const DraftTablePlacement = {
    Bottom: "bottom",
    Hidden: "hidden",
    InPlace: "in-place",
} as const;
type DraftTablePlacement =
    (typeof DraftTablePlacement)[keyof typeof DraftTablePlacement];

export type DraftGapConfig = {
    // DRAFT ANALYSIS
    championWinrateInfluence: number;
    matchupInfluence: number;
    duoInfluence: number;
    riskLevel: RiskLevel;
    minGames: number;
    analyzeHovers: boolean;

    // DRAFT SUGGESTIONS
    showFavouritesAtTop: boolean;
    banPlacement: DraftTablePlacement;
    unownedPlacement: DraftTablePlacement;
    contextInfluence: number;
    blindabilityWeight: number;
    enemySafetyPriority: number;
    compositionInfluence: number;
    showAdvancedWinrates: boolean;
    hideLimitedEvidencePicks: boolean;
    language: string;

    // DATA
    /** Downloaded dataset to use, or null for the DraftGap cloud dataset. */
    localDatasetTier: LolalyticsTier | null;

    // MISC
    defaultStatsSite: StatsSite;
    lolalyticsTimeRange: LolalyticsTimeRange;
    enableBetaFeatures: boolean;

    // LOL CLIENT
    disableLeagueClientIntegration: boolean;
};
