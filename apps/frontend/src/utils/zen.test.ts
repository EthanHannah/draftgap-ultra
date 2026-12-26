import { describe, expect, test } from "bun:test";
import { Role } from "@draftgap/core/src/models/Role";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import { LolChampSelectChampSelectSession } from "../types/Lcu";
import { getTurnTimeLeft, completeTurn } from "./lock-in";
import {
    getActiveAction,
    getBestPicks,
    getPickReason,
    getTeammateCertainty,
    PODIUM_SIZE,
} from "./zen";

const suggestion = (
    championKey: string,
    role: Role = Role.Middle,
    isNiche = false,
    duos: [string, string, number][] = [],
    matchups: [string, string, number][] = [],
) =>
    ({
        championKey,
        role,
        isNiche,
        draftResult: {
            allyDuoRating: {
                duoResults: duos.map(
                    ([championKeyA, championKeyB, rating]) => ({
                        championKeyA,
                        championKeyB,
                        rating,
                    }),
                ),
            },
            matchupRating: {
                matchupResults: matchups.map(
                    ([championKeyA, championKeyB, rating]) => ({
                        championKeyA,
                        championKeyB,
                        rating,
                    }),
                ),
            },
        },
    }) as unknown as Suggestion;

const all = {
    role: undefined,
    limit: PODIUM_SIZE,
    isUnavailable: () => false,
    isFavourite: () => false,
};
const keys = (picks: Suggestion[]) => picks.map((p) => p.championKey);

describe("picks", () => {
    test("shows the best three in order for the user's role", () => {
        const suggestions = [
            suggestion("1", Role.Top),
            suggestion("2"),
            suggestion("3"),
            suggestion("4", Role.Support),
            suggestion("5"),
            suggestion("6"),
        ];
        expect(
            keys(getBestPicks(suggestions, { ...all, role: Role.Middle })),
        ).toEqual(["2", "3", "5"]);
        // Top is role 0, which must not count as "no role".
        expect(
            keys(getBestPicks(suggestions, { ...all, role: Role.Top })),
        ).toEqual(["1"]);
    });

    test("skips unavailable and niche champions, but keeps favourites", () => {
        const suggestions = [
            suggestion("1", Role.Middle, true),
            suggestion("2"),
            suggestion("3", Role.Middle, true),
            suggestion("4"),
        ];
        expect(
            keys(
                getBestPicks(suggestions, {
                    ...all,
                    isUnavailable: (key) => key === "2",
                    isFavourite: (key) => key === "3",
                }),
            ),
        ).toEqual(["3", "4"]);
    });

    test("shows a champion once when the role is unknown", () => {
        const suggestions = [suggestion("1", Role.Top), suggestion("1")];
        expect(keys(getBestPicks(suggestions, all))).toEqual(["1"]);
    });

    test("lists every pick, and finds niche ones by searching", () => {
        const suggestions = ["1", "2", "3", "4"].map((key) =>
            suggestion(key, Role.Middle, key === "4"),
        );
        const list = { ...all, limit: undefined };
        expect(keys(getBestPicks(suggestions, list))).toEqual(["1", "2", "3"]);
        expect(
            keys(
                getBestPicks(suggestions, {
                    ...list,
                    matchesSearch: (key) => key === "4",
                }),
            ),
        ).toEqual(["4"]);
    });

    test("names what helps this pick most", () => {
        const pick = suggestion(
            "1",
            Role.Middle,
            false,
            [
                ["2", "1", 5],
                ["2", "3", 50],
            ],
            [
                ["1", "4", 8],
                ["2", "5", 90],
            ],
        );
        expect(getPickReason(pick)).toEqual({
            type: "matchup",
            championKey: "4",
            rating: 8,
        });
        expect(
            getPickReason(suggestion("1", Role.Middle, false, [["1", "2", 5]])),
        ).toMatchObject({ type: "duo", championKey: "2" });
        expect(
            getPickReason(
                suggestion("1", Role.Middle, false, [["1", "2", -5]]),
            ),
        ).toBeUndefined();
    });
});

const action = (values: object) => ({
    id: 1,
    actorCellId: 3,
    championId: 0,
    completed: false,
    isAllyAction: true,
    isInProgress: true,
    pickTurn: 1,
    type: "pick",
    ...values,
});
const session = (actions: object[], phase = "BAN_PICK") =>
    ({
        actions: [actions],
        myTeam: [
            { cellId: 3, championId: 0, championPickIntent: 99 },
            { cellId: 4, championId: 0, championPickIntent: 86 },
        ],
        localPlayerCellId: 3,
        isSpectating: false,
        timer: { phase },
    }) as unknown as LolChampSelectChampSelectSession;

