// Keep the chosen radio enabled so the catch form submits its value. Reset
// every option when the same controls are reused for another Pokémon.
export function selectGender(options: Iterable<HTMLInputElement>, fixed?: string, saved?: string) {
  const value = saved ?? fixed ?? "";
  for (const option of options) {
    option.checked = option.value === value;
    option.disabled = !!fixed && option.value !== fixed;
  }
}
