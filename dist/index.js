export { extractSseContent } from "./sse.js";
const encoder = new TextEncoder();
const escapePointer = (s) => s.replaceAll("~", "~0").replaceAll("/", "~1");
const ws = (c) => c === " " || c === "\t" || c === "\r" || c === "\n";
function unwrap(input) {
    let source = input.replace(/^[ \t\r\n]+/, "");
    let stripped = false;
    // A fence inside an ordinary JSON string belongs to the payload.
    if (!/^[[{"0-9-]|^(?:true|false|null)(?=$|[\s,}\][{])/.test(source)) {
        const fence = /(?:^|\n)[ \t]*\x60{3}(?:json)?[ \t]*(?:\r?\n|$)/i.exec(source);
        const structural = source.search(/[[{]/);
        if (fence && (structural < 0 || fence.index <= structural)) {
            source = source
                .slice(fence.index + fence[0].length)
                .replace(/\r?\n[ \t]*\x60{1,3}[ \t\r\n]*$/, "");
            stripped = true;
        }
        else if (structural > 0) {
            source = source.slice(structural);
            stripped = true;
        }
    }
    return { source, stripped };
}
const newCursor = () => ({
    prefix: "",
    frames: [],
    closed: [],
    end: 0,
    rootClosed: false,
});
function inspect(input, options, bytesProcessed, chunksFed, cursor) {
    const start = performance.now();
    const { source, stripped } = unwrap(input);
    // A wrapper discovered in a later chunk can move the start of the payload.
    if (cursor && !source.startsWith(cursor.prefix))
        Object.assign(cursor, newCursor());
    const frames = cursor?.frames ?? [];
    const closedPaths = cursor?.closed ?? [];
    const preview = options.holdPartialNumbersAndLiterals !== true &&
        (options.allowPartialPrimitives === true ||
            options.holdPartialNumbersAndLiterals === false);
    const number = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    const strings = /[^"\\\x00-\x1f]+|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/gy;
    let i = cursor?.prefix.length ?? 0, end = cursor?.end ?? 0, suffix = "";
    let activePath = null;
    let rootClosed = cursor?.rootClosed ?? false;
    let standaloneNumber = false;
    const commit = (path) => {
        closedPaths.push(path);
        const parent = frames.at(-1);
        if (parent) {
            parent.phase = "after";
            parent.index++;
        }
        else
            rootClosed = true;
        end = i;
    };
    let checkpoint = i;
    while (true) {
        while (ws(source[i]))
            i++;
        // Resume at the last stable token. Partial strings, keys, and numbers are
        // speculative. Their input is revisited when the next chunk arrives.
        if (cursor) {
            cursor.end = end;
            cursor.rootClosed = rootClosed;
        }
        checkpoint = i;
        if (i >= source.length || rootClosed)
            break;
        const f = frames.at(-1);
        const c = source[i];
        if (f &&
            (f.phase === "after" || f.phase === "first") &&
            c === (f.object ? "}" : "]")) {
            i++;
            frames.pop();
            commit(f.path);
            continue;
        }
        if (f?.phase === "after") {
            if (c !== ",")
                break;
            i++;
            f.phase = "next";
            continue;
        }
        if (f?.phase === "colon") {
            if (c !== ":")
                break;
            i++;
            f.phase = "value";
            continue;
        }
        const key = f?.object && (f.phase === "first" || f.phase === "next");
        const path = f
            ? f.path + "/" + (f.object ? escapePointer(f.key) : f.index)
            : "";
        if (key && c !== '"')
            break;
        if (c === '"') {
            const begin = i++;
            strings.lastIndex = i;
            let safe = i;
            let lastHigh = -1;
            while (true) {
                const from = i;
                const token = strings.exec(source);
                if (!token)
                    break;
                i = strings.lastIndex;
                const unit = token[0].startsWith("\\u")
                    ? parseInt(token[0].slice(2), 16)
                    : source.charCodeAt(i - 1);
                lastHigh =
                    unit >= 0xd800 && unit <= 0xdbff
                        ? token[0].startsWith("\\u")
                            ? from
                            : i - 1
                        : -1;
                safe = i;
            }
            if (source[i] !== '"') {
                if (!key) {
                    end = lastHigh < 0 ? safe : lastHigh;
                    suffix = '"';
                    activePath = path;
                }
                else
                    activePath = f.path;
                break;
            }
            i++;
            if (key) {
                f.key = JSON.parse(source.slice(begin, i));
                const object = f;
                object.keys ??= new Set();
                if (object.keys.has(object.key)) {
                    const replaced = object.path + "/" + escapePointer(object.key);
                    for (let n = closedPaths.length - 1; n >= 0; n--) {
                        if (closedPaths[n] === replaced ||
                            closedPaths[n].startsWith(replaced + "/"))
                            closedPaths.splice(n, 1);
                    }
                }
                object.keys.add(object.key);
                object.phase = "colon";
            }
            else
                commit(path);
            continue;
        }
        if (c === "{" || c === "[") {
            end = ++i;
            frames.push({
                object: c === "{",
                path,
                phase: "first",
                index: 0,
                key: "",
            });
            continue;
        }
        const literal = ["true", "false", "null"].find((word) => word[0] === c);
        if (literal) {
            if (source.startsWith(literal, i)) {
                i += literal.length;
                commit(path);
                continue;
            }
            if (preview && literal.startsWith(source.slice(i))) {
                suffix = literal.slice(source.length - i);
                end = source.length;
            }
        }
        else {
            number.lastIndex = i;
            const token = number.exec(source);
            if (token) {
                const stop = number.lastIndex;
                const next = source[stop];
                if (!f && next === undefined) {
                    end = stop;
                    standaloneNumber = true;
                    break;
                }
                if (ws(next) || next === "," || next === "]" || next === "}") {
                    i = stop;
                    commit(path);
                    continue;
                }
                if (preview && /^(?:\.|[eE][+-]?)?$/.test(source.slice(stop)))
                    end = stop;
            }
        }
        activePath = path;
        break;
    }
    if (cursor)
        cursor.prefix = source.slice(0, checkpoint);
    const frame = frames.at(-1);
    if (frame && activePath === null) {
        activePath =
            frame.phase === "colon" || frame.phase === "value"
                ? frame.path + "/" + escapePointer(frame.key)
                : frame.path;
    }
    for (let n = frames.length - 1; n >= 0; n--)
        suffix += frames[n].object ? "}" : "]";
    const retainedPrefix = source.slice(0, end);
    const candidate = retainedPrefix + suffix;
    let value;
    if (candidate)
        value = JSON.parse(candidate);
    return {
        value,
        complete: standaloneNumber ||
            (rootClosed &&
                (i === source.length ||
                    (stripped && /^\x60{1,3}[ \t\r\n]*$/.test(source.slice(i))))),
        activePath,
        closedPaths: standaloneNumber
            ? [""]
            : cursor
                ? closedPaths.slice()
                : closedPaths,
        retainedPrefix,
        repairedSuffix: suffix,
        strippedWrapper: stripped,
        stats: { bytesProcessed, chunksFed, parseMs: performance.now() - start },
    };
}
export function parsePartialJson(input, options = {}) {
    return inspect(input, options, encoder.encode(input).length, 1);
}
export function createJsonStreamParser(options = {}) {
    let decoder = new TextDecoder(), text = "", bytes = 0, chunks = 0;
    let previousHigh = false;
    let cursor = newCursor();
    let result = inspect("", options, 0, 0);
    const refresh = () => (result = inspect(text, options, bytes, chunks, cursor));
    return {
        feed(chunk) {
            if (typeof chunk === "string") {
                // Switching input types ends the byte run. Drop an unfinished code point.
                if (chunk.length)
                    decoder = new TextDecoder();
                text += chunk;
                bytes += encoder.encode(chunk).length;
                if (previousHigh && /^[\uDC00-\uDFFF]/.test(chunk))
                    bytes -= 2;
                if (chunk.length)
                    previousHigh = /[\uD800-\uDBFF]$/.test(chunk);
            }
            else {
                text += decoder.decode(chunk, { stream: true });
                bytes += chunk.length;
                if (chunk.length)
                    previousHigh = false;
            }
            chunks++;
            return refresh();
        },
        peek: () => result,
        finish() {
            decoder = new TextDecoder();
            return refresh();
        },
        reset() {
            decoder = new TextDecoder();
            text = "";
            bytes = chunks = 0;
            previousHigh = false;
            cursor = newCursor();
            refresh();
        },
    };
}
