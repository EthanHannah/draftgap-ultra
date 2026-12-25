import {
    createEffect,
    createMemo,
    createSignal,
    For,
    JSX,
    Match,
    on,
    Show,
    Switch,
} from "solid-js";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import { useBuild } from "../../contexts/BuildContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useLolClient } from "../../contexts/LolClientContext";
import { useUser } from "../../contexts/UserContext";
import { championTileUrl } from "../../utils/champion-art";
import { championName } from "../../utils/i18n";
import { formatPercentage } from "../../utils/rating";
import { formatPatch } from "../../utils/strings";
import { Button } from "../common/Button";
import { LoadingIcon } from "../icons/LoadingIcon";

const percent = (value: number) => `${formatPercentage(value, 1)}%`;
const count = (value: number) => Math.round(value).toLocaleString();

function OptionSection(props: {
    title: string;
    options: string[];
    selected: number;
    onSelect: (index: number) => void;
    emptyText: string;
    children: JSX.Element;
}) {
    return (
        <section class="flex flex-col gap-5">
            <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <h2 class="text-2xl font-medium">{props.title}</h2>
                <div
                    class="flex flex-wrap gap-2"
                    role="group"
                    aria-label={props.title}
                >
                    <For each={props.options}>
                        {(option, index) => (
                            <button
                                type="button"
                                class="min-h-11 rounded-full px-4 text-base transition-colors"
                                classList={{
                                    "bg-secondary text-primary":
                                        index() === props.selected,
                                    "bg-neutral-800 text-neutral-300 hover:text-white":
                                        index() !== props.selected,
                                }}
                                aria-pressed={index() === props.selected}
                                onClick={() => props.onSelect(index())}
                            >
                                {option}
                            </button>
                        )}
                    </For>
                </div>
            </div>
            <Show
                when={props.options.length}
                fallback={
                    <p class="text-neutral-400" role="status">
                        {props.emptyText}
                    </p>
                }
            >
                {props.children}
            </Show>
        </section>
    );
}

function Entity(props: { src: string; name: string; isMain?: boolean }) {
    return (
        <li class="flex w-28 flex-col items-center gap-2 text-center">
            <span class="grid h-21 place-items-center">
                <img
                    src={props.src}
                    alt=""
                    class="rounded-full bg-primary object-cover ring-2"
                    classList={{
                        "h-20 w-20 ring-secondary": props.isMain,
                        "h-14 w-14 ring-neutral-600": !props.isMain,
                    }}
                />
            </span>
            <span class="text-base leading-snug">{props.name}</span>
        </li>
    );
}

