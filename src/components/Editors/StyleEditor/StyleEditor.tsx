import * as React from "react";
import { connect } from "store/reactZustand";

import { editStyle } from "actions";
import {
    capitalize,
    gameOfOriginToColor,
    listOfThemes,
    Game,
    OrientationType,
    Styles as StylesType,
    feature,
} from "utils";
import {
    RadioGroup,
    Radio,
    TextArea,
    Checkbox,
    Button,
    Intent,
    Classes,
    Drawer,
    DrawerSize,
    HTMLSelect,
} from "@blueprintjs/core";
import { State } from "state";
import { BaseEditor } from "components/Editors/BaseEditor/BaseEditor";
import { ColorEdit, rgbaOrHex } from "components/Common/Shared";
import { cx } from "emotion";
import * as Styles from "./styles";
import "./styleEditor.css";
import { ThemeEditor } from "components/Editors/ThemeEditor/ThemeEditor";
import { customCSSGuide as text } from "utils/customCSSGuide";
import ReactMarkdown from "react-markdown";
import { debounce } from "utils/debounce";

type StyleValue = State["style"][keyof State["style"]];
type StyleChangeEvent =
    | React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
    | React.FormEvent<HTMLInputElement>
    | { target: { name?: keyof State["style"]; value: StyleValue } };

const editEvent = (
    e: StyleChangeEvent,
    props: StyleEditorProps,
    name?: keyof State["style"],
    game?: Game,
) => {
    const target = "currentTarget" in e ? e.currentTarget : e.target;
    const propName = name || (target.name as keyof State["style"]);
    props.editStyle({ [propName]: target.value });
    if (propName === "template" && target.value === "Default Light") {
        props.editStyle({ bgColor: "#eeeeee", topHeaderColor: "#dedede" });
    }
    if (propName === "template" && target.value === "Default Dark") {
        props.editStyle({ bgColor: "#383840", topHeaderColor: "#333333" });
    }
    if (propName === "template" && target.value === "Compact with Icons") {
        props.editStyle({ imageStyle: "square" });
    }
    if (propName === "template" && target.value === "Cards") {
        props.editStyle({
            imageStyle: "square",
            movesPosition: "horizontal" as OrientationType,
        });
    }
    if (propName === "template" && target.value === "Hexagons") {
        props.editStyle({
            resultWidth: 1320,
            accentColor: "rgba(0, 0, 0, 0)",
            movesPosition: "horizontal" as OrientationType,
        });
    }
    if (
        (propName === "template" && target.value === "Generations") ||
        target.value === "Generations Classic"
    ) {
        props.editStyle({
            bgColor: game ? gameOfOriginToColor(game) : "",
            minimalBoxedLayout: true,
            // @TODO: only push if resultW/H is lower
            resultHeight: 870,
            resultWidth: 1460,
            movesPosition: "vertical",
        });
    }
};

const editCheckboxEvent = (
    e: React.FormEvent<HTMLInputElement>,
    props: StyleEditorProps,
    name: keyof State["style"],
) => {
    editEvent({ target: { value: e.currentTarget.checked } }, props, name);
};

export interface StyleEditorProps {
    style: StylesType;
    editStyle: editStyle;
    game: State["game"];
}

export interface StyleEditorState {
    isThemeEditorOpen: boolean;
    isCSSGuideOpen: boolean;
}

export const IconsNextToTeamPokemon = (props: StyleEditorProps) => (
    <div className="style-edit">
        <Checkbox
            checked={props.style.iconsNextToTeamPokemon}
            name="iconsNextToTeamPokemon"
            label="Icons Next to Team Pokémon"
            onChange={(e) => editCheckboxEvent(e, props, "iconsNextToTeamPokemon")}
        />
    </div>
);

export const smallItemOptions = ["outer glow", "round", "square", "text"];

export const TextAreaDebounced = ({
    edit,
    props,
    name,
}: {
    edit: typeof editEvent;
    props: StyleEditorProps;
    name: keyof State["style"];
}) => {
    const [value, setValue] = React.useState("");

    const delayedValue = React.useCallback(
        debounce((e: StyleChangeEvent) => edit(e, props, name), 300),
        [props.style[name]],
    );

    const onChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const value = e.currentTarget.value;
        setValue(value);
        delayedValue({ target: { value } });
    };

    React.useEffect(() => {
        setValue(props.style[name] as string);
        return () => delayedValue.cancel();
    }, [delayedValue, props.style[name]]);

    return (
        <TextArea
            id={name}
            onBlur={() => delayedValue.flush()}
            onChange={onChange}
            className={cx("custom-css-input", Classes.FILL)}
            value={value}
            name={name}
        />
    );
};

