import { describe, expect, test } from "bun:test";
import { Role } from "../models/Role";
import {
    MAX_GAMES,
    MatchArchive,
    RiotFetch,
    RiotResponse,
    RiotSyncCancelled,
    StoredGames,
    parseMatch,
    parseRiotId,
    syncRiotGames,
} from "./riot-sync";

const ok = (value: unknown): RiotResponse => ({
    status: 200,
    body: JSON.stringify(value),
});

function setup(
    gameCount: number,
    override?: (segments: string[], call: number) => RiotResponse | undefined,
) {
    const ids = Array.from({ length: gameCount }, (_, i) => `EUW1_${i}`);
    const calls: { cluster: string; segments: string[]; time: number }[] = [];
    let time = 0;
    const controller = new AbortController();
    const fetch: RiotFetch = async (cluster, segments, query) => {
        calls.push({ cluster, segments, time });
        const overridden = override?.(segments, calls.length);
        if (overridden) return overridden;
        if (segments[0] === "riot") return ok({ puuid: "me" });
        if (segments[1] === "champion-mastery") {
            expect(cluster).toBe("euw1");
            return ok([{ championId: 104, championPoints: 5000 }]);
        }
        if (segments.at(-1) === "ids") {
            const start = Number(new Map(query).get("start"));
            return ok(
                cluster === "europe" ? ids.slice(start, start + 100) : [],
            );
        }
        return ok({
            info: {
                participants: [
                    { puuid: "other", championId: 1, win: true },
                    {
                        puuid: "me",
                        championId: 104,
                        teamPosition: "JUNGLE",
                        win: false,
                    },
                ],
            },
        });
    };
    const run = (known: StoredGames = {}, archive?: MatchArchive) =>
        syncRiotGames({
            fetch,
            riotId: "Some One#EUW",
            known,
            archive,
            onProgress: () => {},
            signal: controller.signal,
            now: () => time,
            sleep: async (ms) => {
                time += ms;
            },
        });
    const matchCalls = () =>
        calls.filter(
            ({ segments }) => segments.length === 5 && segments[0] === "lol",
        );
    return { run, calls, matchCalls, controller };
}

describe("riot sync", () => {
    test("finds the region and loads every ranked game", async () => {
        const { run, matchCalls, calls } = setup(230);
        const { games, mastery } = await run();
        expect(mastery).toEqual({ "104": 5000 });
        expect(Object.keys(games)).toHaveLength(230);
        expect(games.EUW1_0).toEqual({
            championKey: "104",
            role: Role.Jungle,
            win: false,
            draft: null,
        });
        expect(matchCalls().every((c) => c.cluster === "europe")).toBe(true);
        expect(calls[0].segments.slice(-2)).toEqual(["Some One", "EUW"]);
    });

    test("only requests games it does not have yet", async () => {
        const { games: known } = await setup(120).run();
        const { run, matchCalls } = setup(120);
        delete known.EUW1_5;
        expect(Object.keys((await run(known)).games)).toHaveLength(120);
        expect(matchCalls().map((c) => c.segments.at(-1))).toEqual(["EUW1_5"]);
    });

    test("keeps complete matches and reads them before asking Riot", async () => {
        const matches = new Map<string, unknown>();
        const archive = {
            get: async (id) => matches.get(id) as never,
            set: async (id, match) => void matches.set(id, match),
        } satisfies MatchArchive;
        const { games } = await setup(5).run({}, archive);
        expect(matches.size).toBe(5);

        // Saved by a version that did not read the draft.
        const known = Object.fromEntries(
            Object.entries(games).map(([id, game]) => {
                const { draft: _, ...old } = game!;
                return [id, old];
            }),
        );
        const again = setup(5);
        expect((await again.run(known, archive)).games).toEqual(games);
        expect(again.matchCalls()).toHaveLength(0);

        // Without the archive, those games are requested once more.
        const without = setup(5);
        await without.run(known);
        expect(without.matchCalls()).toHaveLength(5);
    });

    test("a broken archive does not stop the sync", async () => {
        const fail = () => Promise.reject(new Error("disk full"));
        const { games } = await setup(3).run({}, { get: fail, set: fail });
        expect(Object.keys(games)).toHaveLength(3);
    });

    test("reads the draft in role order", () => {
        const positions = ["UTILITY", "TOP", "MIDDLE", "JUNGLE", "BOTTOM"];
        const participants = [200, 100].flatMap((teamId) =>
            positions.map((teamPosition, i) => ({
                puuid: `${teamId}-${teamPosition}`,
                championId: teamId + i,
                teamId,
                teamPosition,
                win: teamId === 100,
            })),
        );
        const parse = (list: typeof participants) =>
            parseMatch({ info: { participants: list } }, "100-JUNGLE");
        expect(parse(participants)).toEqual({
            championKey: "103",
            role: Role.Jungle,
            win: true,
            draft: {
                team: ["101", "103", "102", "104", "100"],
                enemy: ["201", "203", "202", "204", "200"],
            },
        });
        expect(parse(participants.slice(1))!.draft).toBeNull();
    });

    test("stays within 100 requests per 2 minutes and the game limit", async () => {
        const { run, calls } = setup(MAX_GAMES + 500);
        expect(Object.keys((await run()).games)).toHaveLength(MAX_GAMES);
        for (const { time } of calls) {
            const inWindow = calls.filter(
                (c) => c.time >= time && c.time < time + 120_000,
            );
            expect(inWindow.length).toBeLessThanOrEqual(100);
        }
    });

    test("waits and retries when rate limited", async () => {
        let limited = false;
        const { run, calls } = setup(3, (segments) => {
            if (segments.at(-1) !== "EUW1_1" || limited) return undefined;
            limited = true;
            return { status: 429, body: "", retryAfter: 7 };
        });
        expect(Object.keys((await run()).games)).toHaveLength(3);
        const retries = calls.filter((c) => c.segments.at(-1) === "EUW1_1");
        expect(retries[1].time - retries[0].time).toBe(7000);
    });

    test("explains rejected keys and unknown players", async () => {
        const status = (code: number) => () => ({ status: code, body: "" });
        expect(setup(1, status(403)).run()).rejects.toThrow("API key");
        expect(setup(1, status(404)).run()).rejects.toThrow("No player found");
        expect(setup(1, status(500)).run()).rejects.toThrow("500");
    });

    test("still loads games when mastery is unavailable", async () => {
        const { run } = setup(3, (segments) =>
            segments[1] === "champion-mastery"
                ? { status: 403, body: "" }
                : undefined,
        );
        const { games, mastery } = await run();
        expect(Object.keys(games)).toHaveLength(3);
        expect(mastery).toBeUndefined();
    });

    test("can be cancelled", async () => {
        const context = setup(5, (segments) => {
            if (segments.at(-1) === "EUW1_2") context.controller.abort();
            return undefined;
        });
        expect(context.run()).rejects.toBeInstanceOf(RiotSyncCancelled);
    });

    test("ignores remakes and parses Riot IDs", () => {
        const player = { puuid: "me", championId: 1, win: false };
        expect(
            parseMatch(
                {
                    info: {
                        participants: [
                            { ...player, gameEndedInEarlySurrender: true },
                        ],
                    },
                },
                "me",
            ),
        ).toBeNull();
        expect(parseRiotId(" Some One # EUW ")).toEqual({
            gameName: "Some One",
            tagLine: "EUW",
        });
        for (const invalid of ["", "Name", "Name#", "#TAG", "a#b#c"]) {
            expect(parseRiotId(invalid)).toBeUndefined();
        }
    });
});
