import { For } from "solid-js";
import { useUser } from "../../contexts/UserContext";
import { AUTO_COMPLETE_SECONDS } from "../../utils/lock-in";
import { Switch } from "../common/Switch";

const SWITCHES = [
    { key: "autoBan", label: `Auto ban at ${AUTO_COMPLETE_SECONDS} seconds` },
    {
        key: "autoLockIn",
        label: `Auto lock in at ${AUTO_COMPLETE_SECONDS} seconds`,
    },
    { key: "autoPushRunes", label: "Auto push runes" },
    { key: "autoPushBuild", label: "Auto push build" },
    { key: "autoPushSpells", label: "Auto push spells" },
] as const;

const FLASH_KEYS = ["D", "F"] as const;

/** The same switches as on the pages, to set before a draft. */
export function AutomationSettings() {
    const { config, setConfig } = useUser();

    return (
        <section>
            <h3 class="text-2xl">Automatic</h3>
            <div class="mt-1 grid gap-x-6 sm:grid-cols-2">
                <For each={SWITCHES}>
                    {({ key, label }) => (
                        <Switch
                            label={label}
                            isOn={config[key]}
                            onChange={(isOn) => setConfig(key, isOn)}
                        />
                    )}
                </For>
                <div
                    role="radiogroup"
                    aria-label="Flash key"
                    class="flex min-h-11 items-center gap-2 text-base text-neutral-300"
                >
                    <span aria-hidden="true">Flash on</span>
                    <For each={FLASH_KEYS}>
                        {(key) => (
                            <label class="cursor-pointer">
                                <input
                                    type="radio"
                                    name="flash-key"
                                    class="peer sr-only"
                                    checked={config.flashKey === key}
                                    onChange={() => setConfig("flashKey", key)}
                                />
                                <span class="flex h-8 w-10 items-center justify-center rounded-full bg-neutral-800 transition-colors hover:text-white peer-checked:bg-secondary peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-white">
                                    {key}
                                </span>
                            </label>
                        )}
                    </For>
                </div>
            </div>
        </section>
    );
}
