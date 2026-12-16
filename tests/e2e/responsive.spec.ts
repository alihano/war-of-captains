import { expect, test } from "@playwright/test";


// Runs in the "mobile" project (Pixel 7 emulation) — see playwright.config.ts.
test.describe("mobile layout", () => {
  test("no horizontal scroll; portrait art and poster; menu works", async ({ page }) => {
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Art direction: the banner, cropped to its middle (not squeezed to the screen's width)…
    const hero = page.locator("#home [data-hero-art] img").first();
    expect(decodeURIComponent(await hero.evaluate((img) => (img as HTMLImageElement).currentSrc))).toContain("war-of-captains-banner");
    expect(await hero.evaluate((img) => getComputedStyle(img).objectFit)).toBe("cover");
    // …and the 3D story's poster is the portrait one (automated browsers keep the poster, no WebGL).
    const poster = page.locator("#home [data-voyage] picture img");
    await poster.scrollIntoViewIfNeeded();
    await expect.poll(() => poster.evaluate((img) => decodeURIComponent((img as HTMLImageElement).currentSrc))).toContain("hero-island-portrait");

    const menu = page.getByRole("button", { name: "Open menu" });
    await menu.click();
    const mobileNav = page.locator("#mobile-nav");
    await expect(mobileNav).toBeVisible();
    await mobileNav.getByRole("link", { name: "FAQ" }).click();
    await expect(page).toHaveURL(/#faq$/);
    await expect(mobileNav).toBeHidden();
    // Play is the gold button at the end of the menu
    await menu.click();
    await mobileNav.getByRole("link", { name: "Play" }).click();
    await expect(page).toHaveURL(/\/play$/);
  });

  test("each sentence of the hero stays on one line, down to the narrowest phones", async ({ page }) => {
    const rows = (el: Element) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight);
    for (const width of [320, 344, 360, 375, 384, 390, 412]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      await page.evaluate(() => document.fonts.ready);
      for (const line of await page.locator("#hero-title span").all()) expect(await line.evaluate(rows), `h1 at ${width}`).toBeCloseTo(1, 0);
      // the sentence, then "Sign in with a passkey." on its own line
      expect(await page.getByText("A pirate idle tycoon on Stellar.").evaluate(rows), `tagline at ${width}`).toBeCloseTo(2, 0);
      expect(await page.locator("#home").getByText("Now on Stellar Testnet").evaluate(rows), `badge at ${width}`).toBeLessThan(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    }
  });

  test("the sign-in card fits the screen", async ({ page }) => {
    await page.goto("/connect");
    const passkey = page.getByRole("button", { name: /create a passkey/i });
    await expect(passkey).toBeVisible();
    const box = await passkey.boundingBox();
    const width = page.viewportSize()!.width;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
});
