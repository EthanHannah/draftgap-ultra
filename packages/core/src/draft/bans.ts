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
    /** Roles where a teammate has yet to choose, just like the enemy. */
    contestedRoles?: Role[];
};

/** Champions the user is likely to play, all equally likely. */
export type ProtectedPicks = {
    /** The dataset with matchups. */
    interactions: Dataset;
    picks: { championKey: string; role: Role }[];
};

// About 1% win rate. Smaller effects are not worth naming as the reason to ban.
const MIN_COUNTER_RATING = 7;

/** How much this enemy is stronger into each of the user's picks than usual. */
function getCounterRatings(
    { interactions, picks }: ProtectedPicks,
    enemy: Suggestion,
) {
    return picks.map(({ championKey, role }) => ({
        championKey,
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

/**
 * Ranks bans by what they are worth: how often the enemy plays the champion,
 * times how much it lowers the win rate, also of the user's own picks.
 *
 * A teammate who has yet to choose is as likely to get a strong champion as the
 * enemy is. Banning it then costs both teams the same, so in those roles only
 * what the champion does against the user's team counts.
 */
export function getBanSuggestions(
    dataset: Dataset,
    enemySuggestions: Suggestion[],
    unavailable: Set<string>,
    { role, protect, contestedRoles = [] }: BanOptions = {},
) {
    // The user wants to be able to play these.
    const ownKeys = protect?.picks.map((pick) => pick.championKey) ?? [];
    const counters = new Map<string, { championKey: string; rating: number }>();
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
                if (counter.rating > (best?.rating ?? MIN_COUNTER_RATING)) {
                    counters.set(s.championKey, counter);
                }
            }
            const total = ratings.reduce((sum, { rating }) => sum + rating, 0);
            const ownStrength = contestedRoles.includes(role)
                ? (s.draftResult.allyChampionRating.championResults.find(
                      (result) => result.championKey === s.championKey,
                  )?.rating ?? 0)
                : 0;
            return ratingToWinrate(
                winrateToRating(s.draftResult.winrate) -
                    ownStrength +
                    total / Math.max(1, ratings.length),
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
