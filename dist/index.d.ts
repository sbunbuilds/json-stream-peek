export { extractSseContent } from "./sse.js";
export type { SseState, SseDelta } from "./sse.js";
export interface ParseOptions {
    allowPartialPrimitives?: boolean;
    holdPartialNumbersAndLiterals?: boolean;
}
export interface PeekResult<T> {
    value: T | undefined;
    complete: boolean;
    closedPaths: string[];
    activePath: string | null;
    repairedSuffix: string;
    retainedPrefix: string;
    strippedWrapper: boolean;
    stats: {
        bytesProcessed: number;
        chunksFed: number;
        parseMs: number;
    };
}
export declare function parsePartialJson<T = unknown>(input: string, options?: ParseOptions): PeekResult<T>;
export declare function createJsonStreamParser<T = unknown>(options?: ParseOptions): {
    feed(chunk: string | Uint8Array): PeekResult<T>;
    peek: () => PeekResult<T>;
    finish(): PeekResult<T>;
    reset(): void;
};
