import * as React from "react";
import { useSelector, useDispatch, useStore } from "store/reactZustand";

import {
    matchSpeciesToTypes,
    Generation,
    getGameGeneration,
    getTypeHistory,
    normalizeFormeKey,
    getMoveType,
    formatBallText,
    typeToColor,
    getContrastColor,
    movesByType,
    matchNatureToToxtricityForme,
    Species,
    listOfPokemon,
    normalizePokeballName,
    getAssetUrl,
} from "utils";
import { editPokemon } from "actions";

import { ErrorBoundary } from "components/Common/Shared";

import { Classes, TextArea, HTMLSelect } from "@blueprintjs/core";
import { State } from "state";
import { Pokemon } from "models";
import { cx } from "emotion";
import { debounce } from "utils/debounce";
import { useMemo } from "react";

const MAX_MOVE_SLOTS = 4;

type PokemonInputValue =
    | Pokemon[keyof Pokemon]
    | string
    | number
    | boolean
    | null
    | undefined;
type PokemonEditDraft = Partial<Pokemon> & Record<string, PokemonInputValue>;
type SelectOption = string | { key: string; value: string | null };

interface CurrentPokemonInputProps {
    labelName: string;
    inputId?: string;
    inputName: string;
    type:
        | "number"
        | "text"
        | "select"
        | "checkbox"
        | "double-select"
        | "moves"
        | "textArea"
        | "autocomplete"
        | "rich-text";
    value: PokemonInputValue;
    placeholder?: string;
    min?: string | number;
    max?: string | number;
    step?: string | number;
    transform?: (v: PokemonInputValue) => string;
    disabled?: boolean;
    options?: SelectOption[];
    pokemon?: Pokemon;
    usesKeyValue?: boolean;
    className?: string;
    items?: string[];
    rightElement?: React.ReactNode;
    key: string;
}
interface ChangeArgs {
    inputName: CurrentPokemonInputProps["inputName"];
    generation?: Generation;
    position?: number;
    value?: PokemonInputValue;
    pokemon?: Pokemon;
    edit: PokemonEditDraft;
}

export const createEdit = ({ inputName, value, pokemon, edit, generation }: ChangeArgs) => {
    if (inputName === "types" && pokemon && edit.types) {
        const { species, forme } = pokemon;
        if (!getTypeHistory(species, normalizeFormeKey(forme))) return edit;
        // A user can intentionally choose another generation's defaults.
        // Returning to this game's pair re-enables automatic type changes.
        const [primary, secondary] = matchSpeciesToTypes(species as Species, forme, generation);
        const manual = edit.types[0] !== primary || edit.types[1] !== secondary;
        return { ...edit, typesOverridden: manual || undefined };
    }
    if (inputName === "species") {
        const species = edit["species"];
        return {
            ...edit,
            typesOverridden: undefined,
            types:
                typeof species === "string"
                    ? matchSpeciesToTypes(species as Species, pokemon?.forme, generation)
                    : pokemon?.types,
        };
    } else if (inputName === "nature" && pokemon?.species === "Toxtricity") {
        return {
            ...edit,
            forme:
                typeof value === "string"
                    ? matchNatureToToxtricityForme(
                          value as Parameters<
                              typeof matchNatureToToxtricityForme
                          >[0],
                      )
                    : pokemon.forme,
        };
    } else if (inputName === "forme") {
        if (
            pokemon?.species &&
            !listOfPokemon.includes(pokemon.species as Species)
        ) {
            return edit;
        }

        return {
            ...edit,
            typesOverridden: undefined,
            types:
                pokemon && typeof value === "string"
                    ? matchSpeciesToTypes(pokemon.species as Species, value, generation)
                    : pokemon?.types,
        };
    }

    return edit;
};

export type InputTypesFromState = Partial<
    Pick<State, "selectedId" | "customMoveMap" | "customTypes">
>;
export type InputTypesFromActions = Record<string, never>;
export type InputTypesFromInternalState = {
    setEdit: React.Dispatch<React.SetStateAction<PokemonEditDraft>>;
    edit: PokemonEditDraft;
    onChange: (event: React.ChangeEvent<HTMLElement>) => void;
};
export type PokemonInputProps = CurrentPokemonInputProps &
    InputTypesFromState &
    InputTypesFromInternalState;

