import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { ChampionData } from "../models/dataset/ChampionData";
import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { analyzeDraft } from "./analysis";
import {
    getSuggestions,
    getSuggestionsWithRoleUncertainty,
} from "./suggestions";

function createDataset(keys: string[]): Dataset {
    return {
        version: "test",
        date: "test",
        championData: Object.fromEntries(
            keys.map((key) => [
                key,
                {
                    id: key,
                    key,
                    name: key,
                    i18n: {},
                    statsByRole: Object.fromEntries(
                        ROLES.map((role) => [role, defaultChampionRoleData()]),
                    ) as ChampionData["statsByRole"],
                },
            ]),
        ),
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

function setRole(
    dataset: Dataset,
    key: string,
    role: Role,
    games: number,
    winrate = 0.5,
) {
    const stats = dataset.championData[key].statsByRole[role];
    stats.games = games;
    stats.wins = games * winrate;
}

function setPair(
    dataset: Dataset,
    type: "matchup" | "synergy",
    [keyA, roleA]: [string, Role],
    [keyB, roleB]: [string, Role],
    winrate: number,
    games = 5000,
) {
    dataset.championData[keyA].statsByRole[roleA][type][roleB][keyB] = {
        championKey: keyB,
        games,
        wins: games * winrate,
    };
    dataset.championData[keyB].statsByRole[roleB][type][roleA][keyA] = {
        championKey: keyA,
        games,
        wins: games * (type === "matchup" ? 1 - winrate : winrate),
    };
}

const order = (suggestions: { championKey: string }[]) =>
    suggestions.map((s) => s.championKey);

describe("suggestions", () => {
    test("ranks by champion strength while the draft is empty", () => {
        const dataset = createDataset(["weak", "strong", "average"]);
        setRole(dataset, "weak", Role.Top, 100_000, 0.48);
        setRole(dataset, "strong", Role.Top, 100_000, 0.52);
        setRole(dataset, "average", Role.Top, 100_000, 0.5);

        expect(
            order(getSuggestions(dataset, dataset, new Map(), new Map())),
        ).toEqual(["strong", "average", "weak"]);
    });

    test("known enemies and allies change the ranking", () => {
        const dataset = createDataset(["a", "b", "enemy", "ally"]);
        for (const key of ["a", "b"]) setRole(dataset, key, Role.Top, 100_000);
        setRole(dataset, "enemy", Role.Top, 100_000);
        setRole(dataset, "ally", Role.Jungle, 100_000);
        setPair(dataset, "matchup", ["a", Role.Top], ["enemy", Role.Top], 0.55);
        setPair(
            dataset,
            "synergy",
            ["b", Role.Top],
            ["ally", Role.Jungle],
            0.55,
        );

        const top = (team: Map<Role, string>, enemy: Map<Role, string>) =>
            order(
                getSuggestions(dataset, dataset, team, enemy).filter(
                    (s) => s.role === Role.Top,
                ),
            )[0];
        expect(top(new Map(), new Map([[Role.Top, "enemy"]]))).toBe("a");
        expect(top(new Map([[Role.Jungle, "ally"]]), new Map())).toBe("b");
    });

    test("scores are the full draft analysis with the champion added", () => {
        const dataset = createDataset(["a", "enemy"]);
        setRole(dataset, "a", Role.Top, 100_000, 0.51);
        setRole(dataset, "enemy", Role.Top, 100_000, 0.49);
        const enemy = new Map([[Role.Top, "enemy"]]);

        const [suggestion] = getSuggestions(dataset, dataset, new Map(), enemy);
        expect(suggestion.draftResult.winrate).toBeCloseTo(
            analyzeDraft(dataset, dataset, new Map([[Role.Top, "a"]]), enemy)
                .winrate,
        );
    });

    test("skips picked champions and filled roles", () => {
        const dataset = createDataset(["ally", "enemy", "free"]);
        for (const key of ["ally", "enemy", "free"]) {
            setRole(dataset, key, Role.Top, 100_000);
            setRole(dataset, key, Role.Middle, 100_000);
        }
        const suggestions = getSuggestions(
            dataset,
            dataset,
            new Map([[Role.Top, "ally"]]),
            new Map([[Role.Middle, "enemy"]]),
        );
        expect(suggestions.map((s) => [s.championKey, s.role])).toEqual([
            ["free", Role.Middle],
        ]);
    });

    test("popularity thresholds scale with the size of the dataset", () => {
        for (const scale of [1, 0.01]) {
            const dataset = createDataset(["common", "niche", "unplayed"]);
            setRole(dataset, "common", Role.Top, 10_000_000 * scale);
            setRole(dataset, "niche", Role.Top, 10_000 * scale);
            setRole(dataset, "unplayed", Role.Top, 1000 * scale);
            const suggestions = getSuggestions(
                dataset,
                dataset,
                new Map(),
                new Map(),
            );
            expect(
                Object.fromEntries(
                    suggestions.map((s) => [s.championKey, s.isNiche]),
                ),
            ).toEqual({ common: false, niche: true });
        }
    });

    test("weights an enemy flex pick by its possible roles", () => {
        const dataset = createDataset(["a", "flex"]);
        setRole(dataset, "a", Role.Top, 100_000);
        setRole(dataset, "flex", Role.Top, 100_000);
        setRole(dataset, "flex", Role.Middle, 100_000);
        setPair(dataset, "matchup", ["a", Role.Top], ["flex", Role.Top], 0.6);

        const winrate = (enemy: [Map<Role, string>, number][]) =>
            getSuggestionsWithRoleUncertainty(
                dataset,
                dataset,
                [[new Map(), 1]],
                enemy,
            ).find((s) => s.championKey === "a")!.draftResult.winrate;
        const top = new Map([[Role.Top, "flex"]]);
        const middle = new Map([[Role.Middle, "flex"]]);
        expect(
            winrate([
                [top, 0.25],
                [middle, 0.75],
            ]),
        ).toBeCloseTo(
            winrate([[top, 1]]) * 0.25 + winrate([[middle, 1]]) * 0.75,
        );
    });

    test("only uses ally assignments that leave the suggested role open", () => {
        const dataset = createDataset(["a", "flex"]);
        setRole(dataset, "a", Role.Top, 100_000);
        setRole(dataset, "flex", Role.Top, 100_000);
        setRole(dataset, "flex", Role.Middle, 100_000);
        setPair(
            dataset,
            "synergy",
            ["a", Role.Top],
            ["flex", Role.Middle],
            0.6,
        );
        const middle = new Map([[Role.Middle, "flex"]]);

        const [uncertain] = getSuggestionsWithRoleUncertainty(
            dataset,
            dataset,
            [
                [new Map([[Role.Top, "flex"]]), 0.9],
                [middle, 0.1],
            ],
            [[new Map(), 1]],
        );
        const [certain] = getSuggestions(dataset, dataset, middle, new Map());
        expect(uncertain.role).toBe(Role.Top);
        expect(uncertain.draftResult.winrate).toBeCloseTo(
            certain.draftResult.winrate,
        );
    });

    test("an empty dataset yields no suggestions", () => {
        const dataset = createDataset([]);
        expect(getSuggestions(dataset, dataset, new Map(), new Map())).toEqual(
            [],
        );
    });
});
