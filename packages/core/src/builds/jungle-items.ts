import { Dataset } from "../models/dataset/Dataset";
import { LolalyticsBuildData } from "./lolalytics";

/** Scorchclaw Pup, Gustwalker Hatchling and Mosstomper Seedling. */
const JUNGLE_ITEMS = [1101, 1102, 1103];

/** The most bought jungle item, or all of them when that is not known. */
export function getJungleItems(
    { startSet }: Pick<LolalyticsBuildData, "startSet">,
    { itemData }: Pick<Dataset, "itemData">,
) {
    const items = JUNGLE_ITEMS.filter((id) => itemData[id]).map((id) => ({
        id,
        // The same item is listed once for every potion bought along with it.
        games: startSet
            .filter(([ids]) => String(ids).split("_").map(Number).includes(id))
            .reduce((sum, [, , , games]) => sum + games, 0),
    }));
    const [best] = [...items].sort((a, b) => b.games - a.games);
    return (best?.games ? [best] : items).map(({ id }) => ({
        id,
        answers: [] as string[],
    }));
}
