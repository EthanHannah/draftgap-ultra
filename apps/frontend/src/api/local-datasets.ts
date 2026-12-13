import { invoke } from "@tauri-apps/api/core";
import {
    DATASET_VERSION,
    Dataset,
} from "@draftgap/core/src/models/dataset/Dataset";
import type {
    DatasetFetch,
    DatasetHttpResponse,
} from "@draftgap/core/src/dataset-generation/http";
import {
    isLolalyticsTier,
    LolalyticsTier,
} from "@draftgap/core/src/dataset-generation/lolalytics-tiers";

export type LocalDatasetFile = "current-patch" | "30-days";

export type LocalDatasetMeta = {
    tier: LolalyticsTier;
    /** League patch the current-patch dataset was built from. */
    patch: string;
    /** When the download finished. */
    date: string;
    /** DATASET_VERSION at download time; other versions cannot be loaded. */
    datasetVersion: string;
    championCount: number;
};

export function isCompatibleLocalDataset(meta: LocalDatasetMeta) {
    return meta.datasetVersion === DATASET_VERSION;
}

/** Fetches through the desktop app so Lolalytics can be read cross-origin. */
export const desktopDatasetFetch: DatasetFetch = (url) =>
    invoke<DatasetHttpResponse>("dataset_http_get", { url });

function isLocalDatasetMeta(value: unknown): value is LocalDatasetMeta {
    const meta = value as Partial<LocalDatasetMeta> | null;
    return (
        typeof meta === "object" &&
        meta !== null &&
        isLolalyticsTier(meta.tier) &&
        typeof meta.patch === "string" &&
        typeof meta.date === "string" &&
        typeof meta.datasetVersion === "string"
    );
}

export async function listLocalDatasets() {
    const metas = await invoke<unknown[]>("list_local_datasets");
    return metas.filter(isLocalDatasetMeta);
}

export async function readLocalDataset(
    tier: LolalyticsTier,
    file: LocalDatasetFile,
) {
    const bytes = await invoke<ArrayBuffer>("read_local_dataset_file", {
        tier,
        file: `${file}.json`,
    });
    return JSON.parse(new TextDecoder().decode(bytes)) as Dataset;
}

async function writeFile(tier: LolalyticsTier, file: string, value: unknown) {
    await invoke(
        "write_local_dataset_file",
        new TextEncoder().encode(JSON.stringify(value)),
        { headers: { "x-tier": tier, "x-file": file } },
    );
}

/**
 * Saves a finished download. Files are staged first and swapped in together,
 * so the previous copy of this tier stays intact if anything fails.
 */
export async function saveLocalDataset(
    tier: LolalyticsTier,
    datasets: { currentPatch: Dataset; thirtyDays: Dataset },
) {
    const meta: LocalDatasetMeta = {
        tier,
        patch: datasets.currentPatch.version,
        date: new Date().toISOString(),
        datasetVersion: DATASET_VERSION,
        championCount: Object.keys(datasets.thirtyDays.championData).length,
    };

    await invoke("begin_local_dataset", { tier });
    try {
        await writeFile(tier, "current-patch.json", datasets.currentPatch);
        await writeFile(tier, "30-days.json", datasets.thirtyDays);
        await writeFile(tier, "meta.json", meta);
        await invoke("commit_local_dataset", { tier });
    } catch (e) {
        await invoke("discard_local_dataset_download", { tier }).catch(
            console.error,
        );
        throw e;
    }

    return meta;
}

export async function deleteLocalDataset(tier: LolalyticsTier) {
    await invoke("delete_local_dataset", { tier });
}
