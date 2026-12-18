import { test, expect, type Page } from "@playwright/test";

const places = {
  chicago: { name: "Chicago", latitude: 41.8781, longitude: -87.6298, admin1: "Illinois", country: "United States" },
  heights: { name: "Chicago Heights", latitude: 41.5061, longitude: -87.6356, admin1: "Illinois", country: "United States" },
  detroit: { name: "Detroit", latitude: 42.3314, longitude: -83.0458, admin1: "Michigan", country: "United States" },
};

async function installBrowserFixtures(page: Page) {
  await page.route("https://geocoding-api.open-meteo.com/**", async (route) => {
    const query = new URL(route.request().url()).searchParams.get("name")?.toLowerCase() ?? "";
    await route.fulfill({ json: { results: query.startsWith("chi") ? [places.chicago, places.heights] : query.startsWith("det") ? [places.detroit] : [] } });
  });
  await page.route("https://tiles.openfreemap.org/styles/**", (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#dcebd8" } }] } }));
  await page.route("https://api.rainviewer.com/**", (route) => route.abort());
}

function departureLocal(): string {
  const date = new Date(Date.now() + 3 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date).replace(" ", "T");
}

async function selectPlace(page: Page, target: "Origin" | "Destination", query: string, name: string) {
  const input = page.getByRole("combobox", { name: `${target}: City or place name` });
  await input.fill(query);
  await page.getByRole("option", { name }).click();
}

async function plan(page: Page, weight = 30001, interval = "25") {
  await selectPlace(page, "Origin", "Chicago", "Chicago, Illinois, United States");
  await selectPlace(page, "Destination", "Detroit", "Detroit, Michigan, United States");
  await page.locator('input[name="departure"]').fill(departureLocal());
  await page.getByLabel("Cargo weight (lb)").fill(String(weight));
  await page.getByLabel("Checkpoint interval").selectOption(interval);
  await page.getByRole("button", { name: /Find routes/ }).click();
}

test.beforeEach(async ({ page }) => {
  await installBrowserFixtures(page);
  await page.goto("/");
});

test("plans three routes through Django, shows risks and allows route selection", async ({ page }) => {
  const responsePromise = page.waitForResponse((response) => response.url().endsWith("/api/routing/plan/") && response.request().method() === "POST");
  await plan(page);
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const data = await response.json();
  expect(data.routes).toHaveLength(3);
  expect(data.routes[0].eligible).toBe(false); // 45 mph and cargo > 30,000 lb
  expect(data.routes[0].miles_by_risk.no_travel).toBeGreaterThan(0);
  expect(data.recommended_route_id).toBe(data.routes[1].id);
  expect(data.routes[1].checkpoints[0].eta).not.toBe(data.routes[1].checkpoints.at(-1).eta);
  expect(Date.parse(data.routes[1].checkpoints[0].eta)).toBe(Date.parse(response.request().postDataJSON().departure_at));
  expect(data.routes[1].checkpoints[0].forecast).toHaveLength(49);
  await expect(page.getByText("3 routes found")).toBeVisible();
  const cards = page.locator(".route-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(1).getByText("Recommended", { exact: true })).toBeVisible();
  await expect(cards.nth(1).getByRole("button", { name: "Selected route" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".route-map canvas")).toBeVisible();
  const mapLabel = page.locator(".map-weather-label:visible").first();
  await expect(mapLabel).toBeVisible();
  const labelBounds = await mapLabel.boundingBox();
  expect(labelBounds).not.toBeNull();
  if (labelBounds) await page.mouse.click(labelBounds.x - 16, labelBounds.y + labelBounds.height / 2);
  await expect(page.locator(".maplibregl-popup")).toBeVisible();
  await cards.nth(0).getByRole("button", { name: "View route details" }).click();
  await expect(cards.nth(0).getByRole("button", { name: "Selected route" })).toHaveAttribute("aria-pressed", "true");
  await expect(cards.nth(0).getByRole("link", { name: "Google Maps" })).toHaveAttribute("href", /origin=.*destination=/);
  await expect(cards.nth(0).getByText(/Apps may choose different roads/)).toBeVisible();
});

test("forecast slider updates checkpoint weather independently of arrival risk", async ({ page }) => {
  let planRequests = 0;
  page.on("request", (request) => { if (request.url().endsWith("/api/routing/plan/") && request.method() === "POST") planRequests++; });
  await plan(page);
  const card = page.locator(".route-card").nth(1);
  await card.locator("summary").filter({ hasText: "Weather checkpoints" }).click();
  await expect(card.locator(".timeline-checkpoint").first()).toContainText("0.00 in/hr");
  await page.getByRole("button", { name: "Choose forecast hour" }).click();
  await expect(page.locator(".forecast-control").getByText("Forecast hour: +0h")).toBeVisible();
  const slider = page.locator('#forecast-hour');
  await slider.fill("24");
  await expect(page.locator(".forecast-control").getByText("Forecast hour: +24h")).toBeVisible();
  await expect(card.locator(".timeline-checkpoint").first()).toContainText("1.00 in/hr");
  await expect(card.locator(".timeline-checkpoint").first()).toContainText("High");
  await expect(card.getByText("Recommended", { exact: true })).toBeVisible();
  await slider.fill("48");
  await expect(page.locator(".forecast-control").getByText("Forecast hour: +48h")).toBeVisible();
  await page.getByRole("button", { name: "At arrival" }).click();
  await expect(card.locator(".timeline-checkpoint").first()).toContainText("0.00 in/hr");
  expect(planRequests).toBe(1);
});

test("incomplete weather is unassessed and prevents a recommendation", async ({ page }) => {
  await plan(page, 777);
  await expect(page.getByText("No route can be recommended with the available weather data and conditions.")).toBeVisible();
  await expect(page.locator(".route-card").first().getByText(/Some route miles could not be assessed/)).toBeVisible();
  await page.locator(".route-card").first().locator("summary").filter({ hasText: "Weather checkpoints" }).click();
  await expect(page.locator(".timeline-checkpoint").first()).toContainText("Incomplete weather");
  await expect(page.locator(".timeline-checkpoint").first()).toContainText("Unassessed");
});

test("55 mph prevents every route from being recommended", async ({ page }) => {
  await plan(page, 555);
  await expect(page.getByText("No route can be recommended with the available weather data and conditions.")).toBeVisible();
  await expect(page.locator(".route-card")).toHaveCount(3);
  await expect(page.getByText("Not eligible for recommendation")).toHaveCount(3);
  await page.locator(".route-card").first().locator("summary").filter({ hasText: "Weather checkpoints" }).click();
  await expect(page.locator(".timeline-checkpoint").first()).toContainText("No travel");
});

test("reports fewer than three alternatives and upstream failure", async ({ page }) => {
  await plan(page, 333);
  await expect(page.getByText("1 routes found")).toBeVisible();
  await page.locator("summary").filter({ hasText: "Limitations" }).click();
  await expect(page.getByText("Fewer than three distinct routes were returned.")).toBeVisible();
  await page.getByLabel("Cargo weight (lb)").fill("999");
  await page.getByRole("button", { name: /Find routes/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "routing provider" })).toBeVisible();
});

test("validates input at the API boundary", async ({ request }) => {
  const response = await request.post("/api/routing/plan/", { data: { origin: { latitude: 91, longitude: 0 }, destination: { latitude: 42, longitude: -83 }, departure_at: new Date(Date.now() + 3600000).toISOString(), load_weight_lb: -1, sample_interval_miles: 15 } });
  expect(response.status()).toBe(400);
  const data = await response.json();
  expect(data).toHaveProperty("origin");
  expect(data).toHaveProperty("load_weight_lb");
  expect(data).toHaveProperty("sample_interval_miles");
});

test("enforces cargo-weight wind boundaries and checkpoint intervals", async ({ request }) => {
  const base = { origin: { latitude: places.chicago.latitude, longitude: places.chicago.longitude }, destination: { latitude: places.detroit.latitude, longitude: places.detroit.longitude }, departure_at: new Date(Date.now() + 3 * 3600000).toISOString(), load_weight_lb: 30000, sample_interval_miles: 50 };
  const atBoundary = await request.post("/api/routing/plan/", { data: base });
  expect(atBoundary.status()).toBe(200);
  const first = await atBoundary.json();
  expect(first.routes[0].miles_by_risk.severe).toBeGreaterThan(0);
  expect(first.routes[0].miles_by_risk.no_travel).toBe(0);
  const overBoundary = await request.post("/api/routing/plan/", { data: { ...base, load_weight_lb: 30001, sample_interval_miles: 10 } });
  expect(overBoundary.status()).toBe(200);
  const second = await overBoundary.json();
  expect(second.routes[0].miles_by_risk.no_travel).toBeGreaterThan(0);
  expect(second.routes[0].eligible).toBe(false);
  expect(second.routes[0].checkpoints.length).toBeGreaterThan(first.routes[0].checkpoints.length);
});

test("requires selected locations before submitting", async ({ page }) => {
  await page.locator('input[name="departure"]').fill(departureLocal());
  await page.getByLabel("Cargo weight (lb)").fill("1000");
  await page.getByRole("button", { name: /Find routes/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Select both an origin and a destination" })).toBeVisible();
});

test("loading dialog can cancel an in-flight plan", async ({ page }) => {
  await page.route("**/api/routing/plan/", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue().catch(() => undefined);
  });
  await plan(page);
  await expect(page.getByRole("dialog", { name: "Planning your drive" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel planning" }).click();
  await expect(page.getByRole("dialog", { name: "Planning your drive" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Route comparison" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Find routes/ })).toBeEnabled();
});

test("location search supports keyboard selection and clearing", async ({ page }) => {
  const input = page.getByRole("combobox", { name: "Origin: City or place name" });
  await input.fill("Chicago");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(2);
  await input.press("ArrowDown");
  await input.press("ArrowDown");
  await expect(page.getByRole("option", { name: "Chicago Heights, Illinois, United States" })).toHaveAttribute("aria-selected", "true");
  await input.press("ArrowUp");
  await input.press("Enter");
  await expect(input).toHaveValue("Chicago, Illinois, United States");
  await page.getByRole("button", { name: "Clear location: Origin" }).click();
  await expect(input).toHaveValue("");
});

test("shares repeated place searches across location fields", async ({ page }) => {
  let searches = 0;
  page.on("request", (request) => { if (request.url().startsWith("https://geocoding-api.open-meteo.com/")) searches++; });
  await selectPlace(page, "Origin", "Chicago", "Chicago, Illinois, United States");
  await selectPlace(page, "Destination", "Chicago", "Chicago Heights, Illinois, United States");
  expect(searches).toBe(1);
});

test("reuses a completed trip query and fetches again when cargo changes", async ({ page }) => {
  let requests = 0;
  page.on("request", (request) => { if (request.url().endsWith("/api/routing/plan/") && request.method() === "POST") requests++; });
  await plan(page);
  await expect(page.getByText("3 routes found")).toBeVisible();
  await page.getByRole("button", { name: /Find routes/ }).click();
  await expect(page.getByText("3 routes found")).toBeVisible();
  expect(requests).toBe(1);
  await page.getByLabel("Cargo weight (lb)").fill("30000");
  const response = page.waitForResponse((response) => response.url().endsWith("/api/routing/plan/") && response.request().method() === "POST");
  await page.getByRole("button", { name: /Find routes/ }).click();
  await response;
  await expect(page.getByText("3 routes found")).toBeVisible();
  expect(requests).toBe(2);
});

test("reuses a rate-limited query during its cooldown", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/routing/plan/", async (route) => {
    requests++;
    await route.fulfill({ status: 429, json: { code: "weather_rate_limited", provider: "open_meteo", upstream_status: 429 }, headers: { "Retry-After": "60" } });
  });
  await plan(page);
  await expect(page.getByRole("alert").filter({ hasText: "HTTP 429" })).toBeVisible();
  await page.getByRole("button", { name: /Find routes/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "HTTP 429" })).toBeVisible();
  expect(requests).toBe(1);
});

test("planner remains usable on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await plan(page, 30001, "50");
  await expect(page.getByText("3 routes found")).toBeVisible();
  await expect(page.getByRole("button", { name: "At arrival" })).toBeVisible();
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
});

test.fixme("forecast heatmap spans the route corridor and changes over 0–48 hours", async () => {
  // The current slider changes checkpoint forecasts; a corridor heatmap is not implemented.
});
