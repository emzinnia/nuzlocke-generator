# Review spreadsheet sorting

**v2.0.0-beta.38** · [Open the local editor](https://v2.nuzlocke-generator.localhost/) · [Sample save](spreadsheet.nuz)

## Two-minute check

1. Open the Poké Ball menu and choose **Import save…**. Select `docs/testing/spreadsheet.nuz` from the v2 checkout and click **Import**. Wait for **Synced**. This adds a separate **Spreadsheet review** run to the shared local library.
2. In **Pokémon**, click the grid beside **Add box** to enter **Spreadsheet Mode**. Select **Pip**. Check that the party starts with Pip and the empty **Spare** box is present.
3. Click **Level** once. Watt (3) should come first and Fern (12) last. Click **Level** again. Fern should move to the top. Pip and Biscuit are both level 8, so Pip should stay ahead of Biscuit in both directions.
4. Check that Pip is still selected and still first in the portrait. The two Eevee should stay in **Reserve**. Click the curved **Restore original order** arrow on the left. The original rows should return and the active column indicator should clear.

[Desktop in light mode](spreadsheet-desktop.png) · [320 px in dark mode](spreadsheet-mobile.png) · Both show **Level** descending with Pip selected.

## Check all six orders

Read each list from top to bottom. A new column starts ascending. Selecting it again reverses the order. **Spare** should stay empty throughout.

| Column | Party | Reserve |
| --- | --- | --- |
| Original | Pip → Fern → Biscuit → Watt | Scout 10 → Scout 2 → Mabel |
| Name ↑ | Biscuit → Fern → Pip → Watt | Mabel → Scout 2 → Scout 10 |
| Name ↓ | Watt → Pip → Fern → Biscuit | Scout 10 → Scout 2 → Mabel |
| Species ↑ | Fern → Pip → Watt → Biscuit | Mabel → Scout 10 → Scout 2 |
| Species ↓ | Biscuit → Watt → Pip → Fern | Scout 10 → Scout 2 → Mabel |
| Level ↑ | Watt → Pip → Biscuit → Fern | Scout 2 → Mabel → Scout 10 |
| Level ↓ | Fern → Pip → Biscuit → Watt | Scout 10 → Mabel → Scout 2 |

**Name** puts Scout 2 before Scout 10 when ascending. **Species** treats both as Eevee and keeps their original order. Ties always use the party slots or the saved order in that box, even after a different sort.

## Check interactions

Use the sample run for edits. Undo each edit before the next check.

- [ ] **Use the keyboard** to tab to **Name**. Press Enter, then Space. Expect ascending, then descending. Tab through the party. Focus should follow the displayed order. A screen reader should announce the active column and direction.
- [ ] **Edit a level** while sorted by ascending level. Change Pip to level 15 and press Enter. Pip should stay selected and move to the bottom. Undo once. Pip should return to level 8 ahead of Biscuit, with the sort still active.
- [ ] **Drag a row** after sorting by ascending name. Move Scout 2 to **Spare**. Scout 10 should stay in **Reserve**. Undo once to put Scout 2 back.
- [ ] **Switch views** after collapsing **Spare** and sorting. The box should stay collapsed. Toggle **Box Mode** to see the original sprite order. Reopen **Spreadsheet Mode** to recover the sort. Reload the page to start in Box Mode with no sort.
- [ ] **Check a narrow screen** at 320 px wide. Scroll past the preview. Check that all three headings and the reset arrow fit. Try each with a tap. The selected row and active column should be distinguishable in both themes.
- [ ] **Open the same run** in another browser profile using the link beside the Poké Ball menu. Sort the first tab by ascending level. Leave the second in Box Mode and raise Watt to 20 there. The first tab should move Watt to the bottom. The second should keep its sprite order. Undo in the second tab.
- [ ] **Edit offline** in the first tab. Sort by ascending name, take that tab offline and rename Pip to Acorn. Press Enter. Acorn should move to the top. Wait for **Offline · saved here**, reconnect and check that the other editor receives the name change. Undo the rename in the first tab.
- [ ] **Compare exports** by downloading a PNG and exporting a save. Change only the sort, then repeat. The image and save should be identical. Sorting alone should add no history entry.

To clean up, open the run title and choose **Delete** on the imported sample only. This moves it to shared Trash.

## Automated checks

From the v2 checkout with Node 24, npm 11 and Playwright Chromium installed, run the focused tests against the built app. The test fixtures use temporary databases.

```sh
npm run build
node --test --test-name-pattern="spreadsheet|quick evolution" tests/utils.test.mjs tests/api.test.mjs tests/team.browser.mjs
```

The tests also cover a 300-catch roster, a 240 px sidebar, [API validation](../api.md#spreadsheet-order), detached responses, keyboard focus after a remote edit and byte comparisons for saves and PNGs. For the full suite, run `npm run typecheck`, `npm test` and `npm run test:browser` after the build.

## Verification on 20 December 2026

For `a9277806`, type checking and the production build passed with Node 24.11.0 and npm 11.6.2. All 79 unit and API tests and 105 browser tests passed.

I imported the sample in Chromium and checked every row in the table, including reset. A separate in-memory check covered 8,192 Pokémon in one box and across 250 boxes. All six orders preserved every member ID and the original save bytes.

The mobile screenshot uses a Chromium viewport. Physical touch input and spoken screen reader output still need manual review. During one import, the optional OBS status request returned 404 before sync and succeeded after **Synced**. All seven Pokémon loaded correctly.
