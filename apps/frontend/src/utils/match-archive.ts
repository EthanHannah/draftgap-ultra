import { clear, createStore, get, set } from "idb-keyval";
import type {
    MatchArchive,
    MatchBody,
} from "@draftgap/core/src/personal/riot-sync";

type ArchivedMatch = {
    /** Player ids differ per API key, so the one that fits is kept as well. */
    puuid: string;
    riotId: string;
    /** The complete answer from Riot, as gzipped JSON. */
    data: ArrayBuffer;
};

// Opened on first use, because tests and old browsers have no IndexedDB.
let store: ReturnType<typeof createStore> | undefined;
const getStore = () => (store ??= createStore("draftgap-matches", "matches"));

export function compress(text: string) {
    const stream = new Blob([text])
        .stream()
        .pipeThrough(new CompressionStream("gzip"));
    return new Response(stream).arrayBuffer();
}

export function decompress(data: ArrayBuffer) {
    const stream = new Blob([data])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
}

/**
 * Keeps every downloaded match in full on this computer, one entry per game, so
 * that using more of it later does not take another download.
 */
export function createMatchArchive(riotId: string): MatchArchive {
    return {
        async get(matchId) {
            const saved = await get<ArchivedMatch>(matchId, getStore());
            if (!saved || saved.riotId !== riotId) return undefined;
            return {
                puuid: saved.puuid,
                body: JSON.parse(await decompress(saved.data)) as MatchBody,
            };
        },
        async set(matchId, { puuid, body }) {
            const data = await compress(JSON.stringify(body));
            const match: ArchivedMatch = { puuid, riotId, data };
            await set(matchId, match, getStore());
        },
    };
}

export const clearMatchArchive = () => clear(getStore());
