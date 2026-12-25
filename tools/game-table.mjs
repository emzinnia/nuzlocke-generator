// One entry per line, spaced like the hand-kept Red tables.
const spaced = (value) =>
  Array.isArray(value)
    ? "[" + value.map(spaced).join(", ") + "]"
    : value && typeof value === "object"
      ? "{" + Object.entries(value).map(([k, v]) => JSON.stringify(k) + ": " + spaced(v)).join(", ") + "}"
      : JSON.stringify(value);
export const table = (rows) =>
  "{\n" + rows.map(([key, value]) => "  " + JSON.stringify(key) + ": " + spaced(value)).join(",\n") + "\n}\n";
