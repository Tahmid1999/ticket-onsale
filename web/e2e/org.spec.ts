import type { Page } from "@playwright/test";
import { expect, scan, test, waitForTicket } from "./flow";

const API = "http://localhost:4130";

async function pick(page: Page, label: string, option: string) {
  const item = page
    .locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)")
    .locator(`.ant-select-item-option[title="${option}"]`);
  await expect(async () => {
    if (!(await item.isVisible()))
      await page
        .getByRole("combobox", { name: label, exact: true })
        .click({ force: true });
    await item.click({ timeout: 2000 });
  }).toPass();
}

async function createWorkspace(page: Page, title: string) {
  await page.goto("/en/org");
  await page.getByLabel("Show title").fill(title);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: title }),
  ).toBeVisible();
  const ws = new URL(page.url()).pathname.split("/").pop()!;
  const fan = await page
    .getByRole("link", { name: "Open the fan page" })
    .getAttribute("href");
  return { ws, fan: fan! };
}

async function buyPair(page: Page, fan: string) {
  await page.goto(fan);
  await page
    .getByRole("button", { name: /^2 best available · Block / })
    .first()
    .click();
  await expect(page.getByText(/^yours · /)).toBeVisible();
  await page.getByRole("button", { name: /^Pay .* incl\. VAT$/ }).click();
  await page.getByRole("button", { name: "Pay with the test stub" }).click();
  const ticket = await waitForTicket(page, "Door ");
  const m = /Block (\w) · Row (\w) · Seat (\d+)/.exec(
    (await ticket.innerText()).replace(/\s+/g, " "),
  )!;
  return { section: m[1], row: m[2], seat: m[3] };
}

