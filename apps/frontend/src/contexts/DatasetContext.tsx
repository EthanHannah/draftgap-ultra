import {
    JSXElement,
    batch,
    createContext,
    createEffect,
    createMemo,
    createResource,
    createSignal,
    useContext,
} from "solid-js";
import { createStore } from "solid-js/store";
import { createQuery } from "@tanstack/solid-query";
import {
    DATASET_VERSION,
    Dataset,
} from "@draftgap/core/src/models/dataset/Dataset";
import type { DatasetGenerationProgress } from "@draftgap/core/src/dataset-generation/generate";
import { DatasetGenerationCancelled } from "@draftgap/core/src/dataset-generation/http";
import { LolalyticsTier } from "@draftgap/core/src/dataset-generation/lolalytics-tiers";
import {
    deleteLocalDataset as deleteLocalDatasetFiles,
    desktopDatasetFetch,
    isCompatibleLocalDataset,
    listLocalDatasets,
    LocalDatasetFile,
    LocalDatasetMeta,
    readLocalDataset,
    saveLocalDataset,
} from "../api/local-datasets";
import { useMedia } from "../hooks/useMedia";
import { useUser } from "./UserContext";

const fetchCloudDataset = async (name: LocalDatasetFile) => {
    const response = await fetch(
        `https://bucket.draftgap.com/datasets/v${DATASET_VERSION}/${name}.json`,
    );
    if (!response.ok) {
        throw new Error(`Failed to fetch dataset ${name}: ${response.status}`);
    }
    return (await response.json()) as Dataset;
};

// Solid Query keeps query results in a Solid store, which deep-walks plain
// objects with `unwrap` on every update. For the 30-days dataset that takes
// ~600ms, so wrap the dataset in a class instance, which the store skips.
class DatasetRef {
    constructor(readonly value: Dataset) {}
}

// Module-level so the reference is stable and Solid Query memoizes the result.
const selectDatasetRef = (dataset: Dataset) => new DatasetRef(dataset);

function createCloudDatasetQuery(
    name: LocalDatasetFile,
    enabled: () => boolean,
) {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, name],
        queryFn: () => fetchCloudDataset(name),
        select: selectDatasetRef,
        enabled: enabled(),
        // Persisted to IndexedDB (see index.tsx): the cached dataset is shown
        // immediately and revalidated in the background on every app load.
        gcTime: Infinity,
        refetchOnWindowFocus: false,
    }));
}

export type DatasetSource =
    | { type: "cloud" }
    | { type: "local"; meta: LocalDatasetMeta };

type DownloadState = {
    tier?: LolalyticsTier;
    progress?: DatasetGenerationProgress;
    error?: { tier: LolalyticsTier; message: string };
};

/** Share of the whole download that is done, from 0 to 1. */
export function downloadFraction(progress?: DatasetGenerationProgress) {
    if (!progress || progress.stage === "riot" || !progress.totalChampions) {
        return 0;
    }
    const stageFraction = progress.completedChampions / progress.totalChampions;
    return progress.stage === "current-patch"
        ? stageFraction / 2
        : 0.5 + stageFraction / 2;
}

