import { LolChampSelectChampSelectSession } from "../types/Lcu";
import { getActivePickAction, isChampionTaken } from "./zen";

/** Late enough for others to pick first, early enough to try again. */
export const AUTO_LOCK_IN_SECONDS = 5;

const CONFIRM_ATTEMPTS = 5;
const CONFIRM_DELAY_MS = 200;

type LockInClient = {
    getSession: () => Promise<LolChampSelectChampSelectSession | null>;
    getPickableChampionIds: () => Promise<number[] | null>;
    lockIn: (actionId: number, championId: number) => Promise<void>;
    wait?: (ms: number) => Promise<void>;
};

/** Milliseconds left for the user's pick, or undefined without a limit. */
export function getPickTimeLeft(
    session: LolChampSelectChampSelectSession,
    now: number,
) {
    const { isInfinite, adjustedTimeLeftInPhase, internalNowInEpochMs } =
        session.timer;
    if (isInfinite || !internalNowInEpochMs || !getActivePickAction(session)) {
        return undefined;
    }
    // League does not count down itself, it says what was left at that moment.
    return adjustedTimeLeftInPhase - Math.max(0, now - internalNowInEpochMs);
}

/**
 * Locks a champion in and checks that League really did it. Returns a message
 * for the user when it did not happen, or undefined on success.
 *
 * A lock-in cannot be undone, so the draft is read again right before it: the
 * one on screen can be up to a poll old. With `selectedId`, nothing happens if
 * the user has selected another champion in League since.
 */
export async function lockInChampion(
    championId: number,
    client: LockInClient,
    selectedId?: number,
): Promise<string | undefined> {
    const wait =
        client.wait ??
        ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

    const session = await client.getSession();
    const action = session && getActivePickAction(session);
    if (!action) return "It is not your turn to pick";
    if (selectedId !== undefined && action.championId !== selectedId) {
        return "You just selected another champion";
    }
    if (isChampionTaken(session, championId)) {
        return "That champion was just banned or picked";
    }
    const pickable = await client.getPickableChampionIds();
    if (pickable?.length && !pickable.includes(championId)) {
        return "You cannot pick that champion";
    }

    await client.lockIn(action.id, championId);

    let isSelected = false;
    for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
        const updated = (await client.getSession())?.actions
            .flat()
            .find(({ id }) => id === action.id);
        isSelected = updated?.championId === championId;
        if (isSelected && updated?.completed) return undefined;
        await wait(CONFIRM_DELAY_MS);
    }
    return isSelected
        ? "League selected the champion but did not lock it in. Lock in there"
        : "League did not confirm the lock-in. Check the client";
}
