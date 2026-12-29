import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Server as RpcServer, Api as RpcApi } from "@stellar/stellar-sdk/rpc";
import { STELLAR_CONFIG } from "./stellar-config";

const SIM_SOURCE_PUBLIC =
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export function getRpcServer(): RpcServer {
  return new RpcServer(STELLAR_CONFIG.rpcUrl, { allowHttp: false });
}

export async function simulateRead<T = unknown>(
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<T> {
  const server = getRpcServer();
  const contract = new Contract(contractId);

  // Use a lightweight dummy account object for read-only simulation
  const dummyAccount = {
    accountId: () => SIM_SOURCE_PUBLIC,
    sequenceNumber: () => "0",
    incrementSequenceNumber: () => {},
  };

  const tx = new TransactionBuilder(dummyAccount as never, {
    fee: "100",
    networkPassphrase: STELLAR_CONFIG.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (RpcApi.isSimulationError(sim)) {
    throw new Error(sim.error || `Simulation failed for ${method}`);
  }
  if (!sim.result?.retval) {
    throw new Error(`No return value from ${method}`);
  }
  return scValToNative(sim.result.retval) as T;
}

/**
 * Fetches live price from Stellar Testnet Reflector SEP-40 Oracle contracts.
 * FX Oracle: `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` (NGN, EUR, GBP, etc.)
 * CEX Oracle: `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` (XLM, BTC, ETH, USDC)
 */
export async function readReflectorPrice(
  oracleContractId: string,
  symbol: string
): Promise<{
  symbol: string;
  price: number;
  rawPrice: string;
  decimals: number;
  timestamp: number;
  oracle: string;
} | null> {
  try {
    const assetScVal = xdr.ScVal.scvVec([
      xdr.ScVal.scvSymbol("Other"),
      xdr.ScVal.scvSymbol(symbol),
    ]);

    const [decimals, priceData] = await Promise.all([
      simulateRead<number>(oracleContractId, "decimals").catch(() => 14),
      simulateRead<{ price: bigint | string; timestamp: bigint | number } | null>(
        oracleContractId,
        "lastprice",
        [assetScVal]
      ),
    ]);

    if (!priceData) return null;
    const raw = BigInt(priceData.price);
    const scale = 10 ** Number(decimals);
    const numeric = Number(raw) / scale;

    return {
      symbol,
      price: numeric,
      rawPrice: raw.toString(),
      decimals: Number(decimals),
      timestamp: Number(priceData.timestamp),
      oracle: oracleContractId,
    };
  } catch {
    return null;
  }
}

export async function getAccountBalances(publicKey: string): Promise<{
  funded: boolean;
  xlm: number;
  usdc: number;
  balances: Array<{ asset: string; balance: string; issuer?: string }>;
}> {
  try {
    const res = await fetch(
      `${STELLAR_CONFIG.horizonUrl}/accounts/${encodeURIComponent(publicKey)}`,
      { cache: "no-store" }
    );
    if (!res.ok) {
      return { funded: false, xlm: 0, usdc: 0, balances: [] };
    }
    const data = (await res.json()) as {
      balances: Array<{
        asset_type: string;
        asset_code?: string;
        asset_issuer?: string;
        balance: string;
      }>;
    };

    let xlm = 0;
    let usdc = 0;
    const list = (data.balances || []).map((b) => {
      if (b.asset_type === "native") {
        xlm = Number(b.balance);
        return { asset: "XLM", balance: b.balance };
      }
      if (b.asset_code === "USDC") {
        usdc += Number(b.balance);
      }
      return {
        asset: b.asset_code || b.asset_type,
        balance: b.balance,
        issuer: b.asset_issuer,
      };
    });

    return { funded: true, xlm, usdc, balances: list };
  } catch {
    return { funded: false, xlm: 0, usdc: 0, balances: [] };
  }
}

/**
 * Funds a Stellar Testnet account via Friendbot (10,000 test XLM).
 */
export async function fundTestnetAccount(publicKey: string): Promise<boolean> {
  const res = await fetch(
    `${STELLAR_CONFIG.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`
  );
  return res.ok;
}

/**
 * Queries live Soroban contract events via RPC `getEvents`.
 */
export async function fetchRecentContractEvents(
  contractIds: string[],
  limit = 20
): Promise<
  Array<{
    id: string;
    ledger: number;
    txHash: string;
    contractId: string;
    topics: unknown[];
    value: unknown;
    ledgerClosedAt: string;
  }>
> {
  const validIds = contractIds.filter((c) => c.startsWith("C") && c.length >= 56);
  if (validIds.length === 0) return [];

  try {
    const server = getRpcServer();
    const latest = await server.getLatestLedger();
    const startLedger = Math.max(1, latest.sequence - 10_000);

    const res = await server.getEvents({
      startLedger,
      filters: [{ type: "contract", contractIds: validIds }],
      limit,
    });

    return (res.events || []).map((ev) => ({
      id: ev.id,
      ledger: ev.ledger,
      txHash: ev.txHash,
      contractId: ev.contractId?.toString() || "",
      topics: (ev.topic || []).map((t) => {
        try {
          return scValToNative(t);
        } catch {
          return t.toXDR("base64");
        }
      }),
      value: (() => {
        try {
          return scValToNative(ev.value);
        } catch {
          return null;
        }
      })(),
      ledgerClosedAt: ev.ledgerClosedAt,
    }));
  } catch {
    return [];
  }
}

/**
 * Helper to execute a Soroban write transaction with a server/ephemeral Testnet keypair
 * (used for 1-click Testnet Judge Demos when the judge doesn't have Varial installed).
 */
export async function invokeContractWithKeypair(params: {
  keypair: Keypair;
  contractId: string;
  method: string;
  args: xdr.ScVal[];
}): Promise<{ hash: string; returnValue: unknown }> {
  const server = getRpcServer();
  const account = await server.getAccount(params.keypair.publicKey());
  const contract = new Contract(params.contractId);

  const builtTx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: STELLAR_CONFIG.networkPassphrase,
  })
    .addOperation(contract.call(params.method, ...params.args))
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(builtTx);
  prepared.sign(params.keypair);

  const sendRes = await server.sendTransaction(prepared);
  if (sendRes.status === "ERROR") {
    throw new Error(
      `Soroban tx rejected: ${JSON.stringify(sendRes.errorResult ?? sendRes)}`
    );
  }

  // Poll until confirmed (usually 3-6 seconds on Protocol 30!)
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const status = await server.getTransaction(sendRes.hash);
    if (status.status === RpcApi.GetTransactionStatus.SUCCESS) {
      const retval = status.returnValue
        ? scValToNative(status.returnValue)
        : null;
      return { hash: sendRes.hash, returnValue: retval };
    }
    if (status.status === RpcApi.GetTransactionStatus.FAILED) {
      throw new Error(`Soroban tx failed on-chain (hash: ${sendRes.hash})`);
    }
  }

  return { hash: sendRes.hash, returnValue: null };
}

export function addressScVal(addr: string): xdr.ScVal {
  return new Address(addr).toScVal();
}

export function i128ScVal(val: bigint | number): xdr.ScVal {
  return nativeToScVal(BigInt(val), { type: "i128" });
}

export function u64ScVal(val: bigint | number): xdr.ScVal {
  return nativeToScVal(BigInt(val), { type: "u64" });
}

export function u32ScVal(val: number): xdr.ScVal {
  return nativeToScVal(val, { type: "u32" });
}
