import {
    createEffect,
    createMemo,
    createSignal,
    Match,
    on,
    Show,
    Switch,
} from "solid-js";
import { Icon } from "solid-heroicons";
import { cog_6Tooth } from "solid-heroicons/solid";
import { useBuild } from "../../contexts/BuildContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { useLolClient } from "../../contexts/LolClientContext";
import { useUser } from "../../contexts/UserContext";
import { AUTO_COMPLETE_SECONDS } from "../../utils/lock-in";
import { cn } from "../../utils/style";
import { Button, buttonVariants } from "../common/Button";
import { Dialog, DialogTrigger } from "../common/Dialog";
import SettingsDialog from "../dialogs/SettingsDialog";
import { LoadingIcon } from "../icons/LoadingIcon";
import { ZenBuild } from "./ZenBuild";
import { ZenPicks } from "./ZenPicks";
import { useLeaguePushes } from "../../hooks/useLeaguePushes";
import { ZenTeam } from "./ZenTeam";

/** The whole app: the best picks, and after locking one in its build. */
export function ZenMode() {
    const { isLoaded, isError } = useDataset();
    const { selection, select } = useDraft();
    const {
        currentDraftView,
        setCurrentDraftView,
        showAllPicks,
        setShowAllPicks,
    } = useDraftView();
    const {
        isInChampSelect,
        localIndex,
        lockedPick,
        enemyPicksDone,
        isMyTurn,
        turnTimeLeft,
    } = useLolClient();
    const { config } = useUser();
    const { buildPick } = useBuild();
    const { setIsPaused } = useDraftSuggestions();
    const [showSettings, setShowSettings] = createSignal(false);

    // Kept here, so auto push also works while another build is on screen.
    const pushes = useLeaguePushes();

    const showBuild = () =>
        currentDraftView().type === "builds" && buildPick() !== undefined;

    createEffect(() => setIsPaused(!!lockedPick()));

    // A build whose champion left the draft falls back to the picks.
    createEffect(() => {
        if (currentDraftView().type === "builds" && !buildPick()) {
            setCurrentDraftView({ type: "draft" });
        }
    });

    // Looking at someone's build must not hide that it is time to pick.
    createEffect(
        on(isMyTurn, (isMyTurn) => {
            if (isMyTurn) setCurrentDraftView({ type: "draft" });
        }),
    );

    // Nor may it keep the best pick or ban from being known when that is made.
    const isAutoTurnNear = createMemo(
        () =>
            (isMyTurn() ? config.autoLockIn : config.autoBan) &&
            (turnTimeLeft() ?? Infinity) <= (AUTO_COMPLETE_SECONDS + 3) * 1000,
    );
    createEffect(() => {
        if (isAutoTurnNear()) setCurrentDraftView({ type: "draft" });
    });

    // The podium is always about the user's own slot, also while a teammate is
    // picking or when the user already hovers a champion.
    createEffect(() => {
        const index = localIndex();
        if (index === -1 || lockedPick() || selection.type !== "pick") return;
        if (selection.team === "ally" && selection.index === index) return;
        select("ally", index, { resetFilters: false, updateView: false });
    });

    return (
        <div class="flex flex-1 min-h-0 flex-col overflow-y-auto bg-[#101010]">
            <header class="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 xl:px-8">
                <ZenTeam team="ally" />
                <div class="ml-auto flex flex-wrap items-center gap-x-4 gap-y-3">
                    <ZenTeam team="opponent" />
                    <div class="flex items-center gap-1">
                        <Show
                            when={
                                showBuild() &&
                                !(lockedPick() && enemyPicksDone())
                            }
                        >
                            <Button
                                variant="transparent"
                                class="px-3 text-lg text-neutral-300"
                                onClick={() =>
                                    setCurrentDraftView({ type: "draft" })
                                }
                            >
                                {lockedPick() ? "Back" : "Back to picks"}
                            </Button>
                        </Show>
                        <Show
                            when={
                                isInChampSelect() &&
                                !showBuild() &&
                                !lockedPick()
                            }
                        >
                            <Button
                                variant="transparent"
                                class="px-3 text-lg text-neutral-300"
                                onClick={() => setShowAllPicks(!showAllPicks())}
                            >
                                {showAllPicks() ? "Best three" : "Full list"}
                            </Button>
                        </Show>
                        <Dialog
                            open={showSettings()}
                            onOpenChange={setShowSettings}
                        >
                            <DialogTrigger
                                aria-label="Settings"
                                class={cn(
                                    buttonVariants({ variant: "transparent" }),
                                    "px-2 py-2 text-neutral-300",
                                )}
                            >
                                <Icon path={cog_6Tooth} class="w-7" />
                            </DialogTrigger>
                            <SettingsDialog />
                        </Dialog>
                    </div>
                </div>
            </header>
            <Switch>
                <Match when={isError()}>
                    <p
                        class="m-auto px-4 text-center text-2xl text-red-500"
                        role="alert"
                    >
                        An unexpected error occurred. Please try again later.
                    </p>
                </Match>
                <Match when={!isLoaded()}>
                    <LoadingIcon class="m-auto h-10 w-10 animate-spin" />
                </Match>
                <Match when={showBuild()}>
                    <ZenBuild pushes={pushes} />
                </Match>
                <Match when={true}>
                    <ZenPicks />
                </Match>
            </Switch>
        </div>
    );
}
