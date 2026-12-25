import { describe, expect, test } from "bun:test";
import { FullBuildSets } from "./combined-builds";
import { LolalyticsBuildData } from "./lolalytics";
import {
    BuildSources,
    createMatchedBuild,
    getEnemyEffect,
    rankKeystonesAgainst,
} from "./matched-builds";
import { getCoreCandidates } from "./recommendations";

type Row = [id: number, winrate: number, games: number];

function page(
    games: number,
    item1: Row[],
    boots: Row[] = [],
    keystones: Row[] = [],
) {
    const toRows = (rows: Row[]) =>
        rows.map(([id, winrate, count]) => [
            id,
            winrate,
            (100 * count) / games,
            count,
        ]);
    return {
        header: { n: games, wr: 50 },
        runes: {
            stats: Object.fromEntries(
                keystones.map(([id, winrate, count]) => [
                    id,
                    [[(100 * count) / games, winrate, count]],
                ]),
            ),
        },
        boots: toRows(boots),
        item1: toRows(item1),
        item2: [],
        item3: [],
        item4: [],
        item5: [],
    } as unknown as LolalyticsBuildData;
}

// Items 1 to 3 are the damage build and 4 to 6 the tank build.
const DAMAGE = [1, 2, 3];
const TANK = [4, 5, 6];
const ARMOR_BOOTS = 21;
const MAGIC_RESIST_BOOTS = 22;
const ARMOR = 31;
const MAGIC_RESIST = 32;
const MEJAIS = 3041;
const GAMES = 100_000;

const rows = (ids: number[], games: number, winrate = 50) =>
    ids.map((id): Row => [id, winrate, games]);
const bootsRows = (armor: number, magicResist: number): Row[] => [
    [ARMOR_BOOTS, 50, armor],
    [MAGIC_RESIST_BOOTS, 50, magicResist],
];

const itemData = Object.fromEntries(
    [
        ...DAMAGE,
        ...TANK,
        ARMOR_BOOTS,
        MAGIC_RESIST_BOOTS,
        ARMOR,
        MAGIC_RESIST,
        MEJAIS,
    ].map((id) => [id, { id, name: String(id), gold: 3000 }]),
);
const empty: FullBuildSets = {
    itemBootSet1: {},
    itemBootSet2: {},
    itemBootSet3: {},
    itemBootSet4: {},
    itemBootSet5: {},
    itemBootSet6: {},
};
const sets: FullBuildSets = {
    ...empty,
    itemBootSet4: {
        [`1_${ARMOR_BOOTS}_2_3`]: [30_000, 16_500],
        [`4_${ARMOR_BOOTS}_5_6`]: [20_000, 10_000],
    },
    coreSets: {
        ...empty,
        itemBootSet3: { "1_2_3": [30_000, 16_500], "4_5_6": [15_000, 7_500] },
        itemBootSet4: {
            [`4_5_6_${ARMOR}`]: [3_000, 1_500],
            [`4_5_6_${MAGIC_RESIST}`]: [2_000, 1_000],
            [`4_5_6_${MEJAIS}`]: [4_000, 3_000],
        },
    },
};
const base = page(
    GAMES,
    [
        ...rows(DAMAGE, 60_000),
        ...rows(TANK, 40_000),
        ...rows([ARMOR], 20_000),
        ...rows([MAGIC_RESIST], 20_000),
    ],
    bootsRows(60_000, 30_000),
);
const sources: BuildSources = {
    base,
    enemyBase: base,
    enemies: [],
    sets,
    bootIds: new Set([ARMOR_BOOTS, MAGIC_RESIST_BOOTS]),
};
const candidates = getCoreCandidates(sets.coreSets, { itemData });
const create = (
    runePage?: LolalyticsBuildData,
    enemies: BuildSources["enemies"] = [],
) =>
    createMatchedBuild(
        candidates,
        runePage,
        { ...sources, enemies },
        {
            itemData,
        },
    )!;
const ids = (items: { id: number }[]) => items.map((item) => item.id);

