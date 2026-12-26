import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { Suggestion } from "./suggestions";
import { analyzeMatchup } from "./analysis";
import { PRIOR_GAMES } from "./prior";
import { getStats } from "./utils";
import { ratingToWinrate, winrateToRating } from "../rating/ratings";

export const MIN_ROLE_THREAT = 0.00005;

export type BanRoleThreat = {
    role: Role;
    probability: number;
    delta: number;
    threat: number;
};

export type BanSuggestion = {
    championKey: string;
    score: number;
    threats: BanRoleThreat[];
    /** The user's pick that this champion is the strongest into, if any. */
    counteredKey?: string;
};

export type BanOptions = {
    /** Only bans for this role. */
    role?: Role;
    protect?: ProtectedPicks;
    /**
     * How sure it is what each teammate plays, from 0 (has shown nothing) to 1.
     * Roles that are not listed are certain.
     */
    certainty?: Map<Role, number>;
};

/** Champions the user is likely to play, the likeliest first. */
export type ProtectedPicks = {
    /** The dataset with matchups. */
    interactions: Dataset;
    picks: { championKey: string; role: Role }[];
};

// About 1% win rate. Smaller effects are not worth naming as the reason to ban.
const MIN_COUNTER_RATING = 7;

// How likely the user ends up on their first, second and third pick. A judgement:
// the first is usually clearly ahead, but it can be banned or taken.
const PICK_WEIGHTS = [0.7, 0.2, 0.1];

/** How much this enemy is stronger into each of the user's picks than usual. */
function getCounterRatings(
    { interactions, picks }: ProtectedPicks,
    enemy: Suggestion,
) {
    const weights = picks.map((_, i) => PICK_WEIGHTS[i] ?? 0);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    return picks.map(({ championKey, role }, i) => ({
        championKey,
        weight: weights[i]! / totalWeight,
        rating: -analyzeMatchup(
            interactions,
            role,
            championKey,
            enemy.role,
            enemy.championKey,
            PRIOR_GAMES,
        ).rating,
    }));
}

/** The part of an enemy's rating that depends on teammates who may change. */
function getUncertainRating(
    { championKey, role, draftResult }: Suggestion,
    certainty: Map<Role, number>,
) {
    const doubt = (role: Role) => 1 - (certainty.get(role) ?? 1);
    const strength =
        draftResult.allyChampionRating.championResults.find(
            (result) => result.championKey === championKey,
        )?.rating ?? 0;
    return draftResult.matchupRating.matchupResults.reduce(
        (sum, { roleB, rating }) => sum + doubt(roleB) * rating,
        doubt(role) * strength,
    );
}

/**
 * Ranks bans by what they are worth: how often the enemy plays the champion,
 * times how much it lowers the win rate, also of the user's own picks.
 *
 * A teammate who has yet to choose is as likely to get a strong champion as the
 * enemy is. Banning it then costs both teams the same, so in those roles only
 * what the champion does against the user's team counts. A hover lies in between:
 * without that, one hovered support would fill the list with supports.
 */
export function getBanSuggestions(
    dataset: Dataset,
    enemySuggestions: Suggestion[],
    unavailable: Set<string>,
    { role, protect, certainty }: BanOptions = {},
) {
    // The user wants to be able to play these.
    const ownKeys = protect?.picks.map((pick) => pick.championKey) ?? [];
    const counters = new Map<
        string,
        ReturnType<typeof getCounterRatings>[number]
    >();
    const suggestionsByRole = new Map<Role, Suggestion[]>();
    for (const s of enemySuggestions) {
        if (unavailable.has(s.championKey)) continue;
        if (ownKeys.includes(s.championKey)) continue;
        if (role !== undefined && s.role !== role) continue;
        suggestionsByRole.set(s.role, [
            ...(suggestionsByRole.get(s.role) ?? []),
            s,
        ]);
    }

    const threatsByChampion = new Map<string, BanRoleThreat[]>();
    for (const [role, suggestions] of suggestionsByRole) {
        const games = suggestions.map(
            (s) => getStats(dataset, s.championKey, role).games,
        );
        const totalGames = games.reduce((sum, g) => sum + g, 0);
        if (totalGames === 0) continue;

        const winrates = suggestions.map((s) => {
            const ratings = protect ? getCounterRatings(protect, s) : [];
            for (const counter of ratings) {
                const best = counters.get(s.championKey);
                if (
                    counter.rating > MIN_COUNTER_RATING &&
                    counter.rating * counter.weight >
                        (best ? best.rating * best.weight : 0)
                ) {
                    counters.set(s.championKey, counter);
                }
            }
            const total = ratings.reduce(
                (sum, { rating, weight }) => sum + rating * weight,
                0,
            );
            return ratingToWinrate(
                winrateToRating(s.draftResult.winrate) -
                    (certainty ? getUncertainRating(s, certainty) : 0) +
                    total,
            );
        });
        const expectedWinrate = winrates.reduce(
            (sum, winrate, i) => sum + (games[i]! / totalGames) * winrate,
            0,
        );

        suggestions.forEach((s, i) => {
            const probability = games[i]! / totalGames;
            const delta = winrates[i]! - expectedWinrate;

            threatsByChampion.set(s.championKey, [
                ...(threatsByChampion.get(s.championKey) ?? []),
                { role, probability, delta, threat: probability * delta },
            ]);
        });
    }

    const banSuggestions: BanSuggestion[] = [];
    for (const [championKey, threats] of threatsByChampion) {
        threats.sort((a, b) => b.threat - a.threat);
        const mainThreats = threats.filter((t) => t.threat >= MIN_ROLE_THREAT);

        banSuggestions.push({
            championKey,
            score: threats.reduce((sum, t) => sum + Math.max(0, t.threat), 0),
            counteredKey: counters.get(championKey)?.championKey,
            threats: mainThreats.length > 0 ? mainThreats : threats.slice(0, 1),
        });
    }

    return banSuggestions.sort((a, b) => b.score - a.score);
}
