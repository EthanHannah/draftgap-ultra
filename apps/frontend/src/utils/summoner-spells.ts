import { LolChampSelectChampSelectSession } from "../types/Lcu";

export type SpellPair = [d: number, f: number];

const FLASH = 4;
const CONFIRM_ATTEMPTS = 5;
const CONFIRM_DELAY_MS = 200;

/** Puts Flash on the key the user has it on. */
export function placeFlash([a, b]: SpellPair, flashKey: "D" | "F"): SpellPair {
    const other = flashKey === "D" ? b : a;
    return other === FLASH ? [b, a] : [a, b];
}

/** Without Flash, a spell that the user already has stays on its key. */
export function keepKeys(
    [a, b]: SpellPair,
    [currentD, currentF]: SpellPair,
): SpellPair {
    if (a === FLASH || b === FLASH) return [a, b];
    return currentD === b || currentF === a ? [b, a] : [a, b];
}

type SpellsClient = {
    getSession: () => Promise<LolChampSelectChampSelectSession | null>;
    setSpells: (d: number, f: number) => Promise<void>;
    wait?: (ms: number) => Promise<void>;
};

/** Returns a message for the user when it did not work, or undefined. */
export async function pushSpells(spells: SpellPair, client: SpellsClient) {
    const wait =
        client.wait ??
        ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    const getCurrent = async (): Promise<SpellPair | undefined> => {
        const session = await client.getSession();
        const player = session?.myTeam.find(
            ({ cellId }) => cellId === session.localPlayerCellId,
        );
        return player && [player.spell1Id, player.spell2Id];
    };

    const before = await getCurrent();
    if (!before) return "Spells can only be set in champ select";
    const [d, f] = keepKeys(spells, before);
    if (before[0] === d && before[1] === f) return undefined;

    await client.setSpells(d, f);
    for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
        const current = await getCurrent();
        if (current?.[0] === d && current[1] === f) return undefined;
        await wait(CONFIRM_DELAY_MS);
    }
    return "League did not change the spells. Check the client";
}