export function ZenBuild() {
    const { dataset } = useDataset();
    const { query, championKey, championRole, buildPick } = useBuild();
    const { lockedPick } = useLolClient();
    const { config } = useUser();

    const [coreIndex, setCoreIndex] = createSignal(0);
    const [runeIndex, setRuneIndex] = createSignal(0);
    createEffect(
        on(championKey, () => {
            setCoreIndex(0);
            setRuneIndex(0);
        }),
    );

    const champion = () => {
        const key = championKey();
        return key ? dataset()?.championData[key] : undefined;
    };
    const isMine = () =>
        buildPick()?.team === "ally" &&
        buildPick()?.index === lockedPick()?.index;

    const cores = () => query.data?.coreRecommendations.options ?? [];
    const runeOptions = () => query.data?.runeRecommendations.options ?? [];
    // Refreshed data can hold fewer options than the one that was selected.
    const core = createMemo(() => cores()[coreIndex()] ?? cores()[0]);
    const runeOption = createMemo(
        () => runeOptions()[runeIndex()] ?? runeOptions()[0],
    );

    const range = (value?: string) =>
        value === "30-days"
            ? "Last 30 days"
            : `Patch ${formatPatch(dataset()?.version)}`;
    const itemUrl = (id: number) =>
        `https://ddragon.leagueoflegends.com/cdn/${dataset()!.version}/img/item/${id}.png`;
    const runeUrl = (id: number) =>
        `https://ddragon.leagueoflegends.com/cdn/img/${dataset()!.runeData[id].icon}`;

    return (
        <main class="mx-auto flex w-full max-w-7xl flex-1 flex-wrap items-center justify-center gap-x-16 gap-y-10 px-4 pb-10 xl:px-8">
            <div class="flex w-60 flex-col items-center text-center">
                <Show when={champion()}>
                    {(champion) => (
                        <>
                            <img
                                src={championTileUrl(champion().id)}
                                alt=""
                                class="h-54 w-54 rounded-full object-cover ring-4 ring-secondary ring-offset-5 ring-offset-[#101010]"
                            />
                            <h1 class="mt-7 text-4xl font-medium">
                                {championName(champion(), config)}
                            </h1>
                        </>
                    )}
                </Show>
                <Show when={championRole() !== undefined}>
                    <p class="mt-1 text-lg text-secondary">
                        {displayNameByRole[championRole()!]}
                        {isMine() ? ", locked in" : ""}
                    </p>
                </Show>
                <Show when={query.data}>
                    <p class="mt-5 text-base text-neutral-400">
                        {range(query.data?.coreRecommendations.dataRange)}
                        <br />
                        Emerald+, worldwide
                    </p>
                </Show>
            </div>
            <div class="flex min-w-0 flex-[999_1_35rem] flex-col gap-10">
                <Switch>
                    <Match when={championRole() === undefined}>
                        <p class="text-center text-xl text-neutral-400">
                            This champion's role is not known yet.
                        </p>
                    </Match>
                    <Match when={query.isLoading}>
                        <LoadingIcon class="mx-auto h-10 w-10 animate-spin" />
                    </Match>
                    <Match when={query.isError}>
                        <div class="flex flex-col items-center gap-4 text-center">
                            <p class="text-red-400" role="alert">
                                {query.error instanceof Error
                                    ? query.error.message
                                    : "Error while fetching build data"}
                            </p>
                            <Button onClick={() => void query.refetch()}>
                                Retry
                            </Button>
                        </div>
                    </Match>
                    <Match when={query.data}>
                        <Show when={query.data?.warnings.length}>
                            <div class="text-amber-200" role="status">
                                <For each={query.data?.warnings}>
                                    {(warning) => <p>{warning}</p>}
                                </For>
                                <button
                                    type="button"
                                    class="mt-1 underline disabled:opacity-50"
                                    disabled={query.isFetching}
                                    onClick={() => void query.refetch()}
                                >
                                    {query.isFetching
                                        ? "Retrying…"
                                        : "Retry missing data"}
                                </button>
                            </div>
                        </Show>
                        <OptionSection
                            title="Items, in buying order"
                            options={cores().map((_, i) => `Core ${i + 1}`)}
                            selected={cores().indexOf(core())}
                            onSelect={setCoreIndex}
                            emptyText="Not enough games for a well-supported core build."
                        >
                            <Show when={core()}>
                                {(core) => (
                                    <>
                                        <ol class="flex flex-wrap gap-4">
                                            <For
                                                each={
                                                    core().opening?.itemIds ??
                                                    core().itemIds
                                                }
                                            >
                                                {(id) => (
                                                    <Entity
                                                        src={itemUrl(id)}
                                                        name={
                                                            dataset()!.itemData[
                                                                id
                                                            ].name
                                                        }
                                                        isMain
                                                    />
                                                )}
                                            </For>
                                        </ol>
                                        <div class="text-base text-neutral-400">
                                            <p>
                                                <span class="text-winrate-good">
                                                    {percent(core().score)}{" "}
                                                    ranking score
                                                </span>
                                                , {count(core().observed)}{" "}
                                                games, {percent(core().share)}{" "}
                                                of cores,{" "}
                                                {percent(core().winrate)}{" "}
                                                adjusted win rate
                                            </p>
                                            <p>
                                                {core().opening
                                                    ? `This order was seen in ${count(core().opening!.games)} games${core().opening!.itemIds.length === 3 ? ", without boots before the third item" : ""}`
                                                    : "Not enough games to say when to buy boots"}
                                            </p>
                                        </div>
                                    </>
                                )}
                            </Show>
                        </OptionSection>
                        <OptionSection
                            title="Runes"
                            options={runeOptions().map(
                                (option) => dataset()!.runeData[option.id].name,
                            )}
                            selected={runeOptions().indexOf(runeOption())}
                            onSelect={setRuneIndex}
                            emptyText="Not enough games for well-supported runes."
                        >
                            <Show when={runeOption()}>
                                {(option) => (
                                    <>
                                        <Show
                                            when={option().page}
                                            fallback={
                                                <p class="text-neutral-400">
                                                    The full rune page is
                                                    unavailable. Retry the
                                                    missing data above.
                                                </p>
                                            }
                                        >
                                            {(page) => (
                                                <>
                                                    <ul class="flex flex-wrap gap-4">
                                                        <For
                                                            each={[
                                                                ...page()
                                                                    .primary,
                                                                ...page()
                                                                    .secondary,
                                                            ]}
                                                        >
                                                            {(id) => (
                                                                <Entity
                                                                    src={runeUrl(
                                                                        id,
                                                                    )}
                                                                    name={
                                                                        dataset()!
                                                                            .runeData[
                                                                            id
                                                                        ].name
                                                                    }
                                                                    isMain={
                                                                        id ===
                                                                        option()
                                                                            .id
                                                                    }
                                                                />
                                                            )}
                                                        </For>
                                                    </ul>
                                                    <p>
                                                        Shards:{" "}
                                                        {page()
                                                            .shards.map(
                                                                (id) =>
                                                                    dataset()!
                                                                        .statShardData[
                                                                        id
                                                                    ].name,
                                                            )
                                                            .join(" / ")}
                                                    </p>
                                                </>
                                            )}
                                        </Show>
                                        <p class="text-base text-neutral-400">
                                            <span class="text-winrate-good">
                                                {percent(option().score)}{" "}
                                                ranking score
                                            </span>
                                            , {count(option().games)} games,{" "}
                                            {percent(option().share)} usage,{" "}
                                            {percent(option().winrate)} win rate
                                        </p>
                                    </>
                                )}
                            </Show>
                        </OptionSection>
                        <details class="text-base text-neutral-400">
                            <summary>How these are chosen</summary>
                            <p class="mt-2 max-w-2xl">
                                Only options with at least 500 games and 1%
                                usage qualify. Item and rune rankings are
                                separate, so Core 1 is not paired with the first
                                rune option. Rune numbers describe the main
                                rune, not the whole page. Nothing here is
                                adjusted for your opponents, so adapt later
                                items to the game.
                            </p>
                        </details>
                    </Match>
                </Switch>
            </div>
        </main>
    );
}
