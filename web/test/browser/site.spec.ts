import { type Page, expect, test } from "@playwright/test";

import { pages } from "../../lib/pages";

const reading = (page: Page, label: string) =>
  page.locator("dl > div", { has: page.locator(`dt:text-is("${label}")`) }).locator("dd");

/** Opens a page and waits until React handles its controls. */
async function open(page: Page, path: string) {
  await page.goto(`.${path}`);
  await page.waitForFunction(() => {
    const main = document.querySelector("main");
    return main !== null && Object.keys(main).some((key) => key.startsWith("__react"));
  });
}

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
});
test.afterEach(() => expect(problems).toEqual([]));

for (const { path, title } of [
  ...pages,
  { path: "/benchmarks/", title: "What each choice costs" },
]) {
  test(`${path} opens and fits the screen`, async ({ page }) => {
    await open(page, path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page).toHaveTitle(`${title} · Server Lab`);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const text = await page.getByRole("main").innerText();
    expect(text).not.toMatch(/[·—]|NaN|undefined|Infinity/);
  });
}

test("a saturated service drops requests and a steady one does not", async ({ page }) => {
  await open(page, "/");
  await page.getByRole("button", { name: "Steady" }).click();
  await expect(reading(page, "Dropped by overload")).toHaveText("0");
  await page.getByRole("button", { name: "Saturated" }).click();
  await expect(reading(page, "Dropped by overload")).not.toHaveText("0");
});

test("settings that depend on a switch appear with it", async ({ page }) => {
  await open(page, "/");
  await page.getByRole("button", { name: "Steady" }).click();
  await expect(page.getByRole("spinbutton", { name: "Burst rate" })).toHaveCount(0);
  await page.getByRole("switch", { name: "Burst in the middle" }).click();
  await expect(page.getByRole("spinbutton", { name: "Burst rate" })).toHaveValue("5");
});

test("the result is a sentence that follows the settings", async ({ page }) => {
  await open(page, "/");
  const result = page.getByRole("status");
  await expect(result).toContainText("9 of 120 requests were rejected.");
  await page.getByRole("button", { name: "Steady" }).click();
  await expect(result).toContainText("All 120 requests were answered.");
});

test("an example is marked until a setting changes, and reset returns to the start", async ({
  page,
}) => {
  await open(page, "/");
  const pressed = page.getByRole("group", { name: "Examples" }).locator('[aria-pressed="true"]');
  const reset = page.getByRole("button", { name: "Reset" });
  await expect(pressed).toHaveText("Burst");
  await expect(reset).toBeDisabled();
  await page.getByRole("button", { name: "Saturated" }).click();
  await expect(pressed).toHaveText("Saturated");
  await page.getByRole("spinbutton", { name: "Replicas" }).fill("4");
  await page.keyboard.press("Enter");
  await expect(pressed).toHaveCount(0);
  await expect(page.getByText("Saturated, with your changes")).toBeVisible();
  await reset.click();
  await expect(pressed).toHaveText("Burst");
});

test("a number out of range is refused with a reason", async ({ page }) => {
  await open(page, "/");
  const replicas = page.getByRole("spinbutton", { name: "Replicas" });
  await replicas.fill("9");
  await page.keyboard.press("Enter");
  await expect(replicas).toHaveValue("2");
  await expect(page.getByText("9 is not a whole number from 1 to 6. Still 2.")).toBeVisible();
});

test("one request can be picked and followed", async ({ page }) => {
  await open(page, "/");
  const picker = page.getByRole("slider", { name: "Request to look at" });
  await picker.press("Home");
  await expect(picker).toHaveAttribute("aria-valuetext", /^Request 1, sent at 0 ms/);
  await expect(page.getByRole("list", { name: "Path of this request" })).toContainText("Queue");
  await page.getByRole("button", { name: "Next request" }).click();
  await expect(picker).toHaveAttribute("aria-valuetext", /^Request 2,/);
  const chart = page.getByRole("img", { name: /^Answer time of every request/ });
  await chart.click({ position: { x: 1, y: 40 } });
  await expect(picker).toHaveAttribute("aria-valuetext", /^Request 1,/);
});

