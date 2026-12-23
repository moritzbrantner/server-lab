import { type SnapshotFrom, setup } from "xstate";

/**
 * What a visitor can do and what they must then see, written by hand. It imports nothing from the
 * site, so a wrong page cannot make its own expectation wrong.
 */

/** Links of the page frame and, where a topic has several pages, the links between them. */
const topics: Record<string, Record<string, [link: string, heading: string]>> = {
  Load: {
    "/": ["Routing and capacity", "Routing and capacity"],
  },
  Global: {
    "/global/": ["Entry region", "One hostname, three regions"],
    "/global/rooms/": ["Room owner", "Which region owns a room"],
    "/global/latency/": ["Game latency", "Setup latency and game latency"],
    "/global/failure/": ["Service failure", "What a failed service breaks"],
    "/global/placement/": ["Rooms to regions", "Many rooms, limited regions"],
    "/global/servers/": ["Rooms to servers", "Rooms to server processes"],
  },
  Replication: {
    "/replication/": ["One leader", "Stale reads and quorums"],
    "/replication/two-writers/": ["Two writers", "Two regions, one list"],
  },
  Recovery: {
    "/recovery/": ["Failover and retries", "Failover and retries"],
    "/recovery/zones/": ["Failure domains", "Three replicas in one zone or three"],
    "/recovery/election/": ["Leader election", "Electing a new leader"],
  },
  Systems: {
    "/systems/": ["Caching", "Cache hits and stale data"],
    "/systems/sharding/": ["Sharding", "Adding a shard"],
    "/systems/admission/": ["Admission", "Rate limits and concurrency limits"],
    "/systems/pools/": ["Connection pools", "Slow calls in a shared pool"],
    "/systems/partitions/": ["Partitions", "Consistent or available"],
  },
  Native: {
    "/native/": ["Native experiments", "Real sockets and packets"],
  },
};

type Shown = {
  heading: string;
  topic: string;
  /** Links between the pages of the topic, by their text. */
  siblings: Record<string, string>;
  link?: string | undefined;
  workload?: string;
};

const benchmarks = { heading: "What each choice costs", topic: "Benchmarks", siblings: {} };
export const workloads = {
  "Adding a shard": "/benchmarks/",
  "One slow replica": "/benchmarks/?workload=slow-replica",
  "Losing a host": "/benchmarks/?workload=host-failure",
};

/** Every address of the site. */
export const addresses: Record<string, Shown> = {
  ...Object.fromEntries(
    Object.entries(topics).flatMap(([topic, pages]) =>
      Object.entries(pages).map(([address, [link, heading]]) => [
        address,
        {
          heading,
          topic,
          link: Object.keys(pages).length === 1 ? undefined : link,
          siblings:
            Object.keys(pages).length === 1
              ? {}
              : Object.fromEntries(Object.entries(pages).map(([to, [text]]) => [text, to])),
        },
      ]),
    ),
  ),
  ...Object.fromEntries(
    Object.entries(workloads).map(([workload, address]) => [address, { ...benchmarks, workload }]),
  ),
};

/** One action on a page and what it changes: a reading, or the status line. */
export const experiments: Record<
  string,
  { control: "button" | "switch"; name: string; reading: string; before: string; after: string }
> = {
  "/": {
    control: "button",
    name: "Saturated",
    reading: "Dropped by overload",
    before: "0",
    after: "27",
  },
  "/global/": {
    control: "switch",
    name: "Frankfurt",
    reading: "Moved by a failure",
    before: "0",
    after: "more",
  },
  "/replication/two-writers/": {
    control: "button",
    name: "Same item moved",
    reading: "status",
    before: "Both regions show the same list.",
    after: "The lists differ. 2 edits are waiting for the link.",
  },
};

export type Event =
  | { type: "TOPIC"; link: string }
  | { type: "PAGE"; link: string }
  | { type: "WORKLOAD"; button: string }
  | { type: "CHANGE" | "COUNT AGAIN" | "BACK" | "FORWARD" | "RELOAD" };

export const events: Event[] = [
  ...[...Object.keys(topics), "Benchmarks"].map((link) => ({ type: "TOPIC" as const, link })),
  ...[...new Set(Object.values(addresses).flatMap(({ siblings }) => Object.keys(siblings)))].map(
    (link) => ({ type: "PAGE" as const, link }),
  ),
  ...Object.keys(workloads).map((button) => ({ type: "WORKLOAD" as const, button })),
  { type: "CHANGE" },
  { type: "COUNT AGAIN" },
  { type: "BACK" },
  { type: "FORWARD" },
  { type: "RELOAD" },
];

type Context = {
  history: string[];
  at: number;
  /** The visitor changed the experiment, or counted again on the benchmarks page. */
  changed: boolean;
};
export type State = SnapshotFrom<typeof machine>;

const depth = 3;
const addressIn = ({ history, at }: Context) => history[at]!;
export const addressOf = (state: Pick<State, "context">) => addressIn(state.context);

function visit(context: Context, address: string): Context {
  if (address === addressIn(context)) return context;
  const history = [...context.history.slice(0, context.at + 1), address];
  return { history, at: history.length - 1, changed: false };
}

function step(context: Context, event: Event): Context | undefined {
  const address = addressIn(context);
  const shown = addresses[address]!;
  const go = (at: number) =>
    context.history[at] === undefined ? undefined : { ...context, at, changed: false };
  switch (event.type) {
    case "TOPIC":
      return visit(
        context,
        event.link === "Benchmarks" ? "/benchmarks/" : Object.keys(topics[event.link]!)[0]!,
      );
    case "PAGE": {
      const target = shown.siblings[event.link];
      return target === undefined ? undefined : visit(context, target);
    }
    case "WORKLOAD":
      return shown.workload ? visit(context, workloads[event.button as never]) : undefined;
    case "CHANGE":
      return experiments[address] && !context.changed ? { ...context, changed: true } : undefined;
    case "COUNT AGAIN":
      return shown.workload ? { ...context, changed: true } : undefined;
    case "BACK":
      return go(context.at - 1);
    case "FORWARD":
      return go(context.at + 1);
    case "RELOAD":
      return { ...context, changed: false };
  }
}

const site = setup({ types: { context: {} as Context, events: {} as Event } });
const act = {
  guard: ({ context, event }: { context: Context; event: Event }) => {
    const next = step(context, event);
    return next !== undefined && next.history.length <= depth;
  },
  actions: site.assign(({ context, event }) => step(context, event) ?? context),
};

export const machine = site.createMachine({
  context: { history: ["/"], at: 0, changed: false },
  on: Object.fromEntries(events.map(({ type }) => [type, act])),
});
