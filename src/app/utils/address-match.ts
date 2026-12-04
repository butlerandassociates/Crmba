// Match a trip address (from a mileage tracker, e.g. "104 Chestnut Drive Northwest, Madison, AL 35758, USA") to a
// client's saved address (typed by hand, e.g. "104 Chestnut Dr NW Madison AL"). Jonathan, Dec 6 2026: "I'm not sure
// that it's reading and auto-applying client names by detecting addresses. It should be reading ALL clients".
//
// The old rule needed the client's whole street text to appear letter for letter in the destination, so "Dr" never
// matched "Drive", an address typed without commas never matched, and so on. Now both sides are normalised and
// compared as: same house number + same street name (the street type and direction may be written either way).

const WORDS: Record<string, string> = {
  street: "st", drive: "dr", road: "rd", avenue: "ave", av: "ave", boulevard: "blvd", lane: "ln", court: "ct",
  circle: "cir", place: "pl", highway: "hwy", parkway: "pkwy", terrace: "ter", trail: "trl", square: "sq",
  point: "pt", pointe: "pt", crossing: "xing", cove: "cv", run: "run", way: "way", ridge: "rdg",
  north: "n", south: "s", east: "e", west: "w", northwest: "nw", northeast: "ne", southwest: "sw", southeast: "se",
  mount: "mt", saint: "st",
};
const STREET_TYPES = new Set(["st", "dr", "rd", "ave", "blvd", "ln", "ct", "cir", "pl", "hwy", "pkwy", "ter", "trl", "sq", "pt", "xing", "cv", "run", "way", "rdg", "loop", "pass", "bend", "walk"]);
const DIRECTIONS = new Set(["n", "s", "e", "w", "nw", "ne", "sw", "se"]);

export function addressTokens(address: string): string[] {
  return (address || "")
    .toLowerCase()
    .replace(/\b(apt|apartment|suite|ste|unit|lot)\b\.?\s*#?\s*[a-z0-9-]+/g, " ")
    .replace(/#\s*[a-z0-9-]+/g, " ")
    .replace(/[.'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => WORDS[w] ?? w);
}

export interface StreetKey {
  number: string;
  name: string[]; // street name words without direction / type
  type: string | null;
  direction: string | null;
  zip: string | null;
}

/** House number + street name of a saved address, or null when it has no house number. */
export function streetKey(address: string): StreetKey | null {
  const tokens = addressTokens(address);
  const numAt = tokens.findIndex((t) => /^\d+[a-z]?$/.test(t));
  if (numAt < 0) return null;
  const number = tokens[numAt];
  const rest = tokens.slice(numAt + 1);
  const zip = [...rest].reverse().find((t) => /^\d{5}$/.test(t)) ?? null;
  let direction: string | null = null;
  let i = 0;
  if (rest[i] && DIRECTIONS.has(rest[i]) && rest.length > i + 1) direction = rest[i++];
  const name: string[] = [];
  let type: string | null = null;
  for (; i < rest.length && name.length < 5; i++) {
    const t = rest[i];
    // a street type ends the name ("Chestnut Dr"), unless it is the first word ("Court Street")
    if (STREET_TYPES.has(t) && name.length > 0 && !STREET_TYPES.has(rest[i + 1] ?? "")) {
      type = t;
      if (rest[i + 1] && DIRECTIONS.has(rest[i + 1])) direction = rest[i + 1];
      break;
    }
    name.push(t);
    if (!address.includes(",") && name.length >= 3) break; // no commas and no street type: do not swallow the city
  }
  return name.length ? { number, name, type, direction, zip } : null;
}

/** True when the trip address is the same property as the saved address. */
export function sameProperty(savedAddress: string, tripAddress: string): boolean {
  const key = streetKey(savedAddress);
  if (!key) return false;
  const trip = addressTokens(tripAddress);
  for (let i = 0; i < trip.length; i++) {
    if (trip[i] !== key.number) continue;
    let j = i + 1;
    let dirBefore: string | null = null;
    if (trip[j] && DIRECTIONS.has(trip[j]) && trip[j] !== key.name[0]) dirBefore = trip[j++];
    if (!key.name.every((w, k) => trip[j + k] === w)) continue;
    j += key.name.length;
    const type = trip[j] && STREET_TYPES.has(trip[j]) ? trip[j++] : null;
    const dirAfter = trip[j] && DIRECTIONS.has(trip[j]) ? trip[j] : null;
    if (key.type && type && key.type !== type) continue; // "12 Oak Dr" is not "12 Oak Ct"
    const dir = dirBefore ?? dirAfter;
    if (key.direction && dir && key.direction !== dir) continue;
    const tripZip = [...trip.slice(j)].reverse().find((t) => /^\d{5}$/.test(t));
    if (key.zip && tripZip && key.zip !== tripZip) continue;
    return true;
  }
  return false;
}

/**
 * The client whose address this is, or null. `clients` should list current clients before discarded ones, so a
 * current client wins when two records share an address.
 */
export function findClientByAddress<T extends { client?: { address?: string } }>(tripAddress: string, clients: readonly T[]): T | null {
  return clients.find((c) => sameProperty(c.client?.address ?? "", tripAddress)) ?? null;
}

const isTestRecord = (name: string) => /\b(test|tester|testing)\b|zztest/i.test(name);

/**
 * Split the client list for one employee's trips. "Base" addresses are where trips start and end without being a job:
 * the employee's home, the company office, and any client record saved under the employee's own name (Jonathan's home
 * is on file many times as "Jonathan Butler"). Records at a base address and test records are never auto-matched.
 */
export function matchableClients<T extends { clientName?: string; client?: { address?: string } }>(
  clients: readonly T[],
  opts: { homeAddress?: string; officeAddress?: string; ownerName?: string } = {},
): { clients: T[]; isBase: (address: string) => boolean } {
  const owner = (opts.ownerName ?? "").trim().toLowerCase();
  const bases = [opts.homeAddress ?? "", opts.officeAddress ?? ""];
  if (owner) {
    for (const c of clients) {
      if ((c.clientName ?? "").trim().toLowerCase() === owner) bases.push(c.client?.address ?? "");
    }
  }
  const usable = bases.filter((b) => streetKey(b) !== null);
  const isBase = (address: string) => usable.some((b) => sameProperty(b, address));
  return {
    clients: clients.filter((c) => !isTestRecord(c.clientName ?? "") && !isBase(c.client?.address ?? "")),
    isBase,
  };
}
