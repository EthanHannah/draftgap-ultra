import { Role, ROLES } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import {
    DraftResult,
    WeightedTeamComp,
    aggregateDraftResults,
    analyzeDraft,
    normalizeTeamComps,
} from "./analysis";
import { getStats } from "./utils";

// Shares of all games in a role, so the thresholds work equally well for the
// large cloud dataset and for much smaller single-rank datasets.
// Below MIN_PICK_SHARE a champion-role has too little data to be ranked.
export const MIN_PICK_SHARE = 0.0004;
// Below COMMON_PICK_SHARE the win rate mostly describes dedicated one-tricks,
// which overstates how an ordinary solo queue player would do.
export const COMMON_PICK_SHARE = 0.002;

export interface Suggestion {
    championKey: string;
    role: Role;
    /** Rarely played in this role; only show it when explicitly looked for. */
    isNiche: boolean;
    draftResult: DraftResult;
}

export function getSuggestions(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
) {
    return getSuggestionsWithRoleUncertainty(
        dataset,
        synergyMatchupDataset,
        [[team, 1]],
        [[enemy, 1]],
    );
}

/**
 * Ranks every champion-role that still fits the team by the estimated win rate
 * of the resulting draft: champion strength plus matchups and duos with the
 * picks that are already known. Unknown solo queue teammates and opponents are
 * treated as average, because their picks cannot be predicted.
 */
export function getSuggestionsWithRoleUncertainty(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    teamComps: WeightedTeamComp[],
    enemyComps: WeightedTeamComp[],
) {
    const normalizedTeamComps = normalizeTeamComps(teamComps);
    const normalizedEnemyComps = normalizeTeamComps(enemyComps);
    const pickedChampions = new Set(
        [...normalizedTeamComps, ...normalizedEnemyComps].flatMap(([comp]) => [
            ...comp.values(),
        ]),
    );
    const championKeys = Object.keys(dataset.championData);
    const suggestions: Suggestion[] = [];

    for (const role of ROLES) {
        const compatibleTeamComps = normalizedTeamComps.filter(
            ([team]) => !team.has(role),
        );
        if (compatibleTeamComps.length === 0) continue;

        const roleGames = championKeys.reduce(
            (total, key) =>
                total + getStats(synergyMatchupDataset, key, role).games,
            0,
        );
        if (roleGames === 0) continue;

        for (const championKey of championKeys) {
            if (pickedChampions.has(championKey)) continue;

            const pickShare =
                getStats(synergyMatchupDataset, championKey, role).games /
                roleGames;
            if (pickShare < MIN_PICK_SHARE) continue;

            const results = compatibleTeamComps.flatMap(
                ([team, teamProbability]) => {
                    const teamWithSuggestion = new Map(team);
                    teamWithSuggestion.set(role, championKey);

                    return normalizedEnemyComps.map(
                        ([enemy, enemyProbability]) => ({
                            result: analyzeDraft(
                                dataset,
                                synergyMatchupDataset,
                                teamWithSuggestion,
                                enemy,
                            ),
                            weight: teamProbability * enemyProbability,
                        }),
                    );
                },
            );

            suggestions.push({
                championKey,
                role,
                isNiche: pickShare < COMMON_PICK_SHARE,
                draftResult: aggregateDraftResults(results),
            });
        }
    }

    return suggestions.sort(
        (a, b) => b.draftResult.winrate - a.draftResult.winrate,
    );
}
