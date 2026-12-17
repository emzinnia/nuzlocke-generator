import { session, type View } from "./sync.ts";
import { team, place, occupied, valid, type Field } from "./run.ts";
import { preview, downloadPortrait } from "./result.ts";
import pidgey from "./assets/icons/pokemon/regular/pidgey.png";
import bulbasaur from "./assets/icons/pokemon/regular/bulbasaur.png";
import rattata from "./assets/icons/pokemon/regular/rattata.png";
import pikachu from "./assets/icons/pokemon/regular/pikachu.png";
import butterfree from "./assets/icons/pokemon/regular/butterfree.png";
import geodude from "./assets/icons/pokemon/regular/geodude.png";

const icons: Record<string, string> = { pidgey, bulbasaur, rattata, pikachu, butterfree, geodude };
const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const name = find<HTMLInputElement>("#name");
const level = find<HTMLInputElement>("#level");
const slot = find<HTMLSelectElement>("#slot");
const status = find("#status");
const viewport = find("#viewport");
const draw = preview(viewport);
const zoomIn = find<HTMLButtonElement>("#zoom-in");
const zoomOut = find<HTMLButtonElement>("#zoom-out");
const reset = find("#zoom-reset");
let zoom = 100;
function setZoom(percent: number) {
  // Keep the same point under the center when zooming a scrolled image.
  const x = (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth;
  const y = (viewport.scrollTop + viewport.clientHeight / 2) / viewport.scrollHeight;
  zoom = percent;
  viewport.style.setProperty("--zoom", String(zoom / 100));
  viewport.scrollLeft = x * viewport.scrollWidth - viewport.clientWidth / 2;
  viewport.scrollTop = y * viewport.scrollHeight - viewport.clientHeight / 2;
  reset.textContent = zoom + "%";
  zoomOut.disabled = zoom === 50;
  zoomIn.disabled = zoom === 300;
}
zoomIn.onclick = () => setZoom(zoom + 25);
zoomOut.onclick = () => setZoom(zoom - 25);
reset.onclick = () => setZoom(100);

const download = find<HTMLButtonElement>("#download");
download.onclick = async () => {
  const error = find("#export-error");
  error.hidden = true;
  download.disabled = true;
  try {
    await downloadPortrait(view.run);
  } catch {
    error.hidden = false;
  } finally {
    download.disabled = false;
  }
};

let selected = 0;
let view: View;
let client: Awaited<ReturnType<typeof session>>;
const fields = { name, level };
const buttons = team.map((member, i) => {
  const button = document.createElement("button");
  const image = new Image();
  image.src = icons[member.id];
  image.alt = member.species;
  button.append(image);
  button.title = member.species;
  button.onclick = () => {
    if (view) {
      selected = i;
      display(view);
    }
  };
  find("#picker").append(button);
  return button;
});
for (const n of [1, 2, 3, 4, 5, 6, 0]) slot.add(new Option(place(n), String(n)));

function display(next: View) {
  view = next;
  const member = view.run.members[selected];
  status.textContent = view.status;
  status.dataset.state = view.status;
  find("main").inert = view.status === "Save failed";
  find("#retry").hidden = view.status !== "Save failed";
  find("#presence").hidden = !view.count;
  find("#count").textContent = String(view.count);
  buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === selected)));
  find("#species").textContent = member.species;
  for (const key of ["name", "level"] as const) {
    if (document.activeElement !== fields[key]) fields[key].value = String(member[key]);
  }
  slot.value = String(member.slot);
  for (const option of slot.options) {
    option.disabled = view.run.members.some(
      (m) => m.id !== member.id && m.slot !== 0 && m.slot === Number(option.value),
    );
  }
  find<HTMLButtonElement>("#down").disabled = member.level <= 1;
  find<HTMLButtonElement>("#up").disabled = member.level >= 100;
  const entries = view.run.activity.map((change) => change.text);
  if (entries.length < 12) entries.push("Run started");
  find("ol").replaceChildren(
    ...entries.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }),
  );
  const edit = view.conflict;
  find("#conflict").hidden = !edit;
  if (edit) {
    const current = view.confirmed.members.find((m) => m.id === edit.member)!;
    const label = (v: string | number) => (edit.field === "slot" ? place(Number(v)) : String(v));
    const taken = occupied(view.confirmed, edit);
    find("#conflict p").textContent =
      current.species +
      " · " +
      edit.field +
      ". Shared: " +
      label(current[edit.field]) +
      ". Yours: " +
      label(edit.value) +
      (taken ? " (occupied)." : ".");
    find("#mine").hidden = taken;
    find("#theirs").onclick = () => client.resolve(edit.id, false, "");
    find("#mine").onclick = () => client.resolve(edit.id, true, current.versions[edit.field]);
  }
  void draw(view.run.members);
}
function update(field: Field, value: string | number, base?: string) {
  if (!client) return;
  const member = view.run.members[selected];
  const edit = {
    id: crypto.randomUUID(),
    member: member.id,
    field,
    value,
    base: base ?? member.versions[field],
  };
  if (valid(edit) && member[field] !== value && !occupied(view.run, edit)) client.change(edit);
  else display(view);
}
for (const key of ["name", "level"] as const) {
  const input = fields[key];
  let base = "",
    original = "";
  input.onfocus = () => {
    if (!view) return;
    base = view.run.members[selected].versions[key];
    original = input.value;
  };
  input.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") input.value = original;
    if (event.key === "Escape" || event.key === "Enter") {
      event.preventDefault();
      input.blur();
    }
  };
  input.onblur = () => {
    if (!view) return;
    if (input.value === original) display(view);
    else update(key, key === "name" ? input.value.trim() : input.valueAsNumber, base);
  };
}
find("form").onsubmit = (e) => e.preventDefault();
find("#up").onclick = () => update("level", view.run.members[selected].level + 1);
find("#down").onclick = () => update("level", view.run.members[selected].level - 1);
slot.onchange = () => update("slot", Number(slot.value));
find("#retry").onclick = () => (client ? client.retry() : location.reload());
find("main").inert = true;
session(display)
  .then((value) => {
    client = value;
    find("main").inert = false;
  })
  .catch(() => {
    status.textContent = "Storage unavailable";
    find("#retry").hidden = false;
  });
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/offline.js").catch(() => {
    status.title = "Offline reload unavailable";
  });
}
