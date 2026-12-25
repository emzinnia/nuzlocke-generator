import {
  invite, inviteLink, linkUrl, listShares, revoke, shareLink, type Share,
} from "./share-client.ts";
import type { SoulLinks } from "./partner.ts";
import type { Role, View } from "./sync.ts";
import "./share.css";

// The owner's Share dialog. One link to edit and one to watch: copying one
// again gives the same link until it's revoked. Guests never see it.
const storageKey = "nuzlocke-share-links-v1";
type Link = { id: string; secret: string };
// "link" is an unanswered Soul Link.
type Slot = Role | "link";
type Kept = Record<string, Partial<Record<Slot, Link>>>;
function kept(): Kept {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function keep(runId: string, role: Slot, link?: Link) {
  const all = kept();
  const run = { ...all[runId] };
  if (link) run[role] = link;
  else delete run[role];
  if (Object.keys(run).length) all[runId] = run;
  else delete all[runId];
  try {
    localStorage.setItem(storageKey, JSON.stringify(all));
  } catch {
    /* The link still works; this browser just can't offer it again. */
  }
}

// Links made here carry the role as their label. API callers may name theirs.
const linkName = (share: Share) =>
  share.label && share.label.toLowerCase() !== share.role
    ? share.label
    : share.role === "editor"
      ? "Edit link"
      : "View link";
const roles = ["editor", "viewer", "link"] as const;

export function sharePanel(current: () => View, changes: EventTarget, local: boolean, links: SoulLinks) {
  const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
    document.getElementById(id) as T;
  const modal = get<HTMLDialogElement>("share");
  const error = get("share-error");
  const list = get<HTMLUListElement>("share-list");
  const heading = get("share-people");
  const localCopy = get("share-local-copy");
  const buttons = { editor: get("share-edit"), viewer: get("share-view"), link: get("share-link") };
  const fields = {
    editor: get<HTMLInputElement>("share-edit-url"),
    viewer: get<HTMLInputElement>("share-view-url"),
    link: get<HTMLInputElement>("share-link-url"),
  };
  const words = { editor: "Copy edit link", viewer: "Copy view link", link: "Copy Soul Link" };
  const invitation = get("share-link-text");
  const invitationText = invitation.textContent;
  let runId = "";
  let shares: Share[] = [];
  let busy = false;
  get("share-local").hidden = !local;

  function fail(message: string) {
    error.textContent = message;
    error.hidden = false;
  }
  function reset(role: Slot) {
    fields[role].hidden = true;
    fields[role].value = "";
    buttons[role].textContent = words[role];
  }
  const online = (share: Share) =>
    current().people.filter((p) => p.share === share.id).length;
  function render() {
    const active = shares.filter((s) => s.revoked === null);
    // A run has one partner, so the invite makes way for who that is.
    const partner = links.link && links.current;
    buttons.link.hidden = !!links.link;
    if (links.link) fields.link.hidden = true;
    invitation.textContent = links.link
      ? "Linked with " + (partner?.name ?? "your partner") + ". Revoke the link below to unlink."
      : invitationText;
    list.replaceChildren();
    heading.textContent = active.length ? "Active links" : "No active links";
    for (const share of active) {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.className = "share-name";
      const joined = links.link?.share === share.id;
      name.textContent =
        linkName(share) + (joined && partner ? " with " + partner.name : "");
      const date = new Date(share.created).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      });
      const here = online(share);
      const detail = document.createElement("small");
      detail.textContent =
        (share.link ? (joined ? "View only" : "Not used yet") : share.role === "editor" ? "Can edit" : "View only") +
        " · Created " +
        date +
        (here ? " · " + here + " here now" : "");
      const button = document.createElement("button");
      button.textContent = "Revoke";
      button.ariaLabel = "Revoke " + linkName(share).toLowerCase() + " created " + date;
      button.onclick = async () => {
        button.disabled = true;
        try {
          await revoke(share.run, share.id);
          for (const role of roles)
            if (kept()[share.run]?.[role]?.id === share.id) {
              keep(share.run, role);
              reset(role);
            }
          if (share.link) await links.refresh();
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
    shares = await listShares(runId);
    render();
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  get("share-button").onclick = () => {
    runId = current().run.id;
    get("share-title").textContent = current().run.title;
    error.hidden = true;
    for (const role of roles) reset(role);
    localCopy.textContent = "Copy link";
    modal.showModal();
    load().catch(() => fail("Couldn't load links for this Nuzlocke."));
  };
  get("share-close").onclick = () => modal.close();
  for (const role of roles) {
    const button = buttons[role];
    button.onclick = async () => {
      if (busy) return;
      busy = true;
      error.hidden = true;
      button.disabled = true;
      try {
        // Reuse this browser's link while it's still active.
        await load();
        const mine = kept()[runId]?.[role];
        let secret =
          mine && shares.some((s) => s.id === mine.id && s.revoked === null) ? mine.secret : "";
        if (!secret) {
          const result = await (role === "link" ? inviteLink(runId) : invite(runId, role));
          secret = result.secret;
          keep(runId, role, { id: result.share.id, secret });
          await load();
        }
        const url = role === "link" ? linkUrl(secret) : shareLink(secret);
        const field = fields[role];
        field.value = url;
        field.hidden = false;
        if (await copy(url)) button.textContent = "Copied";
        else {
          // Let the person copy it by hand.
          field.focus();
          field.select();
        }
      } catch (e) {
        fail(e instanceof Error && e.message ? e.message : "Couldn't create the link.");
      } finally {
        busy = false;
        button.disabled = false;
      }
    };
  }
  localCopy.onclick = async () => {
    const url = location.origin + location.pathname + "#run=" + runId;
    if (await copy(url)) localCopy.textContent = "Copied";
    else window.prompt("Copy link", url);
  };
  // Keep the counts current while the dialog is open.
  changes.addEventListener("change", () => {
    if (modal.open && current().run.id === runId) render();
  });
}
