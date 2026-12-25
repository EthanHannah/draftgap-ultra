import { For, Show } from "solid-js";
import type { ZenPicksProps } from "./ZenPicks";

/** Every pick for the user's role, best first. */
export function ZenList(props: ZenPicksProps) {
    return (
        <ul class="mx-auto grid w-full max-w-7xl grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-3 gap-y-6 px-4 py-8 xl:px-8">
            <For each={props.slots}>
                {(slot) => {
                    const isLocked = () => props.lockedKey === slot.championKey;

                    return (
                        <li
                            class="flex min-w-0 flex-col items-center gap-3 text-center transition-opacity duration-200"
                            classList={{
                                "opacity-20": !!props.lockedKey && !isLocked(),
                            }}
                        >
                            <img
                                src={slot.imageUrl}
                                alt=""
                                loading="lazy"
                                class="h-24 w-24 rounded-full object-cover ring-offset-4 ring-offset-[#101010] transition"
                                classList={{
                                    "ring-4 ring-secondary": isLocked(),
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
                        </li>
                    );
                }}
            </For>
        </ul>
    );
}