type ToggleName = {
    [Key in keyof StylesType]: StylesType[Key] extends boolean ? Key : never;
}[keyof StylesType];

function imageWarning({ game, style }: StyleEditorProps) {
    const galar = ["Sword", "Shield"].includes(game.name);
    const noDreamWorld = ["X", "Y", "Sun", "Moon", "Ultra Sun", "Ultra Moon"].includes(game.name);
    if (galar && style.teamImages === "shuffle") {
        return "Shuffle images are not supported for this game";
    }
    if ((galar || noDreamWorld) && style.teamImages === "dream world") {
        return "Dream world images are not supported for this game";
    }
    if (galar && style.teamImages === "tcg") {
        return "TCG images are not fully supported for this game";
    }
    return null;
}

function StyleOptions(props: StyleEditorProps) {
    const { style } = props;
    const warning = imageWarning(props);
    // The vertical result always uses the explicit trainer width and height.
    const verticalTrainer = style.trainerSectionOrientation === "vertical";
    const autoTrainer = !verticalTrainer && style.trainerAuto;
    const toggle = (name: ToggleName, label: string, disabled = false) => (
        <Checkbox
            name={name}
            checked={Boolean(style[name])}
            label={label}
            disabled={disabled}
            onChange={(e) => editCheckboxEvent(e, props, name)}
        />
    );
    const select = (
        name:
            | "template"
            | "itemStyle"
            | "pokeballStyle"
            | "teamImages"
            | "displayRulesLocation"
            | "pokemonBackgroundSource",
        label: string,
        options: (string | [string, string])[],
    ) => (
        <div className="editor-field">
            <label htmlFor={name}>{label}</label>
            <HTMLSelect
                fill
                id={name}
                name={name}
                value={style[name]}
                onChange={(e) => editEvent(e, props, name, props.game.name)}
            >
                {options.map((option) => {
                    const [value, text] =
                        typeof option === "string"
                            ? [option, name === "template" ? option : capitalize(option)]
                            : option;
                    return (
                        <option key={value} value={value}>
                            {text}
                        </option>
                    );
                })}
            </HTMLSelect>
        </div>
    );
    const radio = (
        name: "imageStyle" | "iconRendering" | "trainerSectionOrientation" | "movesPosition",
        label: string,
        options: [string, string][] = [
            ["horizontal", "Horizontal"],
            ["vertical", "Vertical"],
        ],
    ) => (
        <RadioGroup
            className="style-radio"
            label={label}
            selectedValue={
                name === "trainerSectionOrientation" && !verticalTrainer
                    ? "horizontal"
                    : style[name]
            }
            onChange={(e) => editEvent(e, props, name)}
        >
            {options.map(([value, text]) => (
                <Radio key={value} label={text} value={value} />
            ))}
        </RadioGroup>
    );
    const color = (name: "bgColor" | "accentColor" | "topHeaderColor", label: string) => (
        <div className="editor-field">
            <label htmlFor={name}>{label}</label>
            <ColorEdit
                inputId={name}
                name={name}
                value={rgbaOrHex(style[name])}
                onChange={(e) => editEvent(e, props)}
                onColorChange={(value) =>
                    editEvent({ target: { value: rgbaOrHex(value) } }, props, name)
                }
            />
        </div>
    );

    return (
        <>
            <div className="style-fields">
                {select("template", "Template", listOfThemes)}
                <div className="editor-field">
                    <label htmlFor="font">Font Family</label>
                    <input
                        id="font"
                        name="font"
                        value={style.font || ""}
                        onChange={(e) => editEvent(e, props)}
                        className={Classes.INPUT}
                    />
                </div>
            </div>
            <div className="style-dimensions">
                <div className="style-dimension-labels">
                    <strong>Size</strong>
                    <span>Width</span>
                    <span>Height</span>
                </div>
                <div>
                    <span>Result</span>
                    <input
                        aria-label="Result width"
                        name="resultWidth"
                        className={Classes.INPUT}
                        type="number"
                        min="0"
                        step="10"
                        value={style.resultWidth}
                        onChange={(e) => editEvent(e, props)}
                    />
                    <input
                        aria-label="Result height"
                        name="resultHeight"
                        className={Classes.INPUT}
                        type="number"
                        min="0"
                        step="10"
                        disabled={style.useAutoHeight}
                        value={style.resultHeight}
                        onChange={(e) => editEvent(e, props)}
                    />
                    {toggle("useAutoHeight", "Auto Height")}
                </div>
                <div>
                    <span>Trainer</span>
                    <input
                        aria-label="Trainer width"
                        name="trainerWidth"
                        className={Classes.INPUT}
                        value={style.trainerWidth}
                        disabled={autoTrainer}
                        onChange={(e) => editEvent(e, props)}
                    />
                    <input
                        aria-label="Trainer height"
                        name="trainerHeight"
                        className={Classes.INPUT}
                        value={style.trainerHeight}
                        disabled={autoTrainer}
                        onChange={(e) => editEvent(e, props)}
                    />
                    <Checkbox
                        checked={autoTrainer}
                        name="trainerAuto"
                        disabled={verticalTrainer}
                        title={verticalTrainer ? "Vertical trainers use a fixed size" : undefined}
                        label="Auto Size"
                        onChange={(e) => editCheckboxEvent(e, props, "trainerAuto")}
                    />
                </div>
            </div>
            <div className="style-radios">
                {radio("trainerSectionOrientation", "Trainer Section Position")}
                {radio("movesPosition", "Moves Position")}
            </div>

            <h5>Colors and background</h5>
            <div className="style-colors">
                {color("bgColor", "Background")}
                {color("accentColor", "Accent")}
                {color("topHeaderColor", "Header")}
            </div>
            <div className="style-background">
                <div className="editor-field">
                    <label htmlFor="backgroundImage">Background Image</label>
                    <input
                        id="backgroundImage"
                        name="backgroundImage"
                        className={Classes.INPUT}
                        value={style.backgroundImage}
                        onChange={(e) => editEvent(e, props)}
                    />
                </div>
                {toggle("tileBackground", "Tile")}
            </div>
            <div className="style-background">
                {select("pokemonBackgroundSource", "Pokémon Backgrounds", [
                    ["auto", "Use game origin settings"],
                    ["accent", "Accent Color"],
                    ["game-origin", "Game Origin"],
                    ["type", "Pokémon Types"],
                ])}
                {toggle("displayGameOriginForBoxedAndDead", "Display Game Origin")}
            </div>
            <div className="style-options">
                {toggle(
                    "displayBackgroundInsteadOfBadge",
                    "Box color instead of badge",
                    !style.displayGameOriginForBoxedAndDead,
                )}
                {toggle(
                    "displayTeamBackgroundInsteadOfBadge",
                    "Team color instead of badge",
                    !style.displayGameOriginForBoxedAndDead,
                )}
            </div>

            <h5>Pokémon images</h5>
            <div className="style-fields">
                {select("itemStyle", "Item Style", smallItemOptions)}
                {select("pokeballStyle", "Poké Ball Style", smallItemOptions)}
                {select("teamImages", "Team Images", [
                    "standard",
                    "sugimori",
                    "dream world",
                    "shuffle",
                    ["tcg", "TCG"],
                ])}
                <div className="editor-field">
                    <label htmlFor="boxedPokemonPerLine">Boxed Pokémon per line</label>
                    <input
                        id="boxedPokemonPerLine"
                        name="boxedPokemonPerLine"
                        className={Classes.INPUT}
                        onChange={(e) => editEvent(e, props)}
                        value={style.boxedPokemonPerLine}
                        type="number"
                        min="1"
                        step="1"
                        max="20"
                    />
                </div>
            </div>
            {warning && <div className={cx(Classes.CALLOUT, Classes.INTENT_DANGER)}>{warning}</div>}
            <div className="style-radios">
                {radio("imageStyle", "Image Style", [
                    ["round", "Round"],
                    ["square", "Square"],
                ])}
                {radio("iconRendering", "Icon Rendering", [
                    ["pixelated", "Pixelated"],
                    ["auto", "Automatic"],
                ])}
            </div>
            <div className="style-options">
                {toggle("spritesMode", "Sprites Mode")}
                {toggle("scaleSprites", "Scale Sprites")}
                {toggle("useSpritesForChampsPokemon", "Sprites for Champs")}
                {toggle("teamPokemonBorder", "Team gradients")}
                {toggle("grayScaleDeadPokemon", "Grayscale dead Pokémon")}
                {toggle("sortDeadPokemonByDeathTimestamp", "Sort by death order")}
            </div>

            <h5>Layout and visibility</h5>
            <div className="style-options">
                {toggle("minimalTeamLayout", "Minimal Team Layout")}
                {toggle("minimalBoxedLayout", "Minimal Boxed Layout")}
                {toggle("minimalDeadLayout", "Minimal Dead Layout")}
                {toggle("minimalChampsLayout", "Minimal Champs Layout")}
                {toggle("displayBadges", "Display Badges")}
                {toggle("showPokemonMoves", "Show Pokémon Moves")}
                {toggle("usePokemonGBAFont", "Use Pokémon GBA Font")}
                {toggle("oldMetLocationFormat", "Old Met Location Format")}
                {toggle("displayRules", "Display Nuzlocke Rules")}
                {toggle("displayExtraData", "Display extra save data")}
            </div>
            <div className="style-fields">
                {select("displayRulesLocation", "Rules Location", [
                    ["inside trainer section", "Inside trainer section"],
                    "bottom",
                    "top",
                ])}
                <div className="editor-field">
                    <label htmlFor="linkedPokemonText">Linked Pokémon Text</label>
                    <input
                        id="linkedPokemonText"
                        name="linkedPokemonText"
                        className={Classes.INPUT}
                        value={style.linkedPokemonText}
                        onChange={(e) => editEvent(e, props)}
                    />
                </div>
            </div>
        </>
    );
}

