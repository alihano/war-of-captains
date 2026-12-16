import { Address, Asset, Contract, Keypair, nativeToScVal, Networks, Operation, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { checkRelayRequest, RelayRefused } from "@/lib/stellar/relay";

const rules = {
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  goldContract: "CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK",
  treasuryAddress: "GC2CAHAXY3AN2XP74W3DQTJYWOBK2ICH6LTWVVXZG7XQDMNPHRJVQVCP",
};
const someone = Keypair.random().publicKey();

const hostFn = (op: xdr.Operation) => (op.body as unknown as { invokeHostFunctionOp: { hostFunction: xdr.HostFunction } }).invokeHostFunctionOp.hostFunction;
const deploy = (wasmHashHex: string) =>
  hostFn(Operation.createCustomContract({ address: new Address(someone), wasmHash: Buffer.from(wasmHashHex, "hex"), salt: Buffer.alloc(32, 1) })).toXDR("base64");
const smartAccount = "CCBPHCWPJXF74AGHRZMTNNRCVFWQPAKXTQJWI7KI2FCLCDMAEDMSN6MN";
const call = (contract: string, fn: string, from = smartAccount, to = rules.treasuryAddress) =>
  hostFn(new Contract(contract).call(fn, new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(5n, { type: "i128" }))).toXDR("base64");

const invocation = new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({ contractAddress: new Address(rules.goldContract).toScAddress(), functionName: "transfer", args: [] }),
  ),
  subInvocations: [],
});
const addressCredentials = new xdr.SorobanAddressCredentials({ address: new Address(someone).toScAddress(), nonce: xdr.Int64.fromString("1"), signatureExpirationLedger: 10, signature: xdr.ScVal.scvVoid() });
const addressAuth = new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(addressCredentials), rootInvocation: invocation }).toXDR("base64");
// protocol 30: what simulation returns on testnet now
const addressV2Auth = new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(addressCredentials), rootInvocation: invocation }).toXDR("base64");
const sourceAuth = new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation: invocation }).toXDR("base64");

describe("passkey relay rules", () => {
  it("passes a passkey account deploy and Gold deposits", () => {
    expect(checkRelayRequest(deploy(rules.accountWasmHash), [addressAuth], rules)).toBe("deploy");
    expect(checkRelayRequest(call(rules.goldContract, "transfer"), [addressAuth], rules)).toBe("deposit");
    expect(() => checkRelayRequest(call(rules.goldContract, "transfer"), [addressAuth], rules)).not.toThrow();
    expect(() => checkRelayRequest(call(rules.goldContract, "transfer"), [addressV2Auth], rules)).not.toThrow();
  });

  it("refuses other contracts (XLM too), other functions, other WASM and Gold sent anywhere else", () => {
    expect(() => checkRelayRequest(call(rules.goldContract, "transfer", someone), [addressAuth], rules)).toThrow(/smart account to the treasury/);
    expect(() => checkRelayRequest(call(rules.goldContract, "transfer", smartAccount, someone), [addressAuth], rules)).toThrow(/smart account to the treasury/);
    expect(() => checkRelayRequest(call(Asset.native().contractId(Networks.TESTNET), "transfer"), [addressAuth], rules)).toThrow(RelayRefused);
    expect(() => checkRelayRequest(deploy("00".repeat(32)), [addressAuth], rules)).toThrow(RelayRefused);
    expect(() => checkRelayRequest(call(rules.goldContract, "mint"), [addressAuth], rules)).toThrow(RelayRefused);
    expect(() => checkRelayRequest(call("CBSEF6TLSEN4BSPEXAMKNEEKU3AOBETQJC4ZDOEBRJLLNCGWNJUGQNK3", "transfer"), [addressAuth], rules)).toThrow(RelayRefused);
  });

  it("refuses source-account auth, malformed XDR and too many entries", () => {
    expect(() => checkRelayRequest(call(rules.goldContract, "transfer"), [sourceAuth], rules)).toThrow(/source-account/);
    expect(() => checkRelayRequest("not-xdr", [], rules)).toThrow(RelayRefused);
    expect(() => checkRelayRequest(call(rules.goldContract, "transfer"), ["AAAA"], rules)).toThrow(RelayRefused);
    expect(() => checkRelayRequest(call(rules.goldContract, "transfer"), Array(9).fill(addressAuth), rules)).toThrow(/too many/);
  });
});
