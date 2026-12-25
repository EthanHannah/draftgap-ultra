import {
    CellContext,
    ColumnDef,
    createSolidTable,
    getCoreRowModel,
    getSortedRowModel,
    Row,
    SortingState,
} from "@tanstack/solid-table";
import { useDraft } from "../../contexts/DraftContext";
import { Role } from "@draftgap/core/src/models/Role";
import { Suggestion } from "@draftgap/core/src/draft/suggestions";
import { Table } from "../common/Table";
import ChampionCell from "../common/ChampionCell";
import { RoleCell } from "../common/RoleCell";
import { createSignal, Show, untrack } from "solid-js";
import { Icon } from "solid-heroicons";
import { star } from "solid-heroicons/solid";
import { star as starOutline } from "solid-heroicons/outline";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import type { DraftResult } from "@draftgap/core/src/draft/analysis";
import { useMedia } from "../../hooks/useMedia";
import { createMustSelectToast } from "../../utils/toast";
import { useUser } from "../../contexts/UserContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { informationCircle } from "solid-heroicons/solid-mini";
import { Dialog } from "../common/Dialog";
import { ChampionDraftAnalysisDialog } from "../dialogs/ChampionDraftAnalysisDialog";
import { Team } from "@draftgap/core/src/models/Team";
import { championMatchesSearch } from "../../utils/search";
import { focusSearch } from "./Search";
import { createTableKeyboardNavigation } from "../../hooks/createTableKeyboardNavigation";
import { ChampionContextMenuContent } from "./ChampionContextMenu";
import {
    PreviewDraftAnalysisProvider,
    PreviewPick,
    useDraftAnalysis,
} from "../../contexts/DraftAnalysisContext";

function getRoundedWinrateDelta(delta: number) {
    return Number((delta * 100).toFixed(2));
}

function WinrateDeltaCell(props: { delta: number }) {
    const roundedDelta = () => getRoundedWinrateDelta(props.delta);

    return (
        <div
            class="flex justify-end"
            classList={{
                "text-winrate-good": roundedDelta() > 0,
                "text-winrate-shiggo": roundedDelta() < 0,
                "text-winrate-okay": roundedDelta() === 0,
            }}
            style={{ "font-variant-numeric": "tabular-nums" }}
        >
            {roundedDelta() > 0 ? "+" : ""}
            {roundedDelta().toFixed(2)}
        </div>
    );
}

function PreviewDialogContent(props: { pick: PreviewPick }) {
    // Champion shown in the dialog; starts at the previewed champion and can
    // change when clicking matchups/duos inside the dialog.
    const [shown, setShown] = createSignal<{
        team: Team;
        championKey: string;
    }>(
        untrack(() => ({
            team: props.pick.team,
            championKey: props.pick.championKey,
        })),
    );

    return (
        <ChampionDraftAnalysisDialog
            team={shown().team}
            championKey={shown().championKey}
            openChampionDraftAnalysisModal={(team, championKey) =>
                setShown({ team, championKey })
            }
        />
    );
}

