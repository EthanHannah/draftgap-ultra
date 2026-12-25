import { For, Show } from "solid-js";
import type { ZenPicksProps } from "./ZenPicks";

const PLACES = [
    {
        order: "order-2",
        face: "w-full max-w-[min(17rem,30vh)]",
        step: "h-[max(9.5rem,26vh)]",
    },
    {
        order: "order-1",
        face: "w-4/5 max-w-[min(12.5rem,22vh)]",
        step: "h-[max(9rem,20vh)]",
    },
    { order: "order-3", face: "w-4/5 max-w-[min(12.5rem,22vh)]", step: "h-34" },
];

/** The best three picks, the best one highest and in the middle. */
export function ZenPodium(props: ZenPicksProps) {
    return (
        <div class="mt-auto flex items-end justify-center gap-2 px-3 pt-8 xl:gap-3">
            <For each={PLACES}>
                {(place, index) => (
                    <Show when={props.slots[index()]}>
                        {(slot) => {
                            const isChosen = () =>
                                props.chosenKey === slot().championKey;

                            return (
                                <button
                                    type="button"
                                    class={`group flex min-w-0 max-w-75 flex-1 flex-col items-center gap-6 transition-opacity duration-200 focus-visible:outline-none ${place.order}`}
                                    classList={{
                                        "opacity-20":
                                            !!props.chosenKey && !isChosen(),
                                        "opacity-50":
                                            !props.chosenKey &&
                                            !props.isBanning &&
                                            !props.canLock,
                                    }}
                                    disabled={!props.canLock}
                                    aria-label={`${props.canLock ? "Lock in " : ""}${slot().name}, ${slot().winrate ? `${slot().winrate} estimated win rate, ` : ""}${slot().note}`}
                                    onClick={() =>
                                        props.onLock(slot().championKey)
                                    }
                                >
                                    <img
                                        src={slot().imageUrl}
                                        alt=""
                                        class={`aspect-square rounded-full object-cover ring-offset-5 ring-offset-[#101010] transition group-enabled:group-hover:ring-4 group-enabled:group-hover:ring-secondary group-focus-visible:ring-4 group-focus-visible:ring-secondary ${place.face}`}
                                        classList={{
                                            "ring-4 ring-secondary": isChosen(),
                                        }}
                                    />
                                    <span
                                        class={`flex w-full flex-col items-center gap-1 px-2 py-5 text-center transition-colors group-enabled:group-hover:bg-secondary group-enabled:group-hover:text-primary group-focus-visible:bg-secondary group-focus-visible:text-primary ${place.step}`}
                                        classList={{
                                            "bg-secondary text-primary":
                                                isChosen(),
                                            "bg-neutral-800": !isChosen(),
                                        }}
                                    >
                                        <span class="text-2xl font-medium leading-tight xl:text-3xl">
                                            {slot().name}
                                        </span>
                                        <Show when={slot().winrate}>
                                            <span
                                                class="text-2xl leading-tight group-enabled:group-hover:text-primary group-focus-visible:text-primary"
                                                classList={{
                                                    "text-winrate-good":
                                                        !isChosen(),
                                                }}
                                                title="Your team's estimated win rate with this pick"
                                            >
                                                {slot().winrate}
                                            </span>
                                        </Show>
                                        <span class="text-base leading-snug opacity-80">
                                            {slot().note}
                                        </span>
                                    </span>
                                </button>
                            );
                        }}
                    </Show>
                )}
            </For>
        </div>
    );
}
