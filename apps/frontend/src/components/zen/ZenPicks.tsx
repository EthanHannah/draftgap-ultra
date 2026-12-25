import {
    createEffect,
    createMemo,
    createSignal,
    on,
    onCleanup,
    Show,
} from "solid-js";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import {
    getChampSelectSession,
    getPickableChampionIds,
    lockInChampion as sendLockIn,
} from "../../api/lcu-api";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { ClientState, useLolClient } from "../../contexts/LolClientContext";
import { useUser } from "../../contexts/UserContext";
import { useMedia } from "../../hooks/useMedia";
import { championTileUrl } from "../../utils/champion-art";
import { championName } from "../../utils/i18n";
import { AUTO_LOCK_IN_SECONDS, lockInChampion } from "../../utils/lock-in";
import { formatPercentage } from "../../utils/rating";
import { championMatchesSearch } from "../../utils/search";
import {
    getActivePickAction,
    getBestPicks,
    getPickReason,
    PODIUM_SIZE,
} from "../../utils/zen";
import { Switch } from "../common/Switch";
import { ZenList } from "./ZenList";
import { ZenPodium } from "./ZenPodium";

// A lock-in cannot be undone. When the picks change just before a click, the
// click was meant for the champion that stood there before.
const SETTLE_MS = 600;

type Slot = {
    championKey: string;
    name: string;
    imageUrl: string;
    note: string;
    winrate?: string;
};

export type ZenPicksProps = {
    slots: Slot[];
    /** Champion that is being locked in, or already is. */
    chosenKey: string | undefined;
    canLock: boolean;
    isBanning: boolean;
    onLock: (championKey: string) => void;
};

