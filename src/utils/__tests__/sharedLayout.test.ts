import { sharedResultCSS, sharedTeamHTML } from "../sharedLayout";

describe("shared result CSS", () => {
    it("scopes every selector, supports media queries and keeps colors, typography and gradients", () => {
        const css = sharedResultCSS(
            ":root { --ink: #246; } .result, .card:hover { color: var(--ink); font-weight: 700; }" +
                '@media (min-width: 500px) { .card::after { content: "★"; background: linear-gradient(red, blue); } }',
        );
        expect(css).toContain(":where([data-shared-layout]) .result{--ink:#246}");
        expect(css).toContain(":where([data-shared-layout]) .card:hover");
        expect(css).toContain("color:var(--ink);font-weight:700");
        expect(css).toContain("@media");
        expect(css).toContain(":where([data-shared-layout]) .card::after");
        expect(css).toContain("linear-gradient(red,blue)");
    });

    it("keeps global selectors inside the result and ignores loads and unsupported syntax", () => {
        const css = sharedResultCSS(
            '@import "theme.css"; @font-face { font-family: example; src: url(font); }' +
                "body, .editor { display: none; } .result { background: url(image); color: red; " +
                'list-style-image: image-set("photo.png" 1x); --image: url(file); border: broken(; }',
        );
        expect(css).toContain(
            ":where([data-shared-layout]) body,:where([data-shared-layout]) .editor",
        );
        expect(css).toContain("color:red");
        expect(css).not.toMatch(/import|url\(|font-face|image-set|broken/);
        expect(sharedResultCSS("+ .editor { color: red }")).toBe("");
        expect(sharedResultCSS("invalid css")).toBe("");
    });
});

describe("shared team HTML", () => {
    it("renders fields and sections, preserving safe styles and the app's built-in images", () => {
        const html = sharedTeamHTML(
            '<article class="card" style="color: #123; display: flex"><img src="{{image}}">' +
                "{{#shiny}}★{{/shiny}} {{nickname}} {{icon}} {{#moves}}<span>{{.}}</span>{{/moves}}</article>",
            {
                image: "img/eevee.jpg",
                shiny: true,
                nickname: "A & B",
                moves: ["Bite", "Charm"],
                icon: "<b>Eevee</b>",
            },
        );
        expect(html).toContain('class="card" style="color:#123;display:flex"');
        expect(html).toContain('<img src="img/eevee.jpg">');
        expect(html).toContain("★ A &amp; B <b>Eevee</b>");
        expect(html).toContain("<span>Bite</span><span>Charm</span>");
    });

    it("filters markup after substitution and treats run text as data", () => {
        const html = sharedTeamHTML(
            "<style>body { display: none }</style><form><input></form><script>ignored</script>" +
                '<article onclick="ignored" style="color: red; background: url(remote)">' +
                '{{nickname}} {{{extraNotes}}} <img src="{{image}}" onerror="ignored"></article>',
            {
                nickname: "{{species}}",
                species: "Eevee",
                image: "https://example.org/a.png",
                extraNotes: "<iframe></iframe><i>Note</i>",
            },
        );
        expect(html).toContain('style="color:red"');
        expect(html).toContain("{{species}} <i>Note</i>");
        expect(html).not.toMatch(
            /ignored|script|<style|onclick|onerror|src=|url\(|form|input|iframe/,
        );
    });

    it("falls back on invalid or excessively repetitive templates", () => {
        expect(sharedTeamHTML("{{#shiny}}broken", {})).toBe("");
        expect(sharedTeamHTML("<script>ignored</script>", {})).toBe("");
        expect(
            sharedTeamHTML("{{#moves}}".repeat(18) + "{{/moves}}".repeat(18), { moves: ["Charm"] }),
        ).toBe("");
    });
});
