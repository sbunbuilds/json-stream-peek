export function extractSseContent(rawChunk, state = {}) {
    const deltas = [];
    let buffer = (state.buffer ?? "") + rawChunk;
    const boundary = /(?:\r\n|\r(?!\n)|\n)(?:\r\n|\r(?!\n)|\n)/;
    let match;
    while (!state.done && (match = boundary.exec(buffer))) {
        const event = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const data = event
            .split(/\r\n|\r|\n/)
            .filter((line) => line === "data" || line.startsWith("data:"))
            .map((line) => line.slice(5).replace(/^ /, ""))
            .join("\n");
        if (data.trim() === "[DONE]") {
            state.done = true;
            break;
        }
        let payload;
        try {
            payload = JSON.parse(data);
        }
        catch {
            continue;
        }
        if (!Array.isArray(payload?.choices))
            continue;
        for (const entry of payload.choices) {
            const delta = entry?.delta;
            if (!delta)
                continue;
            const choice = entry.index ?? 0;
            if (typeof delta.content === "string")
                deltas.push({ choice, kind: "content", text: delta.content });
            if (Array.isArray(delta.tool_calls))
                for (const call of delta.tool_calls) {
                    if (typeof call?.function?.arguments === "string") {
                        deltas.push({
                            choice,
                            kind: "arguments",
                            toolIndex: call.index ?? 0,
                            text: call.function.arguments,
                        });
                    }
                }
        }
    }
    state.buffer = state.done ? "" : buffer;
    return {
        deltas,
        content: deltas
            .filter((d) => d.kind === "content")
            .map((d) => d.text)
            .join(""),
        arguments: deltas
            .filter((d) => d.kind === "arguments")
            .map((d) => d.text)
            .join(""),
        done: !!state.done,
        state,
    };
}
