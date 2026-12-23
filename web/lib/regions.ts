import {
  CLIENT_SITES,
  type ClientSiteId,
  GLOBAL_REGIONS,
  type GlobalRegionId,
  type TrafficProfile,
} from "./global-ingress";

export const regionNames = Object.fromEntries(
  GLOBAL_REGIONS.map((region) => [region.id, region.location]),
) as Record<GlobalRegionId, string>;

export const siteNames = Object.fromEntries(
  CLIENT_SITES.map((site) => [site.id, site.label.replace(" player", "")]),
) as Record<ClientSiteId, string>;

export function regionName(regionId: string): string {
  return regionNames[regionId as GlobalRegionId] ?? regionId;
}

export const trafficNames: Record<TrafficProfile, string> = {
  balanced: "Balanced",
  "europe-heavy": "Mostly Europe",
  "asia-heavy": "Mostly Asia",
};
