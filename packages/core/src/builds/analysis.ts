import {
    FullBuildDataset,
    PartialBuildDataset,
} from "../models/build/BuildDataset";
import { Dataset } from "../models/dataset/Dataset";
import { ItemsAnalysisResult, analyzeItems } from "./item-analysis";
import {
    RunesAnalysisResult as RunesAnalysisResult,
    analyzeRunes,
} from "./rune-analysis";
import { SkillsAnalysisResult, analyzeSkills } from "./skill-analysis";
import {
    SummonerSpellsAnalysisResult,
    analyzeSummonerSpells,
} from "./summoner-spell-analysis";

export type BuildAnalysisResult = {
    runes: RunesAnalysisResult;
    items: ItemsAnalysisResult;
    summonerSpells: SummonerSpellsAnalysisResult;
    skills: SkillsAnalysisResult;
};

export function analyzeBuild(
    dataset: Dataset,
    fullDataset: Dataset,
    partialBuildDataset: PartialBuildDataset,
    fullBuildDatset: FullBuildDataset,
) {
    return {
        runes: analyzeRunes(partialBuildDataset, fullBuildDatset),
        items: analyzeItems(partialBuildDataset, fullBuildDatset),
        summonerSpells: analyzeSummonerSpells(
            partialBuildDataset,
            fullBuildDatset,
        ),
        skills: analyzeSkills(partialBuildDataset, fullBuildDatset),
    };
}
