// Workspace preferences stay on this device, separate from the shared run.
export function sidebar(id: "details" | "timeline") {
  const panel = document.getElementById(id)!;
  const name = panel.getAttribute("aria-label")!;
  const shell = panel.parentElement!;
  const toggle = shell.querySelector<HTMLButtonElement>(".panel-toggle")!;
  const handle = shell.querySelector<HTMLElement>('[role="separator"]')!;
  const left = id === "details";
  const storageKey = "nuzlocke-panel-" + id;
  const sizes: { width?: number; height?: number } = {};
  let collapsed = false;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    collapsed = saved.collapsed === true;
    if (Number.isFinite(saved.width)) sizes.width = saved.width;
    if (Number.isFinite(saved.height)) sizes.height = saved.height;
  } catch {}

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...sizes, collapsed }));
    } catch {}
  }

  let stacked = false;
  let min = 0,
    max = 0;
  const dimension = () => (stacked ? "height" : "width");
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)));

  function announce() {
    if (collapsed) return;
    const pixels = stacked ? panel.offsetHeight : panel.offsetWidth;
    handle.ariaValueNow = String(pixels);
    handle.ariaValueText = pixels + " pixels";
  }

  function layout() {
    stacked = innerWidth <= (left ? 640 : 900);
    shell.classList.toggle("stacked", stacked);
    shell.classList.toggle("collapsed", collapsed);
    panel.hidden = handle.hidden = collapsed;
    toggle.ariaExpanded = String(!collapsed);
    toggle.ariaLabel = (collapsed ? "Show " : "Hide ") + name;
    handle.ariaOrientation = stacked ? "horizontal" : "vertical";
    // Reserve at least 320px for the portrait, even with both dividers fully extended.
    const available = document.documentElement.clientWidth - 320;
    min = stacked ? 144 : left ? 240 : 200;
    max = stacked
      ? 1200
      : Math.min(
          540,
          Math.floor(innerWidth <= 900 ? available : available / 2 + (left ? 30 : -30)),
        );
    handle.ariaValueMin = String(min);
    handle.ariaValueMax = String(max);
    const width = sizes.width === undefined ? "" : clamp(sizes.width) + "px";
    shell.style.width = stacked ? "" : collapsed ? "0" : width;
    panel.style.height = stacked && sizes.height !== undefined ? clamp(sizes.height) + "px" : "";
    announce();
  }
  new ResizeObserver(announce).observe(panel);
  layout();

  function collapse(value: boolean) {
    if (value === collapsed) return;
    collapsed = value;
    layout();
    save();
  }
  toggle.onclick = () => collapse(!collapsed);

  function resize(size: number) {
    sizes[dimension()] = clamp(size);
    if (stacked) panel.style.height = sizes.height + "px";
    else shell.style.width = sizes.width + "px";
  }

  const direction = () => (stacked || left ? 1 : -1);
  let cancel: (() => void) | undefined;
  handle.onpointerdown = (start) => {
    if (!start.isPrimary || start.button !== 0 || cancel) return;
    const axis = stacked ? "clientY" : "clientX";
    const initial = panel.getBoundingClientRect()[dimension()];
    const previous = sizes[dimension()];
    const pointer = start.pointerId;
    handle.setPointerCapture(pointer);
    handle.classList.add("resizing");
    const listeners = new AbortController();
    const { signal } = listeners;
    function finish() {
      listeners.abort();
      handle.classList.remove("resizing");
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      cancel = undefined;
    }
    cancel = () => {
      finish();
      sizes[dimension()] = previous;
      layout();
    };
    handle.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerId === pointer)
          resize(initial + (event[axis] - start[axis]) * direction());
      },
      { signal },
    );
    handle.addEventListener(
      "pointerup",
      (event) => {
        if (event.pointerId !== pointer) return;
        finish();
        save();
      },
      { signal },
    );
    handle.addEventListener("lostpointercapture", cancel, { signal });
    window.addEventListener("blur", cancel, { signal });
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") cancel?.();
      },
      { signal },
    );
  };

  handle.ondblclick = () => {
    delete sizes[dimension()];
    layout();
    save();
  };
  handle.onkeydown = (event) => {
    const more = stacked ? "ArrowDown" : "ArrowRight";
    const less = stacked ? "ArrowUp" : "ArrowLeft";
    if (event.key === "Enter") {
      toggle.click();
      toggle.focus();
    } else if (event.key === "Home") resize(min);
    else if (event.key === "End") resize(max);
    else if (event.key === more || event.key === less) {
      const step = (event.key === more ? 1 : -1) * direction() * (event.shiftKey ? 40 : 10);
      resize(panel.getBoundingClientRect()[dimension()] + step);
    } else return;
    event.preventDefault();
    save();
  };
  window.addEventListener("resize", () => {
    cancel?.();
    layout();
  });
  return {
    collapse,
    setSize(value: number) {
      sizes[dimension()] = clamp(value);
      layout();
      save();
    },
    get state() {
      return { collapsed, dimension: dimension(), size: stacked ? panel.offsetHeight : panel.offsetWidth };
    },
  };
}
