// CSSTree's smaller entry points share types with the full package.
declare module "css-tree/parser" {
    export { parse as default } from "css-tree";
}
declare module "css-tree/generator" {
    export { generate as default } from "css-tree";
}
declare module "css-tree/walker" {
    import { find } from "css-tree";
    const walk: { find: typeof find };
    export default walk;
}
