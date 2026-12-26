/** Every page of the lab, grouped as in the navigation and in the suggested order. */
export const topics = [
  {
    name: "Load",
    pages: [
      {
        path: "/",
        label: "Routing and capacity",
        title: "Routing and capacity",
        question: "What happens when more requests arrive than the servers can handle?",
        summary:
          "A load balancer hands each of 120 requests to a replica, one of several identical servers.",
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
        question: "Which region should answer a player?",
        summary: "One address leads to three places. Slow one down or switch it off.",
      },
      {
        path: "/global/rooms/",
        label: "Room owner",
        title: "Which region owns a room",
        question: "How do two players in different regions find the same room?",
        summary: "Each game room lives in one region, its owner. A directory knows which one.",
      },
      {
        path: "/global/latency/",
        label: "Game latency",
        title: "Setup latency and game latency",
        question: "Does a closer server make the game faster?",
        summary:
          "The signaling server introduces the players to each other. Move it: connecting gets faster, the game itself does not.",
      },
      {
        path: "/global/failure/",
        label: "Service failure",
        title: "What a failed service breaks",
        question: "Which failures does a running game survive?",
        summary:
          "The same outage matters while connecting and is harmless once players are connected.",
      },
      {
        path: "/global/placement/",
        label: "Rooms to regions",
        title: "Many rooms, limited regions",
        question: "Where do the rooms go when a region fails?",
        summary: "Place rooms by latency, load or hash. Then lose a region and count the moves.",
      },
      {
        path: "/global/servers/",
        label: "Rooms to servers",
        title: "Rooms to server processes",
        question: "Which rooms have to move when a host fails?",
        summary:
          "Each region has two hosts, which are machines, and each host runs two server processes.",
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
        question: "When does a read return an old value?",
        summary:
          "One leader accepts writes. Its copies, the followers, receive them later. A quorum is a majority of all nodes.",
      },
      {
        path: "/replication/two-writers/",
        label: "Two writers",
        title: "Two regions, one list",
        question: "What if two regions edit the same list while they are cut off from each other?",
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
        question: "How long do clients suffer when a server fails?",
        summary:
          "A server fails at 900 ms. Another one takes over, but first the failure must be noticed, and retries add load.",
      },
      {
        path: "/recovery/zones/",
        label: "Failure domains",
        title: "Three replicas in one zone or three",
        question: "Do three copies help if they share one power supply?",
        summary: "Replicas only help against failures that they do not share.",
      },
      {
        path: "/recovery/election/",
        label: "Leader election",
        title: "Electing a new leader",
        question: "Who takes over when the leader fails?",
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
        question: "What does a faster answer from a cache cost?",
        summary: "A cache keeps copies of recent answers. They can be out of date.",
      },
      {
        path: "/systems/sharding/",
        label: "Sharding",
        title: "Adding a shard",
        question: "How many of 1,000 keys move when one more node joins?",
        summary: "Sharding splits the data, so that every node holds only a part of the keys.",
      },
      {
        path: "/systems/admission/",
        label: "Admission",
        title: "Rate limits and concurrency limits",
        question: "Which limit protects a server from a burst?",
        summary: "One limit counts requests per second, the other counts work in progress.",
      },
      {
        path: "/systems/pools/",
        label: "Connection pools",
        title: "Slow calls in a shared pool",
        question: "Why do a few slow calls delay all the others?",
        summary:
          "Each request makes several database calls over a small pool of shared connections.",
      },
      {
        path: "/systems/partitions/",
        label: "Partitions",
        title: "Consistent or available",
        question: "Should a cut-off region answer or refuse?",
        summary: "Two regions lose their link, a partition, during operations 21 to 40.",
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
        question: "Do these ideas hold on a real network stack?",
        summary: "Rust programs that send real TCP and UDP traffic and check what arrives.",
      },
    ],
  },
] as const;

export const benchmarksPage = {
  path: "/benchmarks/",
  label: "Benchmarks",
  title: "What each choice costs",
  question: "Which choice moves, drops or delays the least?",
  summary:
    "Moved keys, waiting requests and moved rooms, counted for the same tasks at five sizes.",
} as const;

export type PageInfo = (typeof topics)[number]["pages"][number];
export type PagePath = PageInfo["path"] | typeof benchmarksPage.path;

export const pages: readonly PageInfo[] = topics.flatMap((topic) => [...topic.pages]);

/** The suggested order through the lab. */
export const route: readonly (PageInfo | typeof benchmarksPage)[] = [...pages, benchmarksPage];

export function pageInfo(path: PagePath) {
  const page = route.find((candidate) => candidate.path === path);
  if (!page) throw new Error(`Unknown page ${path}`);
  return page;
}

export function pageMetadata(path: PagePath) {
  const { title, question, summary } = pageInfo(path);
  // The home page does not get the title template of the layout beside it.
  return {
    title: path === "/" ? { absolute: `${title} · Server Lab` } : title,
    description: `${question} ${summary}`,
  };
}
