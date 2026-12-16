import { Address, xdr } from "@stellar/stellar-sdk";

/**
 * What the passkey relay (POST /api/stellar/relay) will pay the fee for. The browser's passkey kit sends `{ func, auth }`
 * there (the public relayer only answers browsers from origins on its own list). To keep that from becoming an open fee
 * tap, only the game's own calls go through:
 *  - "deploy": deploying a passkey smart account (the configured account WASM, nothing else), passed on to the public
 *    relayer, and
 *  - "deposit": `transfer` of Gold from a smart account (C…) to the treasury, paid by the game (src/lib/stellar/fee-sponsor.ts),
 *    as the public relayer sponsors only the tokens on its own list.
 * No auth entry may use source-account credentials: those would authorize the call as the relayer's own account. (Any
 * kind of address credentials is fine; simulation on protocol 30 returns AddressV2.)
 */
export interface RelayRules {
  accountWasmHash: string;
  goldContract: string;
  treasuryAddress: string;
}

export class RelayRefused extends Error {}

const MAX_AUTH = 8;

export function checkRelayRequest(func: string, auth: string[], rules: RelayRules): "deploy" | "deposit" {
  let kind: "deploy" | "deposit";
  let host: xdr.HostFunction;
  try {
    host = xdr.HostFunction.fromXDR(func, "base64");
  } catch {
    throw new RelayRefused("func is not a host function");
  }
  switch (host.type) {
    case "hostFunctionTypeCreateContractV2": {
      const exe = host.createContractV2.executable;
      if (exe.type !== "contractExecutableWasm" || exe.wasmHash.toXDR("hex") !== rules.accountWasmHash) {
        throw new RelayRefused("only the passkey account contract can be deployed");
      }
      kind = "deploy";
      break;
    }
    case "hostFunctionTypeInvokeContract": {
      const call = host.invokeContract;
      const contract = Address.fromScAddress(call.contractAddress).toString();
      if (contract !== rules.goldContract || call.functionName.toString() !== "transfer") {
        throw new RelayRefused("only Gold transfers are relayed");
      }
      const [from, to] = call.args.map((a) => {
        try {
          return Address.fromScVal(a).toString();
        } catch {
          return "";
        }
      });
      if (!from?.startsWith("C") || to !== rules.treasuryAddress) {
        throw new RelayRefused("only Gold sent from a smart account to the treasury is relayed");
      }
      kind = "deposit";
      break;
    }
    default:
      throw new RelayRefused("unsupported host function");
  }

  if (auth.length > MAX_AUTH) throw new RelayRefused("too many auth entries");
  for (const a of auth) {
    let entry: xdr.SorobanAuthorizationEntry;
    try {
      entry = xdr.SorobanAuthorizationEntry.fromXDR(a, "base64");
    } catch {
      throw new RelayRefused("auth entry is not valid XDR");
    }
    if (entry.credentials.type === "sorobanCredentialsSourceAccount") {
      throw new RelayRefused("auth entries must not use source-account credentials");
    }
  }
  return kind;
}
