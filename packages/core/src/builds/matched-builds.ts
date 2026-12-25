import { Dataset } from "../models/dataset/Dataset";
import { ratingToWinrate, winrateToRating } from "../rating/ratings";
import { buildLowerBound, FullBuildSets } from "./combined-builds";
import { LolalyticsBuildData } from "./lolalytics";
import {
    addCoreOpenings,
    CoreCandidate,
    WIN_MORE_ITEMS,
} from "./recommendations";

// Items are bought by players who are already ahead, so gaps between observed
// win rates are mostly bias. A study that compared buyers in equally good
// positions found about 1 point of the 3 to 8 points that are visible:
// https://winrate.gg/articles/highest-win-rate-build-or-most-popular
const OBSERVED_WINRATE_WEIGHT = 0.2;

// Rating an option loses each time its usage halves, about half a win rate
// point. This is a judgement call: it keeps rare builds from winning on noise.
const RATING_PER_HALVING = 3.5;

// How much an item's win rate really varies between enemies, as a standard
// deviation: 0.44 win rate points beyond sampling noise over 49 matchup pages.
const ENEMY_EFFECT_SD = 3;

// Variance of a rating estimated from a single game at an even win rate.
const RATING_VARIANCE_PER_GAME = 4 * (400 / Math.LN10) ** 2;

// Games at the usual share that are mixed into every usage comparison.
const USAGE_PRIOR_GAMES = 200;

// A core must be this common with the rune, compared with the rune's most common
// core. Enemies can change the build, but never into one for another rune.
const MIN_RUNE_FIT = 0.2;

const MIN_LATER_ITEM_GAMES = 30;
const MIN_LATER_ITEM_SHARE = 0.05;
const LATER_ITEM_COUNT = 6;
const MIN_BOOTS_SHARE = 0.03;
// Other boots are only worth showing when they are a common choice.
const MIN_OTHER_BOOTS_SHARE = 0.1;

// Players must buy an item this much more often for it to count as an answer.
const ANSWER_USAGE_RATIO = 1.2;
const MAX_ANSWERED_ENEMIES = 2;

// No boots, base boots and Magical Footwear are not a choice between boots.
const NOT_A_BOOTS_CHOICE = new Set([9999, 1001, 2422]);

const CORE_SLOTS = ["item1", "item2", "item3"] as const;
const ITEM_SLOTS = [...CORE_SLOTS, "item4", "item5"] as const;
const BOOTS_SLOTS = ["boots"] as const;
type Slots = readonly ((typeof ITEM_SLOTS)[number] | "boots")[];

type Stats = { games: number; wins: number };

export type EnemyBuildData = {
    championKey: string;
    data: LolalyticsBuildData;
};

export type BuildSources = {
    /** Same time range as the cores and the rune page. */
    base: LolalyticsBuildData;
    /** Same time range as the enemies. */
    enemyBase: LolalyticsBuildData | undefined;
    enemies: EnemyBuildData[];
    sets: FullBuildSets | undefined;
    bootIds: ReadonlySet<number>;
};

function getStats(data: LolalyticsBuildData, slots: Slots, id: number) {
    const total: Stats = { games: 0, wins: 0 };
    for (const slot of slots) {
        for (const [rowId, winrate, , games] of data[slot]) {
            if (Number(rowId) !== id) continue;
            total.games += games;
            total.wins += (games * winrate) / 100;
        }
    }
    return total;
}

const toRating = ({ games, wins }: Stats) =>
    winrateToRating(Math.min(0.99, Math.max(0.01, wins / games)));

/** How many times as often an item is bought on one page as on another. */
function getUsageRatio(
    data: LolalyticsBuildData,
    base: LolalyticsBuildData,
    slots: Slots,
    id: number,
) {
    const share = getStats(base, slots, id).games / base.header.n;
    if (!(share > 0)) return 1;
    return (
        (getStats(data, slots, id).games + USAGE_PRIOR_GAMES * share) /
        (data.header.n + USAGE_PRIOR_GAMES) /
        share
    );
}

/**
 * Rating an option gains against one enemy. Comparing it with itself cancels
 * most of the bias from being bought when ahead.
 */
export function getEnemyEffect(
    option: Stats,
    baseOption: Stats,
    enemy: LolalyticsBuildData,
    base: LolalyticsBuildData,
) {
    if (option.games <= 0 || baseOption.games <= 0) return 0;
    const effect =
        toRating(option) -
        winrateToRating(enemy.header.wr / 100) -
        (toRating(baseOption) - winrateToRating(base.header.wr / 100));
    const signal = ENEMY_EFFECT_SD ** 2;
    return (
        (effect * signal) / (signal + RATING_VARIANCE_PER_GAME / option.games)
    );
}

