import { expect, test } from "bun:test";
import { Dataset } from "../models/dataset/Dataset";
import { getJungleItems } from "./jungle-items";
import { LolalyticsBuildData } from "./lolalytics";

const dataset = {
    itemData: Object.fromEntries([1101, 1102, 1103].map((id) => [id, { id }])),
} as unknown as Dataset;
const getIds = (startSet: LolalyticsBuildData["startSet"]) =>
    getJungleItems({ startSet }, dataset).map(({ id }) => id);

test("adds up the games of a jungle item over all starting sets", () => {
    expect(
        getIds([
            ["1101_2003", 50, 40, 400],
            ["1103_2003", 50, 35, 350],
            [1103, 50, 25, 250],
        ]),
    ).toEqual([1103]);
});

test("lists every jungle item when none is known to be bought", () => {
    expect(getIds([["1056_2003", 50, 90, 900]])).toEqual([1101, 1102, 1103]);
});
