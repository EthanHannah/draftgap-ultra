import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { ChampionData } from "../models/dataset/ChampionData";
import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import { getSuggestions } from "../draft/suggestions";
import {
    PersonalGame,
    applyPersonalResults,
    getPersonalResult,
    getPersonalResults,
} from "./results";

const GRAVES = "104";

function createDataset(winrates: Record<string, number>, games = 1_000_000) {
    return {
        version: "test",
        date: "test",
        championData: Object.fromEntries(
            Object.entries(winrates).map(([key, winrate]) => {
                const statsByRole = Object.fromEntries(
                    ROLES.map((role) => [role, defaultChampionRoleData()]),
                ) as ChampionData["statsByRole"];
                statsByRole[Role.Jungle].games = games;
                statsByRole[Role.Jungle].wins = games * winrate;
                return [
                    key,
                    { id: key, key, name: key, i18n: {}, statsByRole },
                ];
            }),
        ),
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    } satisfies Dataset;
}

const play = (championKey: string, games: number, wins: number) =>
    Array.from(
        { length: games },
        (_, i): PersonalGame => ({
            championKey,
            role: Role.Jungle,
            win: i < wins,
        }),
    );

const points = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;

describe("personal results", () => {
    const dataset = createDataset({ [GRAVES]: 0.5, a: 0.5, b: 0.5, c: 0.5 });
    const others = [
        ...play("a", 100, 50),
        ...play("b", 100, 50),
        ...play("c", 100, 50),
    ];

    test("many bad games on a champion count heavily against it", () => {
        const results = getPersonalResults(dataset, dataset, [
            ...others,
            ...play(GRAVES, 150, 63),
        ]);
        const graves = getPersonalResult(results, GRAVES, Role.Jungle)!;
        expect(graves).toMatchObject({ games: 150, wins: 63 });
        expect(points(graves.rating)).toBeLessThan(-2.5);
        expect(points(graves.rating)).toBeGreaterThan(-4);
    });

    test("a few bad games barely matter", () => {
        const results = getPersonalResults(dataset, dataset, [
            ...others,
            ...play(GRAVES, 10, 3),
        ]);
        expect(
            Math.abs(
                points(getPersonalResult(results, GRAVES, Role.Jungle)!.rating),
            ),
        ).toBeLessThan(1.5);
    });

    test("a champion that wins for everyone earns no personal credit", () => {
        const strong = createDataset({ s: 0.55, a: 0.5 });
        const results = getPersonalResults(strong, strong, [
            ...play("s", 200, 110),
            ...play("a", 200, 100),
        ]);
        expect(
            points(getPersonalResult(results, "s", Role.Jungle)!.rating),
        ).toBeCloseTo(0, 1);
        expect(
            points(getPersonalResult(results, "a", Role.Jungle)!.rating),
        ).toBeCloseTo(0, 1);
    });

    test("is relative to the user's usual win rate", () => {
        const results = getPersonalResults(dataset, dataset, [
            ...play("a", 200, 120),
            ...play("b", 200, 120),
        ]);
        expect(
            getPersonalResult(results, "a", Role.Jungle)!.rating,
        ).toBeCloseTo(0);
    });

    test("handles no games, one champion and unknown champions", () => {
        expect(getPersonalResults(dataset, dataset, []).size).toBe(0);
        const single = getPersonalResults(
            dataset,
            dataset,
            play(GRAVES, 300, 100),
        );
        expect(
            getPersonalResult(single, GRAVES, Role.Jungle)!.rating,
        ).toBeCloseTo(0);
        const unknown = getPersonalResult(
            getPersonalResults(dataset, dataset, [
                { championKey: "new", win: true },
                ...others,
            ]),
            "new",
            Role.Top,
        )!;
        expect(Number.isFinite(unknown.rating)).toBe(true);
    });

    test("good games in one role do not hide bad games in another", () => {
        const inRole = (role: Role, games: PersonalGame[]) =>
            games.map((game) => ({ ...game, role }));
        const results = getPersonalResults(dataset, dataset, [
            ...others,
            ...inRole(Role.Top, play("sion", 100, 60)),
            ...inRole(Role.Jungle, play("sion", 100, 40)),
        ]);
        const sion = (role: Role) =>
            points(getPersonalResult(results, "sion", role)!.rating);
        expect(sion(Role.Top)).toBeCloseTo(2.5, 1);
        expect(sion(Role.Jungle)).toBeCloseTo(-2.5, 1);
        expect(getPersonalResult(results, "sion", Role.Jungle)).toMatchObject({
            games: 100,
            wins: 40,
            championGames: 200,
        });
    });

    test("games in another role count, but for less", () => {
        const results = getPersonalResults(dataset, dataset, [
            ...others,
            ...play(GRAVES, 200, 80),
        ]);
        const played = getPersonalResult(results, GRAVES, Role.Jungle)!;
        const unplayed = getPersonalResult(results, GRAVES, Role.Top)!;
        expect(unplayed.games).toBe(0);
        expect(unplayed.rating).toBeLessThan(0);
        expect(unplayed.rating).toBeCloseTo(played.rating / 2, 0);
    });

    test("champions the user does not know get a penalty that fades", () => {
        const results = getPersonalResults(
            dataset,
            dataset,
            [...others, ...play("b", 20, 10)],
            { a: 100_000, b: 100_000, c: 7_500 },
        );
        const rating = (key: string) =>
            points(getPersonalResult(results, key, Role.Jungle)!.rating);
        expect(rating(GRAVES)).toBeCloseTo(-5, 1);
        expect(rating("b")).toBeCloseTo(0, 1);

        const learning = getPersonalResults(dataset, dataset, others, {
            [GRAVES]: 7_500,
        });
        const partly = points(
            getPersonalResult(learning, GRAVES, Role.Jungle)!.rating,
        );
        // About ten games in, most of it is still there.
        expect(partly).toBeLessThan(-3);
        expect(partly).toBeGreaterThan(-4);

        // Known from normal games, or mastery not loaded: nothing to say.
        for (const mastery of [{ [GRAVES]: 200_000 }, undefined]) {
            expect(
                getPersonalResult(
                    getPersonalResults(dataset, dataset, others, mastery),
                    GRAVES,
                    Role.Jungle,
                ),
            ).toBeUndefined();
        }
    });

    test("good drafts do not count as being good at the champion", () => {
        const data = createDataset({ [GRAVES]: 0.5, a: 0.5, b: 0.5 });
        for (const [key, winrate] of [
            ["good", 0.55],
            ["even", 0.5],
        ] as const) {
            data.championData[key] = structuredClone(data.championData.a!);
            for (const role of ROLES) {
                const stats = data.championData[key].statsByRole[role];
                stats.games = 1_000_000;
                stats.wins = 1_000_000 * winrate;
            }
        }
        const getRating = (ally: string) =>
            getPersonalResult(
                getPersonalResults(data, data, [
                    ...play("a", 300, 150),
                    ...play("b", 300, 150),
                    ...play(GRAVES, 300, 195).map((game) => ({
                        ...game,
                        draft: {
                            team: [ally, GRAVES, ally, ally, ally],
                            enemy: Array<string>(5).fill("even"),
                        },
                    })),
                ]),
                GRAVES,
                Role.Jungle,
            )!.rating;
        // 65% wins: far better than expected, unless the drafts were 70% good.
        expect(points(getRating("even"))).toBeGreaterThan(5);
        expect(points(getRating("good"))).toBeLessThan(0);
    });

    test("re-ranks suggestions and leaves unplayed champions alone", () => {
        const data = createDataset({ [GRAVES]: 0.52, a: 0.51, b: 0.5 });
        const suggestions = getSuggestions(data, data, new Map(), new Map());
        expect(suggestions[0].championKey).toBe(GRAVES);
        const ranked = applyPersonalResults(
            suggestions,
            getPersonalResults(data, data, [
                ...play(GRAVES, 200, 80),
                ...play("b", 200, 100),
            ]),
        );
        expect(ranked.at(-1)!.championKey).toBe(GRAVES);
        const find = (list: typeof ranked, key: string) =>
            list.find((s) => s.championKey === key);
        expect(find(ranked, "a")).toBe(find(suggestions, "a"));
        // The champion's own numbers stay as they were.
        expect(find(ranked, GRAVES)!.draftResult.allyChampionRating).toEqual(
            find(suggestions, GRAVES)!.draftResult.allyChampionRating,
        );
    });
});
