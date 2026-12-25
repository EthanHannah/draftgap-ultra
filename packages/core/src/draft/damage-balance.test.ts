import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { ChampionData } from "../models/dataset/ChampionData";
import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { analyzeDraft } from "./analysis";
import { analyzeDamageBalance } from "./damage-balance";

// Champions "0" to "100", named after the percentage of physical damage.
const dataset = {
    version: "test",
    date: "test",
    championData: Object.fromEntries(
        Array.from({ length: 101 }, (_, physical) => {
            const key = String(physical);
            const statsByRole = Object.fromEntries(
                ROLES.map((role) => [
                    role,
                    {
                        ...defaultChampionRoleData(),
                        games: 100_000,
                        wins: 50_000,
                        damageProfile: {
                            physical,
                            magic: 100 - physical,
                            true: 10,
                        },
                    },
                ]),
            ) as ChampionData["statsByRole"];
            return [key, { id: key, key, name: key, i18n: {}, statsByRole }];
        }),
    ),
    itemData: {},
    runeData: {},
    runePathData: {},
    statShardData: {},
    summonerSpellData: {},
} satisfies Dataset;

const team = (...physical: number[]) =>
    new Map(physical.map((share, i) => [ROLES[i], String(share)]));

describe("damage balance", () => {
    test("only penalizes teams above 70% of one damage type", () => {
        const rating = (...shares: number[]) =>
            analyzeDamageBalance(dataset, team(...shares)).rating;
        expect(rating(50, 50, 50, 50, 50)).toBe(0);
        expect(rating(70, 70, 70, 70, 69)).toBe(0);
        expect(rating(75, 75, 75, 75, 75)).toBeCloseTo(-15);
        expect(rating(25, 25, 25, 25, 25)).toBeCloseTo(-15);
        expect(rating(80, 80, 80, 80, 80)).toBeCloseTo(-30);
        expect(rating(100, 100, 100, 100, 100)).toBeCloseTo(-30);
    });

    test("ignores early drafts and assumes an average fifth pick", () => {
        expect(analyzeDamageBalance(dataset, team(100, 100, 100)).rating).toBe(
            0,
        );
        const balance = analyzeDamageBalance(dataset, team(95, 95, 95, 95));
        expect(balance.physicalShare).toBeCloseTo(0.86);
        expect(balance.rating).toBeCloseTo(-30);
    });

    test("counts for both teams", () => {
        const oneSided = team(100, 99, 98, 97, 96);
        const balanced = team(50, 51, 52, 53, 54);
        const ally = analyzeDraft(dataset, dataset, oneSided, balanced);
        const enemy = analyzeDraft(dataset, dataset, balanced, oneSided);
        expect(ally.totalRating).toBeCloseTo(-30);
        expect(enemy.totalRating).toBeCloseTo(30);
        expect(ally.allyDamageBalance.physicalShare).toBeCloseTo(0.98);
        expect(
            analyzeDraft(
                dataset,
                dataset,
                oneSided,
                new Map([[Role.Top, "50"]]),
            ).enemyDamageBalance.rating,
        ).toBe(0);
    });
});
