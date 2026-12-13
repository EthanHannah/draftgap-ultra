export type DatasetHttpResponse = {
    status: number;
    body: string;
};

/**
 * Fetches a URL and returns its status and text body. Injected so the same
 * scraper can run in Bun (global fetch) and in the desktop app (a Tauri
 * command, because the webview cannot read Lolalytics across origins).
 */
export type DatasetFetch = (url: string) => Promise<DatasetHttpResponse>;

export class DatasetGenerationCancelled extends Error {
    constructor() {
        super("Dataset download was cancelled");
        this.name = "DatasetGenerationCancelled";
    }
}

export function throwIfCancelled(signal?: AbortSignal) {
    if (signal?.aborted) {
        throw new DatasetGenerationCancelled();
    }
}

export async function retry<T>(
    fn: () => Promise<T>,
    { retries = 5, signal }: { retries?: number; signal?: AbortSignal } = {},
) {
    let error: unknown;
    for (let i = 0; i < retries; i++) {
        throwIfCancelled(signal);
        try {
            return await fn();
        } catch (e) {
            if (e instanceof DatasetGenerationCancelled) throw e;
            console.log("Retrying, error:", e);
            error = e;
        }
    }

    throw error;
}

export async function fetchText(
    fetch: DatasetFetch,
    url: string,
    signal?: AbortSignal,
) {
    return retry(
        async () => {
            const res = await fetch(url);
            // Retry server errors and rate limiting; other statuses are final.
            if (res.status >= 500 || res.status === 429) {
                throw new Error(`HTTP ${res.status} for ${url}`);
            }
            return res;
        },
        { signal },
    );
}

export async function fetchJson<T>(
    fetch: DatasetFetch,
    url: string,
    signal?: AbortSignal,
) {
    const res = await fetchText(fetch, url, signal);
    if (res.status < 200 || res.status >= 300) {
        throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return JSON.parse(res.body) as T;
}
