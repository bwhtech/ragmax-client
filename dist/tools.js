import { RagError } from "./interface.js";
const object = (properties, required) => ({ type: "object", properties, required, additionalProperties: false });
const SOURCE_ID = { type: "string", description: "A source id from list_sources." };
/** Each tool's name, description and input schema (JSON Schema), as plain data: what a model is told of the tools.
 * It needs no connection to the server, so an agent loop can build its tool list from it at any time. */
export const SOURCE_TOOL_SPECS = {
    ask_sources: {
        name: "ask_sources",
        description: "Answers a question from the person's sources (their uploaded documents). Returns a finished answer with citations; every quote was " +
            "checked against its page. Use it for any question the sources may answer. This tool does not see the conversation: write `question` as " +
            "one complete question that stands alone, with the names, dates and documents that earlier messages established. An answer that is found " +
            "is shown to the person as it is, with its citations, and ends your reply. When the result says `found: false`, the sources do not hold " +
            "the answer: say so, and do not answer from your own knowledge as if it came from the sources.",
        inputSchema: object({ question: { type: "string", description: "The full question, understandable without the conversation." } }, ["question"]),
    },
    search_sources: {
        name: "search_sources",
        description: "Finds passages in the person's sources for a query and returns their text with source and page. It writes no answer. Use it when you need " +
            "the text itself for a task other than answering a question: a summary, a comparison, a draft. For a question, use ask_sources. " +
            "Cite what you use by source name and page.",
        inputSchema: object({ query: { type: "string", description: "What to look for, in the words the documents would use." }, source_id: { ...SOURCE_ID, description: "Search only this source. Leave out to search all." } }, ["query"]),
    },
    read_pages: {
        name: "read_pages",
        description: "Returns the text of pages of one source, at most 20 pages a call. Use it to read on from a passage, or to read a short source in full.",
        inputSchema: object({ source_id: SOURCE_ID, from: { type: "integer", minimum: 1, description: "The first page." }, to: { type: "integer", minimum: 1, description: "The last page. Leave out for one page." } }, ["source_id", "from"]),
    },
    view_page: {
        name: "view_page",
        description: "Returns the image of one page of a source. Use it for a form, a table, a chart or a scan, where the text can lose values or layout.",
        inputSchema: object({ source_id: SOURCE_ID, page: { type: "integer", minimum: 1 }, highlight: { type: "string", description: "A quote from the page to find on it." } }, ["source_id", "page"]),
    },
    list_sources: {
        name: "list_sources",
        description: "Lists the person's sources: id, name, page count and whether each is ready to be searched.",
        inputSchema: object({}, []),
    },
};
export function sourceTools(kb, options) {
    const allowed = options.sources;
    /** The sources a call may use: the consumer's list, narrowed to the one the model named. */
    const narrow = (sourceId) => {
        if (sourceId === undefined || sourceId === null || sourceId === "")
            return allowed;
        const id = need(sourceId, "source_id");
        if (allowed && !allowed.includes(id))
            throw new RagError({ code: "not_found", message: `No source ${id} here. Use list_sources to see the sources.`, retryable: false });
        return [id];
    };
    const one = (sourceId) => narrow(need(sourceId, "source_id"))[0];
    return {
        ask_sources: {
            ...SOURCE_TOOL_SPECS.ask_sources,
            async execute(input, call) {
                const question = need(input?.question, "question");
                const run = await kb.ask(question, { key: `${options.turnKey}/${call.toolCallId}`, sources: allowed, answerModel: options.answerModel, maxUsd: options.maxUsd });
                for await (const event of run.events()) {
                    call.onRunEvent?.(event, run);
                    if (event.type === "final")
                        return { output: { ...event.result, runId: run.id }, completesReply: event.result.answer.found, usage: event.result.usage, runId: run.id };
                    if (event.type === "failed")
                        throw new RagError(event.error);
                }
                throw new RagError({ code: "internal", message: `Run ${run.id} ended without a result.`, retryable: false });
            },
        },
        search_sources: {
            ...SOURCE_TOOL_SPECS.search_sources,
            async execute(input) {
                const { query, source_id } = (input ?? {});
                const result = await kb.search(need(query, "query"), { sources: narrow(source_id), deadlineMs: options.searchDeadlineMs ?? 5000 });
                const passages = result.context.passages.map(({ sourceId, sourceName, page, text }) => ({ sourceId, sourceName, page, text }));
                return { output: { passages, partial: result.context.partial, note: result.context.partialReason }, completesReply: false, usage: result.usage, runId: null };
            },
        },
        read_pages: {
            ...SOURCE_TOOL_SPECS.read_pages,
            async execute(input) {
                const { source_id, from, to } = (input ?? {});
                const pages = await kb.readPages(one(source_id), { from: Number(from), to: to === undefined || to === null ? undefined : Number(to) });
                return { output: { sourceId: pages[0].sourceId, sourceName: pages[0].sourceName, pages: pages.map(({ page, text }) => ({ page, text })) }, completesReply: false, usage: null, runId: null };
            },
        },
        view_page: {
            ...SOURCE_TOOL_SPECS.view_page,
            async execute(input) {
                const { source_id, page, highlight } = (input ?? {});
                const image = await kb.pageImage(one(source_id), Number(page), { highlight: typeof highlight === "string" ? highlight : undefined });
                return { output: { sourceId: image.sourceId, page: image.page, mediaType: image.mediaType, base64: toBase64(image.bytes), highlight: image.highlight }, completesReply: false, usage: null, runId: null };
            },
        },
        list_sources: {
            ...SOURCE_TOOL_SPECS.list_sources,
            async execute() {
                const sources = (await kb.sources.list()).filter((source) => !allowed || allowed.includes(source.id));
                return { output: { sources: sources.map(({ id, name, pages, status }) => ({ id, name, pages, status })) }, completesReply: false, usage: null, runId: null };
            },
        },
    };
}
function need(value, name) {
    if (typeof value !== "string" || !value.trim())
        throw new RagError({ code: "invalid", message: `Give \`${name}\` as text.`, retryable: false });
    return value.trim();
}
function toBase64(bytes) {
    let binary = "";
    for (let start = 0; start < bytes.length; start += 0x8000)
        binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
    return btoa(binary);
}
