export interface SseState {
    buffer?: string;
    done?: boolean;
}
export interface SseDelta {
    choice: number;
    kind: "content" | "arguments";
    toolIndex?: number;
    text: string;
}
export declare function extractSseContent(rawChunk: string, state?: SseState): {
    deltas: SseDelta[];
    content: string;
    arguments: string;
    done: boolean;
    state: SseState;
};
