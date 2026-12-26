import { Role, ROLES } from "../models/Role";
import type { PersonalDraft, PersonalGame } from "./results";

export type RiotResponse = {
    status: number;
    body: string;
    /** Seconds to wait before the next request, when rate limited. */
    retryAfter?: number | null;
};

export type RiotFetch = (
    /** A region such as "europe", or a server such as "euw1". */
    host: string,
    segments: string[],
    query: [string, string][],
) => Promise<RiotResponse>;

export const RIOT_CLUSTERS = ["americas", "europe", "asia", "sea"] as const;
export type RiotCluster = (typeof RIOT_CLUSTERS)[number];

/** Ranked games by match id; null for games without a result, like remakes. */
export type StoredGames = Record<string, PersonalGame | null>;

/** Mastery points by champion, from every kind of game. */
export type ChampionMastery = Record<string, number>;

export type RiotSyncProgress = { loaded: number; total: number };

const RANKED_SOLO_QUEUE = "420";
const PAGE_SIZE = 100;
/** Older games say less about how the user plays today. */
export const MAX_GAMES = 1000;

// Personal keys allow 100 requests per 2 minutes; stay just below that.
const WINDOW_MS = 120_000;
const WINDOW_REQUESTS = 95;
const MAX_ATTEMPTS = 4;

const ROLE_BY_POSITION: Record<string, Role | undefined> = {
    TOP: Role.Top,
    JUNGLE: Role.Jungle,
    MIDDLE: Role.Middle,
    BOTTOM: Role.Bottom,
    UTILITY: Role.Support,
};

export class RiotSyncCancelled extends Error {}

export function parseRiotId(riotId: string) {
    const [gameName, tagLine, ...rest] = riotId
        .split("#")
        .map((part) => part.trim());
    if (!gameName || !tagLine || rest.length) return undefined;
    return { gameName, tagLine };
}

/** The part of a match that is read here. The real one is far larger. */
export type MatchBody = {
    info?: {
        participants?: {
            puuid: string;
            championId: number;
            teamId?: number;
            teamPosition?: string;
            win: boolean;
            gameEndedInEarlySurrender?: boolean;
        }[];
    };
};

type MatchParticipants = NonNullable<
    NonNullable<MatchBody["info"]>["participants"]
>;

/** Champions in the order of `ROLES`, or null without one player per role. */
function parseDraft(participants: MatchParticipants, teamId?: number) {
    const getTeam = (isOwn: boolean) =>
        ROLES.flatMap((role) => {
            const players = participants.filter(
                (p) =>
                    (p.teamId === teamId) === isOwn &&
                    ROLE_BY_POSITION[p.teamPosition ?? ""] === role,
            );
            return players.length === 1 ? [String(players[0].championId)] : [];
        });
    const team = getTeam(true);
    const enemy = getTeam(false);
    if (team.length !== ROLES.length || enemy.length !== ROLES.length) {
        return null;
    }
    return { team, enemy } satisfies PersonalDraft;
}

export function parseMatch(body: MatchBody, puuid: string) {
    const participants = body.info?.participants ?? [];
    const player = participants.find((p) => p.puuid === puuid);
    if (!player || player.gameEndedInEarlySurrender) return null;
    return {
        championKey: String(player.championId),
        role: ROLE_BY_POSITION[player.teamPosition ?? ""],
        win: player.win,
        draft: parseDraft(participants, player.teamId),
    } satisfies PersonalGame;
}

function parseMastery(body: unknown) {
    if (!Array.isArray(body)) return undefined;
    return Object.fromEntries(
        (body as { championId: number; championPoints: number }[]).map(
            ({ championId, championPoints }) => [
                String(championId),
                championPoints,
            ],
        ),
    ) satisfies ChampionMastery;
}

type ArchivedMatch = { puuid: string; body: MatchBody };

/** Complete matches from earlier syncs. */
export type MatchArchive = {
    get: (matchId: string) => Promise<ArchivedMatch | undefined>;
    set: (matchId: string, match: ArchivedMatch) => Promise<void>;
};

type Options = {
    fetch: RiotFetch;
    riotId: string;
    /** Results from earlier syncs, which are not requested again. */
    known: StoredGames;
    archive?: MatchArchive;
    onProgress: (
        progress: RiotSyncProgress,
        games: StoredGames,
        mastery: ChampionMastery | undefined,
    ) => void;
    signal: AbortSignal;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
};

