// Both keyboard-accessible sliders share one scale. Handle the pointer on
// the whole track so either end can be dragged apart even at an exact count.
export function ruleRange(total: number, changed: () => void) {
  const track = document.querySelector<HTMLElement>("#roll-range")!;
  const rail = track.querySelector<HTMLElement>(".roll-track")!;
  const scale = document.querySelector(".roll-scale")!;
  const bounds = ["min", "max"].map((side) => {
    const slider = document.querySelector<HTMLInputElement>("#roll-" + side)!;
    const field = document.querySelector<HTMLInputElement>("#roll-" + side + "-value")!;
    slider.max = String(total);
    slider.oninput = () => move(slider, slider.valueAsNumber);
    field.oninput = () => {
      if (Number.isInteger(field.valueAsNumber) && field.validity.valid) move(slider, field.valueAsNumber);
    };
    field.onblur = () => move(slider, field.valueAsNumber);
    return { slider, field };
  });
  const [low, high] = bounds;
  for (let i = 0; i <= 4; i++) {
    const tick = document.createElement("span");
    const n = Math.round(total * i / 4);
    tick.style.left = 100 * n / total + "%";
    tick.textContent = String(n);
    scale.append(tick);
  }

  function move(slider: HTMLInputElement, value: number) {
    if (Number.isFinite(value)) {
      const { field } = slider === low.slider ? low : high;
      slider.valueAsNumber = Math.max(Number(field.min), Math.min(Number(field.max), Math.round(value)));
    }
    changed();
  }

  let active: HTMLInputElement | undefined;
  function drag(event: PointerEvent) {
    const { left, width } = rail.getBoundingClientRect();
    const value = Math.round((event.clientX - left) * total / width);
    if (!active) {
      const { min, max } = read();
      if (min === max && value === min) return;
      active = value <= (min + max) / 2 ? low.slider : high.slider;
      active.focus({ preventScroll: true });
    }
    if (active.valueAsNumber !== value) move(active, value);
  }
  track.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    track.setPointerCapture(event.pointerId);
    drag(event);
  };
  track.onpointermove = (event) => {
    if (track.hasPointerCapture(event.pointerId)) drag(event);
  };
  track.onlostpointercapture = () => { active = undefined; };

  function read() {
    return { min: low.slider.valueAsNumber, max: high.slider.valueAsNumber };
  }

  function set(min: number, max: number, floor: number, ceiling: number) {
    for (const { slider, field } of bounds) {
      const lower = slider === low.slider;
      slider.ariaValueMin = field.min = String(lower ? floor : min);
      slider.ariaValueMax = field.max = String(lower ? max : ceiling);
      slider.value = field.value = String(lower ? min : max);
    }
    rail.style.setProperty("--min", 100 * min / total + "%");
    rail.style.setProperty("--max", 100 * max / total + "%");
    track.toggleAttribute("data-fixed", min === max);
  }
  return { read, set };
}
