import { getSuggestionsWithRoleUncertainty } from "@draftgap/core/src/draft/suggestions";
import type {
    SuggestionRequest,
    SuggestionResponse,
} from "./suggestions.types";

let datasets: SuggestionRequest["datasets"];

self.onmessage = ({ data }: MessageEvent<SuggestionRequest>) => {
    let response: SuggestionResponse;
    try {
        if (data.datasets) datasets = data.datasets;
        if (!datasets) throw new Error("Recommendation data is unavailable.");
        const { dataset, interactions } = datasets;
        const { team, enemy } = data;
        response = {
            id: data.id,
            suggestions: getSuggestionsWithRoleUncertainty(
                dataset,
                interactions,
                team,
                enemy,
            ),
            enemySuggestions: data.needsBothTeams
                ? getSuggestionsWithRoleUncertainty(
                      dataset,
                      interactions,
                      enemy,
                      team,
                  )
                : [],
        };
    } catch (error) {
        response = {
            id: data.id,
            error: error instanceof Error ? error.message : String(error),
        };
    }
    self.postMessage(response);
};
