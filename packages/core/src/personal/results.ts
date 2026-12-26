import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { analyzeChampion, analyzeDraft } from "../draft/analysis";
import { CHAMPION_PRIOR_GAMES } from "../draft/prior";
import type { Suggestion } from "../draft/suggestions";
import { ratingToWinrate, winrateToRating } from "../rating/ratings";

/** All ten champions of a game, each team in the order of `ROLES`. */
export type PersonalDraft = { team: string[]; enemy: string[] };

/** One of the user's own ranked games. */
export type PersonalGame = {
    championKey: string;
    role?: Role;
    win: boolean;
    /** Null when unknown, undefined when not loaded yet. */
    draft?: PersonalDraft | null;
};

export type PersonalResult = {
    /** Games on this champion in this role. */
    games: number;
    wins: number;
    /** Games on this champion in any role. */
    championGames: number;
    /**
     * How much better the user does on this champion in this role than
     * expected of them.
     */
    rating: number;
};

export type PersonalResults = Map<string, PersonalResult>;

const resultKey = (championKey: string, role: Role | undefined) =>
    `${championKey}:${role}`;

export const getPersonalResult = (
    results: PersonalResults | undefined,
    championKey: string,
    role: Role,
) => results?.get(resultKey(championKey, role));

// Pseudo-games of "you play this champion like your others" mixed into every
// result. Equal to assuming that a player's true win rate differs by about 4
// points between champions. This is a judgement, not a value fitted to data:
// after 10 games almost nothing is known, after 150 half the effect counts.
export const PERSONAL_PRIOR_GAMES = 150;

// How much of that difference is the champion itself, and so carries over to
// other roles; the rest belongs to one role. Also a judgement.
const SHARED_BETWEEN_ROLES = 0.5;

// What a champion costs the first time compared with the user's usual ones, and
// how fast that fades. In large public samples the same player does about 6 to 7
// points worse on a champion they hardly know, and still about 4 points worse
// around the tenth game. Set a bit lower, because players also keep playing the
// champions they happen to win on.
const FIRST_GAME_PENALTY = 0.05;
const LEARNING_GAMES = 25;
// Mastery also counts normal games. A rough conversion; sources vary by half.
const MASTERY_POINTS_PER_GAME = 750;
// Below this the user knows the champion well enough to say nothing about it.
const NOTICEABLE_PENALTY = 0.002;

// From here on a rarely played pick is the user's own, not someone else's.
const OWN_PICK_GAMES = 20;

/**
 * Compares the user's results per champion and role with what they win on average.
 *
 * What anyone would win with the same draft is subtracted, because the draft is
 * already part of every suggestion: winning 55% of drafts that are 55% good says
 * nothing about the user. Otherwise a champion that the user only picks when it
 * fits would get credit for those good drafts in every draft. Without the draft,
 * the champion's general win rate is used instead.
 *
 * Games in other roles count for less than games in the role itself, and the
 * more games there are in the role, the less the other roles matter.
 *
 * With mastery points, champions the user hardly knows get a penalty. Without
 * them it is unknown whether a champion is new or just not played in ranked.
 */
