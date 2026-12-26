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
    completeAction,
    getBannableChampionIds,
    getChampSelectSession,
    getPickableChampionIds,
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
import { AUTO_COMPLETE_SECONDS, completeTurn } from "../../utils/lock-in";
import { formatPercentage } from "../../utils/rating";
import { championMatchesSearch } from "../../utils/search";
import {
    ActionType,
    getActiveAction,
    getBestPicks,
    getPickReason,
    getTeammateCertainty,
    getWantedChampionIds,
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
    const {
        rankedSuggestions,
        rankedOwnSuggestions,
        getBans,
        isCalculating,
        error,
    } = useDraftSuggestions();
    const {
        clientState,
        isInChampSelect,
        isMyTurn,
        isMyBan,
        turnTimeLeft,
        champSelectSession,
        localRole,
        localIndex,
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
    // Bans that League refused, so that the next best one gets its turn.
    const [refusedBans, setRefusedBans] = createSignal<string[]>([]);
    const [confirmedBanId, setConfirmedBanId] = createSignal<number>();
    // Someone can dodge while the picks are still on screen.
    createEffect(
        on(isInChampSelect, () => {
            setConfirmedKey(undefined);
            setConfirmedBanId(undefined);
            setRefusedBans([]);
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

    /** What the user declared to play, or else their best picks. */
    const picksToProtect = createMemo(() => {
        const role = localRole();
        const intent =
            champSelectSession.myTeam[localIndex()]?.championPickIntent;
        const declared = rankedOwnSuggestions().find(
            (s) =>
                s.championKey === String(intent) &&
                (role === undefined || s.role === role),
        );
        if (declared) return [declared];
        return getBestPicks(rankedOwnSuggestions(), {
            role,
            limit: PODIUM_SIZE,
            isUnavailable,
            isFavourite,
        });
    });
    const bans = createMemo(() => {
        if (!isBanning()) return [];
        const wanted = getWantedChampionIds(champSelectSession);
        return getBans(
            picksToProtect(),
            getTeammateCertainty(champSelectSession),
        ).filter(({ championKey }) => !wanted.has(Number(championKey)));
    });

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
            return bans()
                .filter(({ championKey }) => matchesSearch(championKey))
                .slice(0, limit)
                .map(({ championKey, threats, counteredKey }) =>
                    createSlot(
                        championKey,
                        [
                            counteredKey
                                ? `Strong into ${name(counteredKey)}`
                                : displayNameByRole[threats[0].role],
                            `${formatPercentage(threats[0].probability, 1)}% play rate`,
                        ].join(", "),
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

    const complete = async (
        type: ActionType,
        championKey: string,
        selectedId?: number,
    ) => {
        const actionId = getActiveAction(champSelectSession, type)?.id;
        setLockingKey(championKey);
        setLockError(undefined);
        const fail = (message: string) => {
            setLockError(message);
            if (type === "ban") {
                setRefusedBans((keys) => [...keys, championKey]);
            }
        };
        try {
            const problem = await completeTurn(
                type,
                Number(championKey),
                {
                    getSession: getChampSelectSession,
                    getAvailableIds: (type) =>
                        type === "ban"
                            ? getBannableChampionIds()
                            : getPickableChampionIds(),
                    complete: completeAction,
                },
                selectedId,
            );
            if (problem) fail(problem);
            else if (type === "ban") setConfirmedBanId(actionId);
            else setConfirmedKey(championKey);
        } catch (e) {
            console.error(`Could not ${type}`, e);
            fail(`Could not ${type}, do it in League. ${e}`);
        } finally {
            setLockingKey(undefined);
        }
    };

    /** The pick or ban the user has to make now. */
    const turn = createMemo((): ActionType | undefined => {
        if (isMyTurn()) return lockedKey() ? undefined : "pick";
        const isBanConfirmed =
            confirmedBanId() !== undefined &&
            confirmedBanId() === getActiveAction(champSelectSession, "ban")?.id;
        return isMyBan() && !isBanConfirmed ? "ban" : undefined;
    });
    // What went wrong with a ban says nothing about the pick.
    createEffect(
        on(turn, () => {
            setLockError(undefined);
        }),
    );

    // A champion that the user selected in League goes before the best one.
    const selectedId = () => {
        const type = turn();
        const action = type && getActiveAction(champSelectSession, type);
        return Math.max(0, action?.championId ?? 0);
    };
    const autoKey = createMemo(() => {
        const type = turn();
        const isAuto = type === "ban" ? config.autoBan : config.autoLockIn;
        if (!type || !isAuto) return undefined;
        // A teammate can hover the champion that the user selected to ban.
        const canUseSelected =
            type === "pick" ||
            !getWantedChampionIds(champSelectSession).has(selectedId());
        if (selectedId() && canUseSelected) return String(selectedId());
        if (isCalculating()) return undefined;
        if (type === "ban") {
            return bans().find((b) => !refusedBans().includes(b.championKey))
                ?.championKey;
        }
        return getBestPicks(rankedSuggestions(), {
            role: localRole(),
            limit: 1,
            isUnavailable,
            isFavourite,
        }).at(0)?.championKey;
    });
    // The time changes on every poll, so this also tries again after a failure.
    createEffect(
        on(turnTimeLeft, (timeLeft) => {
            const type = turn();
            const championKey = autoKey();
            if (!type || !championKey || lockingKey()) return;
            if (timeLeft === undefined) return;
            if (timeLeft > AUTO_COMPLETE_SECONDS * 1000) return;
            void complete(type, championKey, selectedId());
        }),
    );

    const hasBanLeft = () =>
        champSelectSession.actions
            .flat()
            .some(
                (action) =>
                    action.type === "ban" &&
                    action.actorCellId ===
                        champSelectSession.localPlayerCellId &&
                    !action.completed,
            );

    const chosenKey = () => lockingKey() ?? lockedKey();

    const text = (): [heading: string, detail: string] => {
        if (lockingKey()) {
            const verb = isBanning() ? "Banning" : "Locking in";
            return [`${verb} ${name(lockingKey()!)}`, ""];
        }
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
                turn() !== "ban"
                    ? "Waiting for the other bans"
                    : autoKey() && turnTimeLeft() !== undefined
                      ? `${name(autoKey()!)} is banned at ${AUTO_COMPLETE_SECONDS} seconds. Ban another in the League client`
                      : "Ban in the League client",
            ];
        if (isMyTurn()) {
            return [
                showAllPicks() ? "All picks" : "Your pick",
                autoKey() && turnTimeLeft() !== undefined
                    ? `${name(autoKey()!)} locks in at ${AUTO_COMPLETE_SECONDS} seconds. Click a champion to lock it in now`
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
            if (canLock()) void complete("pick", championKey);
        },
    };

    return (
        <main class="flex flex-1 flex-col">
            <div class="px-4 text-center" aria-live="polite">
                <h1 class="text-4xl font-medium">{text()[0]}</h1>
                <p class="mt-1 min-h-7 text-lg text-neutral-400">{text()[1]}</p>
            </div>
            <Show when={isInChampSelect() && !lockedKey()}>
                <div class="mt-1 flex flex-wrap justify-center gap-x-8">
                    <Show when={hasBanLeft()}>
                        <Switch
                            label={`Auto ban at ${AUTO_COMPLETE_SECONDS} seconds`}
                            isOn={config.autoBan}
                            onChange={(isOn) => setConfig("autoBan", isOn)}
                        />
                    </Show>
                    <Switch
                        label={`Auto lock in at ${AUTO_COMPLETE_SECONDS} seconds`}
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
