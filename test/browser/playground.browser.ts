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

test("shows the characters of C++ names as they are, without ligatures", async ({ page }) => {
  await page.goto("/api/orchard/Tree/");
  // Each has names of functions, and Inter makes an arrow of `<=>`.
  for (const place of ["h1", "nav.sidebar a", "starlight-toc a", "mobile-starlight-toc a", ".varde-signature", ".varde-symbol__bar"]) {
    await expect(page.locator(place).first(), place).toHaveCSS("font-variant-ligatures", "none");
  }
  await expect(page.locator(".varde-lead").first()).toHaveCSS("font-variant-ligatures", "normal");
});