function createDatasetContext() {
    const { isDesktop } = useMedia();
    const { config, setConfig } = useUser();

    const [localDatasets, { refetch: refetchLocalDatasets }] = createResource(
        async () => {
            if (!isDesktop) return [];
            try {
                return await listLocalDatasets();
            } catch (err) {
                console.error(err);
                return [];
            }
        },
    );

    // A local dataset that cannot be read falls back to the cloud dataset.
    const [unreadableMeta, setUnreadableMeta] =
        createSignal<LocalDatasetMeta>();

    const findLocalDataset = (tier: LolalyticsTier | null) =>
        localDatasets()?.find(
            (meta) =>
                meta.tier === tier &&
                meta !== unreadableMeta() &&
                isCompatibleLocalDataset(meta),
        );

    // undefined while we cannot tell yet, so the large cloud dataset is not
    // downloaded only to be replaced by the selected local one.
    const source = createMemo<DatasetSource | undefined>((previous) => {
        const tier = isDesktop ? config.localDatasetTier : null;
        if (tier === null) return { type: "cloud" };
        if (localDatasets.loading && localDatasets() === undefined) {
            return undefined;
        }
        const meta = findLocalDataset(tier);
        const next: DatasetSource = meta
            ? { type: "local", meta }
            : { type: "cloud" };
        return previous && sourceKey(previous) === sourceKey(next)
            ? previous
            : next;
    }, undefined);

    const localMeta = () => {
        const current = source();
        return current?.type === "local" ? current.meta : undefined;
    };
    const loadLocalDataset = async (
        meta: LocalDatasetMeta,
        file: LocalDatasetFile,
    ) => {
        try {
            return await readLocalDataset(meta.tier, file);
        } catch (err) {
            console.error("Could not read local dataset", err);
            setUnreadableMeta(meta);
            return undefined;
        }
    };
    const [localDataset] = createResource(localMeta, (meta) =>
        loadLocalDataset(meta, "current-patch"),
    );
    const [localDataset30Days] = createResource(localMeta, (meta) =>
        loadLocalDataset(meta, "30-days"),
    );

    const usesCloud = () => source()?.type === "cloud";
    const cloudQuery = createCloudDatasetQuery("current-patch", usesCloud);
    const cloudQuery30Days = createCloudDatasetQuery("30-days", usesCloud);

    const dataset = () =>
        usesCloud() ? cloudQuery.data?.value : localDataset();
    const dataset30Days = () =>
        usesCloud() ? cloudQuery30Days.data?.value : localDataset30Days();

    const isError = () =>
        usesCloud() &&
        ((cloudQuery.isError && !cloudQuery.data) ||
            (cloudQuery30Days.isError && !cloudQuery30Days.data));

    const isLoaded = () =>
        dataset() !== undefined && dataset30Days() !== undefined;

    const [download, setDownload] = createStore<DownloadState>({});
    let downloadController: AbortController | undefined;

    async function downloadLocalDataset(tier: LolalyticsTier) {
        if (!isDesktop || download.tier) return;

        const controller = new AbortController();
        downloadController = controller;
        setDownload({ tier, progress: undefined, error: undefined });

        try {
            const { generateDatasets } =
                await import("@draftgap/core/src/dataset-generation/generate");
            const datasets = await generateDatasets({
                fetch: desktopDatasetFetch,
                tier,
                signal: controller.signal,
                onProgress: (progress) => setDownload("progress", progress),
            });
            if (controller.signal.aborted) {
                throw new DatasetGenerationCancelled();
            }
            await saveLocalDataset(tier, datasets);
            await refetchLocalDatasets();
        } catch (err) {
            if (!(err instanceof DatasetGenerationCancelled)) {
                console.error(err);
                setDownload("error", {
                    tier,
                    message: err instanceof Error ? err.message : String(err),
                });
            }
        } finally {
            downloadController = undefined;
            batch(() => {
                setDownload("tier", undefined);
                setDownload("progress", undefined);
            });
        }
    }

    function cancelDownload() {
        downloadController?.abort();
    }

    async function deleteLocalDataset(tier: LolalyticsTier) {
        if (config.localDatasetTier === tier) {
            setConfig("localDatasetTier", null);
        }
        await deleteLocalDatasetFiles(tier);
        await refetchLocalDatasets();
    }

    createEffect(() => {
        (window as any).DRAFTGAP_DEBUG = (window as any).DRAFTGAP_DEBUG || {};
        (window as any).DRAFTGAP_DEBUG.dataset = dataset;
        (window as any).DRAFTGAP_DEBUG.dataset30Days = dataset30Days;
    });

    return {
        dataset,
        dataset30Days,
        isLoaded,
        isError,
        source,
        localDatasets,
        download,
        downloadLocalDataset,
        cancelDownload,
        deleteLocalDataset,
    };
}

function sourceKey(source: DatasetSource) {
    return source.type === "cloud"
        ? "cloud"
        : `local:${source.meta.tier}:${source.meta.date}`;
}

const DatasetContext = createContext<ReturnType<typeof createDatasetContext>>();

export function DatasetProvider(props: { children: JSXElement }) {
    return (
        <DatasetContext.Provider value={createDatasetContext()}>
            {props.children}
        </DatasetContext.Provider>
    );
}

export function useDataset() {
    const useCtx = useContext(DatasetContext);
    if (!useCtx) throw new Error("No DatasetContext found");

    return useCtx;
}
