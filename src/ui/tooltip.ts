// One delegated tooltip also covers newly rendered buttons and sprites.
const tip = document.createElement("div");
tip.id = "ui-tooltip";
tip.role = "tooltip";
tip.popover = "manual";
let anchor: HTMLElement | undefined;
let timer = 0;
let pointer: { x: number; y: number } | undefined;

function hide() {
  clearTimeout(timer);
  if (!anchor) return;
  changes.disconnect();
  size.disconnect();
  if (tip.isConnected) {
    tip.hidePopover();
    tip.remove();
    const ids = (anchor.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter((id) => id && id !== tip.id);
    if (ids.length) anchor.setAttribute("aria-describedby", ids.join(" "));
    else anchor.removeAttribute("aria-describedby");
  }
  anchor = undefined;
}

function position() {
  if (!anchor || !tip.isConnected) return;
  const rect = anchor.getBoundingClientRect();
  if (!rect.width || !rect.height) return hide();
  const { width, height } = tip.getBoundingClientRect();
  const gap = 8;
  // Long dividers can span the screen. Keep the hint close to the pointer.
  const x = pointer && rect.width > 300 ? pointer.x : rect.left + rect.width / 2;
  const top = pointer && rect.height > 100 ? pointer.y - gap : rect.top;
  const bottom = pointer && rect.height > 100 ? pointer.y + gap : rect.bottom;
  const above = top >= height + 2 * gap || top > innerHeight - bottom;
  const left = Math.max(
    gap,
    Math.min(x - width / 2, document.documentElement.clientWidth - width - gap),
  );
  const y = above ? top - height - gap : bottom + gap;
  tip.style.left = Math.round(left) + "px";
  tip.style.top = Math.round(Math.max(gap, Math.min(y, innerHeight - height - gap))) + "px";
}

function show() {
  if (!anchor) return;
  const text = anchor.dataset.tooltip || anchor.ariaLabel;
  if (!text || !anchor.getClientRects().length) return hide();
  tip.textContent = text;
  if (!tip.isConnected) {
    // Keep the tooltip in the active dialog's accessible subtree and above its clipping edges.
    const host = anchor.closest("dialog, [popover]") ?? document.body;
    tip.dataset.theme = anchor.closest<HTMLElement>("[data-theme]")?.dataset.theme ?? "system";
    host.append(tip);
    tip.showPopover();
    if (text !== anchor.ariaLabel) {
      const ids = anchor.getAttribute("aria-describedby");
      anchor.setAttribute("aria-describedby", ids ? ids + " " + tip.id : tip.id);
    }
    changes.observe(anchor, { attributes: true, attributeFilter: ["data-tooltip", "aria-label"] });
    size.observe(anchor);
  }
  position();
}
const changes = new MutationObserver(show);
const size = new ResizeObserver(position);

function trigger(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>("[data-tooltip]") : null;
}

document.addEventListener("pointerover", (event) => {
  if (event.pointerType === "touch" || event.buttons) return;
  const next = trigger(event.target);
  if (!next || next === trigger(event.relatedTarget)) return;
  const switching = tip.isConnected;
  hide();
  anchor = next;
  pointer = { x: event.clientX, y: event.clientY };
  timer = window.setTimeout(show, switching ? 80 : 400);
});

document.addEventListener("pointerout", (event) => {
  if (
    !anchor ||
    !pointer ||
    trigger(event.target) !== anchor ||
    trigger(event.relatedTarget) === anchor
  )
    return;
  clearTimeout(timer);
  if (!tip.isConnected) hide();
  else timer = window.setTimeout(hide, 120);
});
tip.onpointerenter = () => clearTimeout(timer);
tip.onpointerleave = hide;

document.addEventListener("focusin", (event) => {
  const next = trigger(event.target);
  if (!next?.matches(":focus-visible")) return;
  hide();
  anchor = next;
  pointer = undefined;
  show();
});
document.addEventListener("focusout", (event) => {
  if (event.target === anchor) hide();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && tip.isConnected && anchor === document.activeElement)
    event.preventDefault();
  hide();
});
document.addEventListener("pointerdown", hide, true);
document.addEventListener("scroll", hide, true);
document.addEventListener("close", hide, true);
window.addEventListener("resize", hide);
window.addEventListener("blur", hide);
