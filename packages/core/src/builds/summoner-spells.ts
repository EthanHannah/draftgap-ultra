import { Dataset } from "../models/dataset/Dataset";
import { LolalyticsBuildData } from "./lolalytics";

/** The pair of summoner spells that is taken the most. */
export function getSummonerSpells(
    { spells }: Pick<LolalyticsBuildData, "spells">,
    { summonerSpellData }: Pick<Dataset, "summonerSpellData">,
) {
    const [best] = spells
        .map(([ids, , , games]) => ({
            ids: String(ids).split("_").map(Number),
            games,
        }))
        .filter(
            ({ ids }) =>
                ids.length === 2 && ids.every((id) => summonerSpellData[id]),
        )
        .sort((a, b) => b.games - a.games);
    return best?.ids as [number, number] | undefined;
}