/** Loads the user's most recent ranked solo games and champion mastery. */
export async function syncRiotGames(options: Options) {
    const { signal, now = Date.now } = options;
    const sleep =
        options.sleep ??
        ((ms: number) =>
            new Promise<void>((resolve) => {
                const done = () => {
                    clearTimeout(timer);
                    signal.removeEventListener("abort", done);
                    resolve();
                };
                const timer = setTimeout(done, ms);
                signal.addEventListener("abort", done);
            }));

    const checkCancelled = () => {
        if (signal.aborted) throw new RiotSyncCancelled();
    };

    // Rate limits are counted per region, but one shared budget is simpler.
    let requests: number[] = [];
    async function get(
        host: string,
        segments: string[],
        query: [string, string][] = [],
    ) {
        for (let attempt = 1; ; attempt++) {
            requests = requests.filter((time) => now() - time < WINDOW_MS);
            if (requests.length >= WINDOW_REQUESTS) {
                await sleep(WINDOW_MS - (now() - requests[0]));
            }
            checkCancelled();
            requests.push(now());
            const response = await options.fetch(host, segments, query);
            checkCancelled();

            if (response.status === 200) {
                return JSON.parse(response.body) as unknown;
            }
            if (response.status === 404) return undefined;
            if (response.status === 401 || response.status === 403) {
                throw new Error(
                    "Riot did not accept the API key. Temporary keys expire after 24 hours.",
                );
            }
            const retryable = response.status === 429 || response.status >= 500;
            if (!retryable || attempt === MAX_ATTEMPTS) {
                throw new Error(`Riot API error ${response.status}`);
            }
            await sleep((response.retryAfter ?? 5 * attempt) * 1000);
        }
    }

    const id = parseRiotId(options.riotId);
    if (!id) throw new Error("Enter your Riot ID as Name#TAG");
    // Accounts are global, so any region can look them up. Always done again,
    // because player ids are different for every API key.
    const account = (await get("americas", [
        ...["riot", "account", "v1", "accounts", "by-riot-id"],
        id.gameName,
        id.tagLine,
    ])) as { puuid: string } | undefined;
    if (!account) throw new Error(`No player found named ${options.riotId}`);
    const { puuid } = account;

    const getPage = async (cluster: RiotCluster, start: number) =>
        ((await get(
            cluster,
            ["lol", "match", "v5", "matches", "by-puuid", puuid, "ids"],
            [
                ["queue", RANKED_SOLO_QUEUE],
                ["start", String(start)],
                ["count", String(PAGE_SIZE)],
            ],
        )) as string[] | undefined) ?? [];

    // Games are stored per region. Finding where they are saves the user from
    // having to know which one is theirs.
    let cluster: RiotCluster = RIOT_CLUSTERS[0];
    let ids: string[] = [];
    for (const candidate of RIOT_CLUSTERS) {
        const page = await getPage(candidate, 0);
        if (page.length > ids.length) {
            cluster = candidate;
            ids = page;
        }
        if (ids.length === PAGE_SIZE) break;
    }
    while (ids.length % PAGE_SIZE === 0 && ids.length > 0) {
        if (ids.length >= MAX_GAMES) break;
        const page = await getPage(cluster, ids.length);
        if (page.length === 0) break;
        ids = [...ids, ...page];
    }
    // A game that ends while paging shifts the list by one.
    ids = [...new Set(ids)];

    // Match ids start with the server they were played on, such as EUW1_123.
    const server = ids[0]?.split("_")[0].toLowerCase();
    let mastery: ChampionMastery | undefined;
    if (server) {
        try {
            mastery = parseMastery(
                await get(server, [
                    ...["lol", "champion-mastery", "v4"],
                    ...["champion-masteries", "by-puuid", puuid],
                ]),
            );
        } catch (err) {
            if (err instanceof RiotSyncCancelled) throw err;
            // The ranked games are useful without it.
            console.error(err);
        }
    }

    // Keep only listed games, so the oldest ones age out.
    const games: StoredGames = {};
    for (const matchId of ids) {
        if (matchId in options.known) games[matchId] = options.known[matchId];
    }
    // Games saved by older versions have no draft yet. They still count while
    // the rest of them is loaded.
    const missing = ids.filter(
        (matchId) =>
            games[matchId] === undefined ||
            (games[matchId] !== null && games[matchId].draft === undefined),
    );

    const loadMatch = async (matchId: string) => {
        // The archive only saves time: without it, Riot has the same match.
        const saved = await options.archive?.get(matchId).catch((err) => {
            console.error(err);
            return undefined;
        });
        checkCancelled();
        if (saved) return parseMatch(saved.body, saved.puuid);
        const body = (await get(cluster, [
            "lol",
            "match",
            "v5",
            "matches",
            matchId,
        ])) as MatchBody | undefined;
        if (!body) return null;
        await options.archive
            ?.set(matchId, { puuid, body })
            .catch(console.error);
        return parseMatch(body, puuid);
    };

    const report = () =>
        options.onProgress(
            { loaded: ids.length - missing.length, total: ids.length },
            { ...games },
            mastery,
        );
    report();

    while (missing.length > 0) {
        const matchId = missing[0];
        games[matchId] = await loadMatch(matchId);
        missing.shift();
        report();
    }
    return { games, mastery };
}
