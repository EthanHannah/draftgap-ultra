import { For, Show } from "solid-js";
import type { ZenPicksProps } from "./ZenPicks";

/** Every pick for the user's role, best first. */
export function ZenList(props: ZenPicksProps) {
    return (
        <div class="mx-auto grid w-full max-w-7xl grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-3 gap-y-6 px-4 py-8 xl:px-8">
            <For each={props.slots}>
                {(slot) => {
                    const isChosen = () => props.chosenKey === slot.championKey;

                    return (
                        <button
                            type="button"
                            class="group flex min-w-0 flex-col items-center gap-3 text-center transition-opacity duration-200 focus-visible:outline-none"
                            classList={{
                                "opacity-20": !!props.chosenKey && !isChosen(),
                                "opacity-50":
                                    !props.chosenKey &&
                                    !props.isBanning &&
                                    !props.canLock,
                            }}
                            disabled={!props.canLock}
                            aria-label={`${props.canLock ? "Lock in " : ""}${slot.name}, ${slot.winrate ? `${slot.winrate} estimated win rate, ` : ""}${slot.note}`}
                            onClick={() => props.onLock(slot.championKey)}
                        >
                            <img
                                src={slot.imageUrl}
                                alt=""
                                loading="lazy"
                                class="h-24 w-24 rounded-full object-cover ring-offset-4 ring-offset-[#101010] transition group-enabled:group-hover:ring-4 group-enabled:group-hover:ring-secondary group-focus-visible:ring-4 group-focus-visible:ring-secondary"
                                classList={{
                                    "ring-4 ring-secondary": isChosen(),
                                }}
                            />
                            <span class="flex flex-col">
                                <span class="text-xl font-medium leading-tight">
                                    {slot.name}
                                </span>
                                <Show when={slot.winrate}>
                                    <span class="text-lg leading-snug text-winrate-good">
                                        {slot.winrate}
                                    </span>
                                </Show>
                                <span class="text-base leading-snug text-neutral-400">
                                    {slot.note}
                                </span>
                            </span>
                        </button>
                    );
                }}
            </For>
        </div>
    );
}
