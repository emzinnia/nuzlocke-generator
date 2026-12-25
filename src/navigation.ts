// Pan and zoom belong to the viewport. No gesture changes the rendered scene.
type Point = { clientX: number; clientY: number };
type Targets = {
  // Whether a click here would do something, for the cursor.
  over: (point: Point) => Promise<boolean>;
  tap: (point: Point) => void;
};
// Movement a click or tap may include before it counts as a drag.
const tapSlop = 5;
export function navigation(viewport: HTMLElement, targets: Targets) {
  const stage = viewport.querySelector<HTMLElement>("#stage")!;
  const plus = document.querySelector<HTMLButtonElement>("#zoom-in")!;
  const minus = document.querySelector<HTMLButtonElement>("#zoom-out")!;
  const reset = document.querySelector<HTMLButtonElement>("#zoom-reset")!;
  let zoom = 100,
    maxZoom = 300,
    aspect = 0.75;
  function center() {
    viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
    viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 2;
  }
  new ResizeObserver(center).observe(viewport);

  // The stage has half a viewport of space on every side. Its center is
  // always the portrait's center, including when the image is smaller than fit.
  function change(percent: number, from?: Point, to = from) {
    const next = Math.min(maxZoom, Math.max(50, percent));
    const rect = stage.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const ratio = next / zoom;
    const targetX = from && to ? to.clientX + (x - from.clientX) * ratio : x;
    const targetY = from && to ? to.clientY + (y - from.clientY) * ratio : y;
    viewport.style.setProperty("--zoom", String(next / 100));
    const updated = stage.getBoundingClientRect();
    viewport.scrollBy(
      updated.left + updated.width / 2 - targetX,
      updated.top + updated.height / 2 - targetY,
    );
    zoom = next;
    reset.textContent = Math.round(zoom) + "%";
    minus.disabled = zoom === 50;
    plus.disabled = zoom === maxZoom;
  }
  function step(delta: number) {
    const box = viewport.getBoundingClientRect();
    const amount =
      zoom > 300 || (zoom === 300 && delta > 0) ? delta * Math.ceil(zoom / 200) : delta;
    change(zoom + amount, { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 });
  }
  function fit() {
    change(100);
    center();
  }
  plus.onclick = () => step(25);
  minus.onclick = () => step(-25);
  reset.onclick = fit;
  viewport.ondblclick = fit;

  const pointers = new Map<number, Point>();
  let press: Point | undefined;
  let hover = 0;
  function point(e: PointerEvent) {
    const turn = ++hover;
    void targets.over(e).then((over) => {
      if (turn === hover) viewport.classList.toggle("over-pokemon", over);
    });
  }
  viewport.onpointerleave = () => {
    hover++;
    viewport.classList.remove("over-pokemon");
  };
  viewport.onpointerup = () => {
    if (press) targets.tap(press);
    press = undefined;
  };
  viewport.onpointerdown = (e) => {
    if (e.button > 1 || pointers.size >= 2) return;
    e.preventDefault();
    // The focus ring is for the keyboard. It returns with the next key.
    viewport.classList.add("pointed");
    viewport.focus({ preventScroll: true });
    viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
    press = pointers.size === 1 && e.button === 0 ? e : undefined;
    viewport.classList.add("dragging");
  };
  viewport.onlostpointercapture = (e) => {
    press = undefined;
    pointers.delete(e.pointerId);
    if (!pointers.size) viewport.classList.remove("dragging");
  };
  function midpoint(a: Point, b: Point) {
    return { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 };
  }
  viewport.onpointermove = (e) => {
    const old = pointers.get(e.pointerId);
    if (!old) {
      if (e.pointerType !== "touch") point(e);
      return;
    }
    if (press && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) > tapSlop)
      press = undefined;
    pointers.set(e.pointerId, e);
    const other = Array.from(pointers.values()).find((p) => p !== e);
    if (!other) {
      viewport.scrollBy(old.clientX - e.clientX, old.clientY - e.clientY);
      return;
    }
    const distance = (p: Point) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
    change(
      (zoom * distance(e)) / Math.max(1, distance(old)),
      midpoint(old, other),
      midpoint(e, other),
    );
  };

  // Unmodified trackpad scrolling and Shift+wheel use native two-axis scrolling.
  viewport.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 0 ? 1 : 16);
      change(zoom * Math.exp(-delta * 0.005), e);
    },
    { passive: false },
  );
  viewport.onblur = () => viewport.classList.remove("pointed");
  viewport.onkeydown = (e) => {
    viewport.classList.remove("pointed");
    if (e.altKey || e.isComposing) return;
    if (e.key === "+" || e.key === "=") step(25);
    else if (e.key === "-") step(-25);
    else if (e.key === "0" || e.key === "Home") fit();
    else return;
    e.preventDefault();
  };

  // Tall cards fit at 100%. Allow the same readable magnification as
  // a short portrait, and preserve the pan offset when its height changes.
  function size(canvas: HTMLCanvasElement) {
    const ratio = canvas.height / canvas.width;
    if (ratio === aspect) return;
    aspect = ratio;
    maxZoom = Math.max(300, Math.ceil((400 * ratio) / 25) * 25);
    const before = stage.getBoundingClientRect();
    stage.style.setProperty("--portrait-ratio", String(ratio));
    const after = stage.getBoundingClientRect();
    viewport.scrollBy((after.width - before.width) / 2, (after.height - before.height) / 2);
    change(zoom);
  }
  return {
    size, fit, change,
    pan: (x: number, y: number) => viewport.scrollBy(x, y),
    get state() { return { zoom, x: viewport.scrollLeft, y: viewport.scrollTop }; },
  };
}
