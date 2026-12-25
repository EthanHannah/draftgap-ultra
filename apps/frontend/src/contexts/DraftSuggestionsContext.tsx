import {
    JSXElement,
    batch,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    onCleanup,
    useContext,
} from "solid-js";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import {
    getBanSuggestions,
    BanOptions,
    ProtectedPicks,
} from "@draftgap/core/src/draft/bans";
import { applyPersonalResults } from "@draftgap/core/src/personal/results";
import { createSuggestionWorker } from "../utils/suggestion-worker";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useDataset } from "./DatasetContext";
import { useDraft } from "./DraftContext";
import { useDraftFilters } from "./DraftFiltersContext";
import { useDraftView } from "./DraftViewContext";
import { usePersonalResults } from "./PersonalResultsContext";

export function createDraftSuggestionsContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { allySuggestionTeamComps, opponentSuggestionTeamComps } =
        useDraftAnalysis();
    const { selection, allyTeam, opponentTeam, allBans } = useDraft();
    const { roleFilter } = useDraftFilters();
    const { currentDraftView } = useDraftView();
    // Best picks for the selected team, or for the enemy of the banning team.
    const [suggestions, setSuggestions] = createSignal<Suggestion[]>([]);
    // While banning: the best picks for the user themselves.
    const [ownSuggestions, setOwnSuggestions] = createSignal<Suggestion[]>([]);
    const [isCalculating, setIsCalculating] = createSignal(false);
    const [error, setError] = createSignal<string>();
    // Nothing is left to suggest once the user has a champion.
    const [isPaused, setIsPaused] = createSignal(false);
    let client: ReturnType<typeof createSuggestionWorker> | undefined;
    onCleanup(() => client?.dispose());

    const isOpponentPicking = createMemo(() =>
        selection.type === "ban"
            ? selection.team === "ally"
            : selection.team === "opponent",
    );

    createEffect(() => {
        if (!isLoaded() || isPaused() || currentDraftView().type !== "draft") {
            client?.clear();
            batch(() => {
                setSuggestions([]);
                setOwnSuggestions([]);
                setIsCalculating(false);
                setError(undefined);
            });
            return;
        }
        const ally = allySuggestionTeamComps();
        const opponent = opponentSuggestionTeamComps();
        // Snapshot reactive values before posting; Solid store proxies cannot
        // be structured-cloned. Datasets are immutable values.
        const input = {
            dataset: dataset()!,
            interactions: dataset30Days()!,
            team: isOpponentPicking() ? opponent : ally,
            enemy: isOpponentPicking() ? ally : opponent,
            needsBothTeams: selection.type === "ban",
        };
        batch(() => {
            setSuggestions([]);
            setOwnSuggestions([]);
            setError(undefined);
            setIsCalculating(true);
        });
        try {
            client ??= createSuggestionWorker(
                new Worker(
                    new URL(
                        "../workers/suggestions.worker.ts",
                        import.meta.url,
                    ),
                    { type: "module" },
                ),
                (response) =>
                    batch(() => {
                        setSuggestions(
                            "suggestions" in response
                                ? response.suggestions
                                : [],
                        );
                        setOwnSuggestions(
                            "enemySuggestions" in response
                                ? response.enemySuggestions
                                : [],
                        );
                        setError(
                            "error" in response ? response.error : undefined,
                        );
                        setIsCalculating(false);
                    }),
            );
            client.request(input);
        } catch (error) {
            setError(error instanceof Error ? error.message : String(error));
            setIsCalculating(false);
        }
    });

    const { results: allPersonalResults } = usePersonalResults();
    // Ally picks are assumed to be the user's own: in solo queue there is nobody
    // else to choose for.
    const personalResults = () =>
        selection.team === "ally" ? allPersonalResults() : undefined;
    const rankedSuggestions = createMemo(() => {
        const results = personalResults();
        return results
            ? applyPersonalResults(suggestions(), results)
            : suggestions();
    });

    /** The user's best picks during the bans. */
    const rankedOwnSuggestions = createMemo(() => {
        const results = personalResults();
        return results
            ? applyPersonalResults(ownSuggestions(), results)
            : ownSuggestions();
    });

    /** The best bans, for a user who is likely to play one of these picks. */
    const getBans = (
        picks: ProtectedPicks["picks"],
        contestedRoles: BanOptions["contestedRoles"],
    ) => {
        if (!isLoaded() || selection.type !== "ban" || !selection.team) {
            return [];
        }

        const unavailable = new Set(allBans());
        // Includes hovers, so a teammate's intended pick is never suggested.
        for (const { championKey } of [...allyTeam, ...opponentTeam]) {
            if (championKey) unavailable.add(championKey);
        }

        return getBanSuggestions(dataset()!, suggestions(), unavailable, {
            role: roleFilter(),
            protect: { interactions: dataset30Days()!, picks },
            contestedRoles,
        });
    };

    return {
        rankedSuggestions,
        rankedOwnSuggestions,
        getBans,
        isCalculating,
        error,
        setIsPaused,
    };
}

export const DraftSuggestionsContext =
    createContext<ReturnType<typeof createDraftSuggestionsContext>>();

export function DraftSuggestionsProvider(props: { children: JSXElement }) {
    return (
        <DraftSuggestionsContext.Provider
            value={createDraftSuggestionsContext()}
        >
            {props.children}
        </DraftSuggestionsContext.Provider>
    );
}

export function useDraftSuggestions() {
    const useCtx = useContext(DraftSuggestionsContext);
    if (!useCtx) throw new Error("No DraftSuggestionsContext found");

    return useCtx;
}
