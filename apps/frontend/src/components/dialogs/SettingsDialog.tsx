import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";
import { DatasetSettings } from "./DatasetSettings";

/** Desktop only: the rank to use data from is the one thing we cannot know. */
export default function SettingsDialog() {
    return (
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Rank data</DialogTitle>
            </DialogHeader>
            <DatasetSettings />
        </DialogContent>
    );
}
