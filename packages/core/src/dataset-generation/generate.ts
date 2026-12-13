import {
    deleteDatasetMatchupSynergyData,
    type Dataset,
    removeRankBias,
} from "../models/dataset/Dataset";
import type { ItemData } from "../models/dataset/ItemData";
import type { RuneData, RunePathData } from "../models/dataset/RuneData";
import type { SummonerSpellData } from "../models/dataset/SummonerSpellData";
import { getMissingCompositionProfileIds } from "../composition/profiles";
import {
    DatasetGenerationCancelled,
    type DatasetFetch,
    throwIfCancelled,
} from "./http";
import { getChampionDataFromLolalytics } from "./lolalytics";
import type { LolalyticsTier } from "./lolalytics-tiers";
import {
    getChampions,
    getItems,
    getRunes,
    getSummonerSpells,
    getVersions,
    type RiotChampion,
    type RiotItem,
    type RiotRunePath,
    type RiotSummonerSpell,
} from "./riot";

const BATCH_SIZE = 10;
// A few champions can lack data in small tiers, but a large share failing
// means Lolalytics changed its pages and the result should not be kept.
const MAX_FAILED_CHAMPION_SHARE = 0.2;

export type DatasetGenerationProgress = {
    stage: "riot" | "current-patch" | "30-days";
    completedChampions: number;
    totalChampions: number;
};

export type GenerateDatasetsOptions = {
    fetch: DatasetFetch;
    tier: LolalyticsTier;
    onProgress?: (progress: DatasetGenerationProgress) => void;
    signal?: AbortSignal;
};

// TODO: Move to Riot API if exists?
const STAT_SHARD_DATA = {
    5001: {
        id: 5001,
        key: "HealthScaling",
        name: "Health Scaling",
        positions: [
            { slot: 1, index: 2 },
            { slot: 2, index: 2 },
        ],
    },
    5005: {
        id: 5005,
        key: "AttackSpeed",
        name: "Attack Speed",
        positions: [{ slot: 0, index: 1 }],
    },
    5007: {
        id: 5007,
        key: "CDRScaling",
        name: "Ability Haste",
        positions: [{ slot: 0, index: 2 }],
    },
    5008: {
        id: 5008,
        key: "AdaptiveForce",
        name: "Adaptive Force",
        positions: [
            { slot: 0, index: 0 },
            { slot: 1, index: 0 },
        ],
    },
    5010: {
        id: 5011,
        key: "Flex",
        name: "Flex",
        positions: [{ slot: 1, index: 1 }],
    },
    5011: {
        id: 5011,
        key: "Health",
        name: "Health",
        positions: [{ slot: 2, index: 0 }],
    },
    5013: {
        id: 5013,
        key: "TenacityAndSlowResist",
        name: "Tenactiy and Slow Resist",
        positions: [{ slot: 2, index: 1 }],
    },
};

function riotRunesToRuneData(runes: RiotRunePath[]) {
    const data = {
        runeData: Object.fromEntries(
            runes
                .map((path) => {
                    return path.slots.map((slot, slotIndex) =>
                        slot.runes.map(
                            (r, i) =>
                                [
                                    r.id,
                                    {
                                        id: r.id,
                                        key: r.key,
                                        name: r.name,
                                        pathId: path.id,
                                        icon: r.icon,
                                        slot: slotIndex,
                                        index: i,
                                    } satisfies RuneData,
                                ] as const,
                        ),
                    );
                })
                .flat()
                .flat(),
        ),
        runePathData: Object.fromEntries(
            runes.map(
                (r) =>
                    [
                        r.id,
                        {
                            id: r.id,
                            key: r.key,
                            name: r.name,
                            icon: r.icon,
                        } satisfies RunePathData,
                    ] as const,
            ),
        ),
        statShardData: STAT_SHARD_DATA,
    } satisfies Pick<Dataset, "runeData" | "runePathData" | "statShardData">;

    return data;
}

function riotItemsToItemData(
    items: Record<string, RiotItem>,
): Record<number, ItemData> {
    return Object.fromEntries(
        Object.entries(items).map(
            ([id, item]) =>
                [
                    id,
                    {
                        id: parseInt(id),
                        name: item.name,
                        gold: item.gold.total,
                    },
                ] as const,
        ),
    );
}

function riotSummonerSpellsToSummonerSpellData(
    summonerSpells: Record<string, RiotSummonerSpell>,
): Record<string, SummonerSpellData> {
    return Object.fromEntries(
        Object.entries(summonerSpells).map(
            ([id, spell]) =>
                [
                    spell.key,
                    {
                        id,
                        key: +spell.key,
                        name: spell.name,
                    },
                ] as const,
        ),
    );
}

