import { invoke } from "@tauri-apps/api/core";
import type {
    RiotFetch,
    RiotResponse,
} from "@draftgap/core/src/personal/riot-sync";

/** Requests go through the desktop app, which adds the saved API key. */
export const desktopRiotFetch: RiotFetch = (host, segments, query) =>
    invoke<RiotResponse>("riot_get", { host, segments, query });

export const hasRiotKey = () => invoke<boolean>("riot_has_key");
export const saveRiotKey = (key: string) => invoke("riot_set_key", { key });
export const deleteRiotKey = () => invoke("riot_delete_key");
