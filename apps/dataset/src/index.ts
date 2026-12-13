import "dotenv/config";
import { generateDatasets } from "@draftgap/core/src/dataset-generation/generate";
import type { DatasetFetch } from "@draftgap/core/src/dataset-generation/http";
import { DEFAULT_LOLALYTICS_TIER } from "@draftgap/core/src/dataset-generation/lolalytics-tiers";
import { storeDataset } from "./storage/storage";

const bunFetch: DatasetFetch = async (url) => {
    const res = await fetch(url);
    return { status: res.status, body: await res.text() };
};

async function main() {
    let lastLoggedBatch = "";
    const { currentPatch, thirtyDays } = await generateDatasets({
        fetch: bunFetch,
        tier: DEFAULT_LOLALYTICS_TIER,
        onProgress: ({ stage, completedChampions, totalChampions }) => {
            const batch = `${stage} ${Math.floor(completedChampions / 10)}`;
            if (batch === lastLoggedBatch) return;
            lastLoggedBatch = batch;
            console.log(
                `${stage}: ${completedChampions}/${totalChampions} champions`,
            );
        },
    });

    await storeDataset(currentPatch, { name: "current-patch" });
    await storeDataset(thirtyDays, { name: "30-days" });
}

main();
