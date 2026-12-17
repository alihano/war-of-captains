import { type Browser, type BrowserContext, type CDPSession, expect, type Page, test } from "@playwright/test";
import { Address, rpc, xdr } from "@stellar/stellar-sdk";
import { PORT } from "./ports";

/**
 * Passkey captains from end to end, on the real Stellar Testnet: Chrome's virtual authenticator stands in for the
 * fingerprint reader, everything else (the prompts' WebAuthn calls, the account, the signatures, the Gold) is real.
 */

const ORIGIN = `http://localhost:${PORT}`;
let visitors = 0;

interface Device {
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
  authenticatorId: string;
}

/** A browser with a fingerprint reader of its own. */
async function device(browser: Browser): Promise<Device> {
  visitors += 1;
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${visitors}` } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  // (no waiting for a person: presence is confirmed at once)
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  page.on("pageerror", (err) => console.log("[page error]", err.message));
  return { context, page, cdp, authenticatorId };
}

const credentials = async (d: Device) => (await d.cdp.send("WebAuthn.getCredentials", { authenticatorId: d.authenticatorId })).credentials;
const me = async (d: Device) => (await (await d.page.request.get("/api/me")).json()).captain as { id: string; name: string; address: string };

async function newCaptain(d: Device) {
  await d.page.goto("/connect");
  await d.page.getByRole("button", { name: "New captain with a passkey" }).click();
  await d.page.waitForURL(/\/play$/, { timeout: 120_000 });
  return me(d);
}

async function signOut(d: Device) {
  expect((await d.page.request.post("/api/auth/signout", { headers: { origin: ORIGIN } })).ok()).toBe(true);
}

const vault = (d: Device) => d.page.getByRole("complementary", { name: "Treasure Vault" });

async function openVault(d: Device) {
  await d.page.goto("/vault");
  await expect(vault(d)).toBeVisible();
  return vault(d);
}

/** A new captain's first minute: the welcome and the ruined harbour; then the first ship is bought with Gold. */
async function toFirstShip(d: Device) {
  await d.page.getByRole("button", { name: "Skip the guide" }).click();
  await d.page.getByRole("button", { name: /^Restore the old harbour/ }).click();
  const ships = d.page.getByRole("dialog", { name: "Choose your first ship" });
  await expect(ships).toBeVisible();
  return ships;
}

test("a new captain: passkey, account, test Gold, deposit and withdrawal; then back in with one tap", async ({ browser }) => {
  const d = await device(browser);
  const captain = await newCaptain(d);
  expect(captain.address).toMatch(/^C[A-Z2-7]{55}$/);
  expect(await credentials(d)).toHaveLength(1);

  const ships = await toFirstShip(d);
  await ships.getByRole("button", { name: /Get test Gold/ }).click();
  await expect(ships.getByText(/test Gold in your Stellar account/)).toBeVisible();
  await ships.getByLabel("Amount of Gold to bring in").fill("500000");
  await ships.getByRole("button", { name: "Deposit" }).click();
  await expect(ships.getByText("+500,000 Gold in your Vault.")).toBeVisible();
  await ships.getByRole("button", { name: /^Dinghy/ }).click();
  await expect(ships).toBeHidden();

  // a second deposit, from the Vault
  const v = await openVault(d);
  await v.getByLabel("Amount of Gold to bring in").fill("250000");
  await v.getByRole("button", { name: "Deposit" }).click();
  await expect(v.getByText("+250,000 Gold in your Vault.")).toBeVisible();

  await v.getByLabel("Amount of Gold to withdraw").fill("100000");
  await v.getByRole("button", { name: "Withdraw" }).click();
  await expect(v.getByText("Withdrawal on its way to your Stellar account.")).toBeVisible();
  await expect(async () => {
    const { withdrawals } = await (await d.page.request.get("/api/game/withdraw")).json();
    expect(withdrawals[0]).toMatchObject({ gold: 100000, status: "sent" }); // paid, and seen on the network
  }).toPass({ timeout: 60_000 });

  // a deposit the captain cancels sends nothing and says so
  await openVault(d);
  await d.cdp.send("WebAuthn.setUserVerified", { authenticatorId: d.authenticatorId, isUserVerified: false });
  await v.getByLabel("Amount of Gold to bring in").fill("1000");
  await v.getByRole("button", { name: "Deposit" }).click();
  await expect(v.getByText(/prompt was closed or timed out. Nothing was signed/)).toBeVisible({ timeout: 130_000 });
  await d.cdp.send("WebAuthn.setUserVerified", { authenticatorId: d.authenticatorId, isUserVerified: true });

  // the account stays on the network for months, not the week a new contract gets
  const instance = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: new Address(captain.address).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }),
  );
  await expect(async () => {
    const { entries, latestLedger } = await new rpc.Server("https://soroban-testnet.stellar.org").getLedgerEntries(instance);
    expect((entries[0]!.liveUntilLedgerSeq! - latestLedger) / 17_280).toBeGreaterThan(100);
  }).toPass({ timeout: 60_000 });

  // signed out and in again on the same browser
  await signOut(d);
  await d.page.goto("/connect");
  await d.page.getByRole("button", { name: "Sign in with your passkey" }).click();
  await d.page.waitForURL(/\/play$/);
  expect((await me(d)).id).toBe(captain.id);
  expect(await credentials(d)).toHaveLength(1);
  await d.context.close();
});

test("the same captain on a browser that remembers nothing (cleared data, or the passkey synced to another device)", async ({ browser }) => {
  const a = await device(browser);
  const captain = await newCaptain(a);
  const [credential] = await credentials(a);
  await a.context.close();

  const b = await device(browser);
  await b.cdp.send("WebAuthn.addCredential", { authenticatorId: b.authenticatorId, credential: credential! });
  await b.page.goto("/connect");
  await expect(b.page.getByRole("button", { name: "Sign in with your passkey" })).toHaveCount(0);
  await b.page.getByRole("button", { name: "I have a passkey" }).click();
  await b.page.waitForURL(/\/play$/);
  expect((await me(b)).id).toBe(captain.id);
  // and it can send Gold from there too
  const ships = await toFirstShip(b);
  await expect(ships.getByLabel("Amount of Gold to bring in")).toBeVisible();
  await b.context.close();
});

test("the connection drops while the account opens: the same passkey finishes the job", async ({ browser }) => {
  const d = await device(browser);
  await d.page.goto("/connect");
  await d.page.route("**/api/auth/passkey/register", (r) => r.abort());
  await d.page.getByRole("button", { name: "New captain with a passkey" }).click();
  await expect(d.page.getByRole("alert").filter({ hasText: "couldn't reach the server" })).toBeVisible();
  await d.page.unroute("**/api/auth/passkey/register");

  await d.page.reload();
  await d.page.getByRole("button", { name: "Sign in with your passkey" }).click();
  await d.page.waitForURL(/\/play$/, { timeout: 120_000 });
  expect(await credentials(d)).toHaveLength(1);
  await d.context.close();
});

test("a captain who closes the prompt is told, and can try again", async ({ browser }) => {
  const d = await device(browser);
  await d.page.goto("/connect");
  // a person closing the prompt ends it the same way: NotAllowedError
  await d.page.evaluate(() => {
    const real = navigator.credentials.create.bind(navigator.credentials);
    navigator.credentials.create = async () => {
      navigator.credentials.create = real;
      throw new DOMException("closed", "NotAllowedError");
    };
  });
  await d.page.getByRole("button", { name: "New captain with a passkey" }).click();
  await expect(d.page.getByRole("alert").filter({ hasText: "prompt was closed or timed out" })).toBeVisible();
  await d.page.getByRole("button", { name: "New captain with a passkey" }).click();
  await d.page.waitForURL(/\/play$/, { timeout: 120_000 });
  await d.context.close();
});

test("a passkey the game has never seen is turned away in plain words; a stranger's signature is refused", async ({ browser }) => {
  const d = await device(browser);
  await d.page.goto("/connect");
  // a passkey for this site that was never registered with the game
  await d.page.evaluate(async () => {
    const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
    await navigator.credentials.create({
      publicKey: {
        challenge: bytes(32),
        rp: { name: "x" },
        user: { id: bytes(16), name: "x", displayName: "x" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      },
    });
  });
  await d.page.getByRole("button", { name: "I have a passkey" }).click();
  await expect(d.page.getByRole("alert").filter({ hasText: "This passkey has no captain yet" })).toBeVisible();

  // someone pointing their own passkey at another captain's account
  const victim = await device(browser);
  const captain = await newCaptain(victim);
  const remembered = await victim.page.evaluate(() => JSON.parse(localStorage.getItem("war-of-captains:passkey")!));
  const [own] = await credentials(d);
  await d.page.evaluate(
    ([v, id]) => localStorage.setItem("war-of-captains:passkey", JSON.stringify({ ...v, credentialId: id })),
    [remembered, Buffer.from(own!.credentialId, "base64").toString("base64url")] as const,
  );
  await d.page.reload();
  await d.page.getByRole("button", { name: "Sign in with your passkey" }).click();
  await expect(d.page.getByRole("alert").filter({ hasText: "did not accept this passkey" })).toBeVisible();
  expect((await d.page.request.get("/api/me")).status()).toBe(401);
  expect(captain.address).toBe(remembered.address);
  await d.context.close();
  await victim.context.close();
});

test("five new captains at the same moment all get their account", async ({ browser }) => {
  const devices = await Promise.all(Array.from({ length: 5 }, () => device(browser)));
  const addresses = await Promise.all(
    devices.map(async (d) => {
      await d.page.goto("/connect");
      const made = await d.page.evaluate(async () => {
        const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
        const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const c = (await navigator.credentials.create({
          publicKey: {
            challenge: bytes(32),
            rp: { name: "x" },
            user: { id: bytes(16), name: "x", displayName: "x" },
            pubKeyCredParams: [{ type: "public-key", alg: -7 }],
            authenticatorSelection: { residentKey: "required", userVerification: "required" },
          },
        })) as PublicKeyCredential;
        const key = await crypto.subtle.importKey("spki", (c.response as AuthenticatorAttestationResponse).getPublicKey()!, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
        return { credentialId: b64(c.rawId), publicKey: b64(await crypto.subtle.exportKey("raw", key)) };
      });
      const res = await d.page.request.post("/api/auth/passkey/register", { data: made, headers: { origin: ORIGIN } });
      expect(res.status(), await res.text()).toBe(200);
      return (await res.json()).address as string;
    }),
  );
  expect(new Set(addresses).size).toBe(5);
  await Promise.all(devices.map((d) => d.context.close()));
});