export function createMatchedBuild(
    candidates: CoreCandidate[],
    runePage: LolalyticsBuildData | undefined,
    sources: BuildSources,
    dataset: Pick<Dataset, "itemData">,
) {
    const { base, enemyBase, sets, bootIds } = sources;
    const enemies = enemyBase
        ? sources.enemies.map((enemy) => ({ ...enemy, base: enemyBase }))
        : [];

    const runeRatio = (slots: Slots, id: number) =>
        runePage ? getUsageRatio(runePage, base, slots, id) : 1;
    const enemyRatio = (slots: Slots, id: number) =>
        enemies.reduce(
            (product, enemy) =>
                product * getUsageRatio(enemy.data, enemy.base, slots, id),
            1,
        );
    const enemyEffect = (slots: Slots, id: number) =>
        enemies.reduce(
            (sum, enemy) =>
                sum +
                getEnemyEffect(
                    getStats(enemy.data, slots, id),
                    getStats(enemy.base, slots, id),
                    enemy.data,
                    enemy.base,
                ),
            0,
        );

    /** Expected usage with this rune against this team, and the resulting score. */
    const evaluate = (
        ids: number[],
        slots: Slots,
        share: number,
        winrate?: number,
    ) => {
        const runeShare = ids.reduce(
            (product, id) => product * runeRatio(slots, id),
            share,
        );
        const usage = ids.reduce(
            (product, id) => product * enemyRatio(slots, id),
            runeShare,
        );
        const observed =
            winrate === undefined
                ? 0
                : OBSERVED_WINRATE_WEIGHT * winrateToRating(winrate);
        const effect = ids.reduce((sum, id) => sum + enemyEffect(slots, id), 0);
        return {
            runeShare,
            score: RATING_PER_HALVING * Math.log2(usage) + observed + effect,
        };
    };
    const byScore = (a: { score: number }, b: { score: number }) =>
        b.score - a.score;

    const toItem = (id: number, slots: Slots) => ({
        id,
        /** Enemies this item is clearly bought more often against. */
        answers: enemies
            .map((enemy) => ({
                championKey: enemy.championKey,
                ratio: getUsageRatio(enemy.data, enemy.base, slots, id),
            }))
            .filter(({ ratio }) => ratio >= ANSWER_USAGE_RATIO)
            .sort((a, b) => b.ratio - a.ratio)
            .slice(0, MAX_ANSWERED_ENEMIES)
            .map(({ championKey }) => championKey),
    });

    const evaluated = candidates.map((core) => ({
        core,
        ...evaluate(core.itemIds, CORE_SLOTS, core.share, core.score),
    }));
    const topShare = Math.max(...evaluated.map(({ runeShare }) => runeShare));
    const best = evaluated
        .filter(({ runeShare }) => runeShare >= MIN_RUNE_FIT * topShare)
        .sort(byScore)[0];
    if (!best) return undefined;
    const { core } = best;
    // Shares were estimated item by item, so scale them back to the total.
    const scale =
        candidates.reduce((sum, { share }) => sum + share, 0) /
        evaluated.reduce((sum, { runeShare }) => sum + runeShare, 0);

    const bootsOptions = base.boots.flatMap(([rawId, winrate, , games]) => {
        const id = Number(rawId);
        const share = games / base.header.n;
        if (NOT_A_BOOTS_CHOICE.has(id) || !dataset.itemData[id] || games <= 0) {
            return [];
        }
        return [
            {
                id,
                share,
                ...evaluate(
                    [id],
                    BOOTS_SLOTS,
                    share,
                    buildLowerBound((games * winrate) / 100, games),
                ),
            },
        ];
    });
    const usuallyBuysBoots =
        bootsOptions.reduce((sum, { share }) => sum + share, 0) > 0.5;
    const { opening } = addCoreOpenings([core], sets, bootIds, dataset)[0];
    const order = opening?.itemIds ?? core.itemIds;
    const hasBootsInOrder = order.some((id) => bootIds.has(id));
    // Boots that are not bought during the core come last, or not at all.
    const [boots, ...otherBoots] =
        hasBootsInOrder ||
        (buysBootsWithCore(sets, core.key, bootIds) ?? usuallyBuysBoots)
            ? bootsOptions
                  .filter(({ share }) => share >= MIN_BOOTS_SHARE)
                  .sort(byScore)
            : [];
    const items = order.flatMap((id) => {
        if (!bootIds.has(id)) return [toItem(id, CORE_SLOTS)];
        return boots ? [toItem(boots.id, BOOTS_SLOTS)] : [];
    });
    if (boots && !hasBootsInOrder) items.push(toItem(boots.id, BOOTS_SLOTS));

    const alternativeBoots = otherBoots
        .filter(({ share }) => share >= MIN_OTHER_BOOTS_SHARE)
        .slice(0, 1)
        .map(({ id }) => toItem(id, BOOTS_SLOTS));

    const later = getItemsAfterCore(sets?.coreSets, core.key);
    const laterItems = [...later.games.entries()]
        .filter(
            ([id, games]) =>
                dataset.itemData[id] &&
                !WIN_MORE_ITEMS.has(id) &&
                games >= MIN_LATER_ITEM_GAMES &&
                games / later.total >= MIN_LATER_ITEM_SHARE,
        )
        .map(([id, games]) => ({
            id,
            games,
            // Win rates of late items mostly show who was winning already.
            ...evaluate([id], ITEM_SLOTS, games / later.total),
        }))
        .sort(byScore)
        .slice(0, LATER_ITEM_COUNT)
        // The enemies decide which items are listed, popularity in what order.
        .sort((a, b) => b.games - a.games)
        .map(({ id }) => toItem(id, ITEM_SLOTS));

    return {
        items,
        // Boots are chosen early and replace a pair, so they come first.
        laterItems: [...alternativeBoots, ...laterItems],
        /** Estimated share of this rune's players that build this core. */
        share: Math.min(1, best.runeShare * scale),
        winrate: core.winrate,
        games: core.observed,
    };
}

