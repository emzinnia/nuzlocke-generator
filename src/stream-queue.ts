import { banner, type StreamFrame } from "./stream-progress.ts";

type Pending = { due: number; image: string; news?: string };

// Never advance the clock when coalescing frames. Holding, hiding and switching
// a source throw the queue away. The audience never receives the delay buffer.
export function streamQueue(delay: number, release: (image: string) => void, clock = () => performance.now()) {
  const seen = new Set<string>();
  const pending: Pending[] = [];
  let started = false;
  let normal: string | null = null;
  let current: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expires = 0;
  let headline = "";
  let size = 0;
  let closed = false;
  function drop() {
    const frame = pending.shift()!;
    size -= frame.image.length;
    return frame;
  }
  function tick() {
    clearTimeout(timer);
    if (closed) return;
    const now = clock();
    while (pending.length && pending[0].due <= now) {
      const frame = drop();
      normal = frame.image;
      if (frame.news) {
        headline = frame.news;
        expires = frame.due + 6000;
      } else {
        // Corrections, including Undo and hiding a member, must clear any
        // message that could now be inaccurate or expose a hidden name.
        headline = "";
      }
    }
    if (expires <= now) headline = "";
    const image = headline && normal ? banner(normal, headline) : normal;
    if (image && image !== current) {
      current = image;
      release(image);
    }
    const next = Math.min(pending[0]?.due ?? Infinity, headline ? expires : Infinity);
    if (!closed && isFinite(next)) timer = setTimeout(tick, Math.max(1, Math.ceil(next - now)));
  }
  return {
    get image() { return current; },
    get held() { return normal; },
    push({ image, events }: StreamFrame) {
      if (closed) return;
      const added = events.filter(({ key }) => !seen.has(key));
      for (const { key } of added) seen.add(key);
      const losses = added.filter(({ key }) => key.startsWith("loss/"));
      let news: string | undefined;
      if (started && added.length) {
        const first = added[0];
        if (first.key.startsWith("wipe/")) news = first.text;
        else if (losses.length > 1) news = losses.length + " Pokémon lost";
        else news = first.key.startsWith("catch/") ? added.at(-1)!.text : first.text;
      }
      started = true;
      if (!news && image === (pending.at(-1)?.image ?? normal)) return;
      pending.push({ image, news, due: clock() + delay * 1000 });
      size += image.length;
      // Bound RAM on a burst of high-resolution portraits. Drop intermediate
      // frames instead of transmitting a later frame ahead of its deadline.
      while (pending.length > 1 && (pending.length > 64 || size > 16 * 1024 * 1024)) drop();
      tick();
    },
    close() {
      clearTimeout(timer);
      closed = true;
      pending.length = 0;
      seen.clear();
      current = normal = null;
    },
  };
}
