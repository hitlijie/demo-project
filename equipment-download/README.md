# Private equipment workbook delivery

Publish this folder as a **private** static app. Hosting supplies sign-in; the
page does not implement a login screen or use third-party scripts or services.

The Git repository is public. Consequently, it contains only an authenticated
AES-256-GCM ciphertext (`equipment.enc`), never a plaintext workbook or its key.
The owner receives the randomly generated 256-bit key separately in their
private conversation. Entering it decrypts the workbook in the browser through
Web Crypto. The page never transmits or persists the entered key.

Payload format: four ASCII bytes `CED1`, a 12-byte random IV, then ciphertext
with the 16-byte GCM authentication tag appended. Each payload must use a fresh,
cryptographically random key and IV. Preserve the original workbook bytes.

The explicit second-step download button supports browsers that require a
fresh user gesture after asynchronous decryption. A system file-share button
is also available when the browser reports file-sharing support.

Local preview:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory equipment-download
```

Tests, from the repository root:

```sh
node --test tests/equipment-download.test.cjs
```

Never put a key into this folder, source control, URL query strings, screenshots,
logs, or a published file. All plaintext Excel/ZIP files remain outside this
project; `.gitignore` is an additional accidental-staging guard.