export default function DraftTable() {
    const { dataset } = useDataset();
    const {
        selection,
        selectedChampionKey,
        pickChampion,
        select,
        allBans,
        ownedChampions,
    } = useDraft();
    const { allyTeamComp, opponentTeamComp, suggestionBaseline } =
        useDraftAnalysis();
    const { isMobileLayout } = useMedia();
    const { search, roleFilter, favouriteFilter, setFavouriteFilter } =
        useDraftFilters();
    const { suggestions, isCalculating, error } = useDraftSuggestions();
    const { isFavourite, setFavourite, config } = useUser();

    // How much one part of the score moves the draft's win rate.
    const componentWinrateDelta = (
        suggestion: Suggestion,
        getComponentRating: (result: DraftResult) => number,
    ) => {
        const baseline = suggestionBaseline();
        if (!baseline) return 0;

        const ratingDelta =
            getComponentRating(suggestion.draftResult) -
            getComponentRating(baseline);

        return (
            ratingToWinrate(baseline.totalRating + ratingDelta) -
            baseline.winrate
        );
    };

    const ownsChampion = (championKey: string) =>
        // If we don't have owned champions, we are not logged in, so we own all champions.
        ownedChampions().size === 0 || ownedChampions().has(championKey);

    const isUnavailable = (championKey: string) =>
        allBans().has(championKey) || !ownsChampion(championKey);

    const filteredSuggestions = () => {
        // Rarely played picks are there for whoever plays them, but should not
        // crowd the list for everyone else.
        let filtered = suggestions().filter(
            (s) =>
                !s.isNiche ||
                search() !== "" ||
                isFavourite(s.championKey, s.role) ||
                isSelectedChampion(s),
        );
        if (!dataset()) {
            return filtered;
        }

        if (search()) {
            filtered = filtered.filter((s) =>
                championMatchesSearch(
                    dataset()!.championData[s.championKey],
                    search(),
                    config,
                ),
            );
        }

        if (roleFilter() !== undefined) {
            filtered = filtered.filter((s) => s.role === roleFilter());
        }

        if (favouriteFilter()) {
            filtered = filtered.filter((s) =>
                isFavourite(s.championKey, s.role),
            );
        }

        // Stable partition: banned and unowned champions go to the bottom.
        return [
            ...filtered.filter((s) => !isUnavailable(s.championKey)),
            ...filtered.filter((s) => isUnavailable(s.championKey)),
        ];
    };

    // Role the champion in the selected slot is currently played in, so only
    // that row is highlighted instead of every role of the champion.
    const selectedChampionRole = () => {
        const key = selectedChampionKey();
        if (!key) return undefined;
        const comp =
            selection.team === "opponent" ? opponentTeamComp() : allyTeamComp();
        return [...comp.entries()].find(([, k]) => k === key)?.[0];
    };

    const isSelectedChampion = (suggestion: Suggestion) => {
        if (suggestion.championKey !== selectedChampionKey()) return false;
        const role = selectedChampionRole();
        return role === undefined || suggestion.role === role;
    };

    const [previewPick, setPreviewPick] = createSignal<PreviewPick>();
    const [showPreview, setShowPreview] = createSignal(false);

    function openPreview(championKey: string, role: Role | undefined) {
        if (!selection.team) return;
        setPreviewPick({
            team: selection.team,
            index: selection.index,
            championKey,
            role,
        });
        setShowPreview(true);
    }

    const columns: () => ColumnDef<Suggestion>[] = () => [
        {
            id: "favourite",
            header: () => (
                <button
                    class="inline-flex group"
                    onClick={() => setFavouriteFilter(!favouriteFilter())}
                >
                    <Icon
                        path={star}
                        class="w-6 inline group-hover:opacity-80 transition duration-200 ease-out"
                        classList={{
                            "opacity-50": !favouriteFilter(),
                            "opacity-100!": favouriteFilter(),
                        }}
                    />
                </button>
            ),
            accessorFn: (suggestion) => suggestion,
            cell: (info) => (
                <div class="flex items-center justify-center">
                    <Show
                        when={isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        )}
                        fallback={
                            <Icon
                                path={starOutline}
                                class="w-6 opacity-0 group-hover/row:opacity-50 transition duration-200 ease-out group-hover/cell:opacity-80!"
                            />
                        }
                    >
                        <Icon
                            path={star}
                            class="w-6 opacity-50 group-hover/cell:opacity-80 transition duration-200 ease-out"
                        />
                    </Show>
                </div>
            ),

            meta: {
                headerClass: "w-1",
                onClickCell: (
                    e: MouseEvent,
                    info: CellContext<Suggestion, unknown>,
                ) => {
                    e.stopPropagation();
                    setFavourite(
                        info.row.original.championKey,
                        info.row.original.role,
                        !isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        ),
                    );
                },
            },
            enableSorting: false,
        },
        {
            header: "Role",
            accessorFn: (suggestion) => suggestion.role,
            cell: (info) => <RoleCell role={info.getValue<Role>()} />,
            meta: {
                headerClass: "w-1",
            },
            sortDescFirst: false,
        },
        {
            header: "Champion",
            accessorFn: (suggestion) => suggestion.championKey,
            cell: (info) => (
                <ChampionCell championKey={info.getValue<string>()} />
            ),
            sortingFn: (a, b, id) =>
                dataset()!.championData[
                    a.getValue<string>(id)
                ].name.localeCompare(
                    dataset()!.championData[b.getValue<string>(id)].name,
                ),
        },
        ...(isMobileLayout()
            ? []
            : (
                  [
                      [
                          "Base",
                          "Strength of the champion itself",
                          (r) => r.allyChampionRating.totalRating,
                      ],
                      [
                          "Matchup",
                          "Matchups against the known enemies",
                          (r) => r.matchupRating.totalRating,
                      ],
                      [
                          "Duo",
                          "Synergy with the known teammates",
                          (r) => r.allyDuoRating.totalRating,
                      ],
                  ] satisfies [
                      string,
                      string,
                      (result: DraftResult) => number,
                  ][]
              ).map(
                  ([header, title, getRating]): ColumnDef<Suggestion> => ({
                      id: header.toLowerCase(),
                      header: () => <span title={title}>{header}</span>,
                      accessorFn: (suggestion) =>
                          componentWinrateDelta(suggestion, getRating),
                      cell: (info) => (
                          <WinrateDeltaCell delta={info.getValue<number>()} />
                      ),
                  }),
              )),
        {
            id: "winrate",
            header: () => (
                <span title="Change in your team's estimated win rate when this champion is picked">
                    Winrate
                </span>
            ),
            accessorFn: (suggestion) =>
                suggestion.draftResult.winrate -
                (suggestionBaseline()?.winrate ?? 0.5),
            cell: (info) => (
                <WinrateDeltaCell delta={info.getValue<number>()} />
            ),
        },
        {
            id: "actions",
            cell: (info) => (
                <button
                    tabIndex={-1}
                    onClick={(e) => {
                        e.stopPropagation();
                        openPreview(
                            info.row.original.championKey,
                            info.row.original.role,
                        );
                    }}
                    class="py-2"
                >
                    <Icon
                        path={informationCircle}
                        class="w-5 h-5 opacity-40 hover:opacity-80 transition duration-150 ease-in-out"
                    />
                </button>
            ),
        },
    ];

    const [sorting, setSorting] = createSignal<SortingState>([]);
    const table = createSolidTable({
        get data() {
            return filteredSuggestions();
        },
        get columns() {
            return columns();
        },
        state: {
            get sorting() {
                return sorting();
            },
        },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    function pick(row: Row<Suggestion>, e: MouseEvent | KeyboardEvent) {
        if (!selection.team) {
            createMustSelectToast();
            return;
        }

        pickChampion(
            selection.team,
            selection.index,
            row.original.championKey,
            row.original.role,
        );

        if (e instanceof KeyboardEvent) {
            focusSearch();
        }
    }

    createTableKeyboardNavigation("draft-table", (team) => select(team));

    return (
        <>
            <Show when={isCalculating()}>
                <p role="status" class="px-3 py-2 text-sm text-neutral-400">
                    Updating recommendations…
                </p>
            </Show>
            <Show when={error()}>
                <p role="alert" class="px-3 py-2 text-sm text-red-400">
                    {error()}
                </p>
            </Show>
            <Table
                table={table}
                onClickRow={pick}
                rowClassName={(r) =>
                    isSelectedChampion(r.original)
                        ? "bg-neutral-800! shadow-[inset_3px_0_0_var(--color-neutral-300)]"
                        : isUnavailable(r.original.championKey)
                          ? "opacity-30"
                          : ""
                }
                rowContextMenu={(row) => (
                    <ChampionContextMenuContent
                        championKey={row.original.championKey}
                        role={row.original.role}
                        onAnalysis={
                            selection.team
                                ? () =>
                                      openPreview(
                                          row.original.championKey,
                                          row.original.role,
                                      )
                                : undefined
                        }
                    />
                )}
                id="draft-table"
            />
            <Dialog open={showPreview()} onOpenChange={setShowPreview}>
                <Show when={previewPick()} keyed>
                    {(pick) => (
                        <PreviewDraftAnalysisProvider pick={pick}>
                            <PreviewDialogContent pick={pick} />
                        </PreviewDraftAnalysisProvider>
                    )}
                </Show>
            </Dialog>
        </>
    );
}
