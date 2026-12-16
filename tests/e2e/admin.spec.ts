import { expect, test } from "@playwright/test";
import { E2E_ADMIN } from "./accounts";
import { joinAsCaptain, signIn } from "./fixtures";

test("the admin finds a captain, bans and unbans them", async ({ page, browser }) => {
  const scout = await joinAsCaptain(page);
  const friend = await joinAsCaptain(await (await browser.newContext()).newPage());

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN);
  await admin.goto("/admin");
  await expect(admin.getByRole("navigation", { name: "Admin sections" })).toBeVisible();
  const table = admin.getByRole("table", { name: "Captains" });
  await expect(table).toContainText(scout.name);
  await expect(table).toContainText(friend.name);
  await expect(admin.getByText("2 total")).toBeVisible();

  // search by the account's first letters
  await admin.getByLabel("Search").fill(scout.address.slice(0, 12));
  await admin.getByLabel("Search").press("Enter");
  await expect(admin.getByText("1 total")).toBeVisible();
  const row = table.getByRole("row").filter({ hasText: scout.name });

  await row.getByRole("button", { name: "Ban" }).click();
  await expect(admin.getByText(`${scout.name}: banned`)).toBeVisible();
  await expect(row.getByText("Banned")).toBeVisible();
  await admin.getByRole("button", { name: "Banned", exact: true }).click();
  await expect(table).toContainText(scout.name);
  await expect(table).not.toContainText(friend.name);

  await row.getByRole("button", { name: "Unban" }).click();
  await expect(admin.getByText(`${scout.name}: unbanned`)).toBeVisible();
  await expect(admin.getByText("No captains match.")).toBeVisible();
});
