import { test } from "node:test";
import { strict as assert } from "node:assert";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { encodeBytes, ecdsaDerToRaw, verifyAssertion } from "./privacy-utils.js";

function assertionFixture() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const challenge = new Uint8Array(32).fill(42);
  const id = new Uint8Array([1, 2, 3]);
  const hostname = "localhost";
  const origin = "http://localhost:3000";
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: encodeBytes(challenge), origin }));
  const authenticatorData = Buffer.alloc(37);
  createHash("sha256").update(hostname).digest().copy(authenticatorData);
  authenticatorData[32] = 5;
  const signed = Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]);
  const signature = sign("sha256", signed, privateKey);
  return {
    challenge, origin, hostname,
    config: { id: encodeBytes(id), publicKey: encodeBytes(publicKey.export({ type: "spki", format: "der" })) },
    credential: { rawId: id, response: { clientDataJSON, authenticatorData, signature } }
  };
}

test("verifica una firma real vinculada al desafío y al origen", async () => {
  const { credential, config, challenge, origin, hostname } = assertionFixture();
  await verifyAssertion(credential, config, challenge, origin, hostname);
  await assert.rejects(verifyAssertion(credential, config, new Uint8Array(32), origin, hostname));
  await assert.rejects(verifyAssertion(credential, config, challenge, "https://otro.example", hostname));
  await assert.rejects(verifyAssertion(credential, { ...config, id: "BA" }, challenge, origin, hostname));
});

test("rechaza respuestas sin verificación de usuario o con firma modificada", async () => {
  const { credential, config, challenge, origin, hostname } = assertionFixture();
  credential.response.authenticatorData[32] = 1;
  await assert.rejects(verifyAssertion(credential, config, challenge, origin, hostname));
  credential.response.authenticatorData[32] = 5;
  credential.response.signature[credential.response.signature.length - 1] ^= 1;
  await assert.rejects(verifyAssertion(credential, config, challenge, origin, hostname));
  assert.throws(() => ecdsaDerToRaw(new Uint8Array([0x30, 0x01, 0x02])));
});
