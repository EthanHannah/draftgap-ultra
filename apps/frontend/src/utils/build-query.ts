import { Role } from "@draftgap/core/src/models/Role";
import { Dataset } from "@draftgap/core/src/models/dataset/Dataset";

export type BuildQueryKey = readonly [
    "build",
    "current-patch" | "30-days",
    string | undefined,
    Role | undefined,
    Partial<Record<Role, string>> | undefined,
    number | undefined,
];

const datasetIds = new WeakMap<Dataset, number>();
let nextDatasetId = 1;

/** Stands in for a dataset in query keys, which are turned into text. */
export function getDatasetId(dataset: Dataset | undefined) {
    if (!dataset) return undefined;
    const id = datasetIds.get(dataset) ?? nextDatasetId++;
    datasetIds.set(dataset, id);
    return id;
}

export function getBuildPlaceholderData<T>(
    previousData: T | undefined,
    previousQuery: { queryKey: readonly unknown[] } | undefined,
    queryKey: BuildQueryKey,
) {
    const previousKey = previousQuery?.queryKey;
    if (!previousKey || previousKey.length !== queryKey.length)
        return undefined;

    // Matchup changes should update in the background without unmounting the
    // build. Never carry a build across champion, role, range or dataset changes.
    return queryKey.every(
        (value, index) => index === 4 || value === previousKey[index],
    )
        ? previousData
        : undefined;
}

const MAX_UPDATES = 5;
const RETRY_INTERVAL_MS = 2_000;

/** When to load missing parts of a build again, or false to leave it. */
export function getRetryInterval(
    data: { warnings: string[] } | null | undefined,
    updateCount: number,
) {
    return data?.warnings.length && updateCount < MAX_UPDATES
        ? RETRY_INTERVAL_MS
        : false;
}

type BuildResult = {
    recommendations: { options: { build?: unknown }[] };
    warnings: string[];
};

/**
 * Item and rune changes make older patches misleading, so they are only used
 * when the current patch has no build with enough games, like on patch day.
 */
export async function fetchWithFallback<T extends BuildResult>(
    fetchBuild: (range: "current-patch" | "30-days") => Promise<T>,
) {
    const hasBuild = ({ recommendations }: T) =>
        recommendations.options.some(({ build }) => build);

    const current = await fetchBuild("current-patch");
    if (hasBuild(current)) return current;
    const month = await fetchBuild("30-days").catch(() => undefined);
    if (!month || !hasBuild(month)) return current;
    return {
        ...month,
        warnings: [...new Set([...current.warnings, ...month.warnings])],
    };
}
