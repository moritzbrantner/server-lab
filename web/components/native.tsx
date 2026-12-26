import { CopyButton } from "@moritzbrantner/ui/components/stable/copy-button";
import { Surface, SurfaceContent } from "@moritzbrantner/ui/shell";

import { PageHeading } from "./experiment";

const cargo = "cargo run --locked -p server-lab-native --bin";
const programs = [
  {
    title: "Model against measurement",
    command: `${cargo} experiment -- 20 20 5 5 1000`,
    detail:
      "Starts a TCP server and a proxy that delays traffic and drops connections. Sends requests with and without the proxy and prints expected and measured results as JSON.",
  },
  {
    title: "Failing game services",
    command: `${cargo} multiplayer-recovery-experiment`,
    detail:
      "Runs directory, signaling, game and relay as separate processes, stops them one after another and checks what still works.",
  },
  {
    title: "Damaged packets",
    command:
      "cargo build -p server-lab-native --bin server --bin client --bin netem-udp && sudo bash native/netem/experiment.sh",
    detail:
      "Uses two Linux network namespaces and tc netem to delay, reorder, lose, duplicate and slow down real packets. Needs Linux and root.",
  },
  {
    title: "Server",
    command: `${cargo} server -- 127.0.0.1:9000 5`,
    detail: "Answers one PING with a PONG per TCP connection, after 5 ms.",
  },
  {
    title: "Fault proxy",
    command: `${cargo} fault-proxy -- 127.0.0.1:9100 127.0.0.1:9000 20 5`,
    detail: "Adds 20 ms in each direction and closes every fifth connection.",
  },
  {
    title: "Client",
    command: `${cargo} client -- 127.0.0.1:9100 20 1000 0`,
    detail: "Measures 20 requests through the proxy. Use port 9000 to reach the server directly.",
  },
];

const evidence = [
  [
    "Fixed delay in both directions",
    "TCP client",
    "The round trip grows clearly and every request still succeeds.",
  ],
  [
    "Reordered packets",
    "Numbered UDP packets",
    "Packets arrive out of order. TCP would hide that from the program.",
  ],
  [
    "Loss, jitter, duplicates, rate limit",
    "Numbered UDP packets and kernel statistics",
    "The counts are recorded, but not compared with an exact value, because loss is random.",
  ],
  [
    "Stopped service",
    "Separate processes",
    "A running direct game survives the loss of directory and signaling. New players cannot join.",
  ],
];

const code = "overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs";
const link = "text-foreground underline underline-offset-4";

export function NativeExperiments() {
  return (
    <article className="grid gap-4">
      <PageHeading path="/native/" />
      <Surface aria-label="Result">
        <SurfaceContent className="grid gap-5">
          <p className="max-w-3xl leading-7 text-pretty">
            <strong className="font-semibold">
              The basic effects do, and the checks repeat them for every pull request.
            </strong>{" "}
            They measure round trips, lost and reordered packets, and which services still answer.
            The checks run on one of GitHub&apos;s Linux machines, where client and server share the
            same computer. Exact times differ between machines, so this is not a benchmark and says
            nothing about the internet between two cities.
          </p>
          <ul aria-label="What the checks require" className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {evidence.map(([condition, method, required]) => (
              <li key={condition} className="grid content-start gap-0.5 border-t pt-3 text-sm">
                <span className="font-medium">{condition}</span>
                <span className="leading-6">{required}</span>
                <span className="text-xs text-muted-foreground">Observed with: {method}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            All other pages of this site use models, not measurements.{" "}
            <a
              className={link}
              href="https://github.com/moritzbrantner/server-lab/actions/workflows/ci.yml"
            >
              See the latest runs
            </a>
          </p>
        </SurfaceContent>
      </Surface>
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <Surface aria-label="Programs" className="min-w-0">
          <SurfaceContent className="grid gap-5">
            <div className="grid gap-1">
              <h2 className="text-base font-medium">Run them yourself</h2>
              <p className="text-sm text-muted-foreground">
                In a clone of{" "}
                <a className={link} href="https://github.com/moritzbrantner/server-lab">
                  server-lab
                </a>{" "}
                with Rust installed. Then they measure your own computer.
              </p>
            </div>
            {programs.map((program) => (
              <section key={program.title} className="grid min-w-0 gap-1.5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-medium">{program.title}</h2>
                  <CopyButton
                    size="sm"
                    variant="outline"
                    value={program.command}
                    aria-label={`Copy command: ${program.title}`}
                  />
                </div>
                <p className="text-sm text-muted-foreground">{program.detail}</p>
                <pre className={code}>
                  <code>{program.command}</code>
                </pre>
              </section>
            ))}
          </SurfaceContent>
        </Surface>
        <div className="grid min-w-0 gap-4">
          <Surface aria-label="Game servers">
            <SurfaceContent className="grid gap-3 text-sm leading-6 text-muted-foreground">
              <h2 className="text-base font-medium text-foreground">
                A game that the server decides
              </h2>
              <p>
                In the{" "}
                <a
                  className={link}
                  href="https://github.com/moritzbrantner/server-lab/tree/main/authoritative"
                >
                  authoritative experiment
                </a>
                , a Rust server owns the world of up to 16 players at 20 steps per second. Browsers
                connect with WebTransport and only predict what to draw.
              </p>
              <p>
                The runtime now lives in{" "}
                <a className={link} href="https://github.com/moritzbrantner/game-server">
                  game-server
                </a>
                . Its tests send real WebTransport traffic through the damaged network from this
                lab, including 450 ms in which every packet is lost.
              </p>
            </SurfaceContent>
          </Surface>
        </div>
      </div>
    </article>
  );
}
