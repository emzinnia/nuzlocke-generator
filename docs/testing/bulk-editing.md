# Review bulk editing

**2.0.0-beta.142** · [Desktop, light theme](bulk-desktop.png) · [375 px phone, dark theme](bulk-mobile.png) · [API examples](../api.md#bulk-editing)

Both screenshots show the six-member demo party after applying `+2` and before saving. On a phone, scroll the grid sideways to reach more columns. Nicknames appear under the sprites when the name column scrolls away.

## Try it with the demo party

Use an isolated database for write tests. The browser suite creates one per test. To check it by hand, build the page, then run a preview on a free loopback port with a fresh database.

```sh
npm run build
RUN_DB="$(mktemp -d)/review.sqlite" node_modules/.bin/vite preview src --host 127.0.0.1 --port 49219 --strictPort
```

1. Open the displayed address in two separate browser profiles. In the first, choose **Bulk edit** beside **Search your Pokémon**, check **All**, enter `+2` for **Level** and choose **Apply**. The party should read 5, 10, 7, 8, 12 and 11. The second profile should still show Pip at level 3.
2. Choose **Review (6)**, check Pip’s change from 3 to 5, go back and select **Save changes**. The second profile should show all six new levels. Undo once to restore the original party.
3. Search for `level<=6`. Open **Bulk edit**. Pip, Biscuit and Watt should appear. Select Pip and Shift-click Watt. Filter to Pikachu. The count should show three selected and two hidden. Choose **Move to**, **Box 1**, then **Apply**. Review all three and save.
4. Open the pencil beside **Box 1**, then **Clear box…**. Cancel once. Open the confirmation again and move a fourth Pokémon into this box from the other profile. Confirming the old list must leave everyone in place. Reopen the box editor to review the new list. Clearing the box keeps its settings. Undo brings everyone back.
5. Choose the count beside **Party**, change the size to 9 and return the boxed Pokémon with **Bulk edit**. Shrink the limit to 3. Verify the list before picking a destination. Undo should restore the old size and every slot at once.

## Paste into sorted rows

In a fresh demo run, open **Spreadsheet Mode** and sort by **Level** ascending. Focus Pip and press F2. Paste these tab-separated cells into Pip’s nickname.

```text
Fly	Pidgey	20
Cheese	Rattata	21
```

The first two displayed rows should change. Pressing Enter in the first level moves to the next row’s level. Save and check that Fly and Cheese follow the sort while their underlying party slots stay 1 and 3. Pasting two rows into the last row must leave the draft untouched.

## Check a full party image

Import [Full party review](full-party.nuz) in v2. It opens a separate Red run with 30 Pokémon. In **Style**, try Classic with the Rows layout, then Journey. Check that Lapras and Ditto are fully visible at the bottom of both the preview and the downloaded PNG. To try bulk editing, select everyone and apply `+2`. Ditto should go from level 34 to 36. Undo should return it to 34.

On beta.143 or later, the [party tests](../../tests/team-party-size.mjs) check that the bottom edge of card 30 reaches the PNG in every preset and that the rules under a six-member team fit below the badges and party. This covers a cut-off last row in Classic and an issue specific to Journey in WebKit. With all three Playwright browsers installed, run the following after building.

```sh
TEST_PARTY_BROWSERS=all node --test tests/team-party-size.mjs
```

## Automated coverage

- [Browser tests](../../tests/team-bulk.mjs) cover selection, validation, review, shared undo, stale confirmations, offline reload, conflicts and a 300-member run. That run edits 294 boxed Pokémon and compares CSV order across profiles, undo, redo and reload.
- [Domain tests](../../tests/roster-bulk.test.mjs) cover the 8,192-member limit, strict fields, clearing encounter records, restoring deaths and causes, party swaps, malformed paste and the 4 MiB edit and undo limit.
- [HTTP tests](../../tests/api.test.mjs) verify revision checks, duplicate requests and undo after restart. [Relay tests](../../tests/relay.test.mjs) verify that a second server receives one change per batch.

```sh
npm run build
node --test tests/roster-bulk.test.mjs tests/api.test.mjs tests/team-bulk.mjs
```
