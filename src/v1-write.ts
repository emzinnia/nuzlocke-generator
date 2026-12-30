import { readMoveTypes, readTypes } from "./custom-types.ts";
import { isChamps, isDead, type Box } from "./box.ts";
import { awardArt, checkpointsFor, defaultIcon } from "./checkpoints.ts";
import { gameName, games, hackOf, rosterGen } from "./games.ts";
import { moveList } from "./moves.ts";
import { moveName } from "./move-catalog.ts";
import { deathFor, type Member, type Run } from "./run.ts";
import { classicRules, customRules, packages, ruleLabels, ruleText } from "./rulesets.ts";
import { memberTypes } from "./search.ts";
import { pictureFor } from "./pictures.ts";
import { customStats } from "./trainer.ts";
import { searchKey } from "./utils/pokemon.ts";

// Writes one run as the nuzlocke.json the original generator imports, with notes on what it can't hold.
// v1 keeps the open run's values for any part a file leaves out, so every part is written, even when empty.
const names: Record<string, string> = {
  "omega-ruby": "OmegaRuby",
  "alpha-sapphire": "AlphaSapphire",
  "lets-go-eevee": "Let's Go Eevee",
  "lets-go-pikachu": "Let's Go Pikachu",
};
const formNames: Record<string, string> = { "Mega X": "Mega-X", "Mega Y": "Mega-Y", "Mega Z": "Mega-Z" };
const genders: Record<string, string> = { Male: "m", Female: "f", Neutral: "genderless", Genderless: "genderless" };
const usualBoxes = ["Boxed", "Dead", "Champs"];
const usualRules: Partial<Record<keyof typeof ruleLabels, string>> = {
  faint: "Each Pokémon that faints is considered dead and must be released or permaboxed",
  first: "You can only catch the first Pokemon you encounter in an area",
  nicknames: "All Pokémon must be nicknamed",
};
const statKeys = { HP: "hp", Atk: "attack", Def: "defense", SpA: "specialAttack", SpD: "specialDefense", Spe: "speed" };
const lines = (text = "") => text.split("\n").map((line) => line.trim()).filter(Boolean);

function table(member: Member, column: "Stat" | "IV" | "EV") {
  const found = Object.entries(statKeys).flatMap(([stat, key]) => {
    const value = member.details?.[`${stat} ${column}` as "HP IV"];
    return value ? [[key, Number(value)]] : [];
  });
  return found.length ? Object.fromEntries(found) : undefined;
}

