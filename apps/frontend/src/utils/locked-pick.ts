import { Role } from "@draftgap/core/src/models/Role";
import { LolChampSelectChampSelectSession } from "../types/Lcu";

export const CLIENT_ROLES: Record<string, Role | undefined> = {
    top: Role.Top,
    jungle: Role.Jungle,
    middle: Role.Middle,
    bottom: Role.Bottom,
    utility: Role.Support,
};

/** Whether no enemy pick can follow anymore that would change the build. */
export function areEnemyPicksDone(session: LolChampSelectChampSelectSession) {
    // Without visible enemy picks, like in blind pick, only the phase tells.
    if (["FINALIZATION", "GAME_STARTING"].includes(session.timer.phase)) {
        return true;
    }
    const enemyPicks = session.actions
        .flat()
        .filter((action) => action.type === "pick" && !action.isAllyAction);
    return (
        enemyPicks.length > 0 && enemyPicks.every(({ completed }) => completed)
    );
}

export type DraftProgress = {
    pick: ReturnType<typeof getLocalLockedPick>;
    enemyPicksDone: boolean;
};

/** The build to open now: the user's own, once the enemy team is complete. */
export function getLockedBuildPick(
    { pick: previous, enemyPicksDone: wereEnemyPicksDone }: DraftProgress,
    { pick: next, enemyPicksDone }: DraftProgress,
    isDesktop: boolean,
) {
    if (!isDesktop || !next || !enemyPicksDone) return undefined;
    // Do not steal navigation on every client poll after the user changes tabs.
    if (
        wereEnemyPicksDone &&
        previous?.championKey === next.championKey &&
        previous.index === next.index
    )
        return undefined;
    return { team: "ally" as const, index: next.index };
}

export function getLocalLockedPick(session: LolChampSelectChampSelectSession) {
    const index = session.myTeam.findIndex(
        (player) => player.cellId === session.localPlayerCellId,
    );
    const player = session.myTeam[index];
    if (!player?.championId || session.isSpectating) return undefined;

    const locked = session.actions
        .flat()
        .some(
            (action) =>
                action.actorCellId === player.cellId &&
                action.type === "pick" &&
                action.completed,
        );
    if (!locked) return undefined;

    // The player's current champion reflects trades after the original lock-in.
    return {
        championKey: String(player.championId),
        role: CLIENT_ROLES[player.assignedPosition],
        index,
    };
}
