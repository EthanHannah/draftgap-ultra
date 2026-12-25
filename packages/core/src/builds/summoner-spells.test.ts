import { expect, test } from "bun:test";
import { Dataset } from "../models/dataset/Dataset";
import { getSummonerSpells } from "./summoner-spells";

const dataset = {
    summonerSpellData: { 4: {}, 11: {}, 12: {}, 14: {} },
} as unknown as Dataset;

test("takes the most played pair, not the one that wins most", () => {
    const spells: [string, number, number, number][] = [
        ["4_14", 60, 10, 100],
        ["4_12", 50, 85, 850],
        ["4_999", 50, 99, 9999],
    ];
    expect(getSummonerSpells({ spells }, dataset)).toEqual([4, 12]);
    expect(getSummonerSpells({ spells: [] }, dataset)).toBeUndefined();
});
