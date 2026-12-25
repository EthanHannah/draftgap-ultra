import { batch, For, Show } from "solid-js";
import { Team } from "@draftgap/core/src/models/Team";
import { useBuild } from "../../contexts/BuildContext";
import { useDataset } from "../../contexts/DatasetContext";
import { getPickedChampionKey, useDraft } from "../../contexts/DraftContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { useUser } from "../../contexts/UserContext";
import { championTileUrl } from "../../utils/champion-art";
import { championName } from "../../utils/i18n";

type Props = {
    team: Team;
};

/** The team's champions so far. Clicking one shows its build. */
export function ZenTeam(props: Props) {
    const { dataset } = useDataset();
    const { allyTeam, opponentTeam } = useDraft();
    const { buildPick, setBuildPick } = useBuild();
    const { currentDraftView, setCurrentDraftView } = useDraftView();
    const { config } = useUser();

    const team = () => (props.team === "ally" ? allyTeam : opponentTeam);
    const isShown = (index: number) =>
        currentDraftView().type === "builds" &&
        buildPick()?.team === props.team &&
        buildPick()?.index === index;

    const showBuild = (index: number) =>
        batch(() => {
            setBuildPick({ team: props.team, index });
            setCurrentDraftView({ type: "builds" });
        });

    return (
        <div
            class="flex min-h-12 items-center gap-2"
            role="group"
            aria-label={props.team === "ally" ? "Your team" : "Enemy team"}
        >
            <For each={[0, 1, 2, 3, 4]}>
                {(index) => {
                    const champion = () => {
                        const key = team()[index].championKey;
                        return key ? dataset()?.championData[key] : undefined;
                    };
                    // Hovered champions are not picked yet, so have no build.
                    const isHover = () =>
                        getPickedChampionKey(team()[index]) === undefined;

                    return (
                        <Show when={champion()}>
                            {(champion) => (
                                <button
                                    type="button"
                                    class="rounded-full p-0.5 ring-2 transition hover:not-disabled:ring-4 focus-visible:outline-none focus-visible:ring-4"
                                    classList={{
                                        "ring-ally": props.team === "ally",
                                        "ring-opponent":
                                            props.team === "opponent",
                                        "opacity-50": isHover(),
                                        "ring-secondary!": isShown(index),
                                    }}
                                    disabled={isHover()}
                                    aria-pressed={isShown(index)}
                                    aria-label={
                                        isHover()
                                            ? `${championName(champion(), config)}, not picked yet`
                                            : `Show build for ${championName(champion(), config)}`
                                    }
                                    title={championName(champion(), config)}
                                    onClick={() => showBuild(index)}
                                >
                                    <img
                                        src={championTileUrl(champion().id)}
                                        alt=""
                                        class="h-10 w-10 rounded-full object-cover"
                                    />
                                </button>
                            )}
                        </Show>
                    );
                }}
            </For>
        </div>
    );
}