/** Whether most games after this core also have boots, if that is known. */
function buysBootsWithCore(
    sets: FullBuildSets | undefined,
    coreKey: string,
    bootIds: ReadonlySet<number>,
) {
    let total = 0;
    let withBoots = 0;
    for (const count of [4, 5, 6] as const) {
        for (const [key, [games]] of Object.entries(
            sets?.[`itemBootSet${count}`] ?? {},
        )) {
            const ids = key.split("_").map(Number);
            const core = ids
                .filter((id) => !bootIds.has(id))
                .slice(0, 3)
                .sort((a, b) => a - b);
            if (core.join("_") !== coreKey) continue;
            total += games;
            if (ids.some((id) => bootIds.has(id))) withBoots += games;
        }
    }
    return total ? withBoots > total / 2 : undefined;
}

/** What players bought after this core, so later items always fit with it. */
function getItemsAfterCore(sets: FullBuildSets | undefined, coreKey: string) {
    const games = new Map<number, number>();
    let total = 0;
    for (const count of [4, 5, 6] as const) {
        for (const [key, [setGames]] of Object.entries(
            sets?.[`itemBootSet${count}`] ?? {},
        )) {
            const ids = key.split("_").map(Number);
            const core = ids.slice(0, 3).sort((a, b) => a - b);
            if (core.join("_") !== coreKey) continue;
            total += setGames;
            for (const id of new Set(ids.slice(3))) {
                games.set(id, (games.get(id) ?? 0) + setGames);
            }
        }
    }
    return { games, total };
}

/** Best keystones first, adjusted for how they do against these enemies. */
export function rankKeystonesAgainst<
    T extends { id: number; score: number; games: number },
>(
    keystones: T[],
    { enemyBase, enemies }: Pick<BuildSources, "enemyBase" | "enemies">,
) {
    const getRuneStats = (data: LolalyticsBuildData, id: number) => {
        const row = data.runes.stats[id]?.[0];
        return row
            ? { games: row[2], wins: (row[2] * row[1]) / 100 }
            : { games: 0, wins: 0 };
    };
    return keystones
        .map((keystone) => {
            const effect = enemyBase
                ? enemies.reduce(
                      (sum, { data }) =>
                          sum +
                          getEnemyEffect(
                              getRuneStats(data, keystone.id),
                              getRuneStats(enemyBase, keystone.id),
                              data,
                              enemyBase,
                          ),
                      0,
                  )
                : 0;
            return {
                ...keystone,
                score: ratingToWinrate(
                    winrateToRating(keystone.score) + effect,
                ),
            };
        })
        .sort((a, b) => b.score - a.score || b.games - a.games || a.id - b.id);
}
