import "server-only";
import { Account, BASE_FEE, Operation, rpc, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { getConfig } from "@/lib/env";

/** The game's Stellar RPC connection and helpers to build contract calls on the server. */

let server: rpc.Server | undefined;
let serverUrl: string | undefined;

export function stellarRpc(): rpc.Server {
  const { rpcUrl } = getConfig().stellar;
  if (!server || serverUrl !== rpcUrl) {
    server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
    serverUrl = rpcUrl;
  }
  return server;
}

/**
 * A contract call from `source`, ready to simulate. Simulation needs only the source's current sequence number, so any
 * existing account will do; nothing built here is signed by the source unless the caller signs it.
 */
export async function buildCall(
  source: string,
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  auth: xdr.SorobanAuthorizationEntry[] = [],
) {
  const { networkPassphrase } = getConfig().stellar;
  const account = await stellarRpc().getAccount(source);
  return new TransactionBuilder(new Account(account.accountId(), account.sequenceNumber()), { fee: BASE_FEE, networkPassphrase })
    .addOperation(Operation.invokeContractFunction({ contract, function: fn, args, auth }))
    .setTimeout(60)
    .build();
}
