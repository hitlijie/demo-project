"use strict";

const form = document.getElementById("download-form");
const keyInput = document.getElementById("download-key");
const prepareButton = document.getElementById("prepare-button");
const statusMessage = document.getElementById("status");
const ready = document.getElementById("ready");
const downloadLink = document.getElementById("download-link");
const shareButton = document.getElementById("share-button");
const filename = "customer_equipment_20261204.xlsx";
const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
let objectURL;
let preparedFile;

document.getElementById("reveal-key").addEventListener("click", (event) => {
  const reveal = keyInput.type === "password";
  keyInput.type = reveal ? "text" : "password";
  event.currentTarget.textContent = reveal ? "隐藏" : "显示";
  event.currentTarget.setAttribute("aria-label", reveal ? "隐藏下载密钥" : "显示下载密钥");
  event.currentTarget.setAttribute("aria-pressed", String(reveal));
});

function clearPreparedFile() {
  if (objectURL) URL.revokeObjectURL(objectURL);
  objectURL = undefined;
  preparedFile = undefined;
  downloadLink.removeAttribute("href");
  ready.hidden = true;
  shareButton.hidden = true;
}

keyInput.addEventListener("input", () => {
  clearPreparedFile();
  statusMessage.textContent = "文件以加密形式保存。只有持有密钥的人才能解密。";
});

keyInput.addEventListener("invalid", () => {
  clearPreparedFile();
  statusMessage.textContent = "请先粘贴本次对话提供的下载密钥。";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearPreparedFile();
  const encoded = keyInput.value.replace(/\s+/g, "");
  if (!/^[a-fA-F0-9]{64}$/.test(encoded)) {
    statusMessage.textContent = "密钥应为完整的 64 位十六进制字符（0–9、a–f），请重新复制本次对话中的密钥。";
    return;
  }
  if (!globalThis.crypto?.subtle) {
    statusMessage.textContent = "此浏览器不能解密文件。请在新版 Safari、Chrome 或系统浏览器中打开此页面。";
    return;
  }
  prepareButton.disabled = true;
  keyInput.disabled = true;
  statusMessage.textContent = "正在读取并解密文件，请稍候……";
  try {
    const response = await fetch("./equipment.enc", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error("file-fetch");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const magic = new TextDecoder().decode(bytes.subarray(0, 4));
    if (magic !== "CED1" || bytes.length < 33) throw new Error("file-format");
    const keyBytes = new Uint8Array(encoded.match(/.{2}/g).map((part) => parseInt(part, 16)));
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
    keyBytes.fill(0);
    const data = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.subarray(4, 16), tagLength: 128 },
      key,
      bytes.subarray(16),
    );
    const blob = new Blob([data], { type: mime });
    objectURL = URL.createObjectURL(blob);
    downloadLink.href = objectURL;
    if (typeof File !== "undefined") {
      preparedFile = new File([blob], filename, { type: mime });
      shareButton.hidden = !(typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [preparedFile] }));
    }
    keyInput.value = "";
    keyInput.type = "password";
    document.getElementById("reveal-key").textContent = "显示";
    document.getElementById("reveal-key").setAttribute("aria-label", "显示下载密钥");
    document.getElementById("reveal-key").setAttribute("aria-pressed", "false");
    ready.hidden = false;
    statusMessage.textContent = "解密成功。请点击下方按钮保存文件。";
    downloadLink.focus();
  } catch (error) {
    statusMessage.textContent = error.message === "file-fetch"
      ? "文件读取失败。请确认页面已发布，并刷新后重试。"
      : error.message === "file-format"
        ? "文件内容不完整，请刷新后重试。"
        : "解密未成功。请检查密钥是否复制完整；若仍失败，请返回对话反馈。";
  } finally {
    prepareButton.disabled = false;
    keyInput.disabled = false;
  }
});

shareButton.addEventListener("click", async () => {
  if (!preparedFile || typeof navigator.share !== "function") return;
  try {
    await navigator.share({ files: [preparedFile] });
  } catch (error) {
    if (error.name !== "AbortError") {
      statusMessage.textContent = "系统分享未成功，请改用“保存 Excel 文件”按钮。";
    }
  }
});

window.addEventListener("pagehide", clearPreparedFile);
