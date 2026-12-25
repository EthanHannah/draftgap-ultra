import { For, JSX, Match, Show, Switch } from "solid-js";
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
import type { LeaguePushes } from "../../hooks/useLeaguePushes";
import { createSelectedBuild } from "../../hooks/createSelectedBuild";
import { CORE_TITLE, SITUATIONAL_TITLE } from "../../utils/league-push";
import { ZenPush } from "./ZenPush";
import { LoadingIcon } from "../icons/LoadingIcon";

const percent = (value: number) => `${formatPercentage(value, 1)}%`;
const count = (value: number) => Math.round(value).toLocaleString();

function Section(props: {
    title: string;
    action?: JSX.Element;
    children: JSX.Element;
}) {
    return (
        <section class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
                <h2 class="min-w-28 text-2xl font-medium">{props.title}</h2>
                {props.action}
            </div>
            {props.children}
        </section>
    );
}

function Entity(props: {
    src: string;
    name: string;
    note?: string;
    isMain?: boolean;
    class?: string;
}) {
    return (
        <li
            class={`flex w-30 flex-col items-center gap-2 text-center ${props.class ?? ""}`}
        >
            <img
                src={props.src}
                alt=""
                class="rounded-full bg-primary object-cover ring-2"
                classList={{
                    "h-18 w-18 ring-secondary": props.isMain,
                    "my-2 h-14 w-14 ring-neutral-600": !props.isMain,
                }}
            />
            <span class="flex flex-col">
                <span class="text-base leading-snug">{props.name}</span>
                <Show when={props.note}>
                    <span class="text-sm leading-snug text-secondary">
                        {props.note}
                    </span>
                </Show>
            </span>
        </li>
    );
}

