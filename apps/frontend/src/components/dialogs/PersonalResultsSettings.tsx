import { Show, createSignal } from "solid-js";
import { formatDistance } from "date-fns";
import { parseRiotId } from "@draftgap/core/src/personal/riot-sync";
import { usePersonalResults } from "../../contexts/PersonalResultsContext";
import { useUser } from "../../contexts/UserContext";
import { cn } from "../../utils/style";
import { buttonVariants } from "../common/Button";

const smallButton = cn(
    buttonVariants({ variant: "secondary" }),
    "px-2 py-1 text-sm disabled:opacity-40 disabled:pointer-events-none",
);
const input =
    "w-full rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 font-body text-base";

export function PersonalResultsSettings() {
    const { config } = useUser();
    const { hasKey, gameCount, updatedAt, sync, refresh, connect, disconnect } =
        usePersonalResults();
    const [riotId, setRiotId] = createSignal(config.riotId ?? "");
    const [key, setKey] = createSignal("");
    const [error, setError] = createSignal<string>();

    const canSave = () =>
        riotId().trim() !== "" &&
        (key().trim() !== "" ||
            (hasKey() && riotId().trim() !== config.riotId));

    const showError = (err: unknown) =>
        setError(err instanceof Error ? err.message : String(err));

    async function save(event: SubmitEvent) {
        event.preventDefault();
        if (!canSave()) return;
        const id = parseRiotId(riotId());
        if (!id) {
            setError("Enter your Riot ID as Name#TAG");
            return;
        }
        setError(undefined);
        try {
            const normalized = `${id.gameName}#${id.tagLine}`;
            await connect(normalized, key().trim());
            setRiotId(normalized);
            setKey("");
        } catch (err) {
            showError(err);
        }
    }

    async function remove() {
        setError(undefined);
        try {
            await disconnect();
            setRiotId("");
            setKey("");
        } catch (err) {
            showError(err);
        }
    }

    const status = () => {
        if (sync.isSyncing) {
            return sync.progress
                ? `Loading ranked games: ${sync.progress.loaded}/${sync.progress.total}`
                : "Finding your ranked games…";
        }
        if (!updatedAt()) return `${gameCount()} ranked games loaded`;
        const age = formatDistance(new Date(updatedAt()!), new Date(), {
            addSuffix: true,
        });
        return `${gameCount()} ranked games · updated ${age}`;
    };

    return (
        <section>
            <h3 class="text-2xl uppercase">Your results</h3>
            <p class="text-sm text-neutral-400">
                Adjusts suggestions to how you do on each champion in ranked
                solo queue. The first load can take 20 minutes, because Riot
                limits how fast games can be read. You can keep using DraftGap.
            </p>
            <form
                class="mt-2 flex flex-col gap-2"
                onSubmit={(e) => void save(e)}
            >
                <label class="flex flex-col text-sm uppercase">
                    Riot ID
                    <input
                        class={input}
                        placeholder="Name#TAG"
                        autocomplete="off"
                        spellcheck={false}
                        value={riotId()}
                        onInput={(e) => setRiotId(e.currentTarget.value)}
                    />
                </label>
                <label class="flex flex-col text-sm uppercase">
                    Riot API key
                    <input
                        class={input}
                        type="password"
                        placeholder={
                            hasKey()
                                ? "Saved. Enter a new key to replace it"
                                : "RGAPI-…"
                        }
                        autocomplete="off"
                        value={key()}
                        onInput={(e) => setKey(e.currentTarget.value)}
                    />
                </label>
                <p class="text-sm text-neutral-400">
                    Get a key at{" "}
                    <a
                        href="https://developer.riotgames.com"
                        target="_blank"
                        class="text-blue-500"
                    >
                        developer.riotgames.com
                    </a>
                    . It is stored on this computer and only sent to Riot.
                </p>
                <div class="flex items-center gap-2">
                    <button
                        type="submit"
                        class={smallButton}
                        disabled={!canSave()}
                    >
                        Save
                    </button>
                    <Show when={hasKey()}>
                        <button
                            type="button"
                            class={smallButton}
                            disabled={sync.isSyncing}
                            onClick={() => void refresh()}
                        >
                            Update
                        </button>
                        <button
                            type="button"
                            class={smallButton}
                            title="Deletes the key and your downloaded results from this computer"
                            onClick={() => void remove()}
                        >
                            Remove
                        </button>
                    </Show>
                </div>
            </form>
            <Show when={hasKey()}>
                <p role="status" class="mt-2 text-sm text-neutral-300">
                    {status()}
                </p>
            </Show>
            <Show when={error() ?? sync.error}>
                {(message) => (
                    <p role="alert" class="mt-2 text-sm text-red-400">
                        {message()}
                    </p>
                )}
            </Show>
        </section>
    );
}
