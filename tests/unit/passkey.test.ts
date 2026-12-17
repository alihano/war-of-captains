import { createHash, createPublicKey, verify } from "node:crypto";
import { Address, authorizeInvocation, Networks, scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { authDigest, compactSignature, fromBase64Url, keyData, toBase64Url, WEBAUTHN_VERIFIER, withPasskeySignature } from "@/lib/shared/passkey";
import { accountAddress, KIT_DEPLOYER } from "@/lib/stellar/passkey-accounts";
import { credentialIdSchema, publicKeySchema } from "@/lib/stellar/passkey-request";
import { SoftPasskey } from "../helpers/passkey";

const ACCOUNT = "CCBPHCWPJXF74AGHRZMTNNRCVFWQPAKXTQJWI7KI2FCLCDMAEDMSN6MN";
const GOLD = "CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK";
const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

const entryFor = (account: string) =>
  authorizeInvocation({
    signer: async () => ({ signatureScVal: xdr.ScVal.scvVoid(), address: account }),
    publicKey: account,
    validUntilLedgerSeq: 1,
    invocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(GOLD).toScAddress(), functionName: "balance", args: [] }),
      ),
      subInvocations: [],
    }),
    networkPassphrase: Networks.TESTNET,
  });

/** ASN.1 DER of (r, s), as an authenticator writes it. */
function der(r: bigint, s: bigint) {
  const int = (n: bigint) => {
    let hex = n.toString(16);
    if (hex.length % 2) hex = `0${hex}`;
    let bytes = Buffer.from(hex, "hex");
    if (bytes[0]! & 0x80) bytes = Buffer.concat([Buffer.from([0]), bytes]);
    return Buffer.concat([Buffer.from([0x02, bytes.length]), bytes]);
  };
  const body = Buffer.concat([int(r), int(s)]);
  return new Uint8Array(Buffer.concat([Buffer.from([0x30, body.length]), body]));
}

const hex32 = (n: bigint) => n.toString(16).padStart(64, "0");

describe("passkey accounts", () => {
  it("find an account from the passkey alone: the address the old kit gave a real testnet account", () => {
    const id = fromBase64Url("Gbu3Jy6tEgJ4NPmYYzm-dA");
    expect(accountAddress(KIT_DEPLOYER, id, Networks.TESTNET)).toBe(ACCOUNT);
    expect(accountAddress(KIT_DEPLOYER, id, Networks.PUBLIC)).not.toBe(ACCOUNT);
  });

  it("base64url goes both ways, with every length of padding", () => {
    for (let n = 0; n < 70; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 251) % 256);
      expect(toBase64Url(bytes)).toBe(Buffer.from(bytes).toString("base64url"));
      expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
    }
  });

  it("turns DER signatures into 64 bytes with a low s, short integers included", () => {
    for (const [r, s] of [
      [1n, 1n],
      [ORDER - 1n, ORDER - 1n],
      [0x80n << 248n, 5n],
      [0xabcdn, ORDER / 2n],
      [0xabcdn, ORDER / 2n + 1n],
    ] as const) {
      const low = s > ORDER / 2n ? ORDER - s : s;
      expect(Buffer.from(compactSignature(der(r, s))).toString("hex")).toBe(hex32(r) + hex32(low));
    }
    const good = der(0xabcdn, 77n);
    expect(() => compactSignature(good.subarray(0, -1))).toThrow(/malformed/);
    expect(() => compactSignature(new Uint8Array([...good, 0]))).toThrow(/malformed/);
    expect(() => compactSignature(der(0n, 1n))).toThrow(/malformed/);
    expect(() => compactSignature(der(1n, ORDER))).toThrow(/malformed/);
  });

  it("signs an entry the way the smart account reads it, and for that account, expiry and call only", async () => {
    const passkey = new SoftPasskey();
    const entry = await entryFor(ACCOUNT);
    const digest = authDigest(entry, 500, Networks.TESTNET, ACCOUNT);
    expect(digest).toHaveLength(32);
    expect(authDigest(entry, 501, Networks.TESTNET, ACCOUNT)).not.toEqual(digest);
    expect(authDigest(entry, 500, Networks.PUBLIC, ACCOUNT)).not.toEqual(digest);
    expect(authDigest(entry, 500, Networks.TESTNET, GOLD)).not.toEqual(digest);

    const assertion = passkey.assert(digest);
    const signed = withPasskeySignature(entry, 500, passkey, assertion);
    const back = xdr.SorobanAuthorizationEntry.fromXdr(signed.toXdr("base64"), "base64");
    expect(back.rootInvocation.toXdr("base64")).toBe(entry.rootInvocation.toXdr("base64"));
    if (back.credentials.type !== "sorobanCredentialsAddressV2") throw new Error(back.credentials.type);
    expect(back.credentials.addressV2.signatureExpirationLedger).toBe(500);

    const payload = back.credentials.addressV2.signature;
    if (payload.type !== "scvMap") throw new Error(payload.type);
    const [rules, signers] = payload.map!;
    expect(rules!.key.type === "scvSymbol" && rules!.key.sym.toString()).toBe("context_rule_ids");
    expect(scValToNative(rules!.val)).toEqual([0]);
    const [signer] = signers!.val.type === "scvMap" ? signers!.val.map! : [];
    const [tag, verifier, key] = scValToNative(signer!.key) as [string, string, Uint8Array];
    expect([tag, verifier]).toEqual(["External", WEBAUTHN_VERIFIER]);
    expect(new Uint8Array(key)).toEqual(keyData(passkey.publicKey, passkey.credentialId));

    // what the verifier contract checks: the signature over the authenticator's data and the hash of the client's
    if (signer!.val.type !== "scvBytes") throw new Error(signer!.val.type);
    const proof = scValToNative(xdr.ScVal.fromXdr(signer!.val.bytes.toBytes())) as Record<string, Uint8Array>;
    expect(Object.keys(proof)).toEqual(["authenticator_data", "client_data", "signature"]);
    const message = Buffer.concat([proof.authenticator_data!, createHash("sha256").update(proof.client_data!).digest()]);
    const jwk = { kty: "EC", crv: "P-256", x: Buffer.from(passkey.publicKey.slice(1, 33)).toString("base64url"), y: Buffer.from(passkey.publicKey.slice(33)).toString("base64url") };
    expect(verify("sha256", message, { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, proof.signature!)).toBe(true);
    expect(JSON.parse(Buffer.from(proof.client_data!).toString()).challenge).toBe(toBase64Url(digest));
  });

  it("takes only well-formed ids and keys from the browser", () => {
    expect(credentialIdSchema.safeParse(toBase64Url(new Uint8Array(16))).success).toBe(true);
    expect(credentialIdSchema.safeParse(toBase64Url(new Uint8Array(1023))).success).toBe(true);
    for (const bad of ["", "short", "a".repeat(1400), `${"a".repeat(24)}=`, "a".repeat(25), `${"a".repeat(23)}/`]) expect(credentialIdSchema.safeParse(bad).success, bad).toBe(false);
    expect(publicKeySchema.safeParse(toBase64Url(new SoftPasskey().publicKey)).success).toBe(true);
    expect(publicKeySchema.safeParse(toBase64Url(new Uint8Array(64))).success).toBe(false);
  });
});
