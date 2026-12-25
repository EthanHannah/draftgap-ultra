import { LolChampSelectChampSelectSession } from "../types/Lcu";
import { getActivePickAction, isChampionTaken } from "./zen";

const CONFIRM_ATTEMPTS = 5;
const CONFIRM_DELAY_MS = 200;

type LockInClient = {
    getSession: () => Promise<LolChampSelectChampSelectSession | null>;
    getPickableChampionIds: () => Promise<number[] | null>;
    lockIn: (actionId: number, championId: number) => Promise<void>;
    wait?: (ms: number) => Promise<void>;
};

/**
 * Locks a champion in and checks that League really did it. Returns a message
 * for the user when it did not happen, or undefined on success.
 *
 * A lock-in cannot be undone, so the draft is read again right before it: the
 * one on screen can be up to a poll old.
 */
export async function lockInChampion(
    championId: number,
    client: LockInClient,
): Promise<string | undefined> {
    const wait =
        client.wait ??
        ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

    const session = await client.getSession();
    const action = session && getActivePickAction(session);
    if (!action) return "It is not your turn to pick";
    if (isChampionTaken(session, championId)) {
        return "That champion was just banned or picked";
    }
    const pickable = await client.getPickableChampionIds();
    if (pickable?.length && !pickable.includes(championId)) {
        return "You cannot pick that champion";
    }

    await client.lockIn(action.id, championId);

    for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
        const updated = await client.getSession();
        const isLocked = updated?.actions
            .flat()
            .some(
                (a) =>
                    a.id === action.id &&
                    a.completed &&
                    a.championId === championId,
            );
        if (isLocked) return undefined;
        await wait(CONFIRM_DELAY_MS);
    }
    return "League did not confirm the lock-in. Check the client";
}
