import type { State } from "state";
import { getRunSnapshot, readRunSnapshot } from "./runSnapshot";

export const RUN_LINK_PREFIX = "#run=";
const VERSION = "1.";
const MAX_ENCODED_LENGTH = 512 * 1024;
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

// Keep the snapshot in the fragment. The app needs no upload or server-side ID.
export async function createRunLink(state: State, pageUrl = window.location.href) {
    const json = JSON.stringify(getRunSnapshot(state));
    const bytes = new TextEncoder().encode(json);
    if (bytes.length > MAX_SNAPSHOT_BYTES) throw new RangeError("Run too large");

    const compressed = new Response(bytes).body!.pipeThrough(new CompressionStream("deflate"));
    const data = new Uint8Array(await new Response(compressed).arrayBuffer());
    const encoded = btoa(Array.from(data, (byte) => String.fromCharCode(byte)).join(""))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    if (encoded.length > MAX_ENCODED_LENGTH) throw new RangeError("Run too large");

    const url = new URL(pageUrl);
    return url.origin + url.pathname + RUN_LINK_PREFIX + VERSION + encoded;
}

export async function readRunLink(hash: string) {
    const prefix = RUN_LINK_PREFIX + VERSION;
    const encoded = hash.slice(prefix.length);
    if (
        !hash.startsWith(prefix) ||
        encoded.length > MAX_ENCODED_LENGTH ||
        !/^[\w-]+$/.test(encoded)
    ) {
        throw new Error("Invalid run link");
    }

    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    // Limit decompressed data as it arrives, before allocating or parsing a large JSON string.
    let size = 0;
    const stream = new Response(bytes)
        .body!.pipeThrough(new DecompressionStream("deflate"))
        .pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
                transform(chunk, controller) {
                    size += chunk.byteLength;
                    if (size > MAX_SNAPSHOT_BYTES) throw new RangeError("Run too large");
                    controller.enqueue(chunk);
                },
            }),
        );
    return readRunSnapshot(await new Response(stream).json());
}
