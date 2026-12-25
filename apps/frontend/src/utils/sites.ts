import { Role } from "@draftgap/core/src/models/Role";

const LOLALYTICS_ROLES = [
    "top",
    "jungle",
    "middle",
    "bottom",
    "support",
] as const;

export const lolalyticsLink = (champion: string, role: Role) => {
    champion = champion.toLowerCase();
    if (champion === "monkeyking") champion = "wukong";

    return `https://lolalytics.com/lol/${champion}/build/?lane=${LOLALYTICS_ROLES[role]}`;
};
