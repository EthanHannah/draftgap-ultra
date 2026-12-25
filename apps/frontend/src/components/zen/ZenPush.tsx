import { Show } from "solid-js";
import { Icon } from "solid-heroicons";
import { check } from "solid-heroicons/solid-mini";
import type { LeaguePush } from "../../hooks/createLeaguePush";

type Props<T> = {
    label: string;
    push: LeaguePush<T>;
    value: T;
    isAuto: boolean;
    onAutoChange: (isAuto: boolean) => void;
};

/** Pushes to the League client on click, or by itself when auto is on. */
export function ZenPush<T>(props: Props<T>) {
    const isPushed = () =>
        !props.push.isPushing() && props.push.isPushed(props.value);

    return (
        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button
                type="button"
                class="flex min-h-11 min-w-32 items-center justify-center gap-2 rounded-full bg-neutral-800 px-5 text-base transition-colors hover:bg-neutral-700"
                classList={{
                    "text-secondary": isPushed(),
                    "text-neutral-200": !isPushed(),
                }}
                disabled={props.push.isPushing()}
                onClick={() => void props.push.send(props.value)}
            >
                <Show when={isPushed()}>
                    <Icon path={check} class="w-4" />
                </Show>
                {props.push.isPushing()
                    ? "Pushing…"
                    : isPushed()
                      ? "Pushed"
                      : props.label}
            </button>
            <label class="flex min-h-11 cursor-pointer items-center gap-2 text-base text-neutral-300">
                <input
                    type="checkbox"
                    role="switch"
                    class="peer sr-only"
                    checked={props.isAuto}
                    onChange={(e) =>
                        props.onAutoChange(e.currentTarget.checked)
                    }
                />
                <span
                    aria-hidden="true"
                    class="relative h-6 w-11 rounded-full bg-neutral-700 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-secondary peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-white"
                />
                Auto push
            </label>
            <Show when={props.push.error()}>
                {(message) => (
                    <p role="alert" class="text-base text-red-400">
                        {message()}
                    </p>
                )}
            </Show>
        </div>
    );
}
