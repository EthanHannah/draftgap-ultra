type Props = {
    label: string;
    isOn: boolean;
    onChange: (isOn: boolean) => void;
};

export function Switch(props: Props) {
    return (
        <label class="flex min-h-11 cursor-pointer items-center gap-2 text-base text-neutral-300">
            <input
                type="checkbox"
                role="switch"
                class="peer sr-only"
                checked={props.isOn}
                onChange={(e) => props.onChange(e.currentTarget.checked)}
            />
            <span
                aria-hidden="true"
                class="relative h-6 w-11 rounded-full bg-neutral-700 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-secondary peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-white"
            />
            {props.label}
        </label>
    );
}