test("the next links lead through every page", async ({ page }) => {
  await open(page, "/");
  const steps = page.getByRole("navigation", { name: "Previous and next page" });
  for (const { title } of pages.slice(1)) {
    await steps.getByRole("link", { name: /^Next/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  }
  await steps.getByRole("link", { name: /^Next/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What each choice costs");
  await expect(steps.getByRole("link", { name: /^Next/ })).toHaveCount(0);
});

test("a failed region sends its players elsewhere", async ({ page }) => {
  await open(page, "/global/");
  await expect(reading(page, "Moved by a failure")).toHaveText("0");
  await page.getByRole("switch", { name: "Frankfurt" }).click();
  await expect(reading(page, "Moved by a failure")).not.toHaveText("0");
});

test("an unreachable directory blocks joining", async ({ page }) => {
  await open(page, "/global/rooms/");
  await expect(page.getByRole("status")).toContainText("Both players find the same room.");
  await page.getByLabel("Room directory").selectOption("unavailable");
  await expect(page.getByRole("status")).toContainText("Joining stops");
});

test("the signaling region changes the setup but not the game", async ({ page }) => {
  await open(page, "/global/latency/");
  await page.getByText("All numbers").click();
  const rows = page
    .getByRole("table", { name: "Move only the signaling region" })
    .locator("tbody tr");
  await expect(rows).toHaveCount(3);
  const column = (index: number) => rows.locator(`td:nth-child(${index})`).allInnerTexts();
  expect(new Set(await column(2)).size).toBeGreaterThan(1);
  expect(new Set(await column(3)).size).toBe(1);
});

test("a running direct game survives the loss of signaling", async ({ page }) => {
  await open(page, "/global/failure/");
  await page.getByRole("combobox", { name: "Signaling", exact: true }).selectOption("failed");
  await expect(page.getByRole("status")).toContainText("The game runs.");
  await page.getByLabel("Players are").selectOption("establishing");
  await expect(page.getByRole("status")).toContainText("The game does not run.");
});

test("a failed region forces rooms to move", async ({ page }) => {
  await open(page, "/global/placement/");
  await expect(reading(page, "Had to move")).not.toHaveText("0");
  await page.getByLabel("Region that fails").selectOption("eu-central");
  await expect(page.getByRole("heading", { name: "Frankfurt is down" })).toBeVisible();
});

test("rendezvous hashing moves only the rooms of the failed host", async ({ page }) => {
  await open(page, "/global/servers/");
  await expect(reading(page, "Had to move")).not.toHaveText("0");
  await expect(reading(page, "Moved without need")).toHaveText("0");
  await page.getByLabel("Place rooms by").selectOption("least-loaded");
  await expect(reading(page, "Moved without need")).not.toHaveText("0");
});

test("asking the leader removes stale reads", async ({ page }) => {
  await open(page, "/replication/");
  await page.getByRole("button", { name: "Any follower" }).click();
  await expect(reading(page, "Stale share")).not.toHaveText("0.0%");
  await page.getByLabel("A read asks").selectOption("leader");
  await expect(reading(page, "Stale share")).toHaveText("0.0%");
});

test("two regions accept conflicting edits and agree afterwards", async ({ page }) => {
  await open(page, "/replication/two-writers/");
  const status = page.getByRole("status");
  await expect(status).toContainText("Both regions show the same list.");
  await page.getByRole("button", { name: "Same item moved" }).click();
  await expect(status).toContainText("2 edits are waiting");
  const lists = ["Frankfurt", "Virginia"].map((name) =>
    page.getByRole("region", { name }).getByRole("listitem"),
  );
  expect(await lists[0].allInnerTexts()).not.toEqual(await lists[1].allInnerTexts());
  await page.getByRole("switch", { name: "Link between the regions" }).click();
  await expect(status).toContainText("Both regions show the same list.");
  expect(await lists[0].allInnerTexts()).toEqual(await lists[1].allInnerTexts());
  await expect(lists[0]).toHaveCount(4);
});

test("the two-writer page waits for its module before it takes edits", async ({ page }) => {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/*.wasm", async (route) => {
    await released;
    await route.continue();
  });
  await open(page, "/replication/two-writers/");
  const preset = page.getByRole("button", { name: "Same item moved" });
  const link = page.getByRole("switch", { name: "Link between the regions" });
  await expect(preset).toBeDisabled();
  await expect(link).toBeDisabled();
  release();
  await expect(preset).toBeEnabled();
  await expect(link).toBeEnabled();
});

test("the two-writer page says that its module failed and loads it again", async ({ page }) => {
  await page.route("**/*.wasm", (route) => route.abort());
  await open(page, "/replication/two-writers/");
  await expect(page.getByRole("status")).toContainText("The list could not be loaded.");
  await page.unroute("**/*.wasm");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("status")).toContainText("Both regions show the same list.");
  // The browser reports the aborted download.
  problems = problems.filter((problem) => !problem.includes("ERR_FAILED"));
});

test("with one leader, the cut-off region cannot edit", async ({ page }) => {
  await open(page, "/replication/two-writers/");
  await expect(page.getByLabel("Who accepts edits")).toBeEnabled();
  await page.getByLabel("Who accepts edits").selectOption("leader");
  await page.getByRole("switch", { name: "Link between the regions" }).click();
  await page.getByRole("button", { name: "Move Castle up in Virginia" }).click();
  await expect(page.getByRole("status")).toContainText("The edit was rejected.");
  await expect(
    page.getByRole("region", { name: "Virginia" }).getByRole("listitem").last(),
  ).toContainText("Castle");
});

test("retries add load", async ({ page }) => {
  await open(page, "/recovery/");
  await page.getByText("All numbers").click();
  const load = async () => Number(await reading(page, "Attempts per request").innerText());
  await page.getByRole("button", { name: "Fast failover" }).click();
  const calm = await load();
  await page.getByRole("button", { name: "Retry storm" }).click();
  expect(await load()).toBeGreaterThan(calm);
});

test("separate zones help only against zone failures", async ({ page }) => {
  await open(page, "/recovery/zones/");
  const gain = reading(page, "Gain from separate zones");
  const before = await gain.innerText();
  await page.getByRole("spinbutton", { name: "One zone" }).fill("99.99");
  await page.keyboard.press("Enter");
  await expect(gain).not.toHaveText(before);
});

test("a minority elects no leader", async ({ page }) => {
  await open(page, "/recovery/election/");
  await expect(page.getByRole("status")).toContainText("wins term 8");
  await page.getByRole("switch", { name: "node-2 and node-3 are down too" }).click();
  await expect(page.getByRole("status")).toContainText("No majority");
});

test("a cache that only expires returns stale data", async ({ page }) => {
  await open(page, "/systems/");
  await expect(reading(page, "Stale reads")).toHaveText("0");
  await page.getByLabel("An old value leaves the cache when").selectOption("ttl-only");
  await expect(reading(page, "Stale reads")).not.toHaveText("0");
});

test("hash modulo moves more keys than consistent hashing", async ({ page }) => {
  await open(page, "/systems/sharding/");
  await page.getByText("All numbers").click();
  const moved = async () => Number.parseInt(await reading(page, "Keys moved").innerText(), 10);
  const consistent = await moved();
  await page.getByLabel("Placement").selectOption("modulo");
  expect(await moved()).toBeGreaterThan(consistent);
});

test("without a limit the burst exceeds the safe level", async ({ page }) => {
  await open(page, "/systems/admission/");
  await expect(reading(page, "Admitted above the safe level")).toHaveText("0");
  await page.getByRole("combobox", { name: "Limit", exact: true }).selectOption("none");
  await expect(reading(page, "Admitted above the safe level")).not.toHaveText("0");
});

test("a new connection for every call opens more of them", async ({ page }) => {
  await open(page, "/systems/pools/");
  const opened = reading(page, "Connections opened");
  await expect(opened).toHaveText("3");
  await page.getByRole("switch", { name: "Keep connections open" }).click();
  await expect(opened).toHaveText("60");
});

test("local answers stay available and conflict", async ({ page }) => {
  await open(page, "/systems/partitions/");
  await expect(reading(page, "Availability")).not.toHaveText("100.0%");
  await page.getByLabel("A region should").selectOption("local-availability");
  await expect(reading(page, "Availability")).toHaveText("100.0%");
  await expect(reading(page, "Conflicting writes")).not.toHaveText("0");
});

test("the page links to the other labs", async ({ page }) => {
  await open(page, "/");
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: /CRDT Lab/ }),
  ).toHaveAttribute("href", /crdt-lab/);
});

test("a benchmark chart reads out the numbers of the table", async ({ page }) => {
  await open(page, "/benchmarks/?workload=slow-replica");
  const surface = page.getByRole("region", { name: "Waiting time" });
  const legend = surface.locator("figcaption");

  for (const line of await surface.locator("polyline").all()) {
    await expect(line).not.toHaveCSS("stroke", "none");
  }
  await surface.getByRole("slider").press("Home");
  await expect(legend).toContainText("Requests 100");
  await surface.getByRole("slider").press("End");
  await expect(legend).toContainText("Requests 1,600");
  const largest = page.getByRole("row").filter({ has: page.locator('td:text-is("1,600")') });
  await expect(largest).toHaveCount(3);
  for (const waited of await largest.locator("td:last-child").allInnerTexts()) {
    await expect(legend).toContainText(`${waited} ms`);
  }
});
