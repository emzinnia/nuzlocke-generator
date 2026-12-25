import { journeyFor, teamAt as teamFor, validEntry as validFor, type Entry } from "../journey.ts";

// Red's own tables, for its battle data and strict editing.
export const red = journeyFor("red");
export const { encounters, fights: trainers, steps, starters, badges } = red;
export const teamAt = (step: string, starter?: string) => teamFor(red, step, starter);
export const validEntry = (e: Entry) => validFor(e, "red");
