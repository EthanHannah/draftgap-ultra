import { createEffect, on } from "solid-js";
import {
    createRunePage,
    deleteRunePage,
    getCurrentSummoner,
    getItemSets,
    getRunePages,
    replaceItemSets,
    updateRunePage,
} from "../api/lcu-api";
import { createBuildQuery, useBuild } from "../contexts/BuildContext";
import { useDraftView } from "../contexts/DraftViewContext";
import { useUser } from "../contexts/UserContext";
import { useLolClient } from "../contexts/LolClientContext";
import {
    ItemSetBlock,
    pushItemSet,
    pushRunePage,
    RunePage,
} from "../utils/league-push";
import { createLeaguePush, LeaguePush } from "./createLeaguePush";
import { createSelectedBuild } from "./createSelectedBuild";

type BuildSet = { championKey: string; blocks: ItemSetBlock[] };

/** Pushing runes and builds to the League client, one page of each. */
export function useLeaguePushes() {
    const { isInChampSelect } = useLolClient();

    const runes = createLeaguePush((page: RunePage) =>
        pushRunePage(page, {
            getPages: getRunePages,
            createPage: createRunePage,
            updatePage: updateRunePage,
            deletePage: deleteRunePage,
        }),
    );
    const build = createLeaguePush(async (set: BuildSet) => {
        const summoner = await getCurrentSummoner();
        if (!summoner) return "Log in to League first";
        return pushItemSet(set.championKey, set.blocks, {
            getItemSets: () => getItemSets(summoner.summonerId),
            replaceItemSets: (list) =>
                replaceItemSets(summoner.summonerId, list),
            createUid: () => crypto.randomUUID(),
        });
    });

    // The pages may have been changed since the last game, so push again.
    createEffect(
        on(isInChampSelect, (isInChampSelect) => {
            if (!isInChampSelect) return;
            runes.reset();
            build.reset();
        }),
    );

    createAutoPush(runes, build);

    return { runes, build };
}

/** Loads and pushes the user's own build, whichever build is on screen. */
function createAutoPush(
    runes: LeaguePush<RunePage>,
    build: LeaguePush<BuildSet>,
) {
    const { config } = useUser();
    const { buildPick } = useBuild();
    const { currentDraftView } = useDraftView();
    const { isInChampSelect, lockedPick, enemyPicksDone } = useLolClient();

    const pick = () => {
        const locked = lockedPick();
        return locked && { team: "ally" as const, index: locked.index };
    };
    const isOnScreen = () =>
        currentDraftView().type === "builds" &&
        buildPick()?.team === "ally" &&
        buildPick()?.index === pick()?.index;

    // Loaded from the lock-in on, also without auto push, so that the build is
    // there by the time the last enemy has picked.
    const { query, championKey } = createBuildQuery(
        pick,
        () => isInChampSelect() && !!pick(),
    );
    const { runePage, itemSet } = createSelectedBuild(query, championKey);

    // Not while a new enemy is still being taken into account.
    const isReady = () =>
        isInChampSelect() &&
        (enemyPicksDone() || isOnScreen()) &&
        championKey() === lockedPick()?.championKey &&
        !query.isFetching &&
        !query.isPlaceholderData;
    createEffect(
        on(
            () => (config.autoPushRunes && isReady() ? runePage() : undefined),
            (page) => {
                if (page) runes.sendOnce(page);
            },
        ),
    );
    createEffect(
        on(
            () => (config.autoPushBuild && isReady() ? itemSet() : undefined),
            (set) => {
                if (set) build.sendOnce(set);
            },
        ),
    );
}

export type LeaguePushes = ReturnType<typeof useLeaguePushes>;
