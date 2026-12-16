import { Address, Asset, xdr } from "@stellar/stellar-sdk";

/**
 * What the passkey relay (POST /api/stellar/relay) passes on to the fee-paying relayer. The public relayer only answers
 * browsers from origins on its own list, so the browser's passkey kit sends `{ func, auth }` here and the server forwards
 * it. To keep that from becoming an open fee tap, only the game's own calls go through:
 *  - deploying a passkey smart account (the configured account WASM, nothing else), and
 *  - `transfer` on the Gold token or on native XLM (sending Gold to the treasury; funding a new account on testnet).
 * Every auth entry must be an address credential: the relayer's own accounts must never be what authorizes the call.
 */
export interface RelayRules {
  accountWasmHash: string;
  goldContract: string;
  networkPassphrase: string;
}

export class RelayRefused extends Error {}

const MAX_AUTH = 8;

export function checkRelayRequest(func: string, auth: string[], rules: RelayRules): void {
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
      break;
    }
    case "hostFunctionTypeInvokeContract": {
      const call = host.invokeContract;
      const contract = Address.fromScAddress(call.contractAddress).toString();
      const allowed = [rules.goldContract, Asset.native().contractId(rules.networkPassphrase)];
      if (!allowed.includes(contract) || call.functionName.toString() !== "transfer") {
        throw new RelayRefused("only Gold and XLM transfers are relayed");
      }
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
    if (entry.credentials.type !== "sorobanCredentialsAddress") {
      throw new RelayRefused("auth entries must carry address credentials");
    }
  }
}
