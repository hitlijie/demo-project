const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, createCipheriv, webcrypto } = require("node:crypto");

const app = path.resolve(__dirname, "../equipment-download");
const read = (name) => fs.readFileSync(path.join(app, name));

function encrypt(data, key, iv) {
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  return Buffer.concat([Buffer.from("CED1"), iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
}

async function decrypt(payload, rawkey) {
  const key = await webcrypto.subtle.importKey("raw", rawkey, "AES-GCM", false, ["decrypt"]);
  return Buffer.from(await webcrypto.subtle.decrypt(
    { name: "AES-GCM", iv: payload.subarray(4, 16), tagLength: 128 },
    key, payload.subarray(16),
  ));
}

test("Node payload decrypts through the browser Web Crypto protocol", async () => {
  const key = randomBytes(32);
  const plaintext = Buffer.concat([Buffer.from("PK"), randomBytes(4096)]);
  assert.deepEqual(await decrypt(encrypt(plaintext, key, randomBytes(12)), key), plaintext);
});

test("incorrect key and modified payload fail authentication", async () => {
  const key = randomBytes(32);
  const payload = encrypt(randomBytes(128), key, randomBytes(12));
  await assert.rejects(decrypt(payload, randomBytes(32)));
  payload[20] ^= 1;
  await assert.rejects(decrypt(payload, key));
});

test("published payload is encrypted, not a plaintext workbook", () => {
  const payload = read("equipment.enc");
  assert.equal(payload.subarray(0, 4).toString(), "CED1");
  assert.ok(payload.length > 32);
  assert.notEqual(payload.subarray(0, 2).toString(), "PK");
  assert.ok(!fs.readdirSync(app).some((name) => /\.(xlsx|zip|key)$/i.test(name)));
});

test("page uses local assets, no storage, and a separate user-gesture download", () => {
  const html = read("index.html").toString();
  const js = read("download.js").toString();
  assert.ok(html.includes('name="viewport"'));
  assert.ok(html.includes('id="download-link"'));
  assert.ok(html.includes('aria-live="polite"'));
  assert.ok(html.includes('rel="icon" href="data:,"'));
  assert.ok(html.includes('form-action \'none\''));
  assert.ok(!/https?:\/\//.test(html + js));
  assert.ok(!/localStorage|sessionStorage|document\.cookie|console\./.test(js));
  assert.ok(js.includes('credentials: "same-origin"'));
  assert.ok(js.includes('keyInput.value = ""'));
  assert.ok(js.includes('keyInput.addEventListener("invalid"'));
  assert.ok(js.includes("十六进制字符（0–9、a–f）"));
  assert.ok(!/\.click\(\)/.test(js));
});
