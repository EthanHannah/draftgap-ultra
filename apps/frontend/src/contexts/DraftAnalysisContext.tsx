import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    useContext,
} from "solid-js";
import { useDraft } from "./DraftContext";
import { Team } from "@draftgap/core/src/models/Team";
import { getTeamComps } from "@draftgap/core/src/role/role-predictor";
import { useDataset } from "./DatasetContext";
import { useDraftFilters } from "./DraftFiltersContext";

export function createDraftAnalysisContext() {
    const { selection, allyTeam, opponentTeam } = useDraft();
    const { roleFilter, setRoleFilter } = useDraftFilters();
    const { isLoaded, dataset } = useDataset();

    function getTeamCompsForTeam(team: Team, excludeIndex?: number) {
        if (!isLoaded()) return [];

        const picks = team === "ally" ? allyTeam : opponentTeam;

        const championData = picks
            .filter((_, i) => i !== excludeIndex)
            .filter((pick) => pick.championKey !== undefined)
            .map((pick) => ({
                ...dataset()!.championData[pick.championKey!],
                role: pick.role,
            }));
        return getTeamComps(championData);
    }

    const allyTeamComps = createMemo(() => getTeamCompsForTeam("ally"));
    const opponentTeamComps = createMemo(() => getTeamCompsForTeam("opponent"));
    const allyTeamComp = createMemo(
        () =>
            allyTeamComps().at(0)?.[0] ??
            (new Map() as ReturnType<typeof allyTeamComps>[number][0]),
    );
    const opponentTeamComp = createMemo(
        () =>
            opponentTeamComps().at(0)?.[0] ??
            (new Map() as ReturnType<typeof opponentTeamComps>[number][0]),
    );

    /**
     * Index of the selected pick slot of `team` when it already holds a
     * champion, meaning that champion is being replaced.
     */
    const replacedIndex = (team: Team) => {
        if (selection.type !== "pick" || selection.team !== team) {
            return undefined;
        }
        const picks = team === "ally" ? allyTeam : opponentTeam;
        return picks[selection.index]?.championKey !== undefined
            ? selection.index
            : undefined;
    };

    /** Team comps without the champion that is currently being replaced. */
    function getSuggestionTeamComps(team: Team) {
        const excludeIndex = replacedIndex(team);
        if (excludeIndex !== undefined) {
            return getTeamCompsForTeam(team, excludeIndex);
        }
        return team === "ally" ? allyTeamComps() : opponentTeamComps();
    }

    const allySuggestionTeamComps = createMemo(() =>
        getSuggestionTeamComps("ally"),
    );
    const opponentSuggestionTeamComps = createMemo(() =>
        getSuggestionTeamComps("opponent"),
    );

    const getFilledRoles = (team: Team) => {
        if (!selection.team) return new Set();

        const teamComp =
            team === "ally"
                ? allySuggestionTeamComps()
                : opponentSuggestionTeamComps();

        return new Set(teamComp.at(0)?.[0].keys());
    };

    const roleFilterTeam = (): Team | undefined => {
        if (!selection.team) return undefined;
        if (selection.type === "ban") {
            return selection.team === "ally" ? "opponent" : "ally";
        }
        return selection.team;
    };

    createEffect(() => {
        const team = roleFilterTeam();
        if (!team) return;

        const filledRoles = getFilledRoles(team);
        if (roleFilter() !== undefined && filledRoles.has(roleFilter())) {
            setRoleFilter(undefined);
        }
    });

    return {
        allyTeamComp,
        opponentTeamComp,
        allySuggestionTeamComps,
        opponentSuggestionTeamComps,
    };
}

export const DraftAnalysisContext =
    createContext<ReturnType<typeof createDraftAnalysisContext>>();

export function DraftAnalysisProvider(props: { children: JSXElement }) {
    return (
        <DraftAnalysisContext.Provider value={createDraftAnalysisContext()}>
            {props.children}
        </DraftAnalysisContext.Provider>
    );
}

export function useDraftAnalysis() {
    const useCtx = useContext(DraftAnalysisContext);
    if (!useCtx) throw new Error("No DraftAnalysisContext found");

    return useCtx;
}
