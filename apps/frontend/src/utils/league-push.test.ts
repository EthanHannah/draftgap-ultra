import { describe, expect, test } from "bun:test";
import {
    createItemSet,
    createRunePageData,
    ITEM_SET_NAME,
    ItemSetList,
    pushItemSet,
    pushRunePage,
    RUNE_PAGE_NAME,
    RunePage,
    StoredRunePage,
} from "./league-push";

const wait = async () => {};

const runes = (keystone: number): RunePage => ({
    name: RUNE_PAGE_NAME,
    primaryStyleId: 8000,
    subStyleId: 8400,
    selectedPerkIds: [keystone, 1, 2, 3, 4, 5, 6, 7, 8],
    current: true,
});
const mine: StoredRunePage = {
    ...runes(99),
    id: 1,
    name: "My page",
};

function runeClient(
    pages: StoredRunePage[],
    { ignoresUpdates = false, maxPages = 5 } = {},
) {
    let nextId = 100;
    const select = (page: StoredRunePage) =>
        pages.forEach((other) => (other.current = other.id === page.id));
    return {
        pages,
        wait,
        getPages: async () => structuredClone(pages),
        createPage: async (page: RunePage) => {
            if (pages.length >= maxPages) throw "400: Max pages reached";
            const created = { ...page, id: nextId++ };
            pages.push(created);
            select(created);
        },
        updatePage: async (page: StoredRunePage) => {
            if (ignoresUpdates) return;
            const index = pages.findIndex(({ id }) => id === page.id);
            pages[index] = page;
            select(page);
        },
        deletePage: async (id: number) => {
            const index = pages.findIndex((page) => page.id === id);
            pages.splice(index, 1);
        },
    };
}

describe("rune page", () => {
    test("is created once, then reused", async () => {
        const client = runeClient([{ ...mine }]);
        expect(await pushRunePage(runes(8005), client)).toBeUndefined();
        expect(await pushRunePage(runes(8010), client)).toBeUndefined();
        expect(client.pages).toHaveLength(2);
        expect(client.pages[0]).toEqual({ ...mine, current: false });
        expect(client.pages[1]).toEqual({ ...runes(8010), id: 100 });
    });

    test("is replaced when the client ignores updates", async () => {
        const client = runeClient([{ ...mine }, { ...runes(8005), id: 2 }], {
            ignoresUpdates: true,
        });
        expect(await pushRunePage(runes(8010), client)).toBeUndefined();
        expect(client.pages.map(({ id }) => id)).toEqual([1, 100]);
        expect(client.pages[1].selectedPerkIds[0]).toBe(8010);
    });

    test("counts as saved when League returns the runes in another order", async () => {
        const client = runeClient([{ ...mine }]);
        const getPages = client.getPages;
        client.getPages = async () =>
            (await getPages()).map((page) => ({
                ...page,
                selectedPerkIds: [...page.selectedPerkIds].reverse(),
            }));
        expect(await pushRunePage(runes(8005), client)).toBeUndefined();
        expect(client.pages).toHaveLength(2);
    });

    test("never takes a page of the user when there is no room", async () => {
        const client = runeClient([{ ...mine }], { maxPages: 1 });
        expect(await pushRunePage(runes(8010), client)).toContain("full");
        expect(client.pages).toEqual([mine]);
    });

    test("lists runes in the order League expects", () => {
        const page = {
            primary: [8005, 9111, 9104, 8014],
            secondary: [8444, 8451],
            shards: [5005, 5008, 5001],
        };
        const runeData = { 8005: { pathId: 8000 }, 8444: { pathId: 8400 } };
        expect(createRunePageData(page, runeData)).toEqual({
            name: RUNE_PAGE_NAME,
            primaryStyleId: 8000,
            subStyleId: 8400,
            selectedPerkIds: [
                8005, 9111, 9104, 8014, 8444, 8451, 5005, 5008, 5001,
            ],
            current: true,
        });
        expect(createRunePageData(page, {})).toBeUndefined();
    });
});

const blocks = (...itemIds: number[]) => [{ title: "Core", itemIds }];
const userSet = (uid: string) => ({
    title: "Mine",
    uid,
    unknownField: { kept: true },
    blocks: [],
});

function itemClient(initial: ItemSetList | null) {
    const client = {
        list: initial,
        writes: 0,
        wait,
        createUid: () => "new",
        getItemSets: async () => structuredClone(client.list),
        replaceItemSets: async (list: ItemSetList) => {
            client.writes++;
            client.list = list;
        },
    };
    return client;
}

describe("item set", () => {
    test("is created once, then reused for other champions", async () => {
        const client = itemClient({
            accountId: 7,
            timestamp: 1,
            itemSets: [userSet("a")],
        });
        expect(await pushItemSet("54", blocks(1, 2), client)).toBeUndefined();
        client.list!.itemSets.push(userSet("b"));
        expect(await pushItemSet("103", blocks(3), client)).toBeUndefined();
        expect(client.list).toEqual({
            accountId: 7,
            timestamp: 1,
            itemSets: [
                userSet("a"),
                createItemSet("103", blocks(3), "new"),
                userSet("b"),
            ],
        });
    });

    test("cleans up duplicates of its own set only", async () => {
        const own = (uid: string) => createItemSet("1", blocks(1), uid);
        const client = itemClient({
            itemSets: [own("x"), userSet("a"), own("y")],
        });
        expect(await pushItemSet("54", blocks(2), client)).toBeUndefined();
        expect(client.list!.itemSets.map(({ uid }) => uid)).toEqual(["x", "a"]);
    });

    test("writes nothing after a failed read or when there is no room", async () => {
        for (const list of [
            null,
            {} as ItemSetList,
            { itemSets: [{ ...userSet("a"), notes: "x".repeat(70_000) }] },
        ]) {
            const client = itemClient(list);
            expect(await pushItemSet("54", blocks(1), client)).toBeString();
            expect(client.writes).toBe(0);
        }
    });

    test("reports it when League drops a set", async () => {
        const client = itemClient({ itemSets: [userSet("a")] });
        client.replaceItemSets = async (list) => {
            client.list = { ...list, itemSets: list.itemSets.slice(1) };
        };
        expect(await pushItemSet("54", blocks(1), client)).toContain("confirm");
    });

    test("only holds items that the shop sells", () => {
        const MURAMANA = 3042;
        const set = createItemSet(
            "81",
            [...blocks(MURAMANA), { title: "Empty", itemIds: [] }],
            "x",
        );
        expect(set.title).toBe(ITEM_SET_NAME);
        expect(set.blocks).toEqual([
            expect.objectContaining({ items: [{ id: "3004", count: 1 }] }),
        ]);
    });
});
