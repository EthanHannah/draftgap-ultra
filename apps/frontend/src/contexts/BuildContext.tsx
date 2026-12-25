import { useQueryClient, createQuery } from "@tanstack/solid-query";
import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    useContext,
} from "solid-js";
import { fetchBuildData } from "@draftgap/core/src/builds/data";
import { getPickedChampionKey, useDraft } from "./DraftContext";
import { Team } from "@draftgap/core/src/models/Team";
import { BuildEntity } from "@draftgap/core/src/models/build/BuildEntity";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useDataset } from "./DatasetContext";
import { useDraftView } from "./DraftViewContext";
import { useMedia } from "../hooks/useMedia";
import { fetchDesktopBuild, fetchDesktopItemSets } from "../utils/builds";
import {
    BuildQueryKey,
    fetchWithFallback,
    getBuildPlaceholderData,
    getDatasetId,
    getRetryInterval,
} from "../utils/build-query";

type BuildPick = { team: Team; index: number };

/** Build data for a champion in the draft, loaded while it is wanted. */
export function createBuildQuery(
    pick: () => BuildPick | undefined,
    isWanted: () => boolean,
) {
    const { allyTeam, opponentTeam } = useDraft();
    const { dataset } = useDataset();
    const { allyTeamComp, opponentTeamComp } = useDraftAnalysis();
    const { isDesktop } = useMedia();

    const team = () => (pick()?.team === "ally" ? allyTeam : opponentTeam);
    const championKey = () =>
        pick() ? getPickedChampionKey(team()[pick()!.index]) : undefined;
    const myTeamComp = () => {
        if (!pick()) return undefined;
        return pick()!.team === "ally" ? allyTeamComp() : opponentTeamComp();
    };
    const theirTeamComp = () => {
        if (!pick()) return undefined;
        return pick()!.team === "ally" ? opponentTeamComp() : allyTeamComp();
    };
    const championRole = () => {
        if (!pick() || !myTeamComp()) return undefined;
        return [...myTeamComp()!.entries()].find(
            ([, key]) => key === championKey(),
        )?.[0];
    };

    const queryClient = useQueryClient();
    const queryKey = createMemo(
        () =>
            [
                "build",
                "current-patch",
                championKey(),
                championRole(),
                theirTeamComp()
                    ? Object.fromEntries(theirTeamComp()!)
                    : undefined,
                getDatasetId(dataset()),
            ] satisfies BuildQueryKey,
    );
    const query = createQuery(() => ({
        queryKey: queryKey(),
        placeholderData: (previousData, previousQuery) =>
            getBuildPlaceholderData(previousData, previousQuery, queryKey()),
        queryFn: async () => {
            if (
                !isDesktop ||
                championKey() === undefined ||
                championRole() === undefined ||
                !theirTeamComp() ||
                !dataset()
            ) {
                return null;
            }

            const data = dataset()!;
            const key = championKey()!;
            const role = championRole()!;
            const enemies = theirTeamComp()!;
            return await fetchWithFallback((range) =>
                fetchBuildData(
                    queryClient,
                    data,
                    key,
                    role,
                    enemies,
                    fetchDesktopBuild,
                    fetchDesktopItemSets,
                    range,
                ),
            );
        },
        refetchInterval: ({ state }) =>
            getRetryInterval(state.data, state.dataUpdateCount),
        // DraftGap is usually behind the League client.
        refetchIntervalInBackground: true,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: 1000 * 60 * 60,
        retry: 1,
        retryDelay: 1000,
        get enabled() {
            return (
                isDesktop &&
                pick() != null &&
                championRole() !== undefined &&
                dataset() !== undefined &&
                theirTeamComp() !== undefined &&
                isWanted()
            );
        },
    }));

    /** Whether missing parts will be loaded again without the user's help. */
    const isRetrying = () => {
        const { data, dataUpdatedAt } = query;
        const state = queryClient.getQueryState(queryKey());
        return (
            dataUpdatedAt > 0 &&
            getRetryInterval(data, state?.dataUpdateCount ?? 0) !== false
        );
    };

    return { query, championKey, championRole, isRetrying };
}

export function createBuildContext() {
    const { allyTeam, opponentTeam } = useDraft();
    const { dataset } = useDataset();
    const { allyTeamComp, opponentTeamComp } = useDraftAnalysis();
    const { currentDraftView } = useDraftView();

    const [buildPick, _setBuildPick] = createSignal<BuildPick>();

    function setBuildPick(pick: BuildPick | undefined) {
        const teamPicks = pick?.team === "ally" ? allyTeam : opponentTeam;
        const teamComp =
            pick?.team === "ally" ? allyTeamComp() : opponentTeamComp();
        gtag("event", "set_build_pick", {
            event_category: "build",
            team: pick?.team,
            index: pick?.index,
            champion_key: pick ? teamPicks[pick!.index].championKey : undefined,
            champion_name: pick
                ? dataset()?.championData[teamPicks[pick.index].championKey!]
                      ?.name
                : undefined,
            role: pick
                ? [...teamComp!.entries()].find(
                      ([, key]) => key === teamPicks[pick!.index].championKey,
                  )?.[0]
                : undefined,
        });

        _setBuildPick(pick);
    }

    createEffect(() => {
        if (!buildPick()) return;

        const team = buildPick()!.team === "ally" ? allyTeam : opponentTeam;
        const championKey = getPickedChampionKey(team[buildPick()!.index]);
        if (championKey) return;

        _setBuildPick(undefined);
    });

    const [selectedEntity, _setSelectedEntity] = createSignal<
        BuildEntity | undefined
    >();
    const [showSelectedEntity, setShowSelectedEntity] = createSignal(false);
    const setSelectedEntity = (entity: BuildEntity | undefined) => {
        if (!entity) {
            setShowSelectedEntity(false);
            return;
        }

        _setSelectedEntity(entity);
        setShowSelectedEntity(true);
    };

    const { query, championKey, championRole, isRetrying } = createBuildQuery(
        buildPick,
        () => currentDraftView().type === "builds",
    );
    createEffect(() => {
        if (query.isError) {
            console.error("Error while fetching build data", query.error);
        }
    });

    // Per champion, so looking at another build does not undo a choice.
    const [runeChoices, setRuneChoices] = createSignal<Record<string, number>>(
        {},
    );
    const chooseRune = (championKey: string, runeId: number) =>
        setRuneChoices((choices) => ({ ...choices, [championKey]: runeId }));
    const resetRuneChoices = () => setRuneChoices({});

    const partialBuildDataset = () => query.data?.partialDataset;
    const fullBuildDataset = () => query.data?.fullDataset;

    (window as any).DRAFTGAP_DEBUG.fullBuildDataset = fullBuildDataset;

    (window as any).DRAFTGAP_DEBUG.partialBuildDataset = partialBuildDataset;

    return {
        query,
        isRetrying,
        championKey,
        championRole,
        partialBuildDataset,
        fullBuildDataset,
        buildPick,
        setBuildPick,
        runeChoices,
        chooseRune,
        resetRuneChoices,
        selectedEntity,
        showSelectedEntity,
        setSelectedEntity,
    };
}

const BuildContext = createContext<ReturnType<typeof createBuildContext>>();

export function BuildProvider(props: { children: JSXElement }) {
    const ctx = createBuildContext();

    return (
        <BuildContext.Provider value={ctx}>
            {props.children}
        </BuildContext.Provider>
    );
}

export const useBuild = () => {
    const useCtx = useContext(BuildContext);
    if (!useCtx) throw new Error("No BuildContext found");

    return useCtx;
};
