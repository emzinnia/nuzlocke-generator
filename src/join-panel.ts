import { gameTitle } from "./games.ts";
import { newRun } from "./api.ts";
import { gameName } from "./games.ts";
import { shareLink } from "./share-client.ts";
import { watch, type SoulLinks, type Watched } from "./partner.ts";
import type { Client, View } from "./sync.ts";
import type { Identity } from "./presence.ts";

// Opening /#link=<secret> asks which of your runs to link to your partner's.
export async function joinPanel(options: {
  secret: string;
  client: () => Client;
  views: () => Map<string, View>;
  current: () => View | undefined;
  choose: (id: string) => void;
  links: SoulLinks;
  identity: () => Identity | undefined;
}) {
  const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
    document.getElementById(id) as T;
  const modal = get<HTMLDialogElement>("join");
  const error = get("join-error");
  const select = get<HTMLSelectElement>("join-run");
  const existing = get("join-existing");
  const use = get("join-use");
  const create = get("join-new");
  let busy = false;
  let watched: Watched | undefined;
  const fail = (message: string) => {
    error.textContent = message;
    error.hidden = false;
  };
  // Drop the secret from the address so a reload doesn't ask again.
  const finish = () => history.replaceState(null, "", location.pathname + location.search);
  function render() {
    const partner = watched?.view;
    const run = partner?.run;
    get("join-title").textContent = run
      ? run.title + (run.title === gameTitle(run.game, run.customGame) ? "" : " · " + gameName(run))
      : "";
    if (partner?.status === "Access revoked") fail("This Soul Link is no longer available.");
    const mine = [...options.views().values()]
      .map((v) => v.run)
      .filter((r) => !r.deleted && r.revision && r.id !== run?.id);
    const chosen = select.value || options.current()?.run.id;
    select.replaceChildren(...mine.map((r) => new Option(r.title, r.id)));
    if (mine.some((r) => r.id === chosen)) select.value = chosen!;
    existing.hidden = !mine.length;
    use.disabled = create.disabled = busy || !run || partner?.status === "Access revoked";
  }
  async function link(id: string) {
    await options.links.join(options.secret, id);
    options.choose(id);
    finish();
    modal.close();
  }
  async function attempt(work: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error.hidden = true;
    render();
    try {
      await work();
    } catch (e) {
      fail(e instanceof Error && e.message ? e.message : "Couldn't link these runs. Try again.");
    } finally {
      busy = false;
      render();
    }
  }
  use.onclick = () => attempt(() => link(select.value));
  create.onclick = () =>
    attempt(async () => {
      const { game, customGame, rules, strict } = watched!.view!.run;
      const edit = newRun({
        game,
        ...(customGame && { customGame }),
        ...(rules && { rules }),
        ...(strict && { strict }),
      });
      if (!options.client().change(edit)) throw new Error("Couldn't create a Nuzlocke.");
      // The server has to know the run before it can link it.
      const deadline = Date.now() + 8000;
      while (!options.views().get(edit.id)?.confirmed.revision) {
        if (Date.now() > deadline) throw new Error("You're offline. Your new Nuzlocke is saved; link it later.");
        await new Promise((r) => setTimeout(r, 100));
      }
      await link(edit.id);
    });
  get("join-watch").onclick = () => {
    location.href = shareLink(options.secret);
    location.reload();
  };
  get("join-close").onclick = () => modal.close();
  modal.onclose = () => {
    finish();
    watched?.close();
    watched = undefined;
  };
  render();
  modal.showModal();
  watched = await watch(options.secret, render);
  if (!modal.open) watched.close();
  else render();
}