type RiotData = {
    champions: RiotChampion[];
    runes: RiotRunePath[];
    items: Record<string, RiotItem>;
    summonerSpells: Record<string, RiotSummonerSpell>;
};

async function getRiotData(fetch: DatasetFetch, currentVersion: string) {
    const [championsData, runes, items, summonerSpells, championsDataCn] =
        await Promise.all([
            getChampions(fetch, currentVersion),
            getRunes(fetch, currentVersion),
            getItems(fetch, currentVersion),
            getSummonerSpells(fetch, currentVersion),
            getChampions(fetch, currentVersion, "zh_CN"),
        ]);

    const champions = championsData.map((c) => ({
        ...c,
        i18n: {
            zh_CN: {
                name: championsDataCn.find((c2) => c2.key === c.key)?.name,
            },
        },
    })) as RiotChampion[];
    const missingCompositionProfiles = getMissingCompositionProfileIds(
        champions.map((champion) => champion.id),
    );
    if (missingCompositionProfiles.length > 0) {
        console.warn(
            "Missing composition profiles:",
            missingCompositionProfiles.join(", "),
        );
    }

    return { champions, runes, items, summonerSpells } satisfies RiotData;
}

async function generateDataset(
    version: string,
    riot: RiotData,
    {
        fetch,
        tier,
        signal,
        onChampionDone,
    }: Omit<GenerateDatasetsOptions, "onProgress"> & {
        onChampionDone: () => void;
    },
) {
    console.log("Getting dataset for version", version, "tier", tier);
    const dataset: Dataset = {
        version: version,
        date: new Date().toISOString(),
        championData: {},
        ...riotRunesToRuneData(riot.runes),
        itemData: riotItemsToItemData(riot.items),
        summonerSpellData: riotSummonerSpellsToSummonerSpellData(
            riot.summonerSpells,
        ),
    };

    const { champions } = riot;
    let failedChampions = 0;
    for (let i = 0; i < champions.length; i += BATCH_SIZE) {
        throwIfCancelled(signal);
        const batch = champions.slice(i, i + BATCH_SIZE);
        const championData = await Promise.all(
            batch.map(async (champion) => {
                try {
                    return [
                        champion,
                        await getChampionDataFromLolalytics({
                            fetch,
                            tier,
                            version,
                            champion,
                            signal,
                        }),
                    ] as const;
                } catch (e) {
                    if (e instanceof DatasetGenerationCancelled) throw e;
                    console.warn(`Failed to get ${champion.id}:`, e);
                    failedChampions++;
                    return [champion, undefined] as const;
                } finally {
                    onChampionDone();
                }
            }),
        );

        for (const [c, champion] of championData) {
            if (!champion) {
                console.log(
                    "Skipping champion " +
                        c.name +
                        " as lolalytics has no data for it",
                );
                continue;
            }

            dataset.championData[champion.key] = champion;
        }
    }

    if (failedChampions > champions.length * MAX_FAILED_CHAMPION_SHARE) {
        throw new Error(
            `Could not get data for ${failedChampions} of ${champions.length} champions`,
        );
    }
    if (Object.keys(dataset.championData).length === 0) {
        throw new Error("Lolalytics returned no champion data");
    }

    removeRankBias(dataset);

    return dataset;
}

/**
 * Scrapes Riot and Lolalytics into the two datasets DraftGap uses: the current
 * patch (without matchup and synergy data, which come from the 30-day set)
 * and the last 30 days.
 */
export async function generateDatasets(options: GenerateDatasetsOptions) {
    const { fetch, onProgress, signal } = options;
    onProgress?.({ stage: "riot", completedChampions: 0, totalChampions: 0 });

    const currentVersion = (await getVersions(fetch))[0];
    if (!currentVersion) {
        throw new Error("Could not get the current League patch");
    }
    console.log("Patch:", currentVersion);
    const riot = await getRiotData(fetch, currentVersion);
    throwIfCancelled(signal);

    const run = async (stage: "current-patch" | "30-days", version: string) => {
        let completedChampions = 0;
        const totalChampions = riot.champions.length;
        onProgress?.({ stage, completedChampions, totalChampions });
        return generateDataset(version, riot, {
            ...options,
            onChampionDone: () => {
                completedChampions++;
                onProgress?.({ stage, completedChampions, totalChampions });
            },
        });
    };

    const currentPatch = await run("current-patch", currentVersion);
    const thirtyDays = await run("30-days", "30");

    deleteDatasetMatchupSynergyData(currentPatch);

    return { currentPatch, thirtyDays };
}
