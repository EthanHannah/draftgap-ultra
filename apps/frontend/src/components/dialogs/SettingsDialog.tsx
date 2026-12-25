import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";
import { DatasetSettings } from "./DatasetSettings";
import { PersonalResultsSettings } from "./PersonalResultsSettings";

/** Desktop only: the things about the user that DraftGap cannot know. */
export default function SettingsDialog() {
    return (
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Settings</DialogTitle>
            </DialogHeader>
            <PersonalResultsSettings />
            <DatasetSettings />
        </DialogContent>
    );
}
