import { catchPrompt } from "./catch-dialog.ts";
import { showHiddenStats } from "./hidden-stats.ts";
import { initStrategySetting, showOptimalStrategy, strategyVisibility } from "./strategy-setting.ts";
import { decorateFlag } from "./pokemon-flag.ts";
import { find } from "./editor-dom.ts";
import credits from "../data/credits.json";
import { releases } from "./releases.ts";

export function editorDialogs() {
  const gender = find<HTMLTemplateElement>("#gender-options");
  for (const group of document.querySelectorAll("fieldset.gender"))
    group.replaceChildren(gender.content.cloneNode(true));
  decorateFlag(find<HTMLLabelElement>("#catch-shiny"), "shiny");

  const prompt = find<HTMLInputElement>("#catch-prompt");
  const stats = find<HTMLInputElement>("#show-hidden-stats");
  const strategy = find<HTMLInputElement>("#show-optimal-strategy");
  initStrategySetting();
  strategyVisibility.addEventListener("change", () => {
    strategy.checked = showOptimalStrategy();
  });
  find("#settings form").addEventListener("submit", (event) => {
    if ((event.submitter as HTMLButtonElement)?.value === "save") {
      catchPrompt(prompt.checked);
      showHiddenStats(stats.checked);
      showOptimalStrategy(strategy.checked);
    }
  });
  for (const id of ["settings", "credits"]) {
    find("#open-" + id).onclick = () => {
      if (id === "settings") {
        prompt.checked = catchPrompt();
        stats.checked = showHiddenStats();
        strategy.checked = showOptimalStrategy();
      }
      find("#menu").hidePopover();
      find("#menu-button").focus();
      find<HTMLDialogElement>("#" + id).showModal();
    };
  }

  const contributors = find<HTMLDetailsElement>("#credits details");
  contributors.ontoggle = () => {
    const list = find("#credits ul");
    if (!contributors.open || list.childElementCount) return;
    for (const { name, role, link } of [...credits.dev, ...credits.art]) {
      const item = document.createElement("li");
      if (link.startsWith("https://")) {
        const artist = document.createElement("a");
        artist.href = link;
        artist.target = "_blank";
        artist.rel = "noopener noreferrer";
        artist.textContent = name;
        item.append(artist);
      } else item.append(name);
      item.append(" · " + role);
      list.append(item);
    }
  };
  find<HTMLDialogElement>("#credits").onclose = () => {
    contributors.open = false;
    find("#credits > div").scrollTop = 0;
  };

  const version = find("#version");
  const releaseDialog = find<HTMLDialogElement>("#releases");
  const releaseList = find("#releases nav");
  const releaseButtons = releases.map(({ version }, index) => {
    const button = document.createElement("button");
    button.textContent = "v" + version;
    button.onclick = () => selectRelease(index);
    releaseList.append(button);
    return button;
  });

  function selectRelease(index: number) {
    releaseButtons.forEach((button, i) => {
      button.ariaCurrent = i === index ? "true" : null;
    });
    find("#releases article h2").textContent = releaseButtons[index].textContent;
    const list = find("#releases ul");
    list.replaceChildren(
      ...releases[index].notes.map((note) => {
        const item = document.createElement("li");
        item.textContent = note;
        return item;
      }),
    );
    list.scrollTop = 0;
  }

  version.textContent = releaseButtons[0].textContent;
  version.ariaLabel = version.textContent;
  version.dataset.short = "β" + releases[0].version.split(".").at(-1);
  version.onclick = () => {
    selectRelease(0);
    releaseDialog.showModal();
    releaseList.scrollTop = 0;
  };
}
