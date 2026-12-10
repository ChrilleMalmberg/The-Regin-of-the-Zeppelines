import type { ShipId } from "./config";

export const PILOT_SHIPS: readonly ShipId[] = ["uk", "us", "de"];
export const PILOT_LINES = [
  "warning", "pickup", "missile", "down", "speed", "double", "cannon", "option", "shield",
  "yeah", "alright", "fuck", "holy", "locked", "bigdown", "goddamn", "cowdung", "noway",
  "yesway", "yeehaa", "ohno", "fuckyeah",
] as const;
export type PilotLine = typeof PILOT_LINES[number];
export const PILOT_ACCENTS: Record<ShipId, string> = { uk: "British", us: "Texas", de: "German" };
