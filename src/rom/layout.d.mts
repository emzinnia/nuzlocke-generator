import type { Frame } from "../tracking/frame.ts";

export type ByteField = { at: number; width: number; mask?: number };
export type SlotField = "id" | "species" | "level" | "owner" | "hp" | "maxHp" | "item" | "move1" | "move2" | "move3" | "move4";
export type PartyLayout = {
  format: "nuzlocke.layout"; schema: 1; name: string; version: string;
  platform: "GB" | "GBC" | "GBA" | "DS" | "Other"; source: "file" | "ewram" | "iwram"; address?: number; code?: string; bytes: number; order: "le" | "be";
  check?: ByteField & { value: number }; count: ByteField; trainer?: ByteField; badges?: ByteField;
  start: number; stride: number; limit: number; boxes?: { start: number; slots: number };
  fields: Partial<Record<SlotField, ByteField>> & Record<"id" | "species" | "level", ByteField>;
  species: Record<number, string | { name: string; form: string }>;
  moves?: Record<number, string>; items?: Record<number, string>;
};
export type MemoryLayout = PartyLayout & { platform: "GBA"; source: "ewram" | "iwram"; address: number; code: string };
export type LayoutSample = {
  layout: PartyLayout; frame: Frame; trainerId?: string;
  fields: { name: string; at: number; hex: string; value: number }[];
};
export const layoutFormat: { format: "nuzlocke.layout"; schema: 1; maxBytes: number; maxSample: number; maxSlots: number; maxParty: number;
  maxWindow: number; regions: Record<"ewram" | "iwram", readonly [number, number]> };
export function exampleLayout(): PartyLayout;
export function exampleMemoryLayout(): MemoryLayout;
export function memoryLayout(input: unknown): MemoryLayout;
export function decodeWindow(packet: unknown, input: unknown): LayoutSample;
export function exampleSample(): Uint8Array;
export function checkLayout(input: unknown): PartyLayout;
export function decodeLayout(bytes: Uint8Array, input: unknown): LayoutSample;