/** Everything before the lock-in: the best picks, or all of them. */
export function ZenPicks() {
    const { dataset } = useDataset();
    const { selection, isUnavailable } = useDraft();
    const { rankedSuggestions, banSuggestions, isCalculating, error } =
        useDraftSuggestions();
    const {
        clientState,
        isInChampSelect,
        isMyTurn,
        pickTimeLeft,
        champSelectSession,
        localRole,
        lockedPick: clientLockedPick,
        enemyPicksDone,
    } = useLolClient();
    const { isFavourite, config, setConfig } = useUser();
    const { showAllPicks } = useDraftView();
    const { isDesktop } = useMedia();

    const [search, setSearch] = createSignal("");
    createEffect(
        on(showAllPicks, () => {
            setSearch("");
        }),
    );

    const [lockingKey, setLockingKey] = createSignal<string>();
    const [lockError, setLockError] = createSignal<string>();
    const [isSettling, setIsSettling] = createSignal(false);

    // Until the next poll the client's own state does not know about a lock-in
    // that just succeeded.
    const [confirmedKey, setConfirmedKey] = createSignal<string>();
    const lockedKey = () => clientLockedPick()?.championKey ?? confirmedKey();
    // Someone can dodge while the picks are still on screen.
    createEffect(
        on(isInChampSelect, () => {
            setConfirmedKey(undefined);
        }),
    );
    const isBanning = () => selection.type === "ban";
    const showList = () => showAllPicks() && !lockedKey();

    const name = (championKey: string) => {
        const champion = dataset()?.championData[championKey];
        return champion ? championName(champion, config) : "";
    };

    const createSlot = (
        championKey: string,
        note: string,
        winrate?: string,
    ) => ({
        championKey,
        name: name(championKey),
        imageUrl: championTileUrl(dataset()!.championData[championKey].id),
        note,
        winrate,
    });

    const toSlot = (suggestion: Suggestion) => {
        const reason = getPickReason(suggestion);
        const note = !reason
            ? displayNameByRole[suggestion.role]
            : reason.type === "duo"
              ? `Best with ${name(reason.championKey)}`
              : `Strong into ${name(reason.championKey)}`;
        return createSlot(
            suggestion.championKey,
            note,
            `${formatPercentage(suggestion.draftResult.winrate, 1)}%`,
        );
    };

    const matchesSearch = (championKey: string) =>
        championMatchesSearch(
            dataset()!.championData[championKey],
            search(),
            config,
        );

    const slots = createMemo<Slot[]>((previous) => {
        if (!isInChampSelect()) return [];
        // Keep the old picks, not clickable, instead of flashing an empty page.
        const locked = lockedKey();
        if (locked && dataset()?.championData[locked]) {
            // Locked in from the League client, or swapped with a teammate.
            const podium = previous.slice(0, PODIUM_SIZE);
            const slot = previous.find((s) => s.championKey === locked);
            if (slot && podium.includes(slot)) return podium;
            return [slot ?? createSlot(locked, "")];
        }
        if (isCalculating() || lockingKey() || locked) return previous;
        const limit = showAllPicks() ? undefined : PODIUM_SIZE;
        if (isBanning()) {
            return banSuggestions()
                .filter(({ championKey }) => matchesSearch(championKey))
                .slice(0, limit)
                .map(({ championKey, threats }) =>
                    createSlot(
                        championKey,
                        threats[0] ? displayNameByRole[threats[0].role] : "",
                    ),
                );
        }
        return getBestPicks(rankedSuggestions(), {
            role: localRole(),
            limit,
            matchesSearch: search() ? matchesSearch : undefined,
            isUnavailable,
            isFavourite,
        }).map(toSlot);
    }, []);

    let settleTimeout: ReturnType<typeof setTimeout> | undefined;
    const slotKeys = createMemo(() =>
        slots()
            .map((slot) => slot.championKey)
            .join(),
    );
    createEffect(
        on(slotKeys, () => {
            clearTimeout(settleTimeout);
            setIsSettling(true);
            settleTimeout = setTimeout(() => setIsSettling(false), SETTLE_MS);
        }),
    );
    onCleanup(() => clearTimeout(settleTimeout));

    const canLock = () =>
        isMyTurn() &&
        !isBanning() &&
        !isCalculating() &&
        !isSettling() &&
        !lockingKey() &&
        !lockedKey();

    const lockIn = async (championKey: string, selectedId?: number) => {
        setLockingKey(championKey);
        setLockError(undefined);
        try {
            const problem = await lockInChampion(
                Number(championKey),
                {
                    getSession: getChampSelectSession,
                    getPickableChampionIds,
                    lockIn: sendLockIn,
                },
                selectedId,
            );
            if (problem) setLockError(problem);
            else setConfirmedKey(championKey);
        } catch (e) {
            console.error("Could not lock in", e);
            setLockError(`Could not lock in, do it in League. ${e}`);
        } finally {
            setLockingKey(undefined);
        }
    };

    // A champion that the user selected in League goes before the best pick.
    const selectedId = () =>
        getActivePickAction(champSelectSession)?.championId ?? 0;
    const autoKey = createMemo(() => {
        if (!config.autoLockIn || !isMyTurn() || lockedKey()) return undefined;
        if (selectedId()) return String(selectedId());
        if (isCalculating()) return undefined;
        return getBestPicks(rankedSuggestions(), {
            role: localRole(),
            limit: 1,
            isUnavailable,
            isFavourite,
        }).at(0)?.championKey;
    });
    // The time changes on every poll, so this also tries again after a failure.
    createEffect(
        on(pickTimeLeft, (timeLeft) => {
            const championKey = autoKey();
            if (!championKey || lockingKey() || timeLeft === undefined) return;
            if (timeLeft > AUTO_LOCK_IN_SECONDS * 1000) return;
            void lockIn(championKey, selectedId());
        }),
    );

    const chosenKey = () => lockingKey() ?? lockedKey();

    const text = (): [heading: string, detail: string] => {
        if (lockingKey()) return [`Locking in ${name(lockingKey()!)}`, ""];
        if (!isInChampSelect()) {
            return [
                "Waiting for champ select",
                !isDesktop
                    ? "Use the DraftGap desktop app to connect to League"
                    : clientState() === ClientState.NotFound
                      ? "Open the League client to connect"
                      : "Your three best picks will show up here",
            ];
        }
        if (lockedKey()) {
            return [
                `${name(lockedKey()!)} locked in`,
                enemyPicksDone()
                    ? "Opening your build"
                    : "Your build opens once all enemies have picked",
            ];
        }
        if (isBanning())
            return [
                showAllPicks() ? "All bans" : "Best bans",
                "Ban in the League client",
            ];
        if (isMyTurn()) {
            return [
                showAllPicks() ? "All picks" : "Your pick",
                autoKey() && pickTimeLeft() !== undefined
                    ? `${name(autoKey()!)} locks in at ${AUTO_LOCK_IN_SECONDS} seconds. Click a champion to lock it in now`
                    : "Click a champion to lock it in",
            ];
        }
        return ["Not your turn yet", "These can change as others pick"];
    };

    const picksProps: ZenPicksProps = {
        get slots() {
            return slots();
        },
        get chosenKey() {
            return chosenKey();
        },
        get canLock() {
            return canLock();
        },
        get isBanning() {
            return isBanning();
        },
        onLock: (championKey) => {
            if (canLock()) void lockIn(championKey);
        },
    };

    return (
        <main class="flex flex-1 flex-col">
            <div class="px-4 text-center" aria-live="polite">
                <h1 class="text-4xl font-medium">{text()[0]}</h1>
                <p class="mt-1 min-h-7 text-lg text-neutral-400">{text()[1]}</p>
            </div>
            <Show when={isInChampSelect() && !lockedKey()}>
                <div class="mt-1 flex justify-center">
                    <Switch
                        label={`Auto lock in at ${AUTO_LOCK_IN_SECONDS} seconds`}
                        isOn={config.autoLockIn}
                        onChange={(isOn) => setConfig("autoLockIn", isOn)}
                    />
                </div>
            </Show>
            <Show when={lockError() ?? error()}>
                {(message) => (
                    <p
                        role="alert"
                        class="px-4 text-center text-lg text-red-400"
                    >
                        {message()}
                    </p>
                )}
            </Show>
            <Show when={isInChampSelect() && showList()}>
                <input
                    id="zen-search"
                    type="search"
                    aria-label="Search champions"
                    placeholder="Search champions"
                    autocomplete="off"
                    class="mx-auto mt-4 w-80 max-w-[calc(100%-2rem)] rounded-full bg-neutral-800 px-5 py-2 text-lg outline-none placeholder:text-neutral-400 focus:ring-2 focus:ring-secondary"
                    value={search()}
                    onInput={(e) => setSearch(e.currentTarget.value)}
                />
            </Show>
            <Show
                when={
                    isInChampSelect() &&
                    !isCalculating() &&
                    !error() &&
                    slots().length === 0
                }
            >
                <p class="m-auto px-4 text-center text-lg text-neutral-400">
                    {search()
                        ? "No available champion matches your search"
                        : "No suggestions for this draft"}
                </p>
            </Show>
            <Show when={showList()} fallback={<ZenPodium {...picksProps} />}>
                <ZenList {...picksProps} />
            </Show>
        </main>
    );
}
