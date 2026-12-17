// What a passkey smart account is made of and what its signature looks like on chain. Shared by the browser (which signs)
// and the server (which deploys the account and reads it back). The account is OpenZeppelin's smart account (stellar-accounts
// 0.8) with one signer, the passkey, checked by OpenZeppelin's WebAuthn verifier contract.
import { Address, buildAuthorizationEntryPreimage, hash, xdr } from "@stellar/stellar-sdk";

/** OpenZeppelin's smart account, stellar-accounts 0.8.0, as it is on Stellar Testnet. */
export const ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
/** OpenZeppelin's WebAuthn (secp256r1) verifier contract on Stellar Testnet. */
export const WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
/** The account's first rule, made with it: its signers may authorize anything. */
export const DEFAULT_RULE = 0;

/** An uncompressed P-256 point: 0x04, x, y. */
export const PUBLIC_KEY_BYTES = 65;
/** WebAuthn's own limit on a credential id. */
export const MAX_CREDENTIAL_ID_BYTES = 1023;

// ---------------------------------------------------------------- bytes

export function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

// ---------------------------------------------------------------- the signer

/** The passkey as the account stores it: its public key, then its id. */
export function keyData(publicKey: Uint8Array, credentialId: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(publicKey.length + credentialId.length);
  out.set(publicKey);
  out.set(credentialId, publicKey.length);
  return out;
}

export function signerScVal(publicKey: Uint8Array, credentialId: Uint8Array): xdr.ScVal {
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("External"),
    new Address(WEBAUTHN_VERIFIER).toScVal(),
    xdr.ScVal.scvBytes(keyData(publicKey, credentialId)),
  ]);
}

// ---------------------------------------------------------------- the signature

const struct = (fields: Record<string, xdr.ScVal>) =>
  // a contract struct is a map with its field names in order
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: fields[k]! })),
  );

const ruleIds = xdr.ScVal.scvVec([xdr.ScVal.scvU32(DEFAULT_RULE)]);

/**
 * The 32 bytes the passkey signs (its WebAuthn challenge) to authorize `entry` until `validUntilLedger`: the network's
 * own payload for the entry, bound to the account and to the rule it is signed under.
 */
export function authDigest(entry: xdr.SorobanAuthorizationEntry, validUntilLedger: number, networkPassphrase: string, account: string): Uint8Array<ArrayBuffer> {
  const payload = hash(buildAuthorizationEntryPreimage(entry, validUntilLedger, networkPassphrase).toXdr());
  const preimage = struct({
    account: new Address(account).toScVal(),
    context_rule_ids: ruleIds,
    signature_payload: xdr.ScVal.scvBytes(payload),
  });
  return new Uint8Array(hash(preimage.toXdr()));
}

export interface PasskeyAssertion {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  /** As the authenticator gives it: ASN.1 DER. */
  signature: Uint8Array;
}

/** `entry` with the passkey's signature in it, as the smart account's `__check_auth` reads it. */
export function withPasskeySignature(
  entry: xdr.SorobanAuthorizationEntry,
  validUntilLedger: number,
  passkey: { publicKey: Uint8Array; credentialId: Uint8Array },
  assertion: PasskeyAssertion,
): xdr.SorobanAuthorizationEntry {
  const proof = struct({
    authenticator_data: xdr.ScVal.scvBytes(assertion.authenticatorData),
    client_data: xdr.ScVal.scvBytes(assertion.clientDataJSON),
    signature: xdr.ScVal.scvBytes(compactSignature(assertion.signature)),
  });
  const signature = struct({
    context_rule_ids: ruleIds,
    signers: xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: signerScVal(passkey.publicKey, passkey.credentialId), val: xdr.ScVal.scvBytes(proof.toXdr()) }),
    ]),
  });
  const { credentials } = entry;
  const signed = (c: xdr.SorobanAddressCredentials) =>
    new xdr.SorobanAddressCredentials({ address: c.address, nonce: c.nonce, signatureExpirationLedger: validUntilLedger, signature });
  switch (credentials.type) {
    case "sorobanCredentialsAddress":
      return new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(signed(credentials.address)),
        rootInvocation: entry.rootInvocation,
      });
    case "sorobanCredentialsAddressV2":
      return new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(signed(credentials.addressV2)),
        rootInvocation: entry.rootInvocation,
      });
    default:
      throw new Error(`a passkey can't sign ${credentials.type}`);
  }
}

const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

const toBigInt = (bytes: Uint8Array) => bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n);

/** An ASN.1 DER signature as the 64 bytes (r, s) the network checks, with the low `s` it insists on. */
export function compactSignature(der: Uint8Array): Uint8Array<ArrayBuffer> {
  const bad = () => new Error("the passkey's signature is malformed");
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2) throw bad();
  let at = 2;
  const integer = () => {
    const length = der[at + 1] ?? 0;
    if (der[at] !== 0x02 || length < 1 || length > 33 || at + 2 + length > der.length) throw bad();
    const n = toBigInt(der.subarray(at + 2, at + 2 + length));
    at += 2 + length;
    if (n < 1n || n >= P256_ORDER) throw bad();
    return n;
  };
  const r = integer();
  let s = integer();
  if (at !== der.length) throw bad();
  if (s > P256_ORDER / 2n) s = P256_ORDER - s;
  const out = new Uint8Array(64);
  for (let i = 0; i < 32; i++) {
    const shift = BigInt(8 * (31 - i));
    out[i] = Number((r >> shift) & 0xffn);
    out[32 + i] = Number((s >> shift) & 0xffn);
  }
  return out;
}
