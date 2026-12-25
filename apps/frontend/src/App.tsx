import { onMount } from "solid-js";
import { UpdateDialog } from "./components/dialogs/UpdateDialog";
import { ZenMode } from "./components/zen/ZenMode";
import { useLolClient } from "./contexts/LolClientContext";

const App = () => {
    const { startLolClientIntegration } = useLolClient();

    onMount(startLolClientIntegration);

    return (
        <div
            class="h-screen flex flex-col"
            style={{
                height: "calc(var(--vh, 1vh) * 100)",
            }}
        >
            <UpdateDialog />
            <ZenMode />
        </div>
    );
};

export default App;
