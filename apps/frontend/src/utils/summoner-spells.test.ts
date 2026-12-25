import { describe, expect, test } from "bun:test";
import { LolChampSelectChampSelectSession } from "../types/Lcu";
import { keepKeys, placeFlash, pushSpells, SpellPair } from "./summoner-spells";

const [FLASH, SMITE, TELEPORT, IGNITE] = [4, 11, 12, 14];

describe("summoner spells", () => {
    test("puts Flash on the chosen key", () => {
        for (const pair of [
            [FLASH, SMITE],
            [SMITE, FLASH],
        ] as SpellPair[]) {
            expect(placeFlash(pair, "D")).toEqual([FLASH, SMITE]);
            expect(placeFlash(pair, "F")).toEqual([SMITE, FLASH]);
        }
        expect(placeFlash([SMITE, IGNITE], "D")).toEqual([SMITE, IGNITE]);
    });

    test("keeps other spells on their key, but never moves Flash", () => {
        expect(keepKeys([IGNITE, TELEPORT], [TELEPORT, FLASH])).toEqual([
            TELEPORT,
            IGNITE,
        ]);
        expect(keepKeys([SMITE, FLASH], [FLASH, SMITE])).toEqual([
            SMITE,
            FLASH,
        ]);
    });

    function client(current: SpellPair, works = true) {
        const sent: SpellPair[] = [];
        return {
            sent,
            getSession: async () =>
                ({
                    localPlayerCellId: 3,
                    myTeam: [
                        {
                            cellId: 3,
                            spell1Id: current[0],
                            spell2Id: current[1],
                        },
                    ],
                }) as unknown as LolChampSelectChampSelectSession,
            setSpells: async (d: number, f: number) => {
                sent.push([d, f]);
                if (works) current = [d, f];
            },
            wait: async () => {},
        };
    }

    test("sets the spells once and confirms it", async () => {
        const c = client([TELEPORT, FLASH]);
        expect(await pushSpells([SMITE, FLASH], c)).toBeUndefined();
        expect(await pushSpells([SMITE, FLASH], c)).toBeUndefined();
        expect(c.sent).toEqual([[SMITE, FLASH]]);
    });

    test("reports spells that League did not change", async () => {
        const c = client([TELEPORT, FLASH], false);
        expect(await pushSpells([SMITE, FLASH], c)).toBeString();
    });
});
