import { invite, listShares, revoke, shareLink, type Share } from "./share-client.ts";
import type { Role, View } from "./sync.ts";
import "./share.css";

// The owner's Share dialog: invite someone to the current run, copy the link
// once, and revoke links later. Guests never see it.
export function sharePanel(current: () => View, changes: EventTarget) {
  const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
    document.getElementById(id) as T;
  const modal = get<HTMLDialogElement>("share");
  const form = get<HTMLFormElement>("share-form");
  const label = get<HTMLInputElement>("share-label");
  const role = get<HTMLSelectElement>("share-role");
  const created = get("share-created");
  const url = get<HTMLInputElement>("share-url");
  const copy = get("share-copy");
  const error = get("share-error");
  const list = get<HTMLUListElement>("share-list");
  const people = get("share-people");
  let runId = "";
  let shares: Share[] = [];
  let busy = false;

  function fail(message: string) {
    error.textContent = message;
    error.hidden = false;
  }
  function online(share: Share) {
    return current().people.some((p) => p.role !== "owner" && p.run === share.run && p.name === share.label);
  }
  function render() {
    const active = shares.filter((s) => s.revoked === null);
    list.replaceChildren();
    people.textContent = active.length
      ? active.length + (active.length === 1 ? " active link" : " active links")
      : "No active links";
    for (const share of active) {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.className = "share-name";
      name.textContent = share.label;
      const detail = document.createElement("small");
      detail.textContent =
        (share.role === "editor" ? "Can edit" : "View only") + (online(share) ? " · Online" : "");
      const button = document.createElement("button");
      button.textContent = "Revoke";
      button.ariaLabel = "Revoke " + share.label;
      button.onclick = async () => {
        button.disabled = true;
        try {
          await revoke(share.run, share.id);
          await load();
        } catch {
          button.disabled = false;
          fail("Couldn't revoke the link. Try again.");
        }
      };
      item.append(name, detail, button);
      list.append(item);
    }
  }
  async function load() {
    try {
      shares = await listShares(runId);
      render();
    } catch {
      fail("Couldn't load links for this Nuzlocke.");
    }
  }

  get("open-share").onclick = () => {
    runId = current().run.id;
    get("share-title").textContent = current().run.title;
    created.hidden = error.hidden = true;
    url.value = "";
    form.reset();
    modal.showModal();
    void load();
  };
  get("share-close").onclick = () => modal.close();
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error.hidden = true;
    form.querySelector("button")!.disabled = true;
    try {
      const result = await invite(runId, role.value as Role, label.value.trim() || undefined);
      url.value = shareLink(result.secret);
      created.hidden = false;
      copy.textContent = "Copy";
      form.reset();
      await load();
      url.focus();
      url.select();
    } catch (e) {
      fail(e instanceof Error && e.message ? e.message : "Couldn't create the link.");
    } finally {
      busy = false;
      form.querySelector("button")!.disabled = false;
    }
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url.value);
      copy.textContent = "Copied";
    } catch {
      url.select();
    }
  };
  // Keep the Online labels current while the dialog is open.
  changes.addEventListener("change", () => {
    if (modal.open && current().run.id === runId) render();
  });
}