const tankRune = page(
    20_000,
    [...rows(DAMAGE, 1_000), ...rows(TANK, 19_000)],
    bootsRows(12_000, 6_000),
);
const damageRune = page(
    80_000,
    [...rows(DAMAGE, 76_000), ...rows(TANK, 4_000)],
    bootsRows(48_000, 24_000),
);
const magicEnemy = {
    championKey: "17",
    data: page(
        10_000,
        [
            ...rows([...DAMAGE, ...TANK], 5_000),
            ...rows([ARMOR], 1_000),
            ...rows([MAGIC_RESIST], 5_000),
        ],
        bootsRows(1_000, 8_000),
    ),
};

describe("matched builds", () => {
    test("follow the rune, even when another build wins more", () => {
        expect(ids(create().items)).toEqual([1, ARMOR_BOOTS, 2, 3]);
        expect(ids(create(damageRune).items)).toEqual([1, ARMOR_BOOTS, 2, 3]);
        expect(ids(create(tankRune).items)).toEqual([4, ARMOR_BOOTS, 5, 6]);
        expect(create(tankRune).share).toBeGreaterThan(0.9);
    });

    test("swap boots for the enemy team, and say why", () => {
        const usual = create(tankRune);
        expect(ids(usual.laterItems)).toEqual([
            MAGIC_RESIST_BOOTS,
            ARMOR,
            MAGIC_RESIST,
        ]);
        expect(usual.items.every((item) => !item.answers.length)).toBe(true);

        const adapted = create(tankRune, [magicEnemy]);
        expect(ids(adapted.items)).toEqual([4, MAGIC_RESIST_BOOTS, 5, 6]);
        expect(adapted.items[1].answers).toEqual(["17"]);
        expect(ids(adapted.laterItems)[0]).toBe(ARMOR_BOOTS);
        expect(adapted.laterItems[2]).toEqual({
            id: MAGIC_RESIST,
            answers: ["17"],
        });
    });

    test("list up to six later items, chosen for the enemies but most bought first", () => {
        const RARE = 40;
        const LATER = [41, 42, 43, 44, 45, 46, MAGIC_RESIST];
        const allItems = Object.fromEntries(
            [...Object.keys(itemData).map(Number), RARE, ...LATER].map((id) => [
                id,
                { id, name: String(id), gold: 3000 },
            ]),
        );
        const getLater = (enemies: BuildSources["enemies"]) =>
            ids(
                createMatchedBuild(
                    candidates.filter(({ itemIds }) => itemIds[0] === 4),
                    undefined,
                    {
                        ...sources,
                        enemies,
                        sets: {
                            ...sets,
                            coreSets: {
                                ...sets.coreSets!,
                                itemBootSet4: Object.fromEntries([
                                    ...LATER.map((id, i) => [
                                        `4_5_6_${id}`,
                                        [2_000 - i * 100, 1_000 - i * 50],
                                    ]),
                                    [`4_5_6_${RARE}`, [400, 200]],
                                ]),
                            },
                        },
                    },
                    { itemData: allItems },
                )!.laterItems,
            );
        expect(getLater([])).toEqual([
            MAGIC_RESIST_BOOTS,
            41,
            42,
            43,
            44,
            45,
            46,
        ]);
        const adapted = getLater([magicEnemy]);
        expect(adapted).toHaveLength(7);
        expect(adapted.at(-1)).toBe(MAGIC_RESIST);
        expect(adapted).not.toContain(RARE);
    });

    test("never leave the rune's builds because of an enemy", () => {
        const enemy = {
            championKey: "17",
            data: page(10_000, [
                ...rows(DAMAGE, 10_000, 60),
                ...rows(TANK, 100, 40),
            ]),
        };
        expect(ids(create(tankRune, [enemy]).items)).toEqual([
            4,
            ARMOR_BOOTS,
            5,
            6,
        ]);
    });

    test("later items come from games with this core", () => {
        expect(ids(create(damageRune).laterItems)).toEqual([
            MAGIC_RESIST_BOOTS,
        ]);
        expect(ids(create(tankRune).laterItems)).not.toContain(MEJAIS);
    });

    test("have boots where players of this build buy them, or not at all", () => {
        const createWith = (paths: FullBuildSets["itemBootSet4"]) =>
            ids(
                createMatchedBuild(
                    candidates,
                    tankRune,
                    { ...sources, sets: { ...sets, itemBootSet4: paths } },
                    { itemData },
                )!.items,
            );
        const boots = ARMOR_BOOTS;
        expect(createWith({ [`${boots}_4_5_6`]: [9_000, 4_500] })).toEqual([
            boots,
            4,
            5,
            6,
        ]);
        expect(createWith({ [`4_5_6_${boots}`]: [9_000, 4_500] })).toEqual([
            4,
            5,
            6,
            boots,
        ]);
        expect(
            createWith({
                [`4_5_6_${ARMOR}`]: [9_000, 4_500],
                [`4_5_6_${boots}`]: [1_000, 500],
            }),
        ).toEqual([4, 5, 6]);
    });

    test("offer other boots only when they are common and boots are bought", () => {
        const getLater = (magicResist: number, paths = sets.itemBootSet4) => {
            const data = page(
                GAMES,
                rows([...DAMAGE, ...TANK], 50_000),
                bootsRows(60_000, magicResist),
            );
            return ids(
                createMatchedBuild(
                    candidates,
                    undefined,
                    {
                        ...sources,
                        base: data,
                        enemyBase: data,
                        sets: { ...sets, itemBootSet4: paths },
                    },
                    { itemData },
                )!.laterItems,
            );
        };
        expect(getLater(11_000)).toContain(MAGIC_RESIST_BOOTS);
        expect(getLater(9_000)).not.toContain(MAGIC_RESIST_BOOTS);
        expect(
            getLater(30_000, { [`1_2_3_${ARMOR}`]: [9_000, 4_500] }),
        ).toEqual([]);
    });

    test("have the usual boots last when their place is not known", () => {
        const items = createMatchedBuild(
            candidates,
            tankRune,
            { ...sources, sets: undefined },
            { itemData },
        )!.items;
        expect(ids(items)).toHaveLength(4);
        expect(sources.bootIds.has(ids(items)[3])).toBe(true);
    });

    test("leave boots out for champions that do not buy them", () => {
        const noBoots = page(GAMES, rows([...DAMAGE, ...TANK], 50_000));
        const build = createMatchedBuild(
            candidates,
            undefined,
            { ...sources, base: noBoots, enemyBase: noBoots },
            { itemData },
        );
        expect(ids(build!.items)).toEqual(DAMAGE);
    });

    test("do not exist without a well-supported core", () => {
        expect(
            createMatchedBuild([], undefined, sources, { itemData }),
        ).toBeUndefined();
    });
});

