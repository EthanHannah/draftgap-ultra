/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { Role } from "@draftgap/core/src/models/Role";
import { LolChampSelectChampSelectSession } from "../types/Lcu";
import {
    areEnemyPicksDone,
    getLocalLockedPick,
    getLockedBuildPick,
} from "./locked-pick";

function session(completed = true) {
    return {
        localPlayerCellId: 3,
        myTeam: [
            { cellId: 1, championId: 1, assignedPosition: "top" },
            { cellId: 3, championId: 103, assignedPosition: "middle" },
        ],
        actions: [
            [
                {
                    actorCellId: 1,
                    type: "pick",
                    championId: 1,
                    completed: true,
                },
                { actorCellId: 3, type: "pick", championId: 103, completed },
            ],
        ],
    } as LolChampSelectChampSelectSession;
}

describe("local lock-in", () => {
    const ALLY_BUILD = { team: "ally" as const, index: 1 };
    const pick = getLocalLockedPick(session());
    const progress = (next = pick, enemyPicksDone = true) => ({
        pick: next,
        enemyPicksDone,
    });
    const none = { pick: undefined, enemyPicksDone: true };

    test("opens the local ally build on lock-in and trades, not every poll", () => {
        expect(getLockedBuildPick(none, progress(), true)).toEqual(ALLY_BUILD);
        expect(
            getLockedBuildPick(progress(), progress({ ...pick! }), true),
        ).toBeUndefined();
        expect(
            getLockedBuildPick(
                progress(),
                progress({ ...pick!, role: Role.Top }),
                true,
            ),
        ).toBeUndefined();
        expect(
            getLockedBuildPick(
                progress(),
                progress({ ...pick!, championKey: "99" }),
                true,
            ),
        ).toEqual(ALLY_BUILD);
        expect(
            getLockedBuildPick(
                progress(),
                progress({ ...pick!, index: 0 }),
                true,
            ),
        ).toEqual({ team: "ally", index: 0 });
        expect(getLockedBuildPick(none, none, true)).toBeUndefined();
        expect(getLockedBuildPick(none, progress(), false)).toBeUndefined();
    });

    test("opens the build only once all enemies have picked", () => {
        const waiting = progress(pick, false);
        const swapped = progress({ ...pick!, championKey: "99" }, false);
        expect(
            getLockedBuildPick(
                { ...none, enemyPicksDone: false },
                waiting,
                true,
            ),
        ).toBeUndefined();
        expect(getLockedBuildPick(waiting, swapped, true)).toBeUndefined();
        expect(getLockedBuildPick(waiting, progress(), true)).toEqual(
            ALLY_BUILD,
        );
    });

    test("knows when the enemy picks are done", () => {
        const areDone = (completed: boolean[], phase = "BAN_PICK") =>
            areEnemyPicksDone({
                actions: [
                    [
                        { type: "pick", isAllyAction: true, completed: false },
                        { type: "ban", isAllyAction: false, completed: true },
                    ],
                    completed.map((completed) => ({
                        type: "pick",
                        isAllyAction: false,
                        completed,
                    })),
                ],
                timer: { phase },
            } as LolChampSelectChampSelectSession);
        expect(areDone([true, true, true, true, false])).toBe(false);
        expect(areDone([true, true, true, true, true])).toBe(true);
        // Blind pick never shows the enemy picks.
        expect(areDone([])).toBe(false);
        expect(areDone([], "FINALIZATION")).toBe(true);
    });

    test("ignores hovered champions and completed teammate picks", () => {
        expect(getLocalLockedPick(session(false))).toBeUndefined();
    });

    test("finds the local player by cell ID and selects the assigned role", () => {
        expect(getLocalLockedPick(session())).toEqual({
            championKey: "103",
            role: Role.Middle,
            index: 1,
        });
        const support = session();
        support.myTeam[1].assignedPosition = "utility";
        expect(getLocalLockedPick(support)?.role).toBe(Role.Support);
    });

    test("uses the traded champion instead of the original pick action", () => {
        const traded = session();
        traded.myTeam[1].championId = 99;
        expect(getLocalLockedPick(traded)?.championKey).toBe("99");
    });

    test("ignores bans, missing players, and spectators", () => {
        const banned = session();
        banned.actions[0][1].type = "ban";
        expect(getLocalLockedPick(banned)).toBeUndefined();
        expect(
            getLocalLockedPick({ ...session(), localPlayerCellId: 9 }),
        ).toBeUndefined();
        expect(
            getLocalLockedPick({ ...session(), isSpectating: true }),
        ).toBeUndefined();
    });

    test("leaves unassigned roles available for the draft's role prediction", () => {
        const unassigned = session();
        unassigned.myTeam[1].assignedPosition = "";
        expect(getLocalLockedPick(unassigned)?.role).toBeUndefined();
    });
});
