import { invoke } from "@tauri-apps/api/core";
import type {
    ItemSetList,
    RunePage,
    StoredRunePage,
} from "../utils/league-push";
import {
    LolChampSelectChampSelectSession,
    LolChampSelectGridChampions,
    LolSummonerSummoner,
} from "../types/Lcu";

/** Unlike a timer, this is not slowed down while the window is covered. */
export async function wait(ms: number) {
    await invoke("wait", { ms });
}

export async function getChampSelectSession(): Promise<LolChampSelectChampSelectSession | null> {
    return (await invoke(
        "get_champ_select_session",
    )) as LolChampSelectChampSelectSession | null;
}

export async function getCurrentSummoner(): Promise<LolSummonerSummoner | null> {
    return (await invoke("get_current_summoner")) as LolSummonerSummoner | null;
}

export async function getGridChampions(): Promise<LolChampSelectGridChampions | null> {
    return (await invoke(
        "get_grid_champions",
    )) as LolChampSelectGridChampions | null;
}

export async function getPickableChampionIds(): Promise<number[] | null> {
    return (await invoke("get_pickable_champion_ids")) as number[] | null;
}

export async function lockInChampion(actionId: number, championId: number) {
    await invoke("lock_in_champion", { actionId, championId });
}

export async function getRunePages() {
    return (await invoke("get_rune_pages")) as StoredRunePage[] | null;
}

export async function createRunePage(page: RunePage) {
    await invoke("create_rune_page", { page });
}

export async function updateRunePage(page: StoredRunePage) {
    await invoke("update_rune_page", { pageId: page.id, page });
}

export async function deleteRunePage(pageId: number) {
    await invoke("delete_rune_page", { pageId });
}

export async function getItemSets(summonerId: number) {
    return (await invoke("get_item_sets", {
        summonerId,
    })) as ItemSetList | null;
}

/** Replaces all item sets of the summoner, so `itemSets` must be complete. */
export async function replaceItemSets(
    summonerId: number,
    itemSets: ItemSetList,
) {
    await invoke("replace_item_sets", { summonerId, itemSets });
}
