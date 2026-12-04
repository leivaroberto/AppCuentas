export function encodeBytes(value) {
  const bytes = new Uint8Array(value);
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeBytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("La configuración del bloqueo es inválida.");
  const encoded = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(encoded + "=".repeat((4 - encoded.length % 4) % 4)), char => char.charCodeAt(0));
}

export function validateClientData(data, type, challenge, origin) {
  const parsed = JSON.parse(new TextDecoder().decode(data));
  if (parsed.type !== type || parsed.challenge !== encodeBytes(challenge) || parsed.origin !== origin || parsed.crossOrigin === true) {
    throw new Error("La respuesta de autenticación no coincide con esta aplicación.");
  }
}

export async function validateAuthenticatorData(data, hostname) {
  const bytes = new Uint8Array(data);
  if (bytes.length < 37) throw new Error("La respuesta del dispositivo está incompleta.");
  const expected = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hostname)));
  if (!expected.every((byte, index) => byte === bytes[index]) || (bytes[32] & 5) !== 5) {
    throw new Error("El dispositivo no confirmó la verificación requerida.");
  }
}

export function ecdsaDerToRaw(signature) {
  const bytes = new Uint8Array(signature);
  let offset = 0;
  if (bytes[offset++] !== 0x30 || bytes[offset++] !== bytes.length - 2) throw new Error("La firma del dispositivo es inválida.");
  const raw = new Uint8Array(64);
  for (let part = 0; part < 2; part += 1) {
    if (bytes[offset++] !== 0x02) throw new Error("La firma del dispositivo es inválida.");
    const length = bytes[offset++];
    if (!length || length > 33 || offset + length > bytes.length) throw new Error("La firma del dispositivo es inválida.");
    let value = bytes.slice(offset, offset + length);
    offset += length;
    if (value[0] & 0x80 || (value.length > 1 && value[0] === 0 && !(value[1] & 0x80))) {
      throw new Error("La firma del dispositivo es inválida.");
    }
    if (value.length === 33 && value[0] === 0) value = value.slice(1);
    if (value.length > 32) throw new Error("La firma del dispositivo es inválida.");
    raw.set(value, part * 32 + 32 - value.length);
  }
  if (offset !== bytes.length) throw new Error("La firma del dispositivo es inválida.");
  return raw;
}

export async function verifyAssertion(credential, config, challenge, origin, hostname) {
  if (!credential || encodeBytes(credential.rawId) !== config.id) throw new Error("La credencial no coincide con la registrada.");
  const response = credential.response;
  validateClientData(response.clientDataJSON, "webauthn.get", challenge, origin);
  await validateAuthenticatorData(response.authenticatorData, hostname);
  const key = await crypto.subtle.importKey("spki", decodeBytes(config.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", response.clientDataJSON));
  const authData = new Uint8Array(response.authenticatorData);
  const signed = new Uint8Array(authData.length + hash.length);
  signed.set(authData);
  signed.set(hash, authData.length);
  const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, ecdsaDerToRaw(response.signature), signed);
  if (!valid) throw new Error("No se pudo verificar la firma del dispositivo.");
}
