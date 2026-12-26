import { ms } from "@/lib/format";
import { CLIENT_SITES, GLOBAL_REGIONS, type GlobalIngressResult } from "@/lib/global-ingress";
import { regionName, siteNames } from "@/lib/regions";

import { Legend } from "./pictures";

const width = 360;
const rowHeight = 66;
const middle = (row: number) => row * rowHeight + 46;
const left = 104;
const right = 246;

/** Players on the left, regions on the right. The width of a line is the number of players on it. */
export function RegionFlow({ result }: { result: GlobalIngressResult }) {
  const total = Math.max(1, result.requests.length);
  const flows = CLIENT_SITES.flatMap((site, from) =>
    GLOBAL_REGIONS.map((region, to) => ({
      from,
      to,
      home: site.homeRegion === region.id,
      text: `${siteNames[site.id]} to ${region.location}`,
      count: result.requests.filter(
        (request) => request.clientSite === site.id && request.selectedRegion === region.id,
      ).length,
    })),
  ).filter(({ count }) => count > 0);
  const arrivals = (site: string) =>
    result.requests.filter((request) => request.clientSite === site).length;
  const summary = flows.map(({ text, count }) => `${text}: ${count}`).join(", ");

  return (
    <figure className="grid gap-2">
      <figcaption className="text-sm font-medium">Where the players end up</figcaption>
      <svg
        role="img"
        aria-label={`Where the players end up. ${summary || "No region works."}`}
        viewBox={`0 0 ${width} ${rowHeight * 3 + 24}`}
        className="w-full max-w-2xl fill-foreground text-[12px]"
      >
        <text x={0} y={12} className="fill-muted-foreground">
          Players in
        </text>
        <text x={right + 6} y={12} className="fill-muted-foreground">
          Answered in
        </text>
        {flows.map((flow) => (
          <path
            key={flow.text}
            d={`M${left} ${middle(flow.from)} C${left + 65} ${middle(flow.from)} ${right - 65} ${middle(flow.to)} ${right} ${middle(flow.to)}`}
            fill="none"
            strokeWidth={2 + (flow.count / total) * 30}
            strokeOpacity={0.75}
            strokeDasharray={flow.home ? undefined : "7 4"}
            className={flow.home ? "stroke-primary" : "stroke-warning"}
          >
            <title>{`${flow.text}: ${flow.count}`}</title>
          </path>
        ))}
        {CLIENT_SITES.map((site, row) => (
          <g key={site.id}>
            <rect
              x={0.5}
              y={middle(row) - 21}
              width={left - 1}
              height={42}
              rx={5}
              className="fill-background stroke-border"
            />
            <text x={9} y={middle(row) - 4} className="font-medium">
              {siteNames[site.id]}
            </text>
            <text x={9} y={middle(row) + 13} className="fill-muted-foreground">
              {arrivals(site.id)} players
            </text>
          </g>
        ))}
        {result.regions.map((region, row) => (
          <g key={region.regionId}>
            <rect
              x={right}
              y={middle(row) - 21}
              width={width - right - 0.5}
              height={42}
              rx={5}
              strokeDasharray={region.healthy ? undefined : "4 3"}
              className={`fill-background ${region.healthy ? "stroke-border" : "stroke-destructive"}`}
            />
            <text x={right + 9} y={middle(row) - 4} className="font-medium">
              {regionName(region.regionId)}
            </text>
            <text
              x={right + 9}
              y={middle(row) + 13}
              className={region.healthy ? "fill-muted-foreground" : "fill-destructive"}
            >
              {region.healthy
                ? region.routedRequests > 0
                  ? `${region.routedRequests}, ${ms(region.meanRttMs, 0)}`
                  : "no players"
                : "switched off"}
            </text>
          </g>
        ))}
      </svg>
      <Legend
        items={[
          [
            <span key="mark" aria-hidden="true" className="w-5 border-t-4 border-primary" />,
            "to the home region",
          ],
          [
            <span
              key="mark"
              aria-hidden="true"
              className="w-5 border-t-4 border-dashed border-warning"
            />,
            "to another region",
          ],
        ]}
      />
      <p className="text-xs text-muted-foreground">
        The time is the mean round trip: from the player to the region and back.
      </p>
    </figure>
  );
}
