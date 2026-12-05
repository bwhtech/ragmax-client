// The interface of the RAG Max server. Every adapter satisfies it: the HTTP client in this package, and the
// in-process adapter in @ragmax/core that the evals and tests use.
//
// Words used here:
// - Knowledge base: a named set of sources. The consumer chooses its id.
// - Source: one uploaded file. PDF only for now.
// - Page: a physical page of a source: its text as read, and its image.
// - Passage: a piece of a page of about 350 tokens.
// - Packed context: the passages that the answer step reads.
// - Answer: text and claims, each claim with citations. Or "not found", with what is missing.
// - Citation: a source, a page and an exact quote from that page.
// - Run: one durable `ask`. It continues when the caller disconnects.
export class RagError extends Error {
    code;
    retryable;
    constructor(data) {
        super(data.message);
        this.name = "RagError";
        this.code = data.code;
        this.retryable = data.retryable;
    }
    toJSON() {
        return { code: this.code, message: this.message, retryable: this.retryable };
    }
}
