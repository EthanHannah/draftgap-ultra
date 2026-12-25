import {
    batch,
    createContext,
    createMemo,
    createSignal,
    JSX,
    onCleanup,
    useContext,
} from "solid-js";
import { createStore } from "solid-js/store";
import {
    getChampSelectSession,
    getCurrentSummoner,
    getGridChampions,
    getPickableChampionIds,
    wait,
} from "../api/lcu-api";
import { getRoleFromString, Role } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import {
    LolChampSelectChampSelectPlayerSelection,
    LolChampSelectChampSelectSession,
    LolSummonerSummoner,
} from "../types/Lcu";
import {
    createImportFavouritePicksSuccessToast,
    createImportFavouritePicksToast,
} from "../utils/toast";
import { getPickedChampionKey, useDraft } from "./DraftContext";
import { useMedia } from "../hooks/useMedia";
import { useUser } from "./UserContext";
import { LolalyticsRole } from "../../../dataset/src/lolalytics/roles";
import {
    CLIENT_ROLES,
    getLocalLockedPick,
    areEnemyPicksDone,
    getLockedBuildPick,
} from "../utils/locked-pick";
import { getTurnTimeLeft } from "../utils/lock-in";
import { getActiveAction } from "../utils/zen";
import { useDraftView } from "./DraftViewContext";
import { useBuild } from "./BuildContext";

const createChampSelectSession = (): LolChampSelectChampSelectSession => ({
    actions: [],
    allowBattleBoost: false,
    allowDuplicatePicks: false,
    allowLockedEvents: false,
    allowSkinSelection: false,
    bans: {
        myTeamBans: [],
        numBans: 0,
        theirTeamBans: [],
    },
    benchChampionIds: [],
    benchEnabled: false,
    boostableSkinCount: 0,
    chatDetails: {
        chatRoomName: "",
        chatRoomPassword: "",
    },
    counter: 0,
    entitledFeatureState: {
        additionalRerolls: 0,
        unlockedSkinIds: [],
    },
    gameId: 0,
    hasSimultaneousBans: false,
    hasSimultaneousPicks: false,
    isCustomGame: false,
    isSpectating: false,
    localPlayerCellId: 0,
    lockedEventIndex: 0,
    myTeam: [],
    recoveryCounter: 0,
    rerollsRemaining: 0,
    skipChampionSelect: false,
    theirTeam: [],
    timer: {
        adjustedTimeLeftInPhase: 0,
        internalNowInEpochMs: 0,
        isInfinite: false,
        phase: "",
        totalTimeInPhase: 0,
    },
    trades: [],
});

export const ClientState = {
    NotFound: "NotFound",
    MainMenu: "MainMenu",
    InChampSelect: "InChampSelect",
    Disabled: "Disabled",
} as const;

export type ClientState = (typeof ClientState)[keyof typeof ClientState];

