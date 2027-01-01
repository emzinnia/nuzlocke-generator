type Parsed = {
  error?: string;
  detectedGame?: { name: string };
  detectedSaveFormat?: string;
  activeBase?: number;
  trainer: Record<string, unknown>;
  pokemon: Record<string, unknown>[];
};
export function parseSave(save: Uint8Array, format?: string, fileName?: string, boxes?: { key: number; status: string }[]): Promise<Parsed>;
export function levelFor(dex: number, experience: number): number | undefined;
export function dsPartyMember(bytes: Uint8Array, game: "DP" | "Platinum" | "HGSS" | "BW" | "B2W2"): Record<string, unknown> | null;
