import * as React from "react";
import { useDispatch, useSelector } from "store/reactZustand";
import {
    getIconFormeSuffix,
    Forme,
    Species,
    significantGenderDifferenceList,
} from "utils";
import { Gender, GenderElementProps } from "components/Common/Shared";
import { editPokemon, selectPokemon } from "actions";
import { store } from "store";
import {
    ConnectDragSource,
    ConnectDropTarget,
} from "react-dnd";
import { useDrag, useDrop } from "react-dnd";
import { State } from "state";
import { Omit } from "ramda";
import { normalizeSpeciesName } from "utils/getters/normalizeSpeciesName";
import { PokemonImage } from "components/Common/Shared/PokemonImage";
import { ResizedImage } from "components/Common/Shared/ResizedImage";
import { Pokemon } from "models";
import { getAssetUrl } from "utils/assets";

export interface PokemonIconProps {
    /** The id of the Pokemon, used for selection **/
    id?: Pokemon["id"];
    /** The id of the Pokemon **/
    species: Pokemon["species"];
    /** The forme of the Pokemon **/
    forme?: Pokemon["forme"];
    /** The gender of the Pokemon */
    gender?: GenderElementProps;
    customIcon?: Pokemon["customIcon"];
    hidden?: Pokemon["hidden"];
    egg?: Pokemon["egg"];
    position?: Pokemon["position"];
    onClick: () => void;
    selectedId: string | null;
    /** Renders its shiny version if true **/
    shiny?: Pokemon["shiny"];
    status?: Pokemon["status"];
    className?: string;
    style?: React.CSSProperties;
    styles?: State["style"];
    includeTitle?: boolean;

    connectDragSource?: ConnectDragSource;
    connectDropTarget?: ConnectDropTarget;
    canDrop?: boolean;
    isDragging?: boolean;
}

type BasePokemonIconProps = Omit<PokemonIconProps, "onClick" | "selectedId">;

type IconURLArgs = Pick<
    Pokemon,
    "id" | "species" | "forme" | "shiny" | "gender" | "customIcon" | "egg"
>;

export const getCustomIconImageStyle = (
    imageStyle?: React.CSSProperties,
): React.CSSProperties => {
    const iconSize = imageStyle?.width ?? imageStyle?.height ?? "32px";

    return {
        ...imageStyle,
        height: imageStyle?.height ?? iconSize,
        maxWidth: iconSize,
        objectFit: "contain",
        width: iconSize,
    };
};

type PokemonIconDragItem = {
    id?: string | null;
    position?: number | null;
    status?: string | null;
};

export type PokemonIconSwapEdits = {
    targetId: string;
    targetEdits: { position: number; status: string };
    sourceId: string;
    sourceEdits: { position: number; status: string };
};

/**
 * Build the position/status swap for icon-to-icon drops.
 * Returns null when either side is missing id/position/status so we never
 * write `undefined` into persisted Pokémon (which orphans them from boxes).
 */
export function buildPokemonIconSwapEdits(
    dropTarget: PokemonIconDragItem,
    dragItem: PokemonIconDragItem,
): PokemonIconSwapEdits | null {
    const targetId = dropTarget?.id;
    const targetPosition = dropTarget?.position;
    const targetStatus = dropTarget?.status;
    const sourceId = dragItem?.id;
    const sourcePosition = dragItem?.position;
    const sourceStatus = dragItem?.status;

    if (
        targetId == null ||
        sourceId == null ||
        targetId === sourceId ||
        targetPosition == null ||
        sourcePosition == null ||
        targetStatus == null ||
        sourceStatus == null
    ) {
        return null;
    }

    return {
        targetId,
        targetEdits: {
            position: sourcePosition,
            status: sourceStatus,
        },
        sourceId,
        sourceEdits: {
            position: targetPosition,
            status: targetStatus,
        },
    };
}

const usePokemonDrag = (props: BasePokemonIconProps) => {
    const [, dragRef] = useDrag({
        type: "POKEMON_ICON",
        item: {
            id: props.id,
            position: props.position,
            status: props.status,
        },
        collect: (monitor) => ({
            isDragging: monitor.isDragging(),
        }),
        // @TODO: figure out where this piece should go
        // item: () => {
        //     store.dispatch(selectPokemon(props.id!));
        // },
    });

    return dragRef;
};