test("create, sell, view as box office, refund, and the seat is free again", async ({
  page,
}) => {
  await page.goto("/en/org");
  await expect(
    page.getByRole("heading", { level: 1, name: "Organizer" }),
  ).toBeVisible();
  await scan(page);
  const { ws, fan } = await createWorkspace(page, "Org e2e show");
  await expect(
    page.getByRole("term").filter({ hasText: "Seats left" }),
  ).toBeVisible();
  await expect(
    page.getByText(/^payout at \d\d:\d\d · account setting up$/),
  ).toBeVisible();
  await expect(page.getByRole("table", { name: "Audit log" })).toContainText(
    "show.create",
  );
  const seat = await buyPair(page, fan);

  await page.goto(`/en/org/${ws}`);
  const orders = page.getByRole("table", { name: "Orders" });
  const row = orders.getByRole("row").nth(1);
  await expect(row).toContainText(/€\d+\.\d\d/);
  await expect(row.getByRole("button", { name: "Refund" })).toBeVisible();
  const orderId = (await row.locator("td").nth(1).innerText()).trim();
  await expect(
    page.getByText(/^Simulated payments: 1 order, 2 seats, gross/),
  ).toBeVisible();
  await scan(page);

  // View as box office: Refund, payout and audit go, and the API refuses the refund too.
  await page.getByRole("link", { name: "Team" }).click();
  await pick(page, "View as role", "box office");
  await expect(page.getByText("Viewing as box office")).toBeVisible();
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(orders.getByRole("row").nth(1)).toContainText("sim");
  await expect(page.getByRole("button", { name: "Refund" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Audit log" })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Payout", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);
  expect(
    (await page.request.post(`${API}/org/orders/${orderId}/refund`)).status(),
  ).toBe(403);
  await expect(page).toHaveTitle(/Organizer/);
  await scan(page);

  await page.getByRole("button", { name: "Switch back" }).click();
  await expect(page.getByText("Viewing as box office")).toHaveCount(0);
  await page.getByRole("button", { name: "Refund" }).click();
  await page
    .locator(".ant-popover")
    .getByRole("button", { name: "Refund" })
    .click();
  await expect(page.getByText("Refund done.")).toBeVisible();
  await expect(row).toContainText("refunded");
  await expect(page.getByRole("button", { name: "Refund" })).toHaveCount(0);
  await page.goto(fan);
  const name = new RegExp(
    `^${seat.section}, row ${seat.row}, seat ${seat.seat}, .*free$`,
  );
  await expect(page.getByRole("gridcell", { name })).toBeVisible();

  await page.goto(`/de/org/${ws}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Veranstalter" }),
  ).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Bestellungen" }).getByRole("row").nth(1),
  ).toContainText("rückerstattet");
  await expect(page.getByRole("heading", { name: "Auszahlung" })).toBeVisible();
  await scan(page);
});

test("invites per role, what each role sees, recon buttons", async ({
  page,
  browser,
}) => {
  const { ws } = await createWorkspace(page, "Org team show");
  await expect(page.getByRole("button", { name: "Run now" })).toHaveCount(0);
  await page.getByRole("button", { name: "Lose the next webhook" }).click();
  await expect(page.getByText(/^Armed: the next Stripe event/)).toBeVisible();
  await page.request.post(`${API}/ops/login`, {
    data: { password: "ops-test-password" },
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Run now" })).toBeVisible();

  await page.getByRole("link", { name: "Team" }).click();
  await expect(page.getByRole("table", { name: "Members" })).toContainText(
    "owner 1",
  );
  await scan(page);
  const seen: Record<string, string[]> = {
    door: [],
    "box office": [],
    manager: [],
  };
  for (const role of Object.keys(seen)) {
    await pick(page, "Invite role", role);
    const field = page.getByLabel("Invite link", { exact: true });
    const before = (await field.count()) ? await field.inputValue() : "";
    await page.getByRole("button", { name: "Create invite link" }).click();
    await expect(field).not.toHaveValue(before);
    const url = await field.inputValue();
    const ctx = await browser.newContext();
    const guest = await ctx.newPage();
    await guest.goto(url);
    await guest.getByRole("button", { name: "Join the workspace" }).click();
    await expect(guest).toHaveURL(new RegExp(`/en/org/${ws}$`));
    const orders = guest.getByRole("heading", { name: "Orders" });
    const doors = guest.getByRole("heading", { name: "Doors" });
    await expect(role === "door" ? doors : orders).toBeVisible();
    // Payout renders with the summary tiles, so wait for them before counting.
    if (role !== "door") {
      await expect(guest.getByText("Sold", { exact: true })).toBeVisible();
    }
    const has = async (n: string) =>
      (await guest.getByRole("heading", { name: n, exact: true }).count()) > 0;
    seen[role] = [
      (await orders.count()) ? "orders" : "no-orders",
      (await doors.count()) ? "doors" : "no-doors",
      (await has("Audit log")) ? "audit" : "no-audit",
      (await has("Payout")) ? "payout" : "no-payout",
      (await guest.getByRole("link", { name: "Team" }).count())
        ? "team"
        : "no-team",
    ];
    await guest.goto(url);
    await guest.getByRole("button", { name: "Join the workspace" }).click();
    await expect(
      guest.getByText("This invite was already used or has expired."),
    ).toBeVisible();
    await ctx.close();
  }
  expect(seen.door).toEqual([
    "no-orders",
    "doors",
    "no-audit",
    "no-payout",
    "no-team",
  ]);
  expect(seen["box office"]).toEqual([
    "orders",
    "no-doors",
    "no-audit",
    "no-payout",
    "no-team",
  ]);
  expect(seen.manager).toEqual([
    "orders",
    "doors",
    "audit",
    "payout",
    "no-team",
  ]);
  await pick(page, "Role of owner 1", "manager");
  await expect(
    page.getByText("A workspace needs at least one owner."),
  ).toBeVisible();
});

test("send bots: the show fills with sim orders, one run a minute, not for box office", async ({
  page,
}) => {
  const { ws } = await createWorkspace(page, "Org bots show");
  const send = page.getByRole("button", { name: "Send 2,000 bots" });
  await send.click();
  // ORG_BOTS is 200 here, so the notice has to carry the count the API sent back.
  await expect(page.getByText(/^200 bots are on the way\./)).toBeVisible();
  await scan(page);
  await send.click();
  await expect(
    page.getByText("Bots can be sent once a minute. Try again shortly."),
  ).toBeVisible();
  const orders = page.getByRole("table", { name: "Orders" });
  await expect(orders.getByRole("row").nth(1)).toContainText("sim", {
    timeout: 45_000,
  });
  await expect(page.getByText(/^Simulated payments: \d+ orders?,/)).toBeVisible();

  await page.getByRole("link", { name: "Team" }).click();
  await pick(page, "View as role", "box office");
  await expect(page.getByText("Viewing as box office")).toBeVisible();
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(orders.getByRole("row").nth(1)).toContainText("sim");
  await expect(send).toHaveCount(0);

  await page.goto(`/de/org/${ws}`);
  await page.getByRole("button", { name: "Zurückwechseln" }).click();
  await expect(
    page.getByRole("button", { name: "2.000 Bots schicken" }),
  ).toBeVisible();
});
