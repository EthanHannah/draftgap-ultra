import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import type { WeightedTeamComp } from "@draftgap/core/src/draft/analysis";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";

export type SuggestionInput = {
    dataset: Dataset;
    interactions: Dataset;
    team: WeightedTeamComp[];
    enemy: WeightedTeamComp[];
    /** Also suggest picks for the enemy, which is the user while banning. */
    needsBothTeams: boolean;
};

export type SuggestionRequest = Omit<
    SuggestionInput,
    "dataset" | "interactions"
> & {
    id: number;
    datasets?: { dataset: Dataset; interactions: Dataset };
};

export type SuggestionResponse =
    | {
          id: number;
          suggestions: Suggestion[];
          enemySuggestions: Suggestion[];
      }
    | { id: number; error: string };
