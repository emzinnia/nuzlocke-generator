// Pointer capture keeps a drag together across rows, including touch and pen.
// Move only on release. Location remains the keyboard and single-click alternative.
export function rosterDrag(
  picker: HTMLElement,
  drop: (button: HTMLButtonElement, destination: string) => void,
) {
  let cancel: (() => void) | undefined;
  let dragged = false;
  picker.addEventListener(
    "click",
    (event) => {
      if (dragged && event.detail) event.stopPropagation();
    },
    true,
  );

  picker.onpointerdown = (start) => {
    if (!start.isPrimary || start.button !== 0) return;
    const button = (start.target as Element).closest("button");
    if (!button?.hasAttribute("data-member")) return;
    cancel?.();
    dragged = false;
    const source = button.closest<HTMLElement>("[data-location]")!;
    const pointer = start.pointerId;
    button.setPointerCapture(pointer);
    const listeners = new AbortController();
    const { signal } = listeners;
    let ghost: HTMLImageElement | undefined;
    let target: HTMLElement | undefined;
    let frame = 0;
    let x = start.clientX,
      y = start.clientY;

    function hit() {
      const row = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-location]");
      return row && picker.contains(row) && row !== source ? row : undefined;
    }
    function paint() {
      const next = hit();
      if (target !== next) {
        target?.classList.remove("over");
        target = next;
        target?.classList.add("over");
      }
      const bounds = picker.getBoundingClientRect();
      const step = y < bounds.top + 22 ? -7 : y > bounds.bottom - 22 ? 7 : 0;
      if (step && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
        const top = picker.scrollTop;
        picker.scrollTop += step;
        if (top !== picker.scrollTop) frame = requestAnimationFrame(paint);
      }
    }
    function finish() {
      listeners.abort();
      cancelAnimationFrame(frame);
      target?.classList.remove("over");
      button!.classList.remove("moving");
      picker.classList.remove("dragging-member");
      ghost?.remove();
      if (button!.hasPointerCapture(pointer)) button!.releasePointerCapture(pointer);
      cancel = undefined;
    }
    cancel = finish;
    button.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerId !== pointer) return;
        x = event.clientX;
        y = event.clientY;
        if (!ghost) {
          if (Math.hypot(x - start.clientX, y - start.clientY) < 6) return;
          dragged = true;
          ghost = button.querySelector("img")!.cloneNode() as HTMLImageElement;
          ghost.alt = "";
          ghost.className = "drag-sprite";
          document.body.append(ghost);
          button.classList.add("moving");
          picker.classList.add("dragging-member");
        }
        ghost.style.transform = `translate(${x}px, ${y}px)`;
        cancelAnimationFrame(frame);
        paint();
      },
      { signal },
    );
    button.addEventListener(
      "pointerup",
      (event) => {
        if (event.pointerId !== pointer) return;
        x = event.clientX;
        y = event.clientY;
        const destination = ghost && hit()?.dataset.location;
        finish();
        if (destination) drop(button, destination);
      },
      { signal },
    );
    button.addEventListener("lostpointercapture", finish, { signal });
    button.addEventListener("pointercancel", finish, { signal });
    window.addEventListener("blur", finish, { signal });
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") finish();
      },
      { signal },
    );
  };
  return () => cancel?.();
}
