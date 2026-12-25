import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import type { Role } from "@draftgap/core/src/models/Role";
import { LolChampSelectChampSelectSession } from "../types/Lcu";
import { CLIENT_ROLES } from "./locked-pick";

export const PODIUM_SIZE = 3;
// Smaller effects are not worth naming as the reason to pick a champion.
const MIN_REASON_RATING = 1;

type PickFilter = {
    role: Role | undefined;
    limit?: number;
    /** Set while searching: then rarely played champions count as well. */
    matchesSearch?: (championKey: string) => boolean;
    isUnavailable: (championKey: string) => boolean;
    isFavourite: (championKey: string, role: Role) => boolean;
};

/** The best champions the user can really lock in, best first. */
export function getBestPicks(
    suggestions: Suggestion[],
    {
        role,
        limit = Infinity,
        matchesSearch,
        isUnavailable,
        isFavourite,
    }: PickFilter,
) {
    const picks: Suggestion[] = [];
    for (const suggestion of suggestions) {
        if (picks.length >= limit) break;
        const { championKey, isNiche } = suggestion;
        if (role !== undefined && suggestion.role !== role) continue;
        if (matchesSearch) {
            if (!matchesSearch(championKey)) continue;
        } else if (isNiche && !isFavourite(championKey, suggestion.role)) {
            continue;
        }
        if (isUnavailable(championKey)) continue;
        if (picks.some((p) => p.championKey === championKey)) continue;
        picks.push(suggestion);
    }
    return picks;
}

/** The teammate or opponent that helps this pick the most, if any does. */
export function getPickReason({ championKey, draftResult }: Suggestion) {
    const duos = draftResult.allyDuoRating.duoResults
        .filter((duo) =>
            [duo.championKeyA, duo.championKeyB].includes(championKey),
        )
        .map((duo) => ({
            type: "duo" as const,
            championKey:
                duo.championKeyA === championKey
                    ? duo.championKeyB
                    : duo.championKeyA,
            rating: duo.rating,
        }));
    const matchups = draftResult.matchupRating.matchupResults
        .filter((matchup) => matchup.championKeyA === championKey)
        .map((matchup) => ({
            type: "matchup" as const,
            championKey: matchup.championKeyB,
            rating: matchup.rating,
        }));
    return [...duos, ...matchups]
        .filter((reason) => reason.rating >= MIN_REASON_RATING)
        .sort((a, b) => b.rating - a.rating)
        .at(0);
}

export type ActionType = "pick" | "ban";

/** The local player's pick or ban, but only while it is their turn to make it. */
export function getActiveAction(
    session: LolChampSelectChampSelectSession,
    type: ActionType,
) {
    if (session.isSpectating || session.timer.phase === "PLANNING") {
        return undefined;
    }
    return session.actions
        .flat()
        .find(
            (action) =>
                action.type === type &&
                action.actorCellId === session.localPlayerCellId &&
                action.isInProgress &&
                !action.completed,
        );
}

/** Whether a ban or another player's pick already took the champion. */
export function isChampionTaken(
    session: LolChampSelectChampSelectSession,
    championId: number,
) {
    return session.actions
        .flat()
        .some(
            (action) =>
                action.completed &&
                action.championId === championId &&
                (action.type === "ban" || action.type === "pick"),
        );
}

/** Champions that someone on the user's team, or the user, wants to play. */
export function getWantedChampionIds(
    session: LolChampSelectChampSelectSession,
) {
    return new Set(
        session.myTeam
            .flatMap((player) => [player.championId, player.championPickIntent])
            .filter((id) => id > 0),
    );
}

/** Roles of teammates who have not shown yet what they want to play. */
export function getUndecidedRoles(session: LolChampSelectChampSelectSession) {
    return session.myTeam
        .filter(
            (player) =>
                player.cellId !== session.localPlayerCellId &&
                player.championId <= 0 &&
                player.championPickIntent <= 0,
        )
        .map((player) => CLIENT_ROLES[player.assignedPosition])
        .filter((role) => role !== undefined);
}
