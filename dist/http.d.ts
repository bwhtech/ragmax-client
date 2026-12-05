import { type Rag } from "./interface.js";
export type ClientOptions = {
    /** Where the server listens, for example "http://127.0.0.1:4980". */
    url: string;
    apiKey: string;
    /** Another fetch, for a Unix socket (Bun: `(input, init) => fetch(input, { ...init, unix: "/path/rag.sock" })`;
     * Node: a fetch with an undici Agent that has `connect: { socketPath }`). */
    fetch?: typeof fetch;
    /** How often an event stream attaches again after the connection drops, before it gives up. 5 when absent. */
    streamRetries?: number;
};
/** The HTTP adapter of the interface, for a consumer in another process. It has no dependency and runs wherever
 * `fetch` does. */
export declare function createRagClient(options: ClientOptions): Rag;
