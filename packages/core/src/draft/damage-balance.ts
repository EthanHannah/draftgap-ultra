import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";

// With fewer picks than this, the rest of the team can still even it out.
const MIN_PICKS = 4;

// The penalty grows from nothing at 70% of one damage type to its maximum
// (about 4 points of win rate) at 80%. In 32,930 real Emerald+ games, teams
// between 70% and 80% won about 2 points less than champions, matchups and duos
// predict, and teams above 80% about 6 less. Few teams are that extreme, so the
// maximum is kept below what was measured.
const BALANCED_SHARE = 0.7;
const ONE_SIDED_SHARE = 0.8;
const MAX_PENALTY_RATING = 30;

export type DamageBalance = {
    /** Zero for a balanced team, negative for a one-sided one. */
    rating: number;
    /** Physical part of the team's physical and magic damage. */
    physicalShare: number;
};

function getPhysicalShare(dataset: Dataset, role: Role, championKey: string) {
    const damage =
        dataset.championData[championKey]?.statsByRole[role]?.damageProfile;
    const total = (damage?.physical ?? 0) + (damage?.magic ?? 0);
    return total > 0 ? damage!.physical / total : undefined;
}

const cache = new WeakMap<Dataset, Map<Role, number>>();

// What an unknown teammate in this role deals on average.
function getAveragePhysicalShare(dataset: Dataset, role: Role) {
    let datasetCache = cache.get(dataset);
    if (!datasetCache) {
        datasetCache = new Map();
        cache.set(dataset, datasetCache);
    }
    const cached = datasetCache.get(role);
    if (cached !== undefined) return cached;
    let sum = 0;
    let games = 0;
    for (const [championKey, champion] of Object.entries(
        dataset.championData,
    )) {
        const share = getPhysicalShare(dataset, role, championKey);
        const roleGames = champion.statsByRole[role]?.games ?? 0;
        if (share === undefined || !(roleGames > 0)) continue;
        sum += share * roleGames;
        games += roleGames;
    }
    const average = games > 0 ? sum / games : 0.5;
    datasetCache.set(role, average);
    return average;
}

/** Penalty for a nearly full team that deals mostly one type of damage. */
export function analyzeDamageBalance(
    dataset: Dataset,
    team: Map<Role, string>,
): DamageBalance {
    if (team.size < MIN_PICKS) return { rating: 0, physicalShare: 0.5 };

    const shares = ROLES.map((role) => {
        const championKey = team.get(role);
        return (
            (championKey !== undefined
                ? getPhysicalShare(dataset, role, championKey)
                : undefined) ?? getAveragePhysicalShare(dataset, role)
        );
    });
    const physicalShare =
        shares.reduce((sum, share) => sum + share, 0) / shares.length;
    const largestShare = Math.max(physicalShare, 1 - physicalShare);
    const severity = Math.min(
        1,
        Math.max(
            0,
            (largestShare - BALANCED_SHARE) /
                (ONE_SIDED_SHARE - BALANCED_SHARE),
        ),
    );
    return {
        rating: severity > 0 ? -MAX_PENALTY_RATING * severity : 0,
        physicalShare,
    };
}
