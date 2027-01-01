import { Generations } from "@smogon/calc";
import { tweaked, type Tweak } from "./conditions.ts";
import { battleRules, type Gen } from "./generations.ts";
import { games, genName, generations } from "../games.ts";
import { autocomplete } from "../ui/autocomplete.ts";
import { boxedMembers, partySize, searchKey } from "../utils/pokemon.ts";
import { battleParty } from "./team.ts";
import { artFor } from "../appearance.ts";
import { combatant, standing } from "../red/battle.ts";
import type { Run } from "../run.ts";
import { rosterNames } from "../dex.ts";
import { schemaFor } from "../game-schema.ts";
import { isGuided, journeyFor } from "../journey.ts";
import names from "../../data/core/pokemon.json" with { type: "json" };

// Scouting controls are local. They never edit the run or its roster generation.
export function scoutControls(dialog: HTMLDialogElement, refresh: () => void) {
  const game = dialog.querySelector<HTMLElement>("#analysis-generation")!;
  const generation = dialog.querySelector<HTMLSelectElement>("#battle-gen")!;
  const source = dialog.querySelector<HTMLSelectElement>("#opponent-source")!;
  const fields = dialog.querySelector<HTMLElement>("#scout-fields")!;
  const species = dialog.querySelector<HTMLInputElement>("#scout-species")!;
  const level = dialog.querySelector<HTMLInputElement>("#scout-level")!;
  const boxTeams = new Map<string, Run["members"]>();
  const catalog = new Map(names.map((n) => [searchKey(n), n]));
  let run: Run;
  let key = "";
  let rules = battleRules("red");
  // Fights from the game itself, chosen outside these controls.
  const story = "story";
  for (let i = 1; i <= generations.length; i++) generation.add(new Option(genName(i), String(i)));

  function setRules() {
    rules = battleRules(run, Number(generation.value) as Gen);
    game.textContent = genName(rules.gen);
  }
  generation.onchange = () => {
    setRules();
    try {
      localStorage.setItem(key, generation.value);
    } catch {
      /* Current preview only. */
    }
    refresh();
  };
  source.onchange = refresh;
  autocomplete(species, () =>
    rules.hack ? rosterNames(run, schemaFor({ ...run, strict: true })).map((value) => ({ value, icon: artFor(value).icon })) :
    Array.from(Generations.get(rules.gen).species, (entry) => {
      const value = catalog.get(entry.id) ?? String(entry.name);
      return { value, icon: artFor(value).icon };
    }),
  );
  for (const field of [species, level]) {
    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && !e.defaultPrevented) field.blur();
    });
    field.onblur = () => {
      if (field === species) {
        species.value =
          catalog.get(searchKey(species.value)) ?? (species.value.trim() || "Pikachu");
      }
      if (field === level)
        level.value = String(Math.max(1, Math.min(255, Math.round(level.valueAsNumber || 1))));
      refresh();
    };
  }
  function update(next: Run, opening: boolean) {
    const gameChanged = run?.gameVersion !== next.gameVersion || run?.game !== next.game || run?.customGame?.name !== next.customGame?.name;
    run = next;
    const guided = isGuided(run) && Object.keys(journeyFor(run).fights).length > 0;
    if (opening || gameChanged) {
      const nextKey = "battle-gen:" + JSON.stringify([run.id, run.game, run.customGame?.name]);
      if (key !== nextKey) {
        key = nextKey;
        species.value = "Pikachu";
        level.value = String(battleParty(run)[0]?.level ?? 5);
        source.value = "";
      }
      generation.hidden = isGuided(run) || !!run.customGame?.definition;
      game.hidden = !isGuided(run);
      generation.value = String(games[run.game].gen);
      if (run.customGame && !run.customGame.definition) {
        try {
          const saved = localStorage.getItem(key);
          if (saved && /^[1-9]$/.test(saved)) generation.value = saved;
        } catch {
          /* Use the base game. */
        }
      }
      setRules();
    }
    const previous = opening && guided ? story : source.value;
    boxTeams.clear();
    source.replaceChildren(new Option("Single opponent", ""));
    if (guided) source.prepend(new Option("Story fight", story));
    const stored = boxedMembers(run.members);
    for (const box of run.boxes) {
      const team = stored.get(box.id)?.filter((m) => !m.details?.egg);
      if (!team?.length || team.length > partySize) continue;
      boxTeams.set(box.id, team);
      source.add(new Option(box.name, box.id));
    }
    source.hidden = source.options.length === 1;
    source.value = boxTeams.has(previous) || (guided && previous === story) ? previous : "";
    fields.hidden = !!source.value;
  }
  function team(tweaks: Record<string, Tweak> = {}) {
    const box = boxTeams.get(source.value);
    fields.hidden = !!box;
    const list: Pick<Run["members"][number], "species" | "level" | "details">[] = box ?? [{ species: species.value, level: Number(level.value) }];
    return list.map((m, i) => standing(combatant(tweaked(m, tweaks[i]), false, rules), tweaks[i]));
  }
  return {
    update,
    team,
    // Who is being fought, apart from a level.
    get opponent() {
      return source.value || species.value;
    },
    get story() {
      return source.value === story;
    },
    get rules() {
      return rules;
    },
  };
}