export function getPersonalResults(
    dataset: Dataset,
    fullDataset: Dataset,
    games: PersonalGame[],
    mastery?: Record<string, number>,
) {
    const expectedCache = new Map<string, number>();
    const toTeam = (championKeys: string[]) =>
        new Map(ROLES.map((role, i) => [role, championKeys[i]]));
    const expectedWinrate = ({ championKey, role, draft }: PersonalGame) => {
        const isKnown = (key: string) =>
            dataset.championData[key] && fullDataset.championData[key];
        if (draft && [...draft.team, ...draft.enemy].every(isKnown)) {
            const { winrate } = analyzeDraft(
                dataset,
                fullDataset,
                toTeam(draft.team),
                toTeam(draft.enemy),
            );
            if (Number.isFinite(winrate)) return winrate;
        }
        if (role === undefined || !isKnown(championKey)) return 0.5;
        const cacheKey = `${championKey}:${role}`;
        const cached = expectedCache.get(cacheKey);
        if (cached !== undefined) return cached;
        const { rating } = analyzeChampion(
            dataset,
            fullDataset,
            role,
            championKey,
            CHAMPION_PRIOR_GAMES,
        );
        const winrate = Number.isFinite(rating) ? ratingToWinrate(rating) : 0.5;
        expectedCache.set(cacheKey, winrate);
        return winrate;
    };

    type Total = { games: number; wins: number; expectedWins: number };
    const byChampion = new Map<string, Map<Role | undefined, Total>>();
    for (const game of games) {
        const roles =
            byChampion.get(game.championKey) ??
            new Map<Role | undefined, Total>();
        const total = roles.get(game.role) ?? {
            games: 0,
            wins: 0,
            expectedWins: 0,
        };
        total.games += 1;
        total.wins += game.win ? 1 : 0;
        total.expectedWins += expectedWinrate(game);
        roles.set(game.role, total);
        byChampion.set(game.championKey, roles);
    }

    const surplus = (total: Total) =>
        (total.wins - total.expectedWins) / total.games;

    // The user's usual surplus. Weighted by trust rather than by games, so one
    // champion with many bad games does not become the definition of "usual".
    let usual = 0;
    let totalTrust = 0;
    for (const roles of byChampion.values()) {
        const total = [...roles.values()].reduce((a, b) => ({
            games: a.games + b.games,
            wins: a.wins + b.wins,
            expectedWins: a.expectedWins + b.expectedWins,
        }));
        const trust = total.games / (total.games + PERSONAL_PRIOR_GAMES);
        usual += trust * surplus(total);
        totalTrust += trust;
    }
    if (totalTrust > 0) usual /= totalTrust;

    // Two-level shrinkage: first what all roles together say about the user on
    // this champion, then how far each role differs from that. With games in a
    // single role this is plain shrinkage by PERSONAL_PRIOR_GAMES.
    const roleShare = 1 - SHARED_BETWEEN_ROLES;
    const weight = (count: number) =>
        1 / (roleShare + PERSONAL_PRIOR_GAMES / count);
    const results: PersonalResults = new Map();
    const championKeys = new Set([
        ...byChampion.keys(),
        ...(mastery ? Object.keys(dataset.championData) : []),
    ]);
    for (const championKey of championKeys) {
        const roles =
            byChampion.get(championKey) ?? new Map<Role | undefined, Total>();
        const totals = [...roles.values()];
        const championEffect =
            totals.reduce(
                (sum, total) =>
                    sum + weight(total.games) * (surplus(total) - usual),
                0,
            ) /
            totals.reduce(
                (sum, total) => sum + weight(total.games),
                1 / SHARED_BETWEEN_ROLES,
            );
        const championGames = totals.reduce((sum, { games }) => sum + games, 0);
        const experience = Math.max(
            championGames,
            (mastery?.[championKey] ?? 0) / MASTERY_POINTS_PER_GAME,
        );
        const penalty = mastery
            ? FIRST_GAME_PENALTY * Math.exp(-experience / LEARNING_GAMES)
            : 0;
        if (championGames === 0 && penalty < NOTICEABLE_PENALTY) continue;

        for (const role of ROLES) {
            const total = roles.get(role);
            const roleEffect = total
                ? roleShare *
                  weight(total.games) *
                  (surplus(total) - usual - championEffect)
                : 0;
            const winrate = Math.min(
                0.95,
                Math.max(0.05, 0.5 + championEffect + roleEffect - penalty),
            );
            results.set(resultKey(championKey, role), {
                games: total?.games ?? 0,
                wins: total?.wins ?? 0,
                championGames,
                rating: winrateToRating(winrate),
            });
        }
    }
    return results;
}

/** Re-ranks suggestions for the user's own pick. */
export function applyPersonalResults(
    suggestions: Suggestion[],
    results: PersonalResults,
) {
    return suggestions
        .map((suggestion): Suggestion => {
            const result = getPersonalResult(
                results,
                suggestion.championKey,
                suggestion.role,
            );
            if (!result) return suggestion;
            const { draftResult } = suggestion;
            return {
                ...suggestion,
                isNiche: suggestion.isNiche && result.games < OWN_PICK_GAMES,
                draftResult: {
                    ...draftResult,
                    totalRating: draftResult.totalRating + result.rating,
                    winrate: ratingToWinrate(
                        winrateToRating(draftResult.winrate) + result.rating,
                    ),
                },
            };
        })
        .sort((a, b) => b.draftResult.winrate - a.draftResult.winrate);
}