export const createLolClientContext = () => {
    const { isDesktop } = useMedia();
    const {
        pickChampion,
        hoverChampion,
        select,
        resetAll,
        allyTeam,
        opponentTeam,
        setTeamBans,
        setOwnedChampions,
        selection,
        selectNextPick,
    } = useDraft();
    const { isFavourite, setFavourite } = useUser();
    const { setCurrentDraftView, setShowAllPicks } = useDraftView();
    const { setBuildPick, resetRuneChoices } = useBuild();
    const [lockedPick, setLockedPick] =
        createSignal<ReturnType<typeof getLocalLockedPick>>();

    // Read on every poll, because League itself does not count down.
    const [turnTimeLeft, setTurnTimeLeft] = createSignal<number>();
    const [enemyPicksDone, setEnemyPicksDone] = createSignal(false);

    const [clientState, setClientState] = createSignal<ClientState>(
        ClientState.NotFound,
    );
    const [clientError, setClientError] = createSignal<string | undefined>();
    const [champSelectSession, setChampSelectSession] =
        createStore<LolChampSelectChampSelectSession>(
            createChampSelectSession(),
        );
    const [hasCurrentSummoner, setHasCurrentSummoner] = createSignal(false);
    const [currentSummoner, setCurrentSummoner] =
        createStore<LolSummonerSummoner>({
            displayName: "",
            internalName: "",
            percentCompleteForNextLevel: 0,
            profileIconId: 0,
            puuid: "",
            rerollPoints: {
                currentPoints: 0,
                maxRolls: 0,
                numberOfRolls: 0,
                pointsCostToRoll: 0,
                pointsToReroll: 0,
            },
            summonerId: 0,
            summonerLevel: 0,
            xpSinceLastLevel: 0,
            xpUntilNextLevel: 0,
            accountId: "",
            nameChangeFlag: false,
            privacy: "",
        });

    const isInChampSelect = () => clientState() === ClientState.InChampSelect;
    /** Index of the user in their own team, or -1 when that is unknown. */
    const localIndex = createMemo(() =>
        isInChampSelect() && !champSelectSession.isSpectating
            ? champSelectSession.myTeam.findIndex(
                  (player) =>
                      player.cellId === champSelectSession.localPlayerCellId,
              )
            : -1,
    );
    const localRole = createMemo(
        () =>
            CLIENT_ROLES[
                champSelectSession.myTeam[localIndex()]?.assignedPosition ?? ""
            ],
    );
    const isMyTurn = createMemo(
        () =>
            isInChampSelect() &&
            getActiveAction(champSelectSession, "pick") !== undefined,
    );

    const isMyBan = createMemo(
        () =>
            isInChampSelect() &&
            getActiveAction(champSelectSession, "ban") !== undefined,
    );

    let lastSelectedBanActionId: number | undefined;

    const updateChampSelectSession = (
        session: LolChampSelectChampSelectSession,
        firstTime = false,
    ) => {
        const nextPick = session.actions
            .flat()
            .find((a) => a.type === "pick" && !a.completed);
        const allyBansInProgress = session.actions
            .flat()
            .filter(
                (a) => a.type === "ban" && a.isInProgress && a.isAllyAction,
            );
        const currentBan =
            allyBansInProgress.find(
                (a) => a.actorCellId === session.localPlayerCellId,
            ) ?? allyBansInProgress[0];

        const getRole = (role: string) => {
            return {
                top: Role.Top,
                jungle: Role.Jungle,
                bottom: Role.Bottom,
                middle: Role.Middle,
                utility: Role.Support,
            }[role];
        };

        const processSelection = (
            selection: LolChampSelectChampSelectPlayerSelection,
            team: Team,
            index: number,
        ) => {
            const teamPicks = team === "ally" ? allyTeam : opponentTeam;

            const role = selection.assignedPosition
                ? getRole(selection.assignedPosition)
                : undefined;

            if (selection.championId) {
                const championKey = selection.championId.toString();
                if (getPickedChampionKey(teamPicks[index]) === championKey) {
                    return false;
                }
                const resetFilters =
                    hasCurrentSummoner() &&
                    currentSummoner.summonerId === selection.summonerId;
                pickChampion(team, index, championKey, role, {
                    updateSelection: false,
                    resetFilters,
                });

                return true;
            } else {
                let championKey = undefined;
                if (
                    selection.championPickIntent &&
                    selection.summonerId !== currentSummoner.summonerId
                ) {
                    championKey = selection.championPickIntent.toString();
                }
                const pick = teamPicks[index];
                const hoverKey = pick.hover ? pick.championKey : undefined;
                if (hoverKey !== championKey) {
                    hoverChampion(team, index, championKey, role);
                }
            }

            return false;
        };

        batch(() => {
            let draftChanged = firstTime;
            for (let i = 0; i < session.myTeam.length; i++) {
                const selection = session.myTeam[i];
                draftChanged =
                    processSelection(selection, "ally", i) || draftChanged;
            }
            for (let i = 0; i < session.theirTeam.length; i++) {
                const selection = session.theirTeam[i];
                draftChanged =
                    processSelection(selection, "opponent", i) || draftChanged;
            }

            // Handle bans
            // Place each ban in the slot of the player who banned it, like the client does
            const getBannedChampions = (isAllyAction: boolean) => {
                const teamSelections = isAllyAction
                    ? session.myTeam
                    : session.theirTeam;
                const banActions = session.actions
                    .flat()
                    .filter(
                        (a) =>
                            a.type === "ban" && a.isAllyAction === isAllyAction,
                    );
                const bans: (string | undefined)[] = [];
                banActions.forEach((a, actionIndex) => {
                    if (!a.completed || a.championId <= 0) return;
                    const playerIndex = teamSelections.findIndex(
                        (s) => s.cellId === a.actorCellId,
                    );
                    const index =
                        playerIndex !== -1 ? playerIndex : actionIndex;
                    bans[index] = String(a.championId);
                });
                return bans;
            };
            setTeamBans("ally", getBannedChampions(true));
            setTeamBans("opponent", getBannedChampions(false));

            // Move selection to the next pick once all ally bans are done
            const allyBansRemaining = session.actions
                .flat()
                .some(
                    (a) => a.type === "ban" && a.isAllyAction && !a.completed,
                );
            if (
                !currentBan &&
                !allyBansRemaining &&
                lastSelectedBanActionId !== undefined
            ) {
                lastSelectedBanActionId = undefined;
                draftChanged = true;
            }

            if (currentBan) {
                if (currentBan.id !== lastSelectedBanActionId) {
                    lastSelectedBanActionId = currentBan.id;
                    select("ally", undefined, {
                        type: "ban",
                        resetFilters: false,
                        updateView: false,
                    });
                }
            } else if (
                selection.type === "ban" &&
                !session.actions
                    .flat()
                    .some((a) => a.type === "ban" && !a.completed)
            ) {
                // All bans are placed, move from banning to picking
                selectNextPick("ally", {
                    resetFilters: false,
                    updateView: false,
                });
            } else if (nextPick && draftChanged) {
                // Set next pick if draft has changed
                const nextPickTeamSelection = nextPick.isAllyAction
                    ? session.myTeam
                    : session.theirTeam;
                const index = nextPickTeamSelection.findIndex(
                    (s) => s.cellId === nextPick.actorCellId,
                );

                // Track the next ally pick without navigating away from the
                // user's current view. Client updates are not manual clicks.
                if (nextPick.isAllyAction) {
                    select("ally", index, {
                        resetFilters: false,
                        updateView: false,
                    });
                }
            }

            setChampSelectSession(session);
            setTurnTimeLeft(getTurnTimeLeft(session, Date.now()));

            const pick = getLocalLockedPick(session);
            if (firstTime) {
                setLockedPick(undefined);
                setEnemyPicksDone(false);
            }
            const previousProgress = {
                pick: lockedPick(),
                enemyPicksDone: enemyPicksDone(),
            };
            const progress = {
                pick,
                enemyPicksDone: areEnemyPicksDone(session),
            };
            setEnemyPicksDone(progress.enemyPicksDone);
            if (pick) {
                const previous = previousProgress.pick;
                if (
                    previous?.championKey !== pick.championKey ||
                    previous.role !== pick.role ||
                    previous.index !== pick.index
                ) {
                    setLockedPick(pick);
                }
                const buildPick = getLockedBuildPick(
                    previousProgress,
                    progress,
                    isDesktop,
                );
                if (buildPick) {
                    setBuildPick(buildPick);
                    setCurrentDraftView({ type: "builds" });
                }
            }
        });
    };

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const checkImportFavourites = async () => {
        const DRAFTGAP_IMPORT_FAVOURITES_LAST_ASKED =
            "draftgap-import-favourites-last-asked";
        const lastAsked = localStorage.getItem(
            DRAFTGAP_IMPORT_FAVOURITES_LAST_ASKED,
        );
        if (lastAsked) {
            const lastAskedDate = new Date(lastAsked);
            const now = new Date();
            const ONE_WEEK = 1000 * 60 * 60 * 24 * 7;
            if (now.getTime() - lastAskedDate.getTime() < ONE_WEEK) {
                return;
            }
        }

        const gridChampions = await getGridChampions();
        if (!gridChampions) {
            console.error("Failed to get grid champions");
            return;
        }

        const lolFavourites = gridChampions?.flatMap((c) =>
            c.positionsFavorited.map((p) => ({
                championKey: c.id.toString(),
                role: getRoleFromString(p as LolalyticsRole),
            })),
        );

        const nonFavouritePicks = lolFavourites.filter(
            (f) => !isFavourite(f.championKey, f.role),
        );

        if (!nonFavouritePicks.length) {
            return;
        }

        createImportFavouritePicksToast(() => {
            for (const nonFavourite of nonFavouritePicks) {
                setFavourite(nonFavourite.championKey, nonFavourite.role, true);
            }

            createImportFavouritePicksSuccessToast(nonFavouritePicks.length);
        });

        localStorage.setItem(
            DRAFTGAP_IMPORT_FAVOURITES_LAST_ASKED,
            new Date().toISOString(),
        );
    };

    const updateUnownedChampions = async () => {
        const ownedChampions = await getPickableChampionIds();
        if (!ownedChampions) {
            console.error("Failed to get owned champions");
            return;
        }

        setOwnedChampions(new Set(ownedChampions.map((c) => String(c))));
    };

    // Changes on every start and stop, which ends the loop that is running.
    let integrationRun = 0;

    const startLolClientIntegration = () => {
        if (!isDesktop) return;
        const run = ++integrationRun;

        const update = async () => {
            try {
                if (!hasCurrentSummoner()) {
                    const summoner = await getCurrentSummoner();
                    if (summoner) {
                        setCurrentSummoner(summoner);
                        setHasCurrentSummoner(true);
                    }
                }

                const session = await getChampSelectSession();
                if (session == null) {
                    if (clientState() !== ClientState.MainMenu) {
                        setTeamBans("ally", []);
                        setTeamBans("opponent", []);
                        setOwnedChampions(new Set<string>());
                    }

                    setClientState(ClientState.MainMenu);
                } else {
                    batch(() => {
                        if (clientState() !== ClientState.InChampSelect) {
                            updateUnownedChampions();
                            // Disabled: favourites import prompt repeats, likely because WebView2 drops recent localStorage writes.
                            // checkImportFavourites();
                            resetAll();
                            // After losing the connection it is still the same
                            // draft, so then the choices must stay.
                            if (clientState() === ClientState.MainMenu) {
                                resetRuneChoices();
                            }
                            setShowAllPicks(false);
                            lastSelectedBanActionId = undefined;
                        }

                        updateChampSelectSession(
                            session,
                            clientState() !== ClientState.InChampSelect,
                        );
                        setClientState(ClientState.InChampSelect);
                    });
                }
                setClientError(undefined);
            } catch (e) {
                setClientState(ClientState.NotFound);

                setClientError((e as any).toString());
            }

            const timeoutMs = {
                [ClientState.MainMenu]: 1000,
                [ClientState.InChampSelect]: 500,
                [ClientState.NotFound]: 2000,
                [ClientState.Disabled]: 2000,
            }[clientState()];
            await wait(timeoutMs).catch(
                () => new Promise((resolve) => setTimeout(resolve, timeoutMs)),
            );
        };
        const loop = async () => {
            while (run === integrationRun) await update();
        };
        void loop();
    };

    const stopLolClientIntegration = () => {
        integrationRun++;
        setClientState(ClientState.Disabled);
    };

    onCleanup(() => {
        stopLolClientIntegration();
        setClientState(ClientState.NotFound);
    });

    return {
        clientState,
        champSelectSession,
        lockedPick,
        enemyPicksDone,
        isInChampSelect,
        localIndex,
        localRole,
        isMyTurn,
        isMyBan,
        turnTimeLeft,
        startLolClientIntegration,
        stopLolClientIntegration,
        clientError,
    };
};

export const LolClientContext =
    createContext<ReturnType<typeof createLolClientContext>>();

export function LolClientProvider(props: { children: JSX.Element }) {
    const ctx = createLolClientContext();

    return (
        <LolClientContext.Provider value={ctx}>
            {props.children}
        </LolClientContext.Provider>
    );
}

export const useLolClient = () => {
    const useCtx = useContext(LolClientContext);
    if (!useCtx) throw new Error("No LolClientContext found");

    return useCtx;
};
