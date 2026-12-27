import { GenderElementProps } from "components/Common/Shared";
import { Checkpoints } from "reducers/checkpoints";
import { Types, Game, Forme } from "utils";

export interface Pokemon {
    id: string;
    species: string;
    nickname?: string;
    status?: string;
    level?: number;
    gender?: GenderElementProps;
    met?: string;
    metLevel?: number;
    nature?: string;
    characteristic?: string;
    ability?: string;
    moves?: string[];
    causeOfDeath?: string;
    deathTimestamp?: string | number;
    forme?: Forme | string;
    item?: string;
    types?: [Types, Types];
    typesOverridden?: boolean;
    teraType?: Types;
    customImage?: string;
    customIcon?: string;
    customItemImage?: string;
    customItemImageScale?: number | string;
    shiny?: boolean;
    badges?: string[];
    num?: string;
    position?: number;
    wonderTradedFor?: string;
    mvp?: boolean;
    gameOfOrigin?: Game;
    egg?: boolean;
    hidden?: boolean;
    staticEncounter?: boolean;
    extraData?: object;
    pokeball?: string;
    notes?: string;
    extraNotes?: string;
    linkedTo?: Pokemon["id"] | null;
    checkpoints?: Checkpoints;
    gift?: boolean;
    /* @deprecated */
    champion?: boolean;
    alpha?: boolean;
}

// We export a non-type version when we need all the keys easily
export const PokemonKeys: Pokemon = {
    id: "",
    species: "",
    nickname: "",
    status: "",
    level: 0,
    gender: "f",
    met: "",
    metLevel: 0,
    nature: "",
    characteristic: "",
    ability: "",
    moves: [],
    causeOfDeath: "",
    deathTimestamp: undefined,
    forme: "Normal" as Forme,
    item: "",
    types: [Types.Normal, Types.Normal],
    typesOverridden: undefined,
    teraType: Types.Normal,
    customImage: "",
    customIcon: "",
    customItemImage: "",
    customItemImageScale: 100,
    shiny: false,
    champion: false,
    badges: [],
    num: "",
    position: 0,
    wonderTradedFor: "",
    mvp: false,
    gameOfOrigin: "Red",
    egg: false,
    hidden: false,
    staticEncounter: false,
    extraData: {},
    pokeball: "None",
    notes: "",
    extraNotes: "",
    checkpoints: [],
    gift: false,
    linkedTo: null,
    alpha: undefined,
};