export const renderItems = (
    visibleItems: string[] | undefined,
    setSelectedItem: React.Dispatch<React.SetStateAction<string | undefined>>,
    selectedItem: string | undefined,
) =>
    visibleItems?.map((v, i) => {
        return (
            <li
                key={i}
                onClick={(_e) => setSelectedItem(v)}
                style={v === selectedItem ? { color: "lightblue" } : {}}
            >
                {v}
            </li>
        );
    });

export function PokemonAutocompleteInput({
    inputId,
    className,
    placeholder,
    inputName,
    edit,
    disabled,
    setEdit,
    items,
}: PokemonInputProps) {
    const [isOpen, setIsOpen] = React.useState(false);
    const [visibleItems, setVisibleItems] = React.useState(items);
    const [selectedItem, setSelectedItem] = React.useState<string>();
    const handleKeyDown = () => {};
    const closeList = () => setIsOpen(false);
    const openList = () => setIsOpen(true);

    return (
        <>
            <input
                id={inputId}
                autoComplete="off"
                className={cx(Classes.INPUT, className)}
                onKeyDown={handleKeyDown}
                onFocus={openList}
                onChange={closeList}
                placeholder={placeholder}
                name={inputName}
                type="text"
                value={String(edit[inputName] ?? "")}
                disabled={disabled}
                onInput={(e) => {
                    setEdit({ [inputName]: e.currentTarget.value });
                    setVisibleItems(
                        items?.filter((item) =>
                            item
                                .toLowerCase()
                                .includes(e.currentTarget.value.toLowerCase()),
                        ),
                    );
                }}
            />
            {isOpen ? (
                <ul className="autocomplete-items has-nice-scrollbars">
                    {renderItems(visibleItems, setSelectedItem, selectedItem)}
                </ul>
            ) : null}
        </>
    );
}

export function PokemonTextInput({
    inputId,
    inputName,
    type,
    placeholder,
    disabled,
    edit,
    setEdit,
    onChange,
    items,
}: PokemonInputProps) {
    const listId = items?.length ? `${inputName}-options` : undefined;

    return (
        <>
            <input
                id={inputId}
                onChange={onChange}
                onInput={(e) => setEdit({ [inputName]: e.currentTarget.value })}
                type={type}
                name={inputName}
                value={String(edit[inputName] ?? "")}
                placeholder={placeholder}
                disabled={disabled}
                list={listId}
                className={cx(Classes.INPUT, disabled && Classes.TEXT_MUTED)}
            />
            {listId ? (
                <datalist id={listId}>
                    {items?.map((item) => <option key={item} value={item} />)}
                </datalist>
            ) : null}
        </>
    );
}

export function PokemonTextAreaInput({
    inputId,
    inputName,
    placeholder,
    disabled,
    onChange,
    setEdit,
    edit,
}: PokemonInputProps) {
    return (
        <TextArea
            id={inputId}
            onChange={onChange}
            onInput={(e) => setEdit({ [inputName]: e.currentTarget.value })}
            name={inputName}
            value={String(edit[inputName] ?? "")}
            placeholder={placeholder}
            disabled={disabled}
            style={{ width: "100%" }}
            className={
                disabled
                    ? `${Classes.DISABLED} ${Classes.TEXT_MUTED} ${Classes.FILL}`
                    : ""
            }
        />
    );
}

export function PokemonNumberInput({
    inputId,
    inputName,
    type,
    placeholder,
    disabled,
    min,
    max,
    step,
    onChange,
    setEdit,
    edit,
}: PokemonInputProps) {
    return (
        <input
            id={inputId}
            className={Classes.INPUT}
            onChange={onChange}
            onInput={(e) => setEdit({ [inputName]: e.currentTarget.value })}
            type={type}
            name={inputName}
            value={String(edit[inputName] ?? "")}
            placeholder={placeholder}
            disabled={disabled}
            min={min}
            max={max}
            step={step}
        />
    );
}

