import { createSignal } from "solid-js";

/**
 * Sends one thing at a time to the League client and remembers what is there.
 * `push` returns a message for the user when it did not work.
 */
export function createLeaguePush<T>(
    push: (value: T) => Promise<string | undefined>,
) {
    const [isPushing, setIsPushing] = createSignal(false);
    const [pushedKey, setPushedKey] = createSignal<string>();
    const [error, setError] = createSignal<string>();
    let next: T | undefined;
    // Not tracked: set as soon as a push is asked for, so none is sent twice.
    let requestedKey: string | undefined;

    async function send(value: T) {
        next = value;
        requestedKey = JSON.stringify(value);
        if (isPushing()) return;
        setIsPushing(true);
        // Only the newest value matters if more arrived in the meantime.
        while (next !== undefined) {
            const current = next;
            next = undefined;
            setError(undefined);
            setPushedKey(undefined);
            const problem = await push(current).catch((e) => {
                console.error("Could not push to League", e);
                return "Could not push. Is the League client open?";
            });
            if (!problem) {
                setPushedKey(JSON.stringify(current));
            } else if (next === undefined) {
                setError(problem);
                // It is not in League, so sending it again must be possible.
                requestedKey = undefined;
            }
        }
        setIsPushing(false);
    }

    return {
        isPushing,
        error,
        send,
        /** Sends the value unless it was already sent since the last reset. */
        sendOnce: (value: T) => {
            if (JSON.stringify(value) !== requestedKey) void send(value);
        },
        isPushed: (value: T) => pushedKey() === JSON.stringify(value),
        reset: () => {
            requestedKey = undefined;
            setPushedKey(undefined);
            setError(undefined);
        },
    };
}

export type LeaguePush<T> = ReturnType<typeof createLeaguePush<T>>;
