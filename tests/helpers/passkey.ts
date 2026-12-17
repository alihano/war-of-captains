import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import type { PasskeyAssertion } from "@/lib/shared/passkey";

/** A passkey in software: signs the way a fingerprint reader does for this site. */
export class SoftPasskey {
  readonly credentialId = new Uint8Array(randomBytes(16));
  readonly publicKey: Uint8Array;
  private readonly key: KeyObject;

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.key = createPrivateKey(privateKey.export({ type: "pkcs8", format: "pem" }));
    const { x, y } = publicKey.export({ format: "jwk" });
    this.publicKey = new Uint8Array(Buffer.concat([Buffer.from([4]), Buffer.from(x!, "base64url"), Buffer.from(y!, "base64url")]));
  }

  assert(challenge: Uint8Array, origin = "http://localhost:3000"): PasskeyAssertion {
    const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: Buffer.from(challenge).toString("base64url"), origin, crossOrigin: false }));
    // the site's hash, then "person present and verified", then a counter
    const authenticatorData = Buffer.concat([createHash("sha256").update(new URL(origin).hostname).digest(), Buffer.from([0x05]), Buffer.alloc(4)]);
    const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]);
    return {
      authenticatorData: new Uint8Array(authenticatorData),
      clientDataJSON: new Uint8Array(clientDataJSON),
      signature: new Uint8Array(sign("sha256", signed, this.key)),
    };
  }
}
