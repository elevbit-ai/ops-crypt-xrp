import QRCode from "qrcode";
import { DEVELOPER } from "./lib/meta.js";
import {
  generateMnemonic,
  walletFromMnemonic,
  walletFromSeed,
  validateMnemonic,
  isValidXrpAddress,
} from "./lib/wallet.js";
import {
  getAccountInfo,
  getAccountTx,
  sendXrp,
  getXrpUsdPrice,
  getConnectedServer,
} from "./lib/xrpl-api.js";
import { encryptVault, decryptVault, pinHash } from "./lib/crypto-vault.js";

const STORE = "ops_crypt_xrp_vault_v1";
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

let pin = "";
let wallet = null;
let importMode = "bip39";

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._x);
  t._x = setTimeout(() => t.classList.remove("show"), 2800);
}

function show(v) {
  $$(".view").forEach((el) => el.classList.remove("active"));
  document.getElementById("view-" + v)?.classList.add("active");
}

function short(a) {
  return a ? a.slice(0, 8) + "…" + a.slice(-6) : "…";
}

function loadStored() {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "null");
  } catch {
    return null;
  }
}

async function persist(w, userPin) {
  const payload = {
    mnemonic: w.mnemonic,
    passphrase: w.passphrase || "",
    seed: w.seed,
    address: w.address,
    publicKey: w.publicKey,
    privateKey: w.privateKey,
    path: w.path,
    createdAt: new Date().toISOString(),
    developer: DEVELOPER,
  };
  const blob = await encryptVault(payload, userPin);
  const ph = await pinHash(userPin);
  localStorage.setItem(STORE, JSON.stringify({ pinHash: ph, blob, version: 1 }));
  wallet = { ...w, ...payload };
}

async function unlock(userPin) {
  const stored = loadStored();
  if (!stored) return false;
  if ((await pinHash(userPin)) !== stored.pinHash) throw new Error("Wrong PIN");
  const data = await decryptVault(stored.blob, userPin);
  if (data.mnemonic) wallet = walletFromMnemonic(data.mnemonic, data.passphrase || "");
  else if (data.seed) wallet = walletFromSeed(data.seed);
  else throw new Error("Invalid vault");
  pin = userPin;
  return true;
}

function enterApp() {
  show("home");
  $("#addr").textContent = short(wallet.address);
  refreshAll();
}

async function refreshAll() {
  if (!wallet) return;
  $("#bal").innerHTML = "… <small>XRP</small>";
  try {
    const info = await getAccountInfo(wallet.address);
    $("#bal").innerHTML = `${info.balanceXrp} <small>XRP</small>`;
    $("#api-source").textContent = info.exists
      ? `XRPL · ${info.server || getConnectedServer() || "mainnet"}`
      : "Account not activated (needs reserve)";
    const px = await getXrpUsdPrice();
    if (px != null) {
      $("#fiat").textContent = `≈ $${(parseFloat(info.balanceXrp) * px).toFixed(2)} USD`;
    }
  } catch (e) {
    $("#bal").innerHTML = "— <small>XRP</small>";
    toast(e.message || "Balance error");
  }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied");
  } catch {
    prompt("Copy:", text);
  }
}

async function paintQr(text) {
  const el = $("#qr");
  el.innerHTML = "";
  const canvas = document.createElement("canvas");
  await QRCode.toCanvas(canvas, text, {
    width: 200,
    margin: 1,
    color: { dark: "#05080f", light: "#ffffff" },
  });
  el.appendChild(canvas);
}

const stored = loadStored();
if (stored) {
  $("#pin2").classList.add("hidden");
  $("#lock-hint").textContent = "Enter your 6-digit PIN to unlock.";
}

$("#btn-pin-next").onclick = async () => {
  const p1 = $("#pin").value.trim();
  const p2 = $("#pin2").value.trim();
  if (!/^\d{6}$/.test(p1)) return toast("PIN must be 6 digits");
  if (stored) {
    try {
      await unlock(p1);
      enterApp();
    } catch (e) {
      toast(e.message || "Wrong PIN");
    }
    return;
  }
  if (p1 !== p2) return toast("PINs do not match");
  pin = p1;
  $("#step-pin").classList.add("hidden");
  $("#step-create").classList.remove("hidden");
};

$("#btn-new").onclick = () => {
  const mnemonic = generateMnemonic();
  window.__pending = mnemonic;
  $("#seed-grid").innerHTML = mnemonic
    .split(" ")
    .map((w, i) => `<span><i>${i + 1}.</i>${w}</span>`)
    .join("");
  $("#step-create").classList.add("hidden");
  $("#step-seed-show").classList.remove("hidden");
  $("#seed-confirm").checked = false;
  $("#btn-seed-done").disabled = true;
};

$("#seed-confirm").onchange = (e) => {
  $("#btn-seed-done").disabled = !e.target.checked;
};

$("#btn-seed-done").onclick = async () => {
  try {
    const w = walletFromMnemonic(window.__pending);
    await persist(w, pin);
    window.__pending = null;
    toast("Wallet created");
    enterApp();
  } catch (e) {
    toast(e.message);
  }
};

