// Passkeys in the browser: making one, choosing one and signing with one. The passkey itself never leaves the device (or
// the password manager that keeps it); what is remembered here is only which one was used last, all of it public.
import { fromBase64Url, MAX_CREDENTIAL_ID_BYTES, toBase64Url, type PasskeyAssertion } from "@/lib/shared/passkey";

export interface RememberedPasskey {
  credentialId: string;
  publicKey: string;
  /** Its Stellar account; missing while the account is still being made. */
  address?: string;
}

const KEY = "war-of-captains:passkey";
const TIMEOUT_MS = 120_000;

/** Why a passkey prompt ended without a passkey, in plain words. */
export class PasskeyError extends Error {}

export function rememberedPasskey(): RememberedPasskey | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as RememberedPasskey | null;
    return v && typeof v.credentialId === "string" && typeof v.publicKey === "string" ? v : null;
  } catch {
    return null;
  }
}

export function rememberPasskey(p: RememberedPasskey) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // storage is off: the passkey is asked for next time
  }
}

/** Whether this browser can use passkeys at all (they need https or localhost). */
export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && typeof window.PublicKeyCredential === "function" && !!navigator.credentials;
}

function explain(err: unknown): never {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "AbortError") throw new PasskeyError("The passkey prompt was closed or timed out. Nothing was signed: please try again.");
  if (name === "InvalidStateError") throw new PasskeyError("This device already has a passkey for the game. Use “I have a passkey”.");
  if (name === "NotSupportedError") throw new PasskeyError("This device can't make the kind of passkey the game needs. Sign in with Varial instead.");
  if (name === "SecurityError") throw new PasskeyError("Passkeys don't work on this address. Open the game on its own site.");
  throw err;
}

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

function supported() {
  if (!passkeysSupported()) throw new PasskeyError("This browser doesn't support passkeys. Sign in with Varial, or open the game in Chrome, Edge, Safari or Firefox.");
}

/** Makes a new passkey for the game on this device. */
export async function createPasskey(): Promise<RememberedPasskey> {
  supported();
  // the name in the device's own list of passkeys: the day tells two captains apart
  const name = `Captain, ${new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`;
  const made = await navigator.credentials
    .create({
      publicKey: {
        challenge: random(32),
        rp: { name: "War of Captains" },
        user: { id: random(32), name, displayName: name },
        // ES256: the only kind the network can check
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        // kept by the device under this site, so it can be offered on sign-in without knowing its id
        authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
        attestation: "none",
        timeout: TIMEOUT_MS,
      },
    })
    .catch(explain);
  const credential = made as PublicKeyCredential | null;
  if (!credential) throw new PasskeyError("No passkey was made. Please try again.");
  const spki = (credential.response as AuthenticatorAttestationResponse).getPublicKey?.();
  if (!spki || credential.rawId.byteLength > MAX_CREDENTIAL_ID_BYTES) {
    throw new PasskeyError("This device can't make the kind of passkey the game needs. Sign in with Varial instead.");
  }
  const key = await crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  return { credentialId: toBase64Url(new Uint8Array(credential.rawId)), publicKey: toBase64Url(publicKey) };
}

async function assert(challenge: Uint8Array<ArrayBuffer>, credentialId?: string): Promise<PublicKeyCredential> {
  supported();
  const got = await navigator.credentials
    .get({
      publicKey: {
        challenge,
        userVerification: "required",
        timeout: TIMEOUT_MS,
        ...(credentialId ? { allowCredentials: [{ type: "public-key" as const, id: fromBase64Url(credentialId) }] } : {}),
      },
    })
    .catch(explain);
  if (!got) throw new PasskeyError("No passkey was chosen. Please try again.");
  return got as PublicKeyCredential;
}

/** Lets the captain choose one of the game's passkeys; resolves with its id. */
export async function choosePasskey(): Promise<string> {
  return toBase64Url(new Uint8Array((await assert(random(32))).rawId));
}

/** Signs 32 bytes with a passkey. */
export async function signWithPasskey(credentialId: string, digest: Uint8Array<ArrayBuffer>): Promise<PasskeyAssertion> {
  const response = (await assert(digest, credentialId)).response as AuthenticatorAssertionResponse;
  return {
    authenticatorData: new Uint8Array(response.authenticatorData),
    clientDataJSON: new Uint8Array(response.clientDataJSON),
    signature: new Uint8Array(response.signature),
  };
}
