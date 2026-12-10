import type { ShipId } from "./config";

export const PILOT_SHIPS: readonly ShipId[] = ["uk", "us", "de"];
export const CORE_PILOT_LINES = [
  "warning", "pickup", "missile", "down", "speed", "double", "cannon", "option", "shield",
  "yeah", "alright", "fuck", "holy", "locked", "bigdown", "goddamn", "cowdung", "noway",
  "yesway", "yeehaa", "ohno", "fuckyeah",
] as const;
export const GERMAN_EXTRA_LINES = [
  "teufel", "schweinehund", "schwachsinnige", "nein", "fuehrer", "runterholen", "hilfe", "reich", "laugh",
] as const;
export const PILOT_LINES = [...CORE_PILOT_LINES, ...GERMAN_EXTRA_LINES] as const;
export type PilotLine = typeof PILOT_LINES[number];
export const PILOT_ACCENTS: Record<ShipId, string> = { uk: "British", us: "Texas", de: "German" };

// Every German zeppelin radio clip is spoken in German, unlike the other national crews.
export const GERMAN_PILOT_LINES: Record<PilotLine, string> = {
  warning: "Achtung! Treffer!",
  pickup: "Aufrüstung!",
  missile: "Rakete!",
  down: "Feind abgeschossen!",
  speed: "Geschwindigkeit!",
  double: "Doppelfeuer!",
  cannon: "Kanone!",
  option: "Begleiter!",
  shield: "Schild!",
  yeah: "Ja!",
  alright: "In Ordnung!",
  fuck: "Scheiße!",
  holy: "Heilige Scheiße!",
  locked: "Ziel erfasst!",
  bigdown: "Der große Bastard ist erledigt!",
  goddamn: "Verdammt!",
  cowdung: "Heiliger Kuhmist!",
  noway: "Unmöglich!",
  yesway: "Doch!",
  yeehaa: "Jawohl!",
  ohno: "Oh nein!",
  fuckyeah: "Scheiße, ja!",
  teufel: "Geh zum Teufel!",
  schweinehund: "Der Schweinehund!",
  schwachsinnige: "Der Schwachsinnige!",
  nein: "Nein!",
  fuehrer: "Für den Führer!",
  runterholen: "Sich einen runterholen!",
  hilfe: "Hilfe!",
  reich: "Alles für das Reich!",
  laugh: "Ha! Ha! Ha! Ha! Haaa!",
};
