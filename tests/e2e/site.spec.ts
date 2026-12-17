import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { joinAsCaptain } from "./fixtures";

test.describe("site, security headers and accessibility", () => {
  test("homepage: the hero with the 3D story, then the FAQ, and the required copy", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/War of Captains/);
    const nav = page.getByRole("navigation", { name: "Main" }).first();
    // page order, then the Whitepaper; Play the gold button at the end
    await expect(nav.getByRole("link")).toHaveText(["Home", "3D View", "Roadmap", "FAQ", "Whitepaper", "Play"]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Build Your Island.Explore the Seas.Hunt for Treasure.");
    await expect(page.getByText("A pirate idle tycoon on Stellar.")).toBeVisible();
    await expect(page.getByText("Now on Stellar Testnet", { exact: true })).toBeVisible();
    await expect(page.locator("main > section")).toHaveCount(2);
    await expect(page.locator("main > section").last()).toHaveAttribute("id", "faq");
    // the 3D story in #home, after the key-art hero: intro, three chapters, outro (automated browsers see the poster)
    await expect(page.locator("#home [data-chapter]")).toHaveCount(5);
    for (const title of ["Build your island", "Command your fleet", "Your Gold, your account", "The seas are open"]) {
      await expect(page.locator("#home").getByRole("heading", { level: 2, name: title })).toBeAttached();
    }
    await expect(page.locator("#home [data-live]")).toHaveCount(0);
    // the island is a backdrop: it never takes the wheel or touch scrolling from the page
    await expect(page.locator("#home [data-stage]")).toHaveCSS("pointer-events", "none");
    // the demo video: one button away, downloaded only when played, and served in parts so it can be skipped through
    await expect(page.getByRole("link", { name: "Watch the demo" })).toHaveAttribute("href", "#demo");
    const film = page.locator("#demo video");
    await expect(film).toHaveAttribute("preload", "none");
    expect((await page.request.get((await film.getAttribute("poster"))!)).headers()["content-type"]).toBe("image/jpeg");
    const part = await page.request.get((await film.locator("source").getAttribute("src"))!, { headers: { range: "bytes=0-99" } });
    expect(part.status()).toBe(206);
    expect(part.headers()["content-type"]).toBe("video/mp4");
    // No email anywhere.
    await expect(page.locator('input[type="email"]')).toHaveCount(0);
    expect((await page.content()).toLowerCase()).not.toMatch(/e-?mail address|your email/);
  });

  test("FAQ: answers open and close, and search engines get the same questions", async ({ page }) => {
    await page.goto("/#faq");
    const faq = page.locator("#faq");
    await expect(faq.getByRole("heading", { name: "Frequently Asked Questions" })).toBeVisible();
    const item = faq.locator("details").filter({ hasText: "What is Gold?" });
    const answer = item.getByText(/Gold is the game's currency and a token on Stellar/);
    await expect(answer).toBeHidden();
    await item.locator("summary").click();
    await expect(answer).toBeVisible();
    await item.locator("summary").click();
    await expect(answer).toBeHidden();
    const ld = JSON.parse((await faq.locator('script[type="application/ld+json"]').textContent()) ?? "{}");
    expect(ld["@type"]).toBe("FAQPage");
    // (each summary ends with its "+" toggle)
    const questions = (await faq.locator("summary").allTextContents()).map((t) => t.replace(/\+\s*$/, "").trim());
    expect(ld.mainEntity.map((q: { name: string }) => q.name)).toEqual(questions);
  });

  test("the hero's Play Game goes to the game", async ({ page }) => {
    await page.goto("/");
    await page.locator("#home").getByRole("link", { name: "Play Game" }).first().click();
    await expect(page).toHaveURL(/\/play$/);
  });

  test("the roadmap scrolls over the 3D story, and the menu's Roadmap opens it", async ({ page }) => {
    await page.goto("/");
    const roadmap = page.locator("[data-voyage] #roadmap");
    await expect(roadmap.getByRole("heading", { level: 3 })).toHaveText(["The game on Stellar Testnet", "Mainnet", "On-chain trading", "Beyond"]);
    // after the story's intro, before its first chapter
    const placed = await page.evaluate(() => {
      const intro = document.querySelector("#game-3d")!;
      const roadmap = document.querySelector("#roadmap")!;
      const island = document.querySelector("#island")!;
      return !!(intro.compareDocumentPosition(roadmap) & Node.DOCUMENT_POSITION_FOLLOWING) && !!(roadmap.compareDocumentPosition(island) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(placed).toBe(true);
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Roadmap" }).click();
    await expect(page).toHaveURL(/#roadmap$/);
    await expect(roadmap.getByRole("heading", { level: 2, name: "Charting the Course" })).toBeInViewport();
    // the 3D stage stays on screen behind it
    await expect
      .poll(() => page.evaluate(() => Math.round(Math.abs(document.querySelector("[data-voyage] > .sticky")!.getBoundingClientRect().top))))
      .toBeLessThan(2);
    // the whitepaper shows the same phases
    await page.goto("/whitepaper#roadmap");
    await expect(page.locator("#roadmap")).toContainText("On-chain trading");
  });

  test("the menu's 3D View lands on the top of the 3D story", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "3D View" }).click();
    await expect(page).toHaveURL(/#game-3d$/);
    await expect(page.locator("#game-3d").getByRole("heading", { level: 2, name: "The game in 3D" })).toBeInViewport();
    // exactly at the stage's top: the full 3D view, not the hero art's last strip above it
    await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector("#game-3d")!.getBoundingClientRect().top))).toBeLessThan(1);
  });

  test("sends a nonce-based CSP and hardening headers; scripts carry the nonce", async ({ page }) => {
    const res = await page.goto("/");
    const headers = res!.headers();
    const csp = headers["content-security-policy"]!;
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-powered-by"]).toBeUndefined();
    const nonce = csp.match(/'nonce-([^']+)'/)![1];
    const scripts = await page.locator("script[src]").evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).nonce));
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.every((n) => n === nonce)).toBe(true);
  });

  test("no console errors or CSP violations on load", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(m.text());
    });
    page.on("pageerror", (e) => problems.push(e.message));
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(problems).toEqual([]);
  });

  test("keyboard: the skip link leads to the game, with visible focus", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to the game" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    const outline = await skip.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe("none");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/play$/);
  });

  test("axe: no serious or critical WCAG A/AA violations (home, whitepaper, privacy, terms)", async ({ page }) => {
    for (const path of ["/", "/whitepaper", "/privacy", "/terms"]) {
      await page.goto(path);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${path}: ${v.id} — ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
    }
  });

  test("reduced motion: reveal content is shown without animation", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const reveal = page.locator(".reveal").first();
    await expect(reveal).toHaveCSS("opacity", "1");
    const duration = await page.locator(".animate-wave").first().evaluate((el) => getComputedStyle(el).animationDuration);
    expect(parseFloat(duration)).toBeLessThan(0.01);
  });

  test("the whitepaper opens from the menu on its own page, and the header works there", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(m.text());
    });
    page.on("pageerror", (e) => problems.push(e.message));
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" }).first();
    await nav.getByRole("link", { name: "Whitepaper" }).click();
    await expect(page).toHaveURL(/\/whitepaper$/);
    await expect(page.getByRole("heading", { level: 1, name: "War of Captains" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Whitepaper" })).toHaveAttribute("aria-current", "page");
    const article = page.locator("article");
    await expect(article).toContainText("1 Gold token is 1 Gold");
    await expect(article).toContainText("Testnet tokens have no value"); // in the risks
    // per-request render: Next's scripts carry the CSP nonce, so the page hydrates
    await page.getByRole("link", { name: "Ships and voyages" }).click();
    await expect(page).toHaveURL(/#ships$/);
    await nav.getByRole("link", { name: "Play" }).click();
    await expect(page).toHaveURL(/\/play$/);
    expect(problems).toEqual([]);
  });

  test("privacy & terms pages exist and describe the real data handling", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1, name: "Privacy Notice" })).toBeVisible();
    await expect(page.locator("article")).toContainText("We do not collect email addresses");
    await expect(page.locator("article")).toContainText("Your Stellar address");
    await page.goto("/terms");
    await expect(page.locator("article")).toContainText("Stellar Testnet");
    await expect(page.locator("article")).toContainText("Gold and Diamonds earned in the game stay in the game");
  });

  test("a captain who isn't on the allowlist is told so at the admin sign-in, and can sign out", async ({ page }) => {
    await joinAsCaptain(page);
    await page.goto("/admin");
    await expect(page.getByText(/is signed in but is not on the admin allowlist/)).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("button", { name: "Sign in with Varial" })).toBeVisible();
  });

  test("admin is gated: the page asks for an allowlisted account and the API refuses others", async ({ page, request }) => {
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
    const api = await request.get("/api/admin/captains");
    expect(api.status()).toBe(403);
  });

  test("unknown routes show the themed 404", async ({ page }) => {
    const res = await page.goto("/treasure-map");
    expect(res?.status()).toBe(404);
    await expect(page.getByText("These waters are uncharted")).toBeVisible();
  });
});
