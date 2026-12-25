import { For, JSXElement, Show, createSignal, onCleanup } from "solid-js";
import { formatDistance } from "date-fns";
import {
    DEFAULT_LOLALYTICS_TIER,
    LOLALYTICS_EXACT_TIERS,
    LOLALYTICS_PLUS_TIERS,
    LOLALYTICS_TIERS,
    LolalyticsTier,
    displayNameByLolalyticsTier,
} from "@draftgap/core/src/dataset-generation/lolalytics-tiers";
import { downloadFraction, useDataset } from "../../contexts/DatasetContext";
import { useUser } from "../../contexts/UserContext";
import {
    LocalDatasetMeta,
    isCompatibleLocalDataset,
} from "../../api/local-datasets";
import { buttonVariants } from "../common/Button";
import { cn } from "../../utils/style";
import { formatPatch } from "../../utils/strings";

const smallButton = cn(
    buttonVariants({ variant: "secondary" }),
    "px-2 py-1 text-sm disabled:opacity-40 disabled:pointer-events-none",
);

const tierOrder = (tier: LolalyticsTier) => LOLALYTICS_TIERS.indexOf(tier);

export function datasetAge(date: string) {
    return formatDistance(new Date(date), new Date(), { addSuffix: true });
}

function SourceRow(props: {
    selected: boolean;
    disabled?: boolean;
    title: string;
    description: string;
    onSelect: () => void;
    children?: JSXElement;
}) {
    return (
        <div
            class={cn(
                "flex items-center gap-3 rounded-md border px-3 py-2",
                props.selected
                    ? "border-neutral-400 bg-white/5"
                    : "border-neutral-700",
            )}
        >
            <label
                class={cn(
                    "flex flex-1 items-center gap-3",
                    props.disabled ? "opacity-50" : "cursor-pointer",
                )}
            >
                <input
                    type="radio"
                    name="dataset-source"
                    class="accent-secondary"
                    checked={props.selected}
                    disabled={props.disabled}
                    onChange={() => props.onSelect()}
                />
                <span class="flex flex-col">
                    <span class="text-lg uppercase leading-5">
                        {props.title}
                    </span>
                    <span class="text-sm text-neutral-400">
                        {props.description}
                    </span>
                </span>
            </label>
            {props.children}
        </div>
    );
}

function DownloadProgress() {
    const { download, cancelDownload } = useDataset();

    const status = () => {
        const progress = download.progress;
        if (!progress || progress.stage === "riot") {
            return "Getting champion list…";
        }
        const stage =
            progress.stage === "current-patch" ? "Current patch" : "30 days";
        return `${stage}: ${progress.completedChampions}/${progress.totalChampions} champions`;
    };

    return (
        <div class="mt-2 rounded-md border border-neutral-700 px-3 py-2">
            <div class="flex items-center justify-between gap-3 text-sm">
                <span>
                    Downloading {displayNameByLolalyticsTier[download.tier!]} ·{" "}
                    {status()}
                </span>
                <button
                    type="button"
                    class={smallButton}
                    onClick={() => cancelDownload()}
                >
                    Cancel
                </button>
            </div>
            <div class="mt-2 h-1.5 rounded bg-neutral-800">
                <div
                    class="h-full rounded bg-neutral-300 transition-all"
                    style={{
                        width: `${Math.round(downloadFraction(download.progress) * 100)}%`,
                    }}
                />
            </div>
        </div>
    );
}

function LocalDatasetRow(props: { meta: LocalDatasetMeta }) {
    const { config, setConfig } = useUser();
    const { download, downloadLocalDataset, deleteLocalDataset } = useDataset();
    const [confirmingDelete, setConfirmingDelete] = createSignal(false);
    let confirmTimeout: ReturnType<typeof setTimeout> | undefined;
    onCleanup(() => clearTimeout(confirmTimeout));

    const compatible = () => isCompatibleLocalDataset(props.meta);
    const description = () =>
        compatible()
            ? `Patch ${formatPatch(props.meta.patch)} · downloaded ${datasetAge(props.meta.date)}`
            : "Made by an older version of DraftGap. Update it to use it.";

    function onDelete() {
        if (!confirmingDelete()) {
            setConfirmingDelete(true);
            confirmTimeout = setTimeout(() => setConfirmingDelete(false), 4000);
            return;
        }
        clearTimeout(confirmTimeout);
        setConfirmingDelete(false);
        void deleteLocalDataset(props.meta.tier);
    }

    return (
        <SourceRow
            selected={
                compatible() && config.localDatasetTier === props.meta.tier
            }
            disabled={!compatible()}
            title={`${displayNameByLolalyticsTier[props.meta.tier]} · local`}
            description={description()}
            onSelect={() => setConfig("localDatasetTier", props.meta.tier)}
        >
            <button
                type="button"
                class={smallButton}
                disabled={download.tier !== undefined}
                onClick={() => void downloadLocalDataset(props.meta.tier)}
            >
                Update
            </button>
            <button
                type="button"
                class={cn(
                    smallButton,
                    confirmingDelete() && "border-red-500 text-red-400",
                )}
                disabled={download.tier === props.meta.tier}
                onClick={onDelete}
            >
                {confirmingDelete() ? "Confirm delete" : "Delete"}
            </button>
        </SourceRow>
    );
}

