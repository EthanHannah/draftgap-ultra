import { Show } from "solid-js";
import { Icon } from "solid-heroicons";
import { check } from "solid-heroicons/solid-mini";
import { Switch } from "../common/Switch";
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
            <Switch
                label="Auto push"
                isOn={props.isAuto}
                onChange={props.onAutoChange}
            />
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
