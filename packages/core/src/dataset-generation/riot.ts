import { type DatasetFetch, fetchJson } from "./http";

export async function getVersions(fetch: DatasetFetch) {
    const json = await fetchJson<string[]>(
        fetch,
        "https://ddragon.leagueoflegends.com/api/versions.json",
    );

    return json;
}

export type RiotChampion = {
    id: string;
    key: string;
    name: string;
    i18n: Record<string, { name: string }>;
};

export async function getChampions(
    fetch: DatasetFetch,
    version: string,
    locale = "en_US",
) {
    const json = await fetchJson<{ data: Record<string, RiotChampion> }>(
        fetch,
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/champion.json`,
    );

    return Object.values(json.data)
        .filter((v) => !v.id.startsWith("Jade_"))
        .map((v) => ({
            id: v.id,
            key: v.key,
            name: v.name,
        }));
}

export type RiotRunePath = {
    id: number;
    key: string;
    icon: string;
    name: string;
    slots: [RiotRuneSlot, RiotRuneSlot, RiotRuneSlot, RiotRuneSlot];
};

export type RiotRuneSlot = {
    runes: RiotRune[];
};

export type RiotRune = {
    id: number;
    key: string;
    icon: string;
    name: string;
    shortDesc: string;
    longDesc: string;
};

export async function getRunes(fetch: DatasetFetch, version: string) {
    const json = await fetchJson<RiotRunePath[]>(
        fetch,
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/runesReforged.json`,
    );

    return json;
}

export type RiotItem = {
    name: string;
    gold: {
        total: number;
    };
};

export async function getItems(fetch: DatasetFetch, version: string) {
    const json = await fetchJson<{ data: Record<string, RiotItem> }>(
        fetch,
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/item.json`,
    );

    return json.data;
}

export type RiotSummonerSpell = {
    name: string;
    key: string;
};

export async function getSummonerSpells(fetch: DatasetFetch, version: string) {
    const json = await fetchJson<{
        data: Record<string, RiotSummonerSpell>;
    }>(
        fetch,
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/summoner.json`,
    );

    return json.data;
}