describe("enemy effect", () => {
    const enemy = page(10_000, []);
    test("trusts large samples more than small ones", () => {
        const usual = { games: 50_000, wins: 25_000 };
        const small = getEnemyEffect(
            { games: 100, wins: 55 },
            usual,
            enemy,
            base,
        );
        const large = getEnemyEffect(
            { games: 50_000, wins: 27_500 },
            usual,
            enemy,
            base,
        );
        expect(small).toBeGreaterThan(0);
        expect(small).toBeLessThan(large / 10);
    });
    test("ignores an advantage the option has against everyone", () => {
        const option = { games: 10_000, wins: 6_000 };
        expect(getEnemyEffect(option, option, enemy, base)).toBeCloseTo(0);
        expect(getEnemyEffect({ games: 0, wins: 0 }, option, enemy, base)).toBe(
            0,
        );
    });
    test("can reorder keystones", () => {
        const keystones = [
            { id: 1, score: 0.51, games: 50_000 },
            { id: 2, score: 0.505, games: 50_000 },
        ];
        const runes = (first: number, second: number) =>
            page(
                GAMES,
                [],
                [],
                [
                    [1, first, 50_000],
                    [2, second, 50_000],
                ],
            );
        const rank = (enemies: BuildSources["enemies"]) =>
            rankKeystonesAgainst(keystones, {
                enemyBase: runes(50, 50),
                enemies,
            }).map(({ id }) => id);
        expect(rank([])).toEqual([1, 2]);
        expect(rank([{ championKey: "17", data: runes(48, 52) }])).toEqual([
            2, 1,
        ]);
    });
});