export function writeV1(run: Run) {
  const notes: string[] = [];
  const log = run.journal ?? [];
  // v1 finds a Pokémon's box by its name, so no two can share one.
  const statuses = new Map<string, string>();
  const taken = new Set(["team"]);
  for (const box of run.boxes) {
    let name = box.name;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${box.name} ${n}`;
    taken.add(name.toLowerCase());
    statuses.set(box.id, name);
  }
  const role = (box: Box) => (isDead(box) ? "Dead" : isChamps(box) ? "Champs" : "Boxed");
  const boxes = [
    { id: 0, position: 0, name: "Team" },
    ...run.boxes.map((box, i) => {
      const name = statuses.get(box.id)!;
      return {
        id: i + 1,
        position: i + 1,
        name,
        ...(box.style && { background: box.style.background }),
        ...((box.style || !usualBoxes.includes(name)) && { inheritFrom: box.style?.inheritFrom ?? role(box) }),
      };
    }),
  ];

  const gen = rosterGen(run);
  let unlinked = 0;
  const party = run.members.filter((m) => m.slot).sort((a, b) => a.slot - b.slot);
  const pokemon = [...party, ...run.members.filter((m) => !m.slot)].map((m, position) => {
    const d = m.details ?? {};
    const caught = log.find((e) => e.kind === "catch" && e.id === m.id);
    const death = deathFor(run, m.id);
    const [first, second] = memberTypes(run, m);
    const extra = lines(d.extra);
    const pull = (label: string) => {
      const at = extra.findIndex((line) => line.startsWith(label + ": http"));
      return at < 0 ? undefined : extra.splice(at, 1)[0].slice(label.length + 2);
    };
    const pictures = { customImage: pull("Image"), customIcon: pull("Icon"), customItemImage: pull("Item image") };
    const partners = d.linkedTo ? run.members.filter((o) => o.id !== m.id && searchKey(o.name) === searchKey(d.linkedTo!)) : [];
    if ((d.linkedTo || d.linkedId) && partners.length !== 1) unlinked++;
    const metLevel = Number(d.metLevel || caught?.level);
    const tables = { stats: table(m, "Stat"), ivs: table(m, "IV"), evs: table(m, "EV") };
    const more = {
      ...(d.friendship && { friendship: Number(d.friendship) }),
      ...Object.fromEntries(Object.entries(tables).filter(([, value]) => value)),
    };
    return {
      id: m.id,
      position,
      species: m.species,
      nickname: m.name,
      status: m.slot ? "Team" : statuses.get(m.box ?? "0") ?? statuses.get(run.boxes[0].id),
      level: m.level,
      ...(genders[d.gender!] && { gender: genders[d.gender!] }),
      forme: d.form ? (formNames[d.form] ?? d.form) : "Normal",
      types: [first ?? "Normal", second ?? first ?? "Normal"],
      ...(d.teraType && { teraType: d.teraType }),
      moves: moveList(d).map((name) => moveName(name, gen)),
      met: d.met || caught?.step || "",
      ...(metLevel && { metLevel }),
      ability: d.ability ?? "",
      nature: d.nature ?? "",
      item: d.item ?? "",
      ...(d.ball && { pokeball: d.ball }),
      ...(d.tradedFor && { wonderTradedFor: d.tradedFor }),
      ...(d.number && { num: d.number }),
      gameOfOrigin: d.origin || v1Game(run).name,
      ...Object.fromEntries((["shiny", "alpha", "egg", "gift", "mvp", "hidden"] as const).map((key) => [key, d[key] === "1"])),
      badges: (d.badges ?? "").split(",").map((name) => name.trim()).filter(Boolean),
      checkpoints: lines(d.checkpoints).map((name) => ({ name, image: "unknown" })),
      // v1 sorts the fallen by time. The log only knows their order.
      ...(death && { causeOfDeath: death.causes?.[m.id] ?? "", deathTimestamp: 1000 * (1 + log.indexOf(death)) }),
      notes: [d.notes, ...extra].filter(Boolean).join("\n"),
      linkedTo: partners.length === 1 ? partners[0].id : null,
      ...Object.fromEntries(Object.entries(pictures).filter(([, value]) => value)),
      ...(Object.keys(more).length && { extraData: more }),
    };
  });

  const rules = run.rules ?? classicRules;
  const clauses = packages.find((p) => p.name === rules.preset?.name)?.clauses ?? [];
  const texts = [
    ...(Object.keys(ruleLabels) as (keyof typeof ruleLabels)[])
      .filter((key) => rules.enabled.includes(key))
      .map((key) => rules.wording?.[key] ?? usualRules[key] ?? ruleLabels[key]),
    ...clauses.filter((c) => rules.preset!.clauses.includes(c.index)).map((c) => ruleText(rules, c.index)),
    ...customRules(rules).filter((r) => r.checked).map((r) => r.text.trim()),
  ];

  const checkpoints = checkpointsFor(run);
  const badge = ({ name, badge, icon }: (typeof checkpoints)[number]) => ({ name, image: badge ? (run.customGame?.definition ? defaultIcon : awardArt(run.game, badge)) : (pictureFor(icon, run.trainer) ?? (icon?.startsWith("own/") ? defaultIcon : (icon ?? defaultIcon))) });
  const { name, id, title, notes: about, money, time, totalTime, expShareStatus, image, levelCap, areas, hiddenAreas } = run.trainer ?? {};
  const state = {
    game: v1Game(run),
    pokemon,
    box: boxes,
    trainer: {
      name: name ?? "", id: id ?? "", title: title || run.title, notes: about ?? "", money: money ?? "", time: time ?? "", totalTime: totalTime ?? "", expShareStatus: expShareStatus ?? "", image: image ?? "",
      badges: checkpoints.filter((c) => c.earned).map(badge),
      hasEditedCheckpoints: checkpoints.some((c) => c.custom),
    },
    checkpoints: checkpoints.map(badge),
    rules: texts,
    stats: customStats(run.trainer).map(({ label, value }, i) => ({ id: String(i + 1), key: label, value })),
    customAreas: lines(areas),
    excludedAreas: lines(hiddenAreas),
    customTypes: readTypes(run.trainer).map(({ name, color }, i) => ({ id: String(i + 1), type: name, color })),
    customMoveMap: readMoveTypes(run.trainer).map(({ name, type }, i) => ({ id: String(i + 1), move: name, type })),
    history: [],
    style: {
      ...(run.style && { bgColor: run.style.background, accentColor: run.style.accent }),
      statsOptions: {
        averageLevel: false, averageLevelDetailed: false, levelCap: !!levelCap, levelCapValue: levelCap ?? "",
        mostCommonKillers: false, mostCommonTypes: false, shiniesCaught: false,
      },
    },
  };

  const wins = log.filter((e) => e.kind === "win" || e.kind === "loss").length;
  if (wins) notes.push("The log of fights stays here. The badges you earned go along.");
  if (log.some((e) => e.kind === "note" || (e.kind === "skip"))) notes.push("Timeline notes and skipped stops stay here.");
  if (customRules(rules).some((r) => !r.checked)) notes.push("Unchecked rules are left out.");
  if (unlinked) notes.push(`${unlinked} Soul Link ${unlinked === 1 ? "partner is" : "partners are"} in another run or share a name, so v1 won’t show the link.`);
  if (hackOf(run.game)) notes.push(`v1 doesn’t know ${games[run.game].name}, so it’s a custom game based on ${hackOf(run.game)!.base}.`);
  notes.push("The image style is v1’s own. Only the background and accent colors go along.");
  return { text: JSON.stringify(state, null, 2), notes };
}
function v1Game(run: Run) {
  const hack = hackOf(run.game);
  return {
    name: hack?.base ?? names[run.game] ?? games[run.game].name,
    customName: run.customGame ? gameName(run) : hack ? games[run.game].name : "",
  };
}
