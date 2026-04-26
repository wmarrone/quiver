export const LOCATION_TYPES = ["physical", "virtual"] as const;

export type LocationType = (typeof LOCATION_TYPES)[number];

export function isLocationType(value: string): value is LocationType {
  return (LOCATION_TYPES as readonly string[]).includes(value);
}