export function ZenBuild(props: { pushes: LeaguePushes }) {
    const { dataset } = useDataset();
    const {
        query,
        isRetrying,
        championKey,
        championRole,
        buildPick,
        chooseRune,
    } = useBuild();
    const { lockedPick } = useLolClient();
    const { config, setConfig } = useUser();

    const champion = () => {
        const key = championKey();
        return key ? dataset()?.championData[key] : undefined;
    };
    const isMine = () =>
        buildPick()?.team === "ally" &&
        buildPick()?.index === lockedPick()?.index &&
        championKey() === lockedPick()?.championKey;

    const { options, option, runePage, itemSet, spells } = createSelectedBuild(
        query,
        championKey,
    );

    const range = (value?: string) =>
        value === "30-days"
            ? "Last 30 days"
            : `Patch ${formatPatch(dataset()?.version)}`;
    const itemUrl = (id: number) =>
        `https://ddragon.leagueoflegends.com/cdn/${dataset()!.version}/img/item/${id}.png`;
    const runeUrl = (id: number) =>
        `https://ddragon.leagueoflegends.com/cdn/img/${dataset()!.runeData[id].icon}`;

    const spellUrl = (id: number) =>
        `https://ddragon.leagueoflegends.com/cdn/${dataset()!.version}/img/spell/${dataset()!.summonerSpellData[id].id}.png`;

    const itemName = (id: number) => dataset()!.itemData[id].name;
    const runeName = (id: number) => dataset()!.runeData[id].name;
    const itemNote = (answers: string[]) =>
        answers.length
            ? `Into ${answers
                  .map((key) =>
                      championName(dataset()!.championData[key], config),
                  )
                  .join(" and ")}`
            : undefined;

    const Items = (props: {
        items: { id: number; answers: string[] }[];
        isMain?: boolean;
    }) => (
        <ol class="flex flex-wrap gap-x-2 gap-y-4">
            <For each={props.items}>
                {(item) => (
                    <Entity
                        src={itemUrl(item.id)}
                        name={itemName(item.id)}
                        note={itemNote(item.answers)}
                        isMain={props.isMain}
                    />
                )}
            </For>
        </ol>
    );

    return (
        <main class="mx-auto flex w-full max-w-7xl flex-1 flex-wrap items-center justify-center gap-x-16 gap-y-10 px-4 pb-6 xl:px-8">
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
                <Show when={spells()}>
                    {(pair) => (
                        <div class="mt-5 flex flex-col items-center gap-3 [&>div]:justify-center">
                            <ul class="flex gap-3" aria-label="Summoner spells">
                                <For each={pair()}>
                                    {(id) => (
                                        <li>
                                            <img
                                                src={spellUrl(id)}
                                                alt={
                                                    dataset()!
                                                        .summonerSpellData[id]
                                                        .name
                                                }
                                                title={
                                                    dataset()!
                                                        .summonerSpellData[id]
                                                        .name
                                                }
                                                class="h-12 w-12 rounded-full ring-2 ring-neutral-600"
                                            />
                                        </li>
                                    )}
                                </For>
                            </ul>
                            <Show when={isMine()}>
                                <ZenPush
                                    label="Push spells"
                                    push={props.pushes.spells}
                                    value={pair()}
                                    isAuto={config.autoPushSpells}
                                    onAutoChange={(isAuto) =>
                                        setConfig("autoPushSpells", isAuto)
                                    }
                                />
                            </Show>
                        </div>
                    )}
                </Show>
                <Show when={query.data}>
                    <p class="mt-5 text-base text-neutral-400">
                        {range(query.data?.recommendations.dataRange)}
                        <br />
                        Emerald+, worldwide
                    </p>
                </Show>
            </div>
            <div class="flex min-w-0 flex-[999_1_35rem] flex-col gap-7">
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
                        <Show
                            when={query.data?.warnings.length && !isRetrying()}
                        >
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
                        <Show
                            when={option()}
                            fallback={
                                <p class="text-neutral-400" role="status">
                                    Not enough games for a well-supported build.
                                </p>
                            }
                        >
                            {(option) => (
                                <>
                                    <Show when={options().length > 1}>
                                        <div
                                            class="flex flex-wrap gap-2"
                                            role="group"
                                            aria-label="Builds"
                                        >
                                            <For each={options()}>
                                                {(choice) => (
                                                    <button
                                                        type="button"
                                                        class="min-h-11 rounded-full px-4 text-base transition-colors"
                                                        classList={{
                                                            "bg-secondary text-primary":
                                                                choice ===
                                                                option(),
                                                            "bg-neutral-800 text-neutral-300 hover:text-white":
                                                                choice !==
                                                                option(),
                                                        }}
                                                        aria-pressed={
                                                            choice === option()
                                                        }
                                                        onClick={() =>
                                                            chooseRune(
                                                                championKey()!,
                                                                choice.id,
                                                            )
                                                        }
                                                    >
                                                        {runeName(choice.id)}{" "}
                                                        build
                                                    </button>
                                                )}
                                            </For>
                                        </div>
                                    </Show>
                                    <Section
                                        title="Runes"
                                        action={
                                            <Show when={isMine() && runePage()}>
                                                {(page) => (
                                                    <ZenPush
                                                        label="Push runes"
                                                        push={
                                                            props.pushes.runes
                                                        }
                                                        value={page()}
                                                        isAuto={
                                                            config.autoPushRunes
                                                        }
                                                        onAutoChange={(
                                                            isAuto,
                                                        ) =>
                                                            setConfig(
                                                                "autoPushRunes",
                                                                isAuto,
                                                            )
                                                        }
                                                    />
                                                )}
                                            </Show>
                                        }
                                    >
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
                                                    <ul class="flex flex-wrap gap-x-2 gap-y-4">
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
                                                                    name={runeName(
                                                                        id,
                                                                    )}
                                                                    isMain={
                                                                        id ===
                                                                        option()
                                                                            .id
                                                                    }
                                                                    class={
                                                                        id ===
                                                                        page()
                                                                            .secondary[0]
                                                                            ? "ml-6"
                                                                            : ""
                                                                    }
                                                                />
                                                            )}
                                                        </For>
                                                    </ul>
                                                    <p class="text-base text-neutral-400">
                                                        {page()
                                                            .shards.map(
                                                                (id) =>
                                                                    dataset()!
                                                                        .statShardData[
                                                                        id
                                                                    ].name,
                                                            )
                                                            .join(" / ")}
                                                        <span
                                                            class="mx-3"
                                                            aria-hidden="true"
                                                        >
                                                            ·
                                                        </span>
                                                        {percent(
                                                            option().winrate,
                                                        )}{" "}
                                                        win rate in{" "}
                                                        {count(option().games)}{" "}
                                                        games
                                                    </p>
                                                </>
                                            )}
                                        </Show>
                                    </Section>
                                    <Show
                                        when={option().build}
                                        fallback={
                                            <p
                                                class="text-neutral-400"
                                                role="status"
                                            >
                                                Not enough games for
                                                well-supported items.
                                            </p>
                                        }
                                    >
                                        {(build) => (
                                            <>
                                                <Section
                                                    title={CORE_TITLE}
                                                    action={
                                                        <Show
                                                            when={
                                                                isMine() &&
                                                                itemSet()
                                                            }
                                                        >
                                                            {(set) => (
                                                                <ZenPush
                                                                    label="Push build"
                                                                    push={
                                                                        props
                                                                            .pushes
                                                                            .build
                                                                    }
                                                                    value={set()}
                                                                    isAuto={
                                                                        config.autoPushBuild
                                                                    }
                                                                    onAutoChange={(
                                                                        isAuto,
                                                                    ) =>
                                                                        setConfig(
                                                                            "autoPushBuild",
                                                                            isAuto,
                                                                        )
                                                                    }
                                                                />
                                                            )}
                                                        </Show>
                                                    }
                                                >
                                                    <Items
                                                        items={build().items}
                                                        isMain
                                                    />
                                                </Section>
                                                <Show
                                                    when={
                                                        build().laterItems
                                                            .length
                                                    }
                                                >
                                                    <Section
                                                        title={
                                                            SITUATIONAL_TITLE
                                                        }
                                                    >
                                                        <Items
                                                            items={
                                                                build()
                                                                    .laterItems
                                                            }
                                                        />
                                                    </Section>
                                                </Show>
                                            </>
                                        )}
                                    </Show>
                                </>
                            )}
                        </Show>
                    </Match>
                </Switch>
            </div>
        </main>
    );
}
