/** Every page of the lab, grouped as in the navigation. */
export const topics = [
  {
    name: "Load",
    pages: [
      {
        path: "/",
        label: "Routing and capacity",
        title: "Routing and capacity",
        summary: "120 requests, a load balancer and up to six replicas. See where the time goes.",
      },
    ],
  },
  {
    name: "Global",
    pages: [
      {
        path: "/global/",
        label: "Entry region",
        title: "One hostname, three regions",
        summary: "Which region should answer a player? Slow one down or switch it off.",
      },
      {
        path: "/global/rooms/",
        label: "Room owner",
        title: "Which region owns a room",
        summary: "Two players enter through different regions but need the same room.",
      },
      {
        path: "/global/latency/",
        label: "Game latency",
        title: "Setup latency and game latency",
        summary: "Move the signaling region. Connecting gets faster, the game itself does not.",
      },
      {
        path: "/global/failure/",
        label: "Service failure",
        title: "What a failed service breaks",
        summary:
          "The same outage matters while connecting and is harmless once players are connected.",
      },
      {
        path: "/global/placement/",
        label: "Rooms to regions",
        title: "Many rooms, limited regions",
        summary: "Place rooms by latency, load or hash. Then lose a region and count the moves.",
      },
      {
        path: "/global/servers/",
        label: "Rooms to servers",
        title: "Rooms to server processes",
        summary:
          "Two hosts with two processes in each region. Lose a host and see which rooms move.",
      },
    ],
  },
  {
    name: "Replication",
    pages: [
      {
        path: "/replication/",
        label: "One leader",
        title: "Stale reads and quorums",
        summary: "One leader accepts writes. Followers receive them later.",
      },
      {
        path: "/replication/two-writers/",
        label: "Two writers",
        title: "Two regions, one list",
        summary: "Cut the link and edit the list in both regions. Then reconnect them.",
      },
    ],
  },
  {
    name: "Recovery",
    pages: [
      {
        path: "/recovery/",
        label: "Failover and retries",
        title: "Failover and retries",
        summary: "A server fails at 900 ms. Clients notice later, and their retries add load.",
      },
      {
        path: "/recovery/zones/",
        label: "Failure domains",
        title: "Three replicas in one zone or three",
        summary: "Replicas only help against failures that they do not share.",
      },
      {
        path: "/recovery/election/",
        label: "Leader election",
        title: "Electing a new leader",
        summary: "Five nodes replace a failed leader, and reject it when it comes back.",
      },
    ],
  },
  {
    name: "Systems",
    pages: [
      {
        path: "/systems/",
        label: "Caching",
        title: "Cache hits and stale data",
        summary: "A cache answers faster, but it can return an old value.",
      },
      {
        path: "/systems/sharding/",
        label: "Sharding",
        title: "Adding a shard",
        summary: "How many of 1,000 keys move when one more node joins?",
      },
      {
        path: "/systems/admission/",
        label: "Admission",
        title: "Rate limits and concurrency limits",
        summary:
          "A burst arrives. One limit counts requests per second, the other counts work in progress.",
      },
      {
        path: "/systems/pools/",
        label: "Connection pools",
        title: "Slow calls in a shared pool",
        summary: "Each request makes several calls. A few slow ones make the others wait.",
      },
      {
        path: "/systems/partitions/",
        label: "Partitions",
        title: "Consistent or available",
        summary: "Two regions lose their link during operations 21 to 40.",
      },
    ],
  },
  {
    name: "Native",
    pages: [
      {
        path: "/native/",
        label: "Native experiments",
        title: "Real sockets and packets",
        summary: "Rust programs that check the ideas on this site against a real network stack.",
      },
    ],
  },
] as const;

export type PageInfo = (typeof topics)[number]["pages"][number];
export type PagePath = PageInfo["path"];

export const pages: readonly PageInfo[] = topics.flatMap((topic) => [...topic.pages]);

export function pageInfo(path: PagePath): PageInfo {
  const page = pages.find((candidate) => candidate.path === path);
  if (!page) throw new Error(`Unknown page ${path}`);
  return page;
}

export function pageMetadata(path: PagePath) {
  const { title, summary } = pageInfo(path);
  // The home page does not get the title template of the layout beside it.
  return {
    title: path === "/" ? { absolute: `${title} · Server Lab` } : title,
    description: summary,
  };
}
