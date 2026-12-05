import { type AnswerResult, type KnowledgeBase, type Rect, type RunEvent, type Usage } from "./interface.js";
/** Tools for a consumer's model, built on the interface. A tool is plain data and one function, so it fits any agent
 * loop: give `name`, `description` and `inputSchema` (JSON Schema) to the model, and call `execute` with its input.
 *
 * The consumer's code sets what a tool may reach: the knowledge base handle and, when wanted, a list of sources. The
 * model's input can narrow that to one source, and can never widen it. */
export type SourceToolName = "ask_sources" | "search_sources" | "read_pages" | "view_page" | "list_sources";
export type SourceToolCall = {
    /** The id the model gave this tool call. Part of the run's key, so a replayed call gets the same run. */
    toolCallId: string;
    /** ask_sources: called for each event of the run, to show progress and the answer while it is written. */
    onRunEvent?: (event: RunEvent, run: {
        id: string;
    }) => void;
};
export type SourceToolResult<Output = unknown> = {
    /** What the model gets back. */
    output: Output;
    /** True when ask_sources found an answer: it is complete and checked. Show it to the person as it is and end the
     * reply; do not let the model write it again. False for "not found": the model then goes on, and can say so, search
     * in another way or use its other tools. */
    completesReply: boolean;
    /** What the call cost. null when it called no model. */
    usage: Usage | null;
    /** ask_sources: the run, to attach to it again or to record its cost under a stable id. */
    runId: string | null;
};
export type SourceToolSpec = {
    name: SourceToolName;
    description: string;
    inputSchema: Record<string, unknown>;
};
export type SourceTool<Output = unknown> = SourceToolSpec & {
    execute(input: unknown, call: SourceToolCall): Promise<SourceToolResult<Output>>;
};
export type SourceToolOptions = {
    /** Unique for one reply of the consumer's model (a reply id). An ask's key is `${turnKey}/${toolCallId}`: a retry
     * or a replay of the same tool call returns the same run and is never paid twice. */
    turnKey: string;
    /** Limit every tool to these sources. Absent: all sources of the knowledge base. */
    sources?: string[];
    /** Passed to each ask. */
    answerModel?: string;
    maxUsd?: number;
    /** The deadline of search_sources, in milliseconds. 5000 when absent. */
    searchDeadlineMs?: number;
};
export type AskSourcesOutput = AnswerResult & {
    runId: string;
};
export type SearchSourcesOutput = {
    passages: {
        sourceId: string;
        sourceName: string;
        page: number;
        text: string;
    }[];
    partial: boolean;
    note: string | null;
};
export type ReadPagesOutput = {
    sourceId: string;
    sourceName: string;
    pages: {
        page: number;
        text: string;
    }[];
};
export type ViewPageOutput = {
    sourceId: string;
    page: number;
    mediaType: "image/jpeg";
    base64: string;
    highlight: Rect[];
};
export type ListSourcesOutput = {
    sources: {
        id: string;
        name: string;
        pages: number;
        status: string;
    }[];
};
export type SourceTools = {
    ask_sources: SourceTool<AskSourcesOutput>;
    search_sources: SourceTool<SearchSourcesOutput>;
    read_pages: SourceTool<ReadPagesOutput>;
    view_page: SourceTool<ViewPageOutput>;
    list_sources: SourceTool<ListSourcesOutput>;
};
/** Each tool's name, description and input schema (JSON Schema), as plain data: what a model is told of the tools.
 * It needs no connection to the server, so an agent loop can build its tool list from it at any time. */
export declare const SOURCE_TOOL_SPECS: Record<SourceToolName, SourceToolSpec>;
export declare function sourceTools(kb: KnowledgeBase, options: SourceToolOptions): SourceTools;
