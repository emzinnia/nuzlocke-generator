import type { CssNode } from "css-tree";
import parse from "css-tree/parser";
import generate from "css-tree/generator";
import walk from "css-tree/walker";
import createDOMPurify from "dompurify";
import Mustache, { type TemplateSpans } from "mustache";

// Keep the original source for editing. Only render ordinary rules and presentation values.
// In particular, CSS can load resources without a url() (e.g. image-set).
const cssFunctions = new Set([
    "rgb",
    "rgba",
    "hsl",
    "hsla",
    "hwb",
    "lab",
    "lch",
    "oklab",
    "oklch",
    "color",
    "color-mix",
    "light-dark",
    "linear-gradient",
    "radial-gradient",
    "conic-gradient",
    "repeating-linear-gradient",
    "repeating-radial-gradient",
    "repeating-conic-gradient",
    "var",
    "calc",
    "clamp",
    "min",
    "max",
    "repeat",
    "minmax",
    "fit-content",
    "translate",
    "translatex",
    "translatey",
    "translate3d",
    "scale",
    "scalex",
    "scaley",
    "rotate",
    "skew",
    "skewx",
    "skewy",
    "matrix",
    "drop-shadow",
    "blur",
    "brightness",
    "contrast",
    "grayscale",
    "hue-rotate",
    "invert",
    "opacity",
    "saturate",
    "sepia",
    "inset",
    "circle",
    "ellipse",
    "polygon",
    "cubic-bezier",
    "steps",
]);

function allowed(node: CssNode) {
    return !walk.find(
        node,
        (part) =>
            part.type === "Raw" ||
            part.type === "Url" ||
            (part.type === "Function" && !cssFunctions.has(part.name.toLowerCase())),
    );
}

function declarations(block: CssNode) {
    if (block.type !== "Block" && block.type !== "DeclarationList") return "";
    return block.children
        .toArray()
        .filter((node) => node.type === "Declaration" && allowed(node))
        .map((node) => generate(node))
        .join(";");
}

const scope = ":where([data-shared-layout])";

function rules(block: CssNode): string {
    if (block.type !== "StyleSheet" && block.type !== "Block") return "";
    return block.children
        .toArray()
        .map((rule) => {
            if (
                rule.type === "Atrule" &&
                rule.name === "media" &&
                rule.prelude &&
                rule.block &&
                allowed(rule.prelude)
            ) {
                return "@media " + generate(rule.prelude) + "{" + rules(rule.block) + "}";
            }
            if (rule.type !== "Rule" || rule.prelude.type !== "SelectorList") return "";
            const selectors = rule.prelude.children
                .toArray()
                .filter(
                    (selector) =>
                        selector.type === "Selector" &&
                        selector.children.first?.type !== "Combinator" &&
                        allowed(selector),
                )
                .map((selector) => {
                    const text = generate(selector);
                    return scope + " " + (text === ":root" ? ".result" : text);
                });
            const body = declarations(rule.block);
            return selectors.length && body ? selectors.join(",") + "{" + body + "}" : "";
        })
        .join("");
}

export function sharedResultCSS(source: string): string {
    try {
        return rules(parse(source, { parseCustomProperty: true }));
    } catch {
        return "";
    }
}

// Use a dedicated sanitizer so these hooks never affect other application HTML.
const purifier = createDOMPurify(window);
purifier.addHook("uponSanitizeAttribute", (_element, attr) => {
    if (attr.attrName === "style") {
        try {
            attr.attrValue = declarations(
                parse(attr.attrValue, {
                    context: "declarationList",
                    parseCustomProperty: true,
                }),
            );
            attr.keepAttr = !!attr.attrValue;
        } catch {
            attr.keepAttr = false;
        }
    }
    if (attr.attrName === "src") {
        attr.keepAttr = /^\/?(?:img|icons|assets)\/[\w /-]+\.(?:png|jpg|webp|gif)$/i.test(
            attr.attrValue,
        );
    }
});

const componentFields = new Set([
    "genderSymbol",
    "icon",
    "linkedPokemon",
    "itemComponent",
    "pokeballComponent",
    "movesColoredWithClasses",
    "checkpoints",
    "movesColored",
]);

function lookup(view: Record<string, unknown>, key: string): unknown {
    let value: unknown = view;
    for (const field of key.split(".")) {
        if (
            !value ||
            typeof value !== "object" ||
            !Object.prototype.hasOwnProperty.call(value, field)
        )
            return undefined;
        value = value[field];
    }
    return value;
}

// Only read data fields. Do not invoke lambdas or parse a nickname or note as
// another template. Bound sections so repeating lists can't amplify a small link.
function expand(template: string, view: Record<string, unknown>) {
    let budget = 256 * 1024;
    if (template.length > budget) throw new RangeError();
    let html = "";
    function render(tokens: TemplateSpans, context: unknown, depth: number) {
        if (depth > 16 || --budget < 0) throw new RangeError();
        for (const [kind, key, , , children] of tokens) {
            if (--budget < 0) throw new RangeError();
            const value = kind === "text" ? key : key === "." ? context : lookup(view, key);
            if (Array.isArray(children)) {
                const present = Array.isArray(value) ? value.length > 0 : !!value;
                if (kind === "^" && !present) render(children, context, depth + 1);
                if (kind === "#" && present) {
                    for (const item of Array.isArray(value) ? value : [value]) {
                        render(children, item, depth + 1);
                    }
                }
            } else if (kind === "text" || kind === "name" || kind === "&") {
                if (value == null || typeof value === "object") continue;
                const text = String(value);
                const content =
                    kind === "name" && !componentFields.has(key) ? Mustache.escape(text) : text;
                budget -= content.length;
                if (budget < 0) throw new RangeError();
                html += content;
            }
        }
    }
    render(Mustache.parse(template), view, 0);
    return html;
}

// Sanitize after expansion. Values supplied by a shared run are untrusted too.
export function sharedTeamHTML(template: string, view: Record<string, unknown>) {
    try {
        return purifier
            .sanitize(expand(template, view), {
                ALLOWED_TAGS: [
                    "div",
                    "span",
                    "p",
                    "article",
                    "section",
                    "aside",
                    "header",
                    "footer",
                    "h1",
                    "h2",
                    "h3",
                    "h4",
                    "h5",
                    "h6",
                    "strong",
                    "b",
                    "em",
                    "i",
                    "u",
                    "s",
                    "br",
                    "hr",
                    "small",
                    "sub",
                    "sup",
                    "code",
                    "pre",
                    "mark",
                    "time",
                    "ul",
                    "ol",
                    "li",
                    "dl",
                    "dt",
                    "dd",
                    "table",
                    "thead",
                    "tbody",
                    "tr",
                    "th",
                    "td",
                    "figure",
                    "figcaption",
                    "img",
                ],
                ALLOWED_ATTR: [
                    "class",
                    "style",
                    "title",
                    "alt",
                    "width",
                    "height",
                    "src",
                    "colspan",
                    "rowspan",
                ],
                ALLOW_ARIA_ATTR: false,
                ALLOW_DATA_ATTR: false,
            })
            .trim();
    } catch {
        return "";
    }
}
