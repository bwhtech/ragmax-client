import { RagError, } from "./interface.js";
/** The HTTP adapter of the interface, for a consumer in another process. It has no dependency and runs wherever
 * `fetch` does. */
export function createRagClient(options) {
    const base = options.url.replace(/\/+$/, "") + "/v1";
    const call = options.fetch ?? fetch;
    const headers = { Authorization: `Bearer ${options.apiKey}` };
    async function send(method, path, body, accept = "application/json") {
        let response;
        try {
            const form = typeof FormData !== "undefined" && body instanceof FormData;
            response = await call(base + path, {
                method,
                headers: { ...headers, Accept: accept, ...(body !== undefined && !form ? { "Content-Type": "application/json" } : {}) },
                body: body === undefined ? undefined : form ? body : JSON.stringify(body),
            });
        }
        catch (error) {
            throw new RagError({ code: "unavailable", message: `The RAG server at ${options.url} cannot be reached: ${error instanceof Error ? error.message : String(error)}`, retryable: true });
        }
        if (response.ok)
            return response;
        const data = (await response.json().catch(() => null));
        throw new RagError(data?.error?.code ? data.error : { code: response.status >= 500 ? "unavailable" : "internal", message: `The RAG server replied HTTP ${response.status}.`, retryable: response.status >= 500 });
    }
    const json = async (method, path, body) => (await (await send(method, path, body)).json());
    /** Events of a stream after `after`, until an event of an `ends` type. Attaches again when the connection drops. */
    async function* events(path, after, ends) {
        let last = after;
        let failures = 0;
        for (;;) {
            try {
                const response = await send("GET", `${path}?after=${last}`, undefined, "text/event-stream");
                for await (const { name, data } of serverSentEvents(response)) {
                    // The server ends every complete stream with an "end" event. A close without one is a dropped connection.
                    if (name === "end")
                        return;
                    const event = JSON.parse(data);
                    if (event.seq <= last)
                        continue;
                    last = event.seq;
                    failures = 0;
                    yield event;
                    if (ends.includes(event.type))
                        return;
                }
                // The stream closed without an end event: attach again from the last event seen.
            }
            catch (error) {
                if (!(error instanceof RagError) || !error.retryable)
                    throw error;
            }
            if (++failures > (options.streamRetries ?? 5))
                throw new RagError({ code: "unavailable", message: "The event stream of the RAG server keeps dropping.", retryable: true });
            await new Promise((resolve) => setTimeout(resolve, Math.min(4000, 250 * 2 ** failures)));
        }
    }
    const run = (id) => {
        const path = `/runs/${encodeURIComponent(id)}`;
        const get = () => json("GET", path);
        const follow = (after = 0) => events(`${path}/events`, after, ["final", "failed"]);
        return {
            id,
            get,
            events: follow,
            async result() {
                const snapshot = await get();
                if (snapshot.result)
                    return snapshot.result;
                if (snapshot.error)
                    throw new RagError(snapshot.error);
                for await (const event of follow(snapshot.lastSeq)) {
                    if (event.type === "final")
                        return event.result;
                    if (event.type === "failed")
                        throw new RagError(event.error);
                }
                throw new RagError({ code: "internal", message: `Run ${id} ended without a result.`, retryable: false });
            },
        };
    };
    const knowledgeBase = (id) => {
        const kb = `/knowledge-bases/${encodeURIComponent(id)}`;
        const source = (sourceId) => `${kb}/sources/${encodeURIComponent(sourceId)}`;
        return {
            id,
            sources: {
                async add(file) {
                    const form = new FormData();
                    const blob = file.bytes instanceof Blob ? file.bytes : new Blob([file.bytes], { type: "application/pdf" });
                    form.append("file", blob, file.name);
                    return json("POST", `${kb}/sources`, form);
                },
                get: (sourceId) => json("GET", source(sourceId)),
                list: () => json("GET", `${kb}/sources`),
                retry: (sourceId) => json("POST", `${source(sourceId)}/retry`),
                remove: (sourceId) => json("DELETE", source(sourceId)),
                events: (sourceId, after = 0) => events(`${source(sourceId)}/events`, after, ["ready", "failed", "removed"]),
            },
            async ask(question, askCall) {
                return run((await json("POST", `${kb}/runs`, { question, ...askCall })).id);
            },
            search: (query, searchOptions = {}) => json("POST", `${kb}/search`, { query, ...searchOptions }),
            readPages: (sourceId, pages) => json("GET", `${source(sourceId)}/pages?from=${pages.from}&to=${pages.to ?? pages.from}`),
            async pageImage(sourceId, page, imageOptions = {}) {
                const path = `${source(sourceId)}/pages/${page}`;
                const [image, marks] = await Promise.all([
                    send("GET", `${path}/image`, undefined, "image/jpeg").then((response) => response.arrayBuffer()),
                    imageOptions.highlight?.trim() ? json("GET", `${path}/highlight?quote=${encodeURIComponent(imageOptions.highlight)}`) : { highlight: [] },
                ]);
                return { sourceId, page, mediaType: "image/jpeg", bytes: new Uint8Array(image), highlight: marks.highlight };
            },
            checkQuotes: (quotes) => json("POST", `${kb}/quote-checks`, { quotes }),
            async remove() {
                await json("DELETE", kb);
            },
        };
    };
    return { knowledgeBase, run, profile: () => json("GET", "/profile") };
}
/** The name and the data of each server-sent event of a response, in order. Comment lines are skipped. */
async function* serverSentEvents(response) {
    if (!response.body)
        return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                return;
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
            for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) {
                const block = buffer.slice(0, end);
                buffer = buffer.slice(end + 2);
                const lines = block.split("\n");
                const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /, "")).join("\n");
                const name = lines.find((line) => line.startsWith("event:"))?.slice(6).trim() ?? "message";
                if (data)
                    yield { name, data };
            }
        }
    }
    finally {
        await reader.cancel().catch(() => { });
    }
}
