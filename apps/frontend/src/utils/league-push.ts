export const RUNE_PAGE_NAME = "DraftGap runes";
export const ITEM_SET_NAME = "DraftGap build";

export const CORE_TITLE = "Core build";
export const SITUATIONAL_TITLE = "Situational";

const SUMMONERS_RIFT = 11;
// League refuses item sets of 64 KiB or more, counted over all of them.
const MAX_ITEM_SETS_BYTES = 64 * 1024 - 1;

const CONFIRM_ATTEMPTS = 4;
const CONFIRM_DELAY_MS = 200;

// Upgrades that cannot be bought, and the item they grow out of.
const SHOP_ITEMS: Record<number, number | undefined> = {
    3040: 3003, // Seraph's Embrace, from Archangel's Staff
    3042: 3004, // Muramana, from Manamune
    3121: 3119, // Fimbulwinter, from Winter's Approach
};

export type RunePage = {
    name: string;
    primaryStyleId: number;
    subStyleId: number;
    selectedPerkIds: number[];
    current: boolean;
};

export type StoredRunePage = RunePage & { id: number; isEditable?: boolean };

export type ItemSet = {
    title: string;
    uid: string;
    [field: string]: unknown;
};

export type ItemSetList = {
    itemSets: ItemSet[];
    [field: string]: unknown;
};

export type ItemSetBlock = { title: string; itemIds: number[] };

type Wait = (ms: number) => Promise<void>;
const defaultWait: Wait = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

/** League can take a moment before it returns what was just saved. */
async function confirm(check: () => Promise<boolean>, wait: Wait) {
    for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
        if (await check()) return true;
        await wait(CONFIRM_DELAY_MS);
    }
    return false;
}

export function createRunePageData(
    page: { primary: number[]; secondary: number[]; shards: number[] },
    runeData: Record<number, { pathId: number } | undefined>,
): RunePage | undefined {
    const primaryStyleId = runeData[page.primary[0]]?.pathId;
    const subStyleId = runeData[page.secondary[0]]?.pathId;
    if (!primaryStyleId || !subStyleId) return undefined;
    return {
        name: RUNE_PAGE_NAME,
        primaryStyleId,
        subStyleId,
        selectedPerkIds: [...page.primary, ...page.secondary, ...page.shards],
        current: true,
    };
}

/** League may return the same runes in another order. */
const getPerkKey = ({ selectedPerkIds }: RunePage) =>
    [...selectedPerkIds].sort((a, b) => a - b).join();

type RuneClient = {
    getPages: () => Promise<StoredRunePage[] | null>;
    createPage: (page: RunePage) => Promise<void>;
    updatePage: (page: StoredRunePage) => Promise<void>;
    deletePage: (id: number) => Promise<void>;
    wait?: Wait;
};

/**
 * Puts the runes in the one DraftGap page and selects it. Pages of the user are
 * never changed. Returns a message for the user when it did not work.
 */
export async function pushRunePage(
    page: RunePage,
    client: RuneClient,
): Promise<string | undefined> {
    const wait = client.wait ?? defaultWait;
    const findOwn = async () =>
        (await client.getPages())?.find(({ name }) => name === page.name);
    const isSaved = async () => {
        const saved = await findOwn();
        return (
            !!saved?.current &&
            saved.primaryStyleId === page.primaryStyleId &&
            saved.subStyleId === page.subStyleId &&
            getPerkKey(saved) === getPerkKey(page)
        );
    };

    const own = await findOwn();
    if (own) {
        try {
            await client.updatePage({ ...own, ...page });
            if (await confirm(isSaved, wait)) return undefined;
        } catch (e) {
            console.error("Could not update the rune page", e);
        }
        // Some client versions ignore updates, but do accept a new page.
        await client.deletePage(own.id);
    }

    try {
        await client.createPage(page);
    } catch (e) {
        if (/max/i.test(String(e))) {
            return "Your rune pages are full. Delete one in League, then push again";
        }
        throw e;
    }
    return (await confirm(isSaved, wait))
        ? undefined
        : "League did not save the runes. Check your rune pages";
}

export function createItemSet(
    championKey: string,
    blocks: ItemSetBlock[],
    uid: string,
): ItemSet {
    return {
        title: ITEM_SET_NAME,
        uid,
        type: "custom",
        map: "any",
        mode: "any",
        startedFrom: "blank",
        sortrank: 0,
        associatedChampions: [Number(championKey)],
        associatedMaps: [SUMMONERS_RIFT],
        preferredItemSlots: [],
        blocks: blocks
            .filter(({ itemIds }) => itemIds.length)
            .map(({ title, itemIds }) => ({
                type: title,
                items: itemIds.map((id) => ({
                    id: String(SHOP_ITEMS[id] ?? id),
                    count: 1,
                })),
                showIfSummonerSpell: "",
                hideIfSummonerSpell: "",
            })),
    };
}

type ItemSetClient = {
    getItemSets: () => Promise<ItemSetList | null>;
    replaceItemSets: (list: ItemSetList) => Promise<void>;
    createUid: () => string;
    wait?: Wait;
};

/**
 * Puts the build in the one DraftGap item set. League only takes the complete
 * list, so all other sets are sent back exactly as they were read. Returns a
 * message for the user when it did not work.
 */
export async function pushItemSet(
    championKey: string,
    blocks: ItemSetBlock[],
    client: ItemSetClient,
): Promise<string | undefined> {
    const list = await client.getItemSets();
    // Saving after a failed read would delete the user's own sets.
    if (!Array.isArray(list?.itemSets)) {
        return "Could not read your item sets, so nothing was changed";
    }

    const isOwn = ({ title }: ItemSet) => title === ITEM_SET_NAME;
    const ownIndex = list.itemSets.findIndex(isOwn);
    const set = createItemSet(
        championKey,
        blocks,
        list.itemSets[ownIndex]?.uid ?? client.createUid(),
    );
    const updated = {
        ...list,
        itemSets:
            ownIndex === -1
                ? [...list.itemSets, set]
                : list.itemSets.flatMap((existing, index) => {
                      if (index === ownIndex) return [set];
                      return isOwn(existing) ? [] : [existing];
                  }),
    };
    const size = new TextEncoder().encode(JSON.stringify(updated)).length;
    if (size > MAX_ITEM_SETS_BYTES) {
        return "Your item sets are full. Delete some in League, then push again";
    }

    await client.replaceItemSets(updated);

    const isSaved = async () => {
        const saved = (await client.getItemSets())?.itemSets ?? [];
        const savedUids = new Set(saved.map(({ uid }) => uid));
        const savedSet = saved.find(({ uid }) => uid === set.uid);
        return (
            updated.itemSets.every(({ uid }) => savedUids.has(uid)) &&
            getItemIds(savedSet) === getItemIds(set) &&
            String(savedSet?.associatedChampions) ===
                String(set.associatedChampions)
        );
    };
    return (await confirm(isSaved, client.wait ?? defaultWait))
        ? undefined
        : "League did not confirm the build. Check your item sets";
}

function getItemIds(set: ItemSet | undefined) {
    const blocks = (set?.blocks ?? []) as { items: { id: string }[] }[];
    return blocks.flatMap(({ items }) => items.map(({ id }) => id)).join();
}