const usePokemonDrop = (props: BasePokemonIconProps) => {
    const [, dropRef] = useDrop({
        accept: "POKEMON_ICON",
        drop: (item: PokemonIconDragItem) => {
            const swap = buildPokemonIconSwapEdits(
                {
                    id: props.id,
                    position: props.position,
                    status: props.status,
                },
                item,
            );
            if (!swap) {
                return;
            }

            store.dispatch(editPokemon(swap.targetEdits, swap.targetId));
            store.dispatch(editPokemon(swap.sourceEdits, swap.sourceId));
        },
    });

    return dropRef;
};

export const getIconURL = ({
    id,
    species,
    forme,
    shiny,
    gender,
    customIcon,
    egg,
}: IconURLArgs) => {
    const baseURL = "icons/pokemon/";
    const isShiny = shiny ? "shiny" : "regular";
    const isFemaleSpecific =
        significantGenderDifferenceList.includes(species) &&
        Gender.isFemale(gender)
            ? "female/"
            : "";

    if (species === "Egg" || egg) return getAssetUrl(`${baseURL}egg.png`);

    return getAssetUrl(
        `${baseURL}${isShiny}/${isFemaleSpecific}${normalizeSpeciesName(
            species as Species,
        )}${getIconFormeSuffix(forme as keyof typeof Forme)}.png`,
    );
};

export function PokemonIconPlain({
    isDragging,
    canDrop,
    id,
    gender,
    species,
    forme,
    onClick,
    selectedId,
    className,
    shiny,
    egg,
    style,
    customIcon,
    includeTitle,
    imageStyle,
    editorDarkMode,
}: PokemonIconProps & {
    imageStyle?: React.CSSProperties;
    editorDarkMode?: boolean;
}) {
    const isUnknown = normalizeSpeciesName(
        species as Species,
    ) === "unknown";

    return (
        <div
            role="presentation"
            onClick={(e) => {
                e.preventDefault();
                if (onClick) {
                    onClick();
                }
            }}
            id={id}
            title={includeTitle ? species : undefined}
            style={style}
            className={`${id === selectedId ? "pokemon-icon selected" : "pokemon-icon"} ${className || ""} ${isDragging ? "opacity-medium" : ""} ${canDrop ? "droppable" : ""}`}
        >
            {customIcon ? (
                <PokemonImage url={customIcon}>
                    {(image) => (
                        <ResizedImage
                            // Resize custom data, then render it inside the same box as default icons.
                            src={image}
                            width={64}
                            height={64}
                            draggable={false}
                            style={getCustomIconImageStyle(imageStyle)}
                            alt={species}
                        />
                    )}
                </PokemonImage>
            ) : (
                <img
                    draggable={false}
                    style={{
                        ...imageStyle,
                        filter:
                            isUnknown && editorDarkMode
                                ? "invert(100%) drop-shadow(0 0 1px rgba(0, 0, 0, 1))"
                                : undefined,
                    }}
                    alt={species}
                    onError={({ currentTarget }) => {
                        currentTarget.onerror = null; // prevents looping
                        currentTarget.src = getAssetUrl(
                            "icons/pokemon/unknown.png",
                        );
                    }}
                    src={getIconURL({
                        id,
                        species,
                        forme,
                        shiny,
                        gender,
                        egg,
                        customIcon,
                    } as IconURLArgs)}
                />
            )}
        </div>
    );
}

export const PokemonIcon = (props: BasePokemonIconProps) => {
    const { selectedId, style } = useSelector<
        State,
        Pick<State, "selectedId" | "style">
    >((state) => ({ selectedId: state.selectedId, style: state.style }));
    const dispatch = useDispatch();

    const { styles, hidden } = props;
    const dragRef = usePokemonDrag(props);
    const dropRef = usePokemonDrop(props);
    const onClick = () => {
        dispatch(selectPokemon(props.id!));
    };
    const imageStyle = {
        height: "32px",
        maxWidth: "auto",
        imageRendering: styles?.iconRendering,
    };

    return (
        <div ref={(node) => dragRef(dropRef(node))}>
            <PokemonIconPlain
                onClick={onClick}
                imageStyle={imageStyle}
                selectedId={selectedId}
                style={style}
                editorDarkMode={style?.editorDarkMode}
                {...props}
            />
        </div>
    );
};
