import { createMemo } from "solid-js";
import { createBuildQuery, useBuild } from "../contexts/BuildContext";
import { useDataset } from "../contexts/DatasetContext";
import { useUser } from "../contexts/UserContext";
import { placeFlash } from "../utils/summoner-spells";
import {
    CORE_TITLE,
    createRunePageData,
    SITUATIONAL_TITLE,
} from "../utils/league-push";

/** The rune the user chose for a champion, or the best one, with its build. */
export function createSelectedBuild(
    query: ReturnType<typeof createBuildQuery>["query"],
    championKey: () => string | undefined,
) {
    const { dataset } = useDataset();
    const { runeChoices } = useBuild();
    const { config } = useUser();

    const options = () => query.data?.recommendations.options ?? [];
    // The order changes as enemies pick, but the chosen rune must not.
    const option = createMemo(() => {
        const choice = runeChoices()[championKey() ?? ""];
        return options().find(({ id }) => id === choice) ?? options()[0];
    });

    const runePage = createMemo(() => {
        const page = option()?.page;
        return page && createRunePageData(page, dataset()!.runeData);
    });
    const itemSet = createMemo(() => {
        const build = option()?.build;
        const key = championKey();
        if (!build || !key) return undefined;
        const toIds = (items: { id: number }[]) => items.map(({ id }) => id);
        return {
            championKey: key,
            blocks: [
                { title: CORE_TITLE, itemIds: toIds(build.items) },
                { title: SITUATIONAL_TITLE, itemIds: toIds(build.laterItems) },
            ],
        };
    });

    const spells = createMemo(() => {
        const pair = option()?.spells;
        return pair && placeFlash(pair, config.flashKey);
    });

    return { options, option, runePage, itemSet, spells };
}
