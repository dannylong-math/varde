import { expect, test } from "@playwright/test";

test("the playground opens without errors, and its search works", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Orchard");
  await expect(page.locator("pre")).toContainText("orchard::fruit_mass");

  await page.getByRole("button", { name: "Search" }).click();
  await page.getByPlaceholder("Search").fill("Tree");
  await expect(page.locator(".pagefind-ui__result").first()).toContainText("orchard::Tree");
  await page.locator('.pagefind-ui__result a[href="/api/orchard/Tree/#height"]').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("orchard::Tree");
  expect(problems).toEqual([]);
});
