import { createEffect, on } from "solid-js";
import {
    createRunePage,
    deleteRunePage,
    getChampSelectSession,
    getCurrentSummoner,
    getItemSets,
    getRunePages,
    replaceItemSets,
    setSummonerSpells,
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
import { pushSpells, SpellPair } from "../utils/summoner-spells";
import { createLeaguePush, LeaguePush } from "./createLeaguePush";
import { createSelectedBuild } from "./createSelectedBuild";

type BuildSet = { championKey: string; blocks: ItemSetBlock[] };

/** Pushing runes, builds and summoner spells to the League client. */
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

    const spells = createLeaguePush((pair: SpellPair) =>
        pushSpells(pair, {
            getSession: getChampSelectSession,
            setSpells: setSummonerSpells,
        }),
    );

    // The pages may have been changed since the last game, so push again.
    createEffect(
        on(isInChampSelect, (isInChampSelect) => {
            if (!isInChampSelect) return;
            runes.reset();
            build.reset();
            spells.reset();
        }),
    );

    createAutoPush(runes, build, spells);

    return { runes, build, spells };
}

/** Loads and pushes the user's own build, whichever build is on screen. */
function createAutoPush(
    runes: LeaguePush<RunePage>,
    build: LeaguePush<BuildSet>,
    spells: LeaguePush<SpellPair>,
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
    const {
        runePage,
        itemSet,
        spells: spellPair,
    } = createSelectedBuild(query, championKey);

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
    createEffect(
        on(
            () =>
                config.autoPushSpells && isReady() ? spellPair() : undefined,
            (pair) => {
                if (pair) spells.sendOnce(pair);
            },
        ),
    );
}

export type LeaguePushes = ReturnType<typeof useLeaguePushes>;