export function PokemonSelectInput({
    inputId,
    inputName,
    value,
    usesKeyValue,
    options,
    onChange,
    setEdit,
}: PokemonInputProps) {
    const normalizedValue =
        inputName === "pokeball" && typeof value === "string"
            ? normalizePokeballName(value)
            : value;
    const normalizedPokeball =
        typeof normalizedValue === "string" ? normalizedValue : undefined;

    const _pokeball =
        inputName === "pokeball" &&
        normalizedPokeball &&
        normalizedPokeball !== "None" ? (
            <img
                style={{ position: "absolute" }}
                alt={normalizedPokeball}
                src={getAssetUrl(
                    `icons/pokeball/${formatBallText(normalizedPokeball)}.png`,
                )}
            />
        ) : null;

    return (
        <HTMLSelect
            id={inputId}
            fill
            onChange={(e) => {
                onChange(e);
                setEdit({ [inputName]: e.currentTarget.value });
            }}
            value={String(normalizedValue ?? "")}
            name={inputName}
        >
            {!usesKeyValue
                ? options
                    ? options.map((item, index) => (
                          <option key={index}>
                              {typeof item === "string" ? item : item.key}
                          </option>
                      ))
                    : null
                : options?.map((item, index) =>
                      typeof item === "string" ? (
                          <option value={item} key={index}>
                              {item}
                          </option>
                      ) : (
                          <option value={item.value ?? undefined} key={index}>
                              {item.key}
                          </option>
                      ),
                  )}
        </HTMLSelect>
    );
}

export function PokemonDoubleSelectInput({
    inputId,
    inputName,
    value,
    type,
    usesKeyValue,
    options,
    placeholder,
    onChange,
    edit,
    setEdit,
}: PokemonInputProps) {
    // Ensure we have a valid array - fallback to default types if not
    const currentEditValue = edit[inputName];
    const editValueSource = Array.isArray(currentEditValue)
        ? currentEditValue
        : Array.isArray(value)
          ? value
          : ["Normal", "Normal"];
    const editValue = editValueSource.map(String);
    const renderOption = (item: SelectOption, index: number) => {
        const optionValue = typeof item === "string" ? item : item.value ?? item.key;
        const label = typeof item === "string" ? item : item.key;
        return (
            <option value={optionValue} key={index}>
                {label}
            </option>
        );
    };

    const onSelect = React.useMemo(
        () => (position: number) => (e: React.ChangeEvent<HTMLSelectElement>) => {
            onChange(e);
            const newEdit = [...editValue];
            newEdit[position] = e.currentTarget.value;
            setEdit({ [inputName]: newEdit });
        },
        [inputName, editValue],
    );

    return (
        <span className="double-select-wrapper">
            <HTMLSelect
                id={inputId}
                aria-label="Primary type"
                onChange={onSelect(0)}
                value={editValue[0]}
                name={inputName}
            >
                {options
                    ? options.map(renderOption)
                    : null}
            </HTMLSelect>
            <HTMLSelect
                aria-label="Secondary type"
                onChange={onSelect(1)}
                value={editValue[1] ?? editValue[0]}
                name={inputName}
            >
                {options
                    ? options.map(renderOption)
                    : null}
            </HTMLSelect>
        </span>
    );
}

export function PokemonCheckboxInput({
    labelName,
    inputName,
    type,
    onChange,
    edit,
    setEdit,
}: PokemonInputProps) {
    return (
        <label className={cx(Classes.CONTROL, Classes.CHECKBOX)}>
            <input
                onChange={(e) => {
                    onChange(e);
                    setEdit({ [inputName]: e.currentTarget.checked });
                }}
                checked={Boolean(edit[inputName])}
                type={type}
                name={inputName}
            />
            <span className={Classes.CONTROL_INDICATOR} />
            {labelName}
        </label>
    );
}

