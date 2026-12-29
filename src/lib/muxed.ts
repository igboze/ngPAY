import { Address, StrKey, xdr } from "@stellar/stellar-sdk";

type Cap84StrKey = typeof StrKey & {
  encodeMuxedContract: (data: Buffer) => string;
  decodeMuxedContract: (address: string) => Buffer;
  isValidMuxedContract: (address: string) => boolean;
};

const cap84StrKey = StrKey as Cap84StrKey;

/**
 * Encodes a Stellar Soroban Contract ID (`C...`) + 64-bit unsigned muxed ID
 * into a Protocol 30 CAP-84 Muxed Contract Address (`W...`) using the
 * native `@stellar/stellar-sdk` v17.5+ StrKey codec.
 */
export function encodeMuxedContractAddress(
  contractId: string,
  muxedId: bigint | number | string
): string {
  const idBig = BigInt(muxedId);
  if (idBig < 0n || idBig > 0xffffffffffffffffn) {
    throw new Error("Muxed ID must be an unsigned 64-bit integer");
  }

  const rawContract = StrKey.decodeContract(contractId);
  const payload = Buffer.alloc(40);
  payload.set(rawContract, 0);
  payload.writeBigUInt64BE(idBig, 32);

  return cap84StrKey.encodeMuxedContract(payload);
}

/**
 * Decodes a Protocol 30 CAP-84 `W...` Muxed Contract Address back into its
 * underlying `C...` contract ID and 64-bit unsigned muxed ID string.
 */
export function decodeMuxedContractAddress(wAddress: string): {
  contractId: string;
  muxedId: string;
} {
  const clean = wAddress.trim();
  if (!cap84StrKey.isValidMuxedContract(clean)) {
    throw new Error("Not a valid CAP-84 W... muxed contract address");
  }
  const payload = Buffer.from(cap84StrKey.decodeMuxedContract(clean));
  if (payload.length !== 40) {
    throw new Error("Invalid CAP-84 W... muxed contract payload length");
  }
  const rawContract = payload.subarray(0, 32);
  const idBig = payload.readBigUInt64BE(32);
  return {
    contractId: StrKey.encodeContract(rawContract),
    muxedId: idBig.toString(),
  };
}

export function isValidMuxedContractAddress(wAddress: string): boolean {
  try {
    const clean = wAddress.trim();
    if (!cap84StrKey.isValidMuxedContract(clean)) return false;
    const payload = cap84StrKey.decodeMuxedContract(clean);
    return payload.length === 40;
  } catch {
    return false;
  }
}

/**
 * Converts a CAP-84 `C...` + `u64` muxed ID into a native Protocol 30
 * Soroban `ScVal` (`SC_ADDRESS_TYPE_MUXED_CONTRACT`) via `Address.fromString(W...)`.
 */
export function muxedContractToScVal(
  contractId: string,
  muxedId: bigint | number | string
): xdr.ScVal {
  const wAddr = encodeMuxedContractAddress(contractId, muxedId);
  return Address.fromString(wAddr).toScVal();
}

export function buildSep0007PayUri(params: {
  destination: string;
  amount?: string;
  assetCode?: string;
  assetIssuer?: string;
  memo?: string;
}): string {
  const url = new URL("web+stellar:pay");
  url.searchParams.set("destination", params.destination);
  if (params.amount) url.searchParams.set("amount", params.amount);
  if (params.assetCode && params.assetIssuer) {
    url.searchParams.set("asset_code", params.assetCode);
    url.searchParams.set("asset_issuer", params.assetIssuer);
  }
  if (params.memo) url.searchParams.set("memo", params.memo);
  return url.toString();
}