function openImport(mode) {
  importMode = mode;
  $("#step-create").classList.add("hidden");
  $("#step-import").classList.remove("hidden");
  $("#import-text").value = "";
  if (mode === "bip39") {
    $("#import-hint").textContent = "Paste BIP39 mnemonic (Trust Wallet compatible path m/44'/144'/0'/0/0)";
    $("#import-pass").classList.remove("hidden");
  } else {
    $("#import-hint").textContent = "Paste XRPL family seed (starts with s…)";
    $("#import-pass").classList.add("hidden");
  }
}

$("#btn-import-seed").onclick = () => openImport("bip39");
$("#btn-import-seed-fam").onclick = () => openImport("family");
$("#btn-import-cancel").onclick = () => {
  $("#step-import").classList.add("hidden");
  $("#step-create").classList.remove("hidden");
};

$("#btn-import-go").onclick = async () => {
  const text = $("#import-text").value.trim();
  try {
    let w;
    if (importMode === "bip39") {
      if (!validateMnemonic(text)) throw new Error("Invalid BIP39");
      w = walletFromMnemonic(text, $("#import-pass").value || "");
    } else {
      w = walletFromSeed(text);
    }
    await persist(w, pin);
    toast("Imported");
    enterApp();
  } catch (e) {
    toast(e.message || "Import failed");
  }
};

$("#btn-upload").onclick = () => $("#file-backup").click();
$("#file-backup").onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    let data;
    try {
      data = await decryptVault(text, pin);
    } catch {
      const wrap = JSON.parse(text);
      data = await decryptVault(wrap.blob || wrap, pin);
    }
    let w;
    if (data.mnemonic) w = walletFromMnemonic(data.mnemonic, data.passphrase || "");
    else if (data.seed) w = walletFromSeed(data.seed);
    else throw new Error("Backup has no seed");
    await persist(w, pin);
    toast("Backup restored");
    enterApp();
  } catch (err) {
    toast(err.message || "Upload failed");
  }
};

$$("[data-go]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const go = btn.getAttribute("data-go");
    if (go === "receive") {
      show("receive");
      $("#recv-addr").textContent = wallet.address;
      await paintQr(wallet.address);
    } else if (go === "send") {
      show("send");
      $("#send-log").textContent = "";
    } else if (go === "history") {
      show("history");
      loadHistory();
    } else if (go === "backup") show("backup");
    else if (go === "home") show("home");
  });
});

$("#btn-settings").onclick = () => show("settings");
$("#copy-addr").onclick = () => copy(wallet.address);
$("#recv-copy").onclick = () => copy(wallet.address);
$("#btn-refresh").onclick = () => {
  refreshAll();
  toast("Refreshing…");
};

async function loadHistory() {
  const box = $("#tx-list");
  box.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const txs = await getAccountTx(wallet.address);
    if (!txs.length) {
      box.innerHTML = '<p class="muted">No transactions (or account not activated).</p>';
      return;
    }
    box.innerHTML = txs
      .map((t) => {
        const inTx = t.to === wallet.address;
        return `<div class="tx-item"><div><span class="${inTx ? "in" : "out"}">${
          inTx ? "↓ In" : "↑ Out"
        }</span><br/><span class="muted">${t.type || "Tx"} · ${t.result || ""}</span></div><div><strong>${
          t.amount != null ? t.amount + " XRP" : "—"
        }</strong></div></div>`;
      })
      .join("");
  } catch (e) {
    box.innerHTML = `<p class="muted">${e.message}</p>`;
  }
}

$("#btn-send").onclick = async () => {
  const log = $("#send-log");
  const write = (m) => {
    log.textContent += m + "\n";
  };
  log.textContent = "";
  const to = $("#send-to").value.trim();
  const amt = $("#send-amt").value;
  const tag = $("#send-tag").value;
  if (!isValidXrpAddress(to)) return toast("Invalid XRP address");
  try {
    write("Connecting XRPL…");
    write("Signing Payment locally…");
    const res = await sendXrp({
      wallet,
      to,
      amountXrp: amt,
      destinationTag: tag,
    });
    write("SUCCESS\nHash: " + res.hash + "\nServer: " + res.server);
    toast("XRP sent");
    setTimeout(refreshAll, 2000);
  } catch (e) {
    write("ERROR: " + (e.message || e));
    toast(e.message || "Send failed");
  }
};

$("#btn-download-backup").onclick = async () => {
  const stored = loadStored();
  if (!stored) return toast("Nothing to export");
  const file = {
    product: "OpS Crypt XRP",
    developer: DEVELOPER,
    exportedAt: new Date().toISOString(),
    pinHash: stored.pinHash,
    blob: stored.blob,
  };
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ops-crypt-xrp-backup-${Date.now()}.opsjson`;
  a.click();
  toast("Backup downloaded");
};

function reveal(title, value) {
  if (!confirm(title + "\n\nKeep this private.")) return;
  prompt(title, value || "(unavailable)");
}

$("#btn-show-seed").onclick = () => {
  if (!wallet?.mnemonic) return toast("No BIP39 mnemonic (family seed import?)");
  reveal("BIP39 mnemonic", wallet.mnemonic);
};
$("#btn-show-seed-fam").onclick = () => {
  if (!wallet?.seed) return toast("No family seed on this wallet");
  reveal("Family seed", wallet.seed);
};
$("#btn-wipe").onclick = () => {
  if (!confirm("Wipe local wallet? Keep your backup!")) return;
  localStorage.removeItem(STORE);
  location.reload();
};

console.info(`${DEVELOPER.product} by ${DEVELOPER.name} · ${DEVELOPER.site} · ${DEVELOPER.email}`);