export function PokemonMoveInput({
    value,
    customTypes,
    customMoveMap,
    selectedId,
}: PokemonInputProps) {
    const dispatch = useDispatch();
    const getCustomMoveType = useMemo(
        () => (v: string) => customMoveMap?.find((m) => m?.move === v)?.type,
        [customMoveMap],
    );
    const values = Array.isArray(value) ? value.map(String) : [];
    const moveSuggestionListId = `move-suggestions-${selectedId || "pokemon"}`;
    const moveSuggestions = useMemo(() => {
        const standardMoves = Object.values(movesByType).flat();
        const customMoves =
            customMoveMap
                ?.map((move) => move?.move)
                .filter((move): move is string => Boolean(move)) ?? [];

        return Array.from(new Set([...standardMoves, ...customMoves])).sort(
            (a, b) => a.localeCompare(b),
        );
    }, [customMoveMap]);

    const slotValues = Array.from(
        { length: MAX_MOVE_SLOTS },
        (_, index) => values[index] ?? "",
    );
    const getMoveColor = (move: string) => {
        if (!move.trim()) return undefined;

        return (
            typeToColor(
                (getCustomMoveType(move) ||
                    getMoveType(move.trim())) as Parameters<
                    typeof typeToColor
                >[0],
                customTypes,
            ) || undefined
        );
    };
    const updateMoveSlot =
        (index: number) => (event: React.ChangeEvent<HTMLInputElement>) => {
            const moves = setMoveAtSlot(values, index, event.currentTarget.value);
            if (selectedId) {
                dispatch(editPokemon({ moves }, selectedId));
            }
        };

    return (
        <ErrorBoundary>
            <div className="pokemon-move-slots">
                <datalist id={moveSuggestionListId}>
                    {moveSuggestions.map((move) => <option key={move} value={move} />)}
                </datalist>
                {slotValues.map((move, index) => {
                    const background = getMoveColor(move);
                    const color = background
                        ? getContrastColor(background)
                        : undefined;

                    return (
                        <input
                            key={index}
                            aria-label={`Move ${index + 1}`}
                            className={Classes.INPUT}
                            name={`move-${index + 1}`}
                            list={moveSuggestionListId}
                            onChange={updateMoveSlot(index)}
                            placeholder={`Move ${index + 1}`}
                            style={{
                                background,
                                color,
                                minWidth: 0,
                            }}
                            value={move}
                        />
                    );
                })}
            </div>
        </ErrorBoundary>
    );
}

export const setMoveAtSlot = (
    moves: string[],
    slot: number,
    value: string,
) => {
    const nextMoves = Array.from(
        { length: MAX_MOVE_SLOTS },
        (_, index) => moves[index] ?? "",
    );
    nextMoves[slot] = value;

    while (nextMoves.length && nextMoves[nextMoves.length - 1].trim() === "") {
        nextMoves.pop();
    }

    return nextMoves;
};

export function CurrentPokemonInput(props: CurrentPokemonInputProps) {
    const { inputName, value, className, type } = props;
    const inputId = React.useId();
    const selectedId = useSelector<State, State["selectedId"]>(
        (state) => state.selectedId,
    );
    const customMoveMap = useSelector<State, State["customMoveMap"]>(
        (state) => state.customMoveMap,
    );
    const _customTypes = useSelector<State, State["customTypes"]>(
        (state) => state.customTypes,
    );
    const { dispatch, getState } = useStore();

    const [edit, setEdit] = React.useState({ [inputName]: value });
    const draft = React.useRef({ edit, pokemon: props.pokemon });
    draft.current = { edit, pokemon: props.pokemon };
    const onChange = useMemo(
        () => debounce(() => {
            const { edit, pokemon } = draft.current;
            const changes = createEdit({
                inputName, value: edit[inputName], edit, pokemon,
                generation: getGameGeneration(getState().game.name),
            });
            dispatch(editPokemon(changes, selectedId));
        }, 300),
        [dispatch, getState, inputName, selectedId],
    );
    React.useEffect(() => {
        setEdit({ [inputName]: value });
        return () => onChange.cancel();
    }, [inputName, value, onChange]);

    if (!selectedId) return null;

    const control = getInput({
        ...props,
        inputId,
        selectedId,
        onChange,
        setEdit,
        edit,
        customMoveMap,
    });
    return (
        <div
            onBlur={() => onChange.flush()}
            className={cx(
                "current-pokemon-input-wrapper",
                "editor-field",
                `current-pokemon-${type}`,
                `current-pokemon-${inputName}`,
                type === "autocomplete" && "autocomplete",
                className,
            )}
        >
            {type !== "checkbox" && type !== "moves" && (
                <label htmlFor={inputId}>{props.labelName}</label>
            )}
            {props.rightElement ? (
                <div className="pokemon-image-field">
                    {control}
                    {props.rightElement}
                </div>
            ) : control}
        </div>
    );
}

export function getInput(props: PokemonInputProps) {
    switch (props.type) {
        case "text":
            return <PokemonTextInput {...props} />;
        case "textArea":
            return <PokemonTextAreaInput {...props} />;
        case "select":
            return <PokemonSelectInput {...props} />;
        case "checkbox":
            return <PokemonCheckboxInput {...props} />;
        case "moves":
            return <PokemonMoveInput {...props} />;
        case "number":
            return <PokemonNumberInput {...props} />;
        case "double-select":
            return <PokemonDoubleSelectInput {...props} />;
        case "autocomplete":
            return <PokemonAutocompleteInput {...props} />;
        default:
            return "No input for this type exists.";
    }
}
