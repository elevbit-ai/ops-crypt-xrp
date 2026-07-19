import * as bip39 from "bip39";
import { Wallet } from "xrpl";
import { DEVELOPER } from "./meta.js";

export function generateMnemonic() {
  return bip39.generateMnemonic(128);
}

export function validateMnemonic(m) {
  return bip39.validateMnemonic((m || "").trim().toLowerCase());
}

/**
 * Create XRPL wallet from BIP39 (path used by many multi-coin wallets: m/44'/144'/0'/0/0)
 */
export function walletFromMnemonic(mnemonic, passphrase = "") {
  const m = mnemonic.trim().toLowerCase();
  if (!validateMnemonic(m)) throw new Error("Invalid BIP39 mnemonic / Frase BIP39 inválida");
  // xrpl.js Wallet.fromMnemonic
  const w = Wallet.fromMnemonic(m, {
    derivationPath: "m/44'/144'/0'/0/0",
    mnemonicEncoding: "bip39",
    passphrase: passphrase || undefined,
  });
  return normalize(w, { mnemonic: m, passphrase: passphrase || "", path: "m/44'/144'/0'/0/0" });
}

export function walletFromSeed(familySeed) {
  const w = Wallet.fromSeed(familySeed.trim());
  return normalize(w, { mnemonic: null, familySeed: familySeed.trim(), path: "family-seed" });
}

export function walletGenerate() {
  const mnemonic = generateMnemonic();
  return walletFromMnemonic(mnemonic);
}

function normalize(w, extra = {}) {
  return {
    address: w.classicAddress || w.address,
    publicKey: w.publicKey,
    privateKey: w.privateKey,
    seed: w.seed || extra.familySeed || null,
    mnemonic: extra.mnemonic || null,
    passphrase: extra.passphrase || "",
    path: extra.path || "m/44'/144'/0'/0/0",
    network: "XRPL Mainnet",
    developer: DEVELOPER,
    compatibleWith: ["Trust Wallet (BIP39 XRP)", "Xumm (import)", "Many multi-coin wallets"],
    notCompatible: ["MetaMask (EVM only — no native XRP)"],
  };
}

export function isValidXrpAddress(addr) {
  return typeof addr === "string" && /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(addr.trim());
}
