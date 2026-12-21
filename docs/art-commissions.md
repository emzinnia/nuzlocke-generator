# Commissioning Pokémon portraits for Nuzlocke Generator v2

**Proposal, 20 December 2026.** Start with six paid portraits by three artists. Allow **$1,725** for the pilot and **$43,125** for #001 Bulbasaur through #150 Mewtwo, including the pilot. These are planning estimates. No artists have been booked, funds committed or publication rights confirmed.

The long-term goal is one original illustration for every species. Give each artist room for a distinct style while making six very different portraits feel like one team. Keep the same illustrator through an evolution line where possible. Imagine Magikarp barely clearing a rock in a stream, then looking up from that same rock at Gyarados.

- [Artist brief (PDF)](art-commissions/kanto-artist-brief.pdf) gives illustrators the composition guide, deliverables and uses to quote.
- [Commission planner (XLSX)](art-commissions/kanto-commission-planner.xlsx) includes all 150 species, a scene idea for each, proposed assignments, artist leads, an outreach draft and editable costs. **Make a private working copy.** Keep quotes, contact details, agreements, payments and master files out of the public repository.

## Before committing money

Resolve two separate permissions.

1. **Underlying Pokémon rights.** [Pokémon’s fan-art notice](https://www.pokemon.com/us/legal) does not grant public app distribution rights. [Pokémon Support](https://support.pokemon.com/hc/en-us/articles/360000634094-Can-I-use-Pok%C3%A9mon-images-or-materials) says it cannot review requests and asks projects to avoid using its IP. Get an IP lawyer’s assessment of commissioning, distribution, exports, streaming and fundraising before booking the pilot or launching a campaign. If publication cannot be cleared, consider commissioning original habitats and frames instead.
2. **Each illustrator’s work.** Ask for a written, nonexclusive worldwide license covering display in the app, hosting, offline caching, cropping, resizing and players saving and sharing composite team PNGs. Agree on duration, attribution, portfolio use, removal and what happens to existing exports after expiry. Ask separately about public repository distribution, live streams and archived videos, including monetized channels. [VGen’s standard licenses](https://help.vgen.co/hc/en-us/articles/29122353993495-Standard-Usage-Licenses) distinguish personal and commercial uses. Confirm the exact rights for our players in writing.

## The six-piece pilot

Allow four to six weeks after booking. Each pair gives one artist two paid pieces and tests a different part of the brief.

| Artist | Subjects | What to look for |
| --- | --- | --- |
| A | Bulbasaur and Ivysaur | Repeat a raindrop motif as the bulb grows into a bud. Does this feel like the same teammate? |
| B | Charmander and Metapod | Contrast firelight on wet rock with a sunbeam on a shell. Can a nearly motionless Pokémon show personality? |
| C | Squirtle and Pidgey | Break the surface of a pond and shake off a Route 1 dust bath. Do the faces stay clear in motion? |

### What to ask for

- One original, human-made **2,048 × 2,048 px sRGB PNG** per species. Use the standard Kanto form and colors. Save shinies, alternate forms and #151 Mew for separate estimates.
- A close shot with one Pokémon filling roughly three quarters of the frame along its longest axis. Keep the face or defining mark in the central 70% so rounded corners and the dex label leave it visible.
- An illustrated setting all the way to the edges. Let the surroundings influence the pose, expression or light. Keep the background quieter than the subject. Leave out lettering, frames, logos and other characters.
- A color sketch, one consolidated feedback round and a minor final correction. Let the artist choose their palette, medium and linework.

### How to recruit

Invite six to ten illustrators to quote for one portrait and a pair. Ask for two existing samples, favorite evolution lines, availability and separate prices for artwork and usage. Pay for any new sketch. Agree on deadlines, revisions, cancellation fees and payment milestones before work starts. One option is to pay 50% up front and 50% on approval.

The [archived credits](../reference/credits.json) name 22 artists across 23 of the first 150 species. Start with those leads, Pokémon art communities and a public portfolio call. Verify each artist’s current contact channel, availability and permissions independently.

| Public price example | Advertised scope in USD |
| --- | --- |
| [mark331](https://www.deviantart.com/mark331/journal/2025-ART-COMMISSIONS-1164000846), credited for Bulbasaur | 2025 minimums of $10 for a Pokémon and $30 for a simple background |
| [potatostirfry](https://vgen.co/potatostirfry/service/pokemon-illustration-tcg/efc911a8-3625-4153-a01a-0c26dfafba84) | From $45 for a lineless illustration with background |
| [Pepito Studio](https://vgen.co/Pepito_Studio/service/pokemon-fanart-illustration/c6cca6fb-6325-4175-80b3-36a558f1a433) | $100–150 for a more detailed setting |
| [orion](https://vgen.co/oriononionss/service/pokemon-tcg-card-illustration/9269a25f-e5b5-41e5-8310-318773d70dc9) | $127–175 for a full environment |
| [Adam Matthew Ink](https://www.adammatthewink.com/product/custom-pok-mon/180) | $200 for an intricate scene with background |

These examples were checked in December 2026. Obtain fresh quotes for the intended uses. The [Illustrators Ireland and AOI commissioning guide](https://www.illustratorsireland.com/wp-content/uploads/2020/05/Guide-to-Commissioning-Illustrators-by-Illustrators-Ireland-and-The-AOI.pdf#page=7) explains how usage affects pricing.

## Review the pilot in v2

The [roster artwork plugin](../src/roster-assets.js) already finds a portrait and a separate illustration for each of the first 150. We can introduce the new portraits a few families at a time. Keep the full-resolution originals private and test the smaller display copies players will actually see.

1. **At sketch review**, put all six on a team sheet with names hidden. Check recognition and expression at 150, 176 and 300 px, including rounded corners and optional dex numbers. These sizes come from the [portrait layouts](../src/themes/portrait.css). Return one set of notes before final rendering.
2. **At delivery**, check the master, [preview and exported PNG](../src/themes/portrait.ts) together. Test offline and missing art, eggs, shinies and forms against the [art selection rules](../src/art-choice.ts). Preserve an appropriate fallback as the collection grows.
3. **Before publication**, verify the grant, approved credit and link, asset version and payment for each piece. Keep illustration rights separate from the app’s MIT license. Distribute only approved display copies. The [OBS overlay](streaming.md) can [copy the image theme](../src/stream.ts), so test that pieces without streaming permission stay out of the overlay.
4. **Before expanding**, compare the six approved results, actual fees, turnaround and revision time. Update the planner and book the next families only if the art reads clearly, permissions cover the intended uses and money is reserved for the whole batch.

Proposed credits include an in-app artist index with portfolio links and a credit list players can copy alongside a team image. Agree on any required in-image credit before hiring.

## From six to 150

The first milestone covers every starter and grass encounter before Brock in the [Red guide](../src/red/journey.ts). The [encounters](../data/games/red/encounters.json) represent 11 [evolution families](../src/evolutions.ts). Including their later Kanto evolutions brings the collection to exactly 30 portraits.

- **Starters** include the Bulbasaur, Charmander and Squirtle lines.
- **Routes 1, 22 and 2** add Pidgey, Rattata, Spearow, Nidoran♀, Nidoran♂ and Weedle.
- **Viridian Forest** adds Caterpie and Pikachu. Metapod and Kakuna already belong to the Caterpie and Weedle lines.

The planner divides 78 Kanto families among **15 proposed artist slots**. Each covers ten portraits overall and at most four per set. Offer small batches as artists become available. The letters identify suggested assignments until artists confirm.

| Set | New portraits | Total portraits | Cost for this set | Cumulative cost |
| --- | ---: | ---: | ---: | ---: |
| 1. Pilot | 6 | 6 | $1,725 | $1,725 |
| 2. Complete the pre-Brock families | 24 | 30 | $6,900 | $8,625 |
| 3. Routes and caves | 30 | 60 | $8,625 | $17,250 |
| 4. Cities and Safari | 30 | 90 | $8,625 | $25,875 |
| 5. Islands and coast | 30 | 120 | $8,625 | $34,500 |
| 6. Kanto finale | 30 | 150 | $8,625 | $43,125 |

## Funding and timeline

Use **$250 per portrait** for art and the base artist license, plus a **15% reserve** for revisions, fees and replacements. That works out to $287.50 per piece. Budget separately for legal advice, underlying IP rights, project management and any additional distribution or streaming rights. At average artist fees of $150 or $400, the same 150 portraits with reserve would cost $25,875 or $69,000.

| Net funds available each month | Months to fund 150 from zero savings |
| ---: | ---: |
| $500 | 87 |
| $1,000 | 44 |
| $2,000 | 22 |
| $3,450 | 13 |

At 12 accepted portraits a month, budget **$3,450 per month** for the 144 remaining pieces over 12 production months. Plan for roughly **14–18 months overall** if funding, rights and artist availability allow. Saving and production can overlap. Consider recurring general project support after the rights review. Let available funds determine when to book the next batch.

To revise the estimate, change the fee, reserve, pace and monthly funds on **Plan**. A per-piece quote on **Roster** replaces the default fee. Use **Assignments** and **Scenes** to select families, **Artists** to track inquiries and **Booking** for the outreach draft and review steps.

At the same rate, all 1,025 base species in the [v2 catalog](../data/core/pokemon.json) would cost about **$294,688 including Kanto**. Revisit the scope, rates and rights after each set before planning another region.
