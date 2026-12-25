import { LolChampSelectChampSelectSession } from "../types/Lcu";
import {
    ActionType,
    getActiveAction,
    getWantedChampionIds,
    isChampionTaken,
} from "./zen";

/** Late enough for others to pick first, early enough to try again. */
export const AUTO_COMPLETE_SECONDS = 5;

const CONFIRM_ATTEMPTS = 5;
const CONFIRM_DELAY_MS = 200;

type DraftClient = {
    getSession: () => Promise<LolChampSelectChampSelectSession | null>;
    getAvailableIds: (type: ActionType) => Promise<number[] | null>;
    complete: (
        actionId: number,
        championId: number,
        type: ActionType,
    ) => Promise<void>;
    wait?: (ms: number) => Promise<void>;
};

/** Milliseconds left for the user's pick or ban, or undefined without a limit. */
export function getTurnTimeLeft(
    session: LolChampSelectChampSelectSession,
    now: number,
) {
    const { isInfinite, adjustedTimeLeftInPhase, internalNowInEpochMs } =
        session.timer;
    const action =
        getActiveAction(session, "pick") ?? getActiveAction(session, "ban");
    if (isInfinite || !internalNowInEpochMs || !action) {
        return undefined;
    }
    // League does not count down itself, it says what was left at that moment.
    return adjustedTimeLeftInPhase - Math.max(0, now - internalNowInEpochMs);
}

/**
 * Picks or bans a champion and checks that League really did it. Returns a message
 * for the user when it did not happen, or undefined on success.
 *
 * This cannot be undone, so the draft is read again right before it: the
 * one on screen can be up to a poll old. With `selectedId`, nothing happens if
 * the user has selected another champion in League since.
 */
export async function completeTurn(
    type: ActionType,
    championId: number,
    client: DraftClient,
    selectedId?: number,
): Promise<string | undefined> {
    const wait =
        client.wait ??
        ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

    const session = await client.getSession();
    const action = session && getActiveAction(session, type);
    if (!action) return `It is not your turn to ${type}`;
    // League can say -1 for no champion.
    const currentId = Math.max(0, action.championId);
    if (selectedId !== undefined && currentId !== selectedId) {
        return "You just selected another champion";
    }
    if (isChampionTaken(session, championId)) {
        return "That champion was just banned or picked";
    }
    // League does not allow it either.
    if (type === "ban" && getWantedChampionIds(session).has(championId)) {
        return "Your team wants to play that champion";
    }
    // Until a ban is selected, League answers [-1] for the bans: that is no
    // answer, and not that nothing can be banned.
    const available = (await client.getAvailableIds(type))?.filter(
        (id) => id > 0,
    );
    if (available?.length && !available.includes(championId)) {
        return `You cannot ${type} that champion`;
    }

    await client.complete(action.id, championId, type);

    let isSelected = false;
    for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
        const updated = (await client.getSession())?.actions
            .flat()
            .find(({ id }) => id === action.id);
        isSelected = updated?.championId === championId;
        if (isSelected && updated?.completed) return undefined;
        await wait(CONFIRM_DELAY_MS);
    }
    const lockIn = type === "ban" ? "ban" : "lock-in";
    return isSelected
        ? `League selected the champion but did not confirm the ${lockIn}. Do it there`
        : `League did not confirm the ${lockIn}. Check the client`;
}
