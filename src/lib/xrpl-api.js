import { Client, dropsToXrp, xrpToDrops, isValidClassicAddress } from "xrpl";
import { XRPL_SERVERS } from "./meta.js";

let client = null;
let connectedServer = null;

export async function getClient() {
  if (client && client.isConnected()) return client;
  const errors = [];
  for (const url of XRPL_SERVERS) {
    try {
      const c = new Client(url, { connectionTimeout: 12000 });
      await c.connect();
      client = c;
      connectedServer = url;
      return client;
    } catch (e) {
      errors.push(`${url}: ${e.message || e}`);
    }
  }
  throw new Error("XRPL servers unavailable: " + errors.join(" | "));
}

export function getConnectedServer() {
  return connectedServer;
}

export async function disconnect() {
  if (client && client.isConnected()) {
    try {
      await client.disconnect();
    } catch (_) {}
  }
  client = null;
  connectedServer = null;
}

export async function getAccountInfo(address) {
  const c = await getClient();
  try {
    const resp = await c.request({
      command: "account_info",
      account: address,
      ledger_index: "validated",
    });
    const balDrops = resp.result.account_data.Balance;
    return {
      exists: true,
      balanceXrp: dropsToXrp(balDrops),
      balanceDrops: balDrops,
      sequence: resp.result.account_data.Sequence,
      ownerCount: resp.result.account_data.OwnerCount,
      server: connectedServer,
    };
  } catch (e) {
    if (String(e.data?.error || e.message || e).includes("actNotFound") || e.data?.error === "actNotFound") {
      return {
        exists: false,
        balanceXrp: "0",
        balanceDrops: "0",
        note: "Account not funded yet (needs reserve activation)",
        server: connectedServer,
      };
    }
    throw e;
  }
}

export async function getAccountTx(address, limit = 15) {
  const c = await getClient();
  try {
    const resp = await c.request({
      command: "account_tx",
      account: address,
      limit,
      ledger_index_min: -1,
      ledger_index_max: -1,
    });
    return (resp.result.transactions || []).map((t) => {
      const tx = t.tx || t.tx_json || {};
      const meta = t.meta || {};
      const isPay = tx.TransactionType === "Payment";
      let amount = null;
      if (isPay) {
        const a = tx.Amount;
        amount = typeof a === "string" ? dropsToXrp(a) : a?.value || null;
      }
      return {
        hash: tx.hash || t.hash,
        type: tx.TransactionType,
        from: tx.Account,
        to: tx.Destination,
        amount,
        destinationTag: tx.DestinationTag,
        validated: t.validated,
        result: meta.TransactionResult,
      };
    });
  } catch (e) {
    if (e.data?.error === "actNotFound") return [];
    throw e;
  }
}

export async function sendXrp({ wallet, to, amountXrp, destinationTag }) {
  if (!isValidClassicAddress(to) && !/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(to)) {
    throw new Error("Invalid XRP address");
  }
  const amt = parseFloat(amountXrp);
  if (!(amt > 0)) throw new Error("Invalid amount");

  const c = await getClient();
  const payment = {
    TransactionType: "Payment",
    Account: wallet.address,
    Destination: to.trim(),
    Amount: xrpToDrops(String(amt)),
  };
  if (destinationTag !== "" && destinationTag != null && !Number.isNaN(Number(destinationTag))) {
    payment.DestinationTag = Number(destinationTag);
  }

  // Use xrpl Wallet object
  const { Wallet } = await import("xrpl");
  let xrplWallet;
  if (wallet.mnemonic) {
    xrplWallet = Wallet.fromMnemonic(wallet.mnemonic, {
      derivationPath: wallet.path || "m/44'/144'/0'/0/0",
      mnemonicEncoding: "bip39",
      passphrase: wallet.passphrase || undefined,
    });
  } else if (wallet.seed) {
    xrplWallet = Wallet.fromSeed(wallet.seed);
  } else if (wallet.privateKey) {
    xrplWallet = new Wallet(wallet.publicKey, wallet.privateKey);
  } else {
    throw new Error("No signing material");
  }

  const prepared = await c.autofill(payment);
  const signed = xrplWallet.sign(prepared);
  const result = await c.submitAndWait(signed.tx_blob);
  const code = result.result.meta?.TransactionResult || result.result.engine_result;
  if (code !== "tesSUCCESS") {
    throw new Error("TX failed: " + code);
  }
  return {
    hash: result.result.hash,
    result: code,
    server: connectedServer,
  };
}

export async function getXrpUsdPrice() {
  try {
    const r = await fetch("https://api.coinbase.com/v2/prices/XRP-USD/spot");
    const j = await r.json();
    return parseFloat(j.data.amount);
  } catch {
    try {
      const r = await fetch(
        "https://api.coingecko.com/api/v3/simple/price?ids=ripple&vs_currencies=usd"
      );
      const j = await r.json();
      return j.ripple.usd;
    } catch {
      return null;
    }
  }
}
