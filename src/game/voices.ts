import type { ShipId } from "./config";

export const PILOT_SHIPS: readonly ShipId[] = ["uk", "us", "de"];
export const CORE_PILOT_LINES = [
  "warning", "pickup", "missile", "down", "speed", "double", "cannon", "option", "shield",
  "yeah", "alright", "fuck", "holy", "locked", "bigdown", "goddamn", "cowdung", "noway",
  "yesway", "yeehaa", "ohno", "fuckyeah",
  // v3.0 Claude Edition: turret pickup, critical-damage shout, boss kill call
  "turret", "kurwa", "enemydown",
] as const;
export const GERMAN_EXTRA_LINES = [
  "teufel", "schweinehund", "schwachsinnige", "nein", "fuehrer", "runterholen", "hilfe", "reich", "laugh",
  "laugh2", "laugh3", "ja", "punkte", "tod", "toeten",
] as const;
// v1.7 random battle shouts and swearing for the British and American crews.
export const SHOUT_LINES = ["shout1", "shout2", "shout3", "shout4", "shout5", "shout6"] as const;
export const SHOUT_TEXT: Record<"uk" | "us", Record<typeof SHOUT_LINES[number], string>> = {
  uk: { shout1: "Take that, Jerry!", shout2: "Bloody hell!", shout3: "Tally ho, chaps!", shout4: "Have some of that, you bastards!", shout5: "Crikey! Smashing!", shout6: "Sod off, you blighters!" },
  us: { shout1: "Eat lead, you sons of bitches!", shout2: "Hot damn!", shout3: "Hell yeah, partner!", shout4: "Shit, that was close!", shout5: "Yippee ki yay!", shout6: "Son of a gun! Get some!" },
};
export const GERMAN_LAUGHS = ["laugh", "laugh2", "laugh3"] as const;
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
  laugh2: "Muahahahaha! Hahahaha!",
  laugh3: "Hehehehe... Hahahahaha!",
  ja: "Jawohl! Ja!",
  punkte: "Punkte! Volltreffer!",
  tod: "Tod! Tod allen Feinden!",
  toeten: "Töten! Töten!",
  turret: "Geschützturm!",
  kurwa: "Kurwa!",
  enemydown: "Enemy down!",
};