describe("lock-in", () => {
    test("is only possible during the user's own pick", () => {
        expect(getActiveAction(session([action({})]), "pick")?.id).toBe(1);
        for (const other of [
            action({ isInProgress: false }),
            action({ completed: true }),
            action({ actorCellId: 4 }),
            action({ type: "ban" }),
        ]) {
            expect(getActiveAction(session([other]), "pick")).toBeUndefined();
        }
        expect(
            getActiveAction(session([action({})], "PLANNING"), "pick"),
        ).toBeUndefined();
    });

    function client(before: object[], after = before, pickable = [103, 99]) {
        const locked: [number, number][] = [];
        return {
            locked,
            getSession: async () => session(locked.length ? after : before),
            getAvailableIds: async () => pickable,
            complete: async (actionId: number, championId: number) => {
                locked.push([actionId, championId]);
            },
            wait: async () => {},
        };
    }

    test("locks once and confirms it", async () => {
        const c = client(
            [action({})],
            [action({ completed: true, championId: 103 })],
        );
        expect(await completeTurn("pick", 103, c)).toBeUndefined();
        expect(c.locked).toEqual([[1, 103]]);
    });

    test("sends nothing when the draft changed since the click", async () => {
        const taken = (type: string) =>
            action({
                id: 2,
                actorCellId: 7,
                completed: true,
                championId: 103,
                type,
            });
        for (const c of [
            client([action({ isInProgress: false })]),
            client([action({}), taken("ban")]),
            client([action({}), taken("pick")]),
            client([action({})], undefined, [99]),
        ]) {
            expect(await completeTurn("pick", 103, c)).toBeString();
            expect(c.locked).toEqual([]);
        }
    });

    test("reports a lock-in that League did not carry out", async () => {
        const c = client([action({})]);
        expect(await completeTurn("pick", 103, c)).toContain("did not confirm");
        expect(c.locked).toHaveLength(1);
    });

    test("says so when League only selected the champion", async () => {
        const c = client([action({})], [action({ championId: 103 })]);
        expect(await completeTurn("pick", 103, c)).toContain(
            "selected the champion",
        );
    });

    test("by itself never overrules what the user just selected", async () => {
        const c = client([action({ championId: 99 })]);
        expect(await completeTurn("pick", 103, c, 0)).toBeString();
        expect(c.locked).toEqual([]);
    });

    test("bans, but never what the team wants to play", async () => {
        const ban = (championId: number) =>
            client(
                [action({ type: "ban", championId: -1 })],
                [action({ type: "ban", championId, completed: true })],
                // What League answers before a ban is selected.
                [-1],
            );
        const c = ban(103);
        expect(await completeTurn("ban", 103, c, 0)).toBeUndefined();
        expect(c.locked).toHaveLength(1);
        for (const wanted of [99, 86]) {
            const c = ban(wanted);
            expect(await completeTurn("ban", wanted, c, 0)).toBeString();
            expect(c.locked).toEqual([]);
        }
        // Not even when it is already selected.
        const selected = client([action({ type: "ban", championId: 86 })]);
        expect(await completeTurn("ban", 86, selected, 86)).toBeString();
        expect(selected.locked).toEqual([]);
    });

    test("trusts a hover less than a locked pick", () => {
        const value = session([]);
        const player = (cellId: number, assignedPosition: string) => ({
            cellId,
            assignedPosition,
            championId: 0,
            championPickIntent: 0,
        });
        Object.assign(value, {
            myTeam: [
                player(3, "top"),
                { ...player(4, "jungle"), championPickIntent: 64 },
                player(5, "middle"),
                { ...player(6, "bottom"), championId: 81 },
                player(7, ""),
            ],
        });
        expect([...getTeammateCertainty(value)]).toEqual([
            [Role.Jungle, 0.5],
            [Role.Middle, 0],
            [Role.Bottom, 1],
        ]);
    });

    test("counts down from the moment League measured the time", () => {
        const withTimer = (timer: object, other = {}) => {
            const value = session([action(other)]);
            Object.assign(value.timer, {
                adjustedTimeLeftInPhase: 20_000,
                internalNowInEpochMs: 1_000_000,
                ...timer,
            });
            return getTurnTimeLeft(value, 1_016_000);
        };
        expect(withTimer({})).toBe(4_000);
        expect(withTimer({ internalNowInEpochMs: 1_016_500 })).toBe(20_000);
        expect(withTimer({ isInfinite: true })).toBeUndefined();
        expect(withTimer({}, { isInProgress: false })).toBeUndefined();
    });
});
