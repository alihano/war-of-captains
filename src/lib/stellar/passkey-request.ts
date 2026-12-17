import { z } from "zod";
import { MAX_CREDENTIAL_ID_BYTES, PUBLIC_KEY_BYTES } from "@/lib/shared/passkey";

/** A passkey's id and public key as the browser sends them (base64url, no padding). */
const base64Url = /^[A-Za-z0-9_-]+$/;
const encodedLength = (bytes: number) => Math.ceil((bytes * 4) / 3);

export const credentialIdSchema = z
  .string()
  .min(encodedLength(16))
  .max(encodedLength(MAX_CREDENTIAL_ID_BYTES))
  .regex(base64Url)
  // (a length no bytes encode to)
  .refine((s) => s.length % 4 !== 1);
export const publicKeySchema = z.string().length(encodedLength(PUBLIC_KEY_BYTES)).regex(base64Url);