export function DatasetSettings() {
    const { config, setConfig } = useUser();
    const { localDatasets, download, downloadLocalDataset } = useDataset();
    const [tierToDownload, setTierToDownload] =
        createSignal<LolalyticsTier>("master_plus");

    const sortedLocalDatasets = () =>
        [...(localDatasets() ?? [])].sort(
            (a, b) => tierOrder(a.tier) - tierOrder(b.tier),
        );
    const isDownloaded = (tier: LolalyticsTier) =>
        localDatasets()?.some((meta) => meta.tier === tier) ?? false;
    const cloudSelected = () =>
        config.localDatasetTier === null ||
        !localDatasets()?.some(
            (meta) =>
                meta.tier === config.localDatasetTier &&
                isCompatibleLocalDataset(meta),
        );

    const tierGroups = [
        { label: "Rank and higher", tiers: LOLALYTICS_PLUS_TIERS },
        { label: "Exact rank", tiers: LOLALYTICS_EXACT_TIERS },
        { label: "Other", tiers: ["all"] as const },
    ];

    return (
        <div>
            <h3 class="text-2xl uppercase">Rank data</h3>
            <p class="text-sm text-neutral-400">
                Choose where draft statistics come from. Local datasets are
                downloaded from Lolalytics on this computer and only change when
                you update them.
            </p>

            <div class="mt-2 flex flex-col gap-2" role="radiogroup">
                <SourceRow
                    selected={cloudSelected()}
                    title={`DraftGap cloud · ${displayNameByLolalyticsTier[DEFAULT_LOLALYTICS_TIER]}`}
                    description="Shared dataset, updated by DraftGap"
                    onSelect={() => setConfig("localDatasetTier", null)}
                />
                <For each={sortedLocalDatasets()}>
                    {(meta) => <LocalDatasetRow meta={meta} />}
                </For>
            </div>

            <Show
                when={download.tier === undefined}
                fallback={<DownloadProgress />}
            >
                <div class="mt-3 flex items-center gap-2">
                    <select
                        class="rounded-md border border-neutral-700 bg-primary px-2 py-1 text-sm uppercase"
                        aria-label="Rank to download"
                        value={tierToDownload()}
                        onChange={(event) =>
                            setTierToDownload(
                                event.currentTarget.value as LolalyticsTier,
                            )
                        }
                    >
                        <For each={tierGroups}>
                            {(group) => (
                                <optgroup label={group.label}>
                                    <For each={group.tiers}>
                                        {(tier) => (
                                            <option value={tier}>
                                                {
                                                    displayNameByLolalyticsTier[
                                                        tier
                                                    ]
                                                }
                                                {isDownloaded(tier)
                                                    ? " (downloaded)"
                                                    : ""}
                                            </option>
                                        )}
                                    </For>
                                </optgroup>
                            )}
                        </For>
                    </select>
                    <button
                        type="button"
                        class={smallButton}
                        onClick={() =>
                            void downloadLocalDataset(tierToDownload())
                        }
                    >
                        {isDownloaded(tierToDownload()) ? "Update" : "Download"}
                    </button>
                </div>
            </Show>
            <Show when={download.error}>
                {(error) => (
                    <p class="mt-2 text-sm text-red-400">
                        Could not download{" "}
                        {displayNameByLolalyticsTier[error().tier]}:{" "}
                        {error().message}
                    </p>
                )}
            </Show>
            <p class="mt-2 text-sm text-neutral-400">
                A download takes a few minutes. Narrow ranks have fewer games,
                so their matchup and synergy numbers are less reliable.
            </p>
        </div>
    );
}