export class StyleEditorBase extends React.Component<StyleEditorProps, StyleEditorState> {
    public state = {
        isThemeEditorOpen: false,
        showChromePicker: false,
        isCSSGuideOpen: false,
    };
    private toggleThemeEditor = () =>
        this.setState({ isThemeEditorOpen: !this.state.isThemeEditorOpen });
    private toggleCSSGuide = () => this.setState({ isCSSGuideOpen: !this.state.isCSSGuideOpen });
    public render() {
        const props: StyleEditorProps = this.props;
        return (
            <BaseEditor
                icon="style"
                name="Style"
                action={
                    feature.themeEditing && (
                        <Button onClick={this.toggleThemeEditor} intent={Intent.PRIMARY} minimal>
                            Edit Theme
                        </Button>
                    )
                }
            >
                {feature.themeEditing ? (
                    <Drawer
                        isOpen={this.state.isThemeEditorOpen}
                        onClose={this.toggleThemeEditor}
                        size={DrawerSize.LARGE}
                        title="Theme Editor"
                        icon="style"
                        className={cx(Styles.dialog, {
                            [Classes.DARK]: props.style.editorDarkMode,
                        })}
                    >
                        <ThemeEditor />
                    </Drawer>
                ) : null}
                <Drawer
                    isOpen={this.state.isCSSGuideOpen}
                    onClose={this.toggleCSSGuide}
                    size={DrawerSize.LARGE}
                    title="CSS Guide"
                    icon="style"
                    className={cx(
                        Styles.dialog,
                        {
                            [Classes.DARK]: props.style.editorDarkMode,
                        },
                        "release-notes-wrapper",
                    )}
                >
                    <ReactMarkdown>{text}</ReactMarkdown>
                </Drawer>
                <StyleOptions {...props} />
                <div className="custom-css-input-wrapper">
                    <label
                        htmlFor="customCSS"
                        className={cx(Classes.LABEL, "flex", "justify-between")}
                    >
                        <span>Custom CSS</span>
                        {feature.themeEditing && (
                            <Button minimal intent={Intent.PRIMARY} onClick={this.toggleCSSGuide}>
                                Check out the CSS Guide!
                            </Button>
                        )}
                    </label>
                    <TextAreaDebounced name="customCSS" props={props} edit={editEvent} />
                </div>

                {feature.resultv2 && (
                    <div className="custom-css-input-wrapper">
                        <label htmlFor="customTeamHTML" className={Classes.LABEL}>
                            Custom Team HTML {/*<a href=''>Check out Layout Guide</a>*/}
                        </label>
                        <TextAreaDebounced name="customTeamHTML" props={props} edit={editEvent} />
                    </div>
                )}
            </BaseEditor>
        );
    }
}

export const StyleEditor = connect(
    (state: Pick<State, keyof State>) => ({
        style: state.style,
        game: state.game,
    }),
    {
        editStyle,
    },
)(StyleEditorBase);
