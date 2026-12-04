import { encodeBytes, decodeBytes, validateClientData, validateAuthenticatorData, verifyAssertion } from "./privacy-utils.js";

const storageKey = "mis-tickets-screen-lock";
const passwordKey = "mis-tickets-password";
const themeKey = "mis-tickets-theme";
const $ = id => document.getElementById(id);
let config;
let available = false;
let isDesktop = false;

function applyTheme(value) {
  const selected = value === null ? "green" : value;
  const input = [...document.querySelectorAll('input[name="theme"]')].find(item => item.value === selected);
  if (!input) throw new Error("El color guardado no es válido. Elegí uno de los colores disponibles.");
  document.documentElement.dataset.theme = selected;
  input.checked = true;
}

try {
  applyTheme(localStorage.getItem(themeKey));
} catch (error) {
  console.error("No se pudo cargar la apariencia.", error);
  $("appearance-status").textContent = `No se pudo cargar la apariencia. ${error.message}`;
}

for (const input of document.querySelectorAll('input[name="theme"]')) {
  input.addEventListener("change", () => {
    try {
      localStorage.setItem(themeKey, input.value);
      applyTheme(input.value);
      $("appearance-status").textContent = "Color guardado en este navegador.";
    } catch (error) {
      console.error("No se pudo guardar la apariencia.", error);
      const current = document.documentElement.dataset.theme || "green";
      document.querySelector(`input[name="theme"][value="${current}"]`).checked = true;
      $("appearance-status").textContent = "No se pudo guardar el color. Intentá nuevamente.";
    }
  });
}

function readConfig() {
  const stored = localStorage.getItem(storageKey);
  if (stored === null) return null;
  const value = JSON.parse(stored);
  if (value.version !== 1 || typeof value.id !== "string" || typeof value.publicKey !== "string") {
    throw new Error("La configuración del bloqueo es inválida.");
  }
  decodeBytes(value.id);
  decodeBytes(value.publicKey);
  return value;
}

function challenge() {
  return crypto.getRandomValues(new Uint8Array(32));
}

async function hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

async function setPassword(password) {
  if (!password || password.length < 4) {
    throw new Error("La contraseña debe tener al menos 4 caracteres.");
  }
  const hash = await hashPassword(password);
  localStorage.setItem(passwordKey, hash);
}

async function verifyPassword(password) {
  const stored = localStorage.getItem(passwordKey);
  if (!stored) return false;
  const hash = await hashPassword(password);
  return hash === stored;
}

async function authenticate() {
  const nonce = challenge();
  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: nonce,
      rpId: location.hostname,
      allowCredentials: [{ type: "public-key", id: decodeBytes(config.id), transports: ["internal"] }],
      userVerification: "required",
      timeout: 60000
    }
  });
  await verifyAssertion(credential, config, nonce, location.origin, location.hostname);
}

async function register() {
  const nonce = challenge();
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: nonce,
      rp: { id: location.hostname, name: "Mis tickets" },
      user: { id: challenge(), name: "mis-tickets", displayName: "Mis tickets" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "discouraged", userVerification: "required" },
      attestation: "none",
      timeout: 60000
    }
  });
  if (!credential || typeof credential.response.getPublicKey !== "function" ||
      typeof credential.response.getPublicKeyAlgorithm !== "function" ||
      typeof credential.response.getAuthenticatorData !== "function") {
    throw new Error("Este navegador no permite configurar el bloqueo local.");
  }
  const response = credential.response;
  validateClientData(response.clientDataJSON, "webauthn.create", nonce, location.origin);
  await validateAuthenticatorData(response.getAuthenticatorData(), location.hostname);
  const publicKey = response.getPublicKey();
  if (!publicKey || response.getPublicKeyAlgorithm() !== -7) throw new Error("El dispositivo no admite la clave necesaria para el bloqueo.");
  await crypto.subtle.importKey("spki", publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const result = { version: 1, id: encodeBytes(credential.rawId), publicKey: encodeBytes(publicKey) };
  localStorage.setItem(storageKey, JSON.stringify(result));
  return result;
}

function showFailure(element, error) {
  console.error("Bloqueo de pantalla:", error);
  element.textContent = error.name === "NotAllowedError"
    ? "La verificación se canceló o no se completó. Intentá nuevamente."
    : `No se pudo completar la operación. ${error.message || "Intentá nuevamente."}`;
}

function updatePrivacyControls() {
  $("privacy-toggle").textContent = config ? "Desactivar bloqueo" : "Activar bloqueo";
  $("privacy-toggle").disabled = !available;
  $("privacy-status").textContent = available
    ? config ? "El bloqueo está activado en este navegador." : "El bloqueo está desactivado."
    : "La autenticación del dispositivo no está disponible. Usá un dominio HTTPS o localhost y un navegador compatible.";
}

async function openApp() {
  await import("./app.js");
  $("lock-screen").hidden = true;
  $("app-header").hidden = false;
  $("app-main").hidden = false;
  updatePrivacyControls();
}

$("privacy-toggle").addEventListener("click", async () => {
  $("privacy-toggle").disabled = true;
  $("privacy-status").textContent = "Esperando la verificación del dispositivo…";
  try {
    if (config) {
      await authenticate();
      localStorage.removeItem(storageKey);
      config = null;
    } else {
      config = await register();
    }
    updatePrivacyControls();
  } catch (error) {
    updatePrivacyControls();
    showFailure($("privacy-status"), error);
  }
});

$("unlock").addEventListener("click", async () => {
  $("unlock").disabled = true;
  $("lock-status").textContent = "Esperando la verificación del dispositivo…";
  try {
    await authenticate();
    await openApp();
  } catch (error) {
    showFailure($("lock-status"), error);
    $("unlock").disabled = false;
  }
});

$("unlock-password").addEventListener("click", async () => {
  $("unlock-password").disabled = true;
  $("lock-status").textContent = "Verificando contraseña…";
  try {
    const password = $("password-input").value;
    if (!password) {
      throw new Error("Ingresá la contraseña.");
    }
    const valid = await verifyPassword(password);
    if (!valid) {
      throw new Error("Contraseña incorrecta.");
    }
    $("password-input").value = "";
    await openApp();
  } catch (error) {
    showFailure($("lock-status"), error);
    $("unlock-password").disabled = false;
  }
});

$("password-input").addEventListener("keypress", async (event) => {
  if (event.key === "Enter") {
    $("unlock-password").click();
  }
});

window.addEventListener("storage", event => {
  if (event.key === storageKey || event.key === null) location.reload();
  else if (event.key === themeKey) {
    try {
      applyTheme(event.newValue);
      $("appearance-status").textContent = "Color actualizado desde otra pestaña.";
    } catch (error) {
      console.error("No se pudo actualizar la apariencia.", error);
      $("appearance-status").textContent = `No se pudo actualizar la apariencia. ${error.message}`;
    }
  }
});

try {
  config = readConfig();
  const hostSupported = !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(location.hostname) && !location.hostname.includes(":");
  if (hostSupported && window.isSecureContext && window.PublicKeyCredential && navigator.credentials &&
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
    try {
      available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (error) {
      console.error("No se pudo comprobar la autenticación del dispositivo.", error);
    }
  }
  
  // Detectar si es desktop y mostrar opción de contraseña
  isDesktop = !window.matchMedia("(hover: none)").matches;
  if (isDesktop) {
    $("password-settings").hidden = false;
    const hasPassword = !!localStorage.getItem(passwordKey);
    if (hasPassword) {
      $("clear-password").hidden = false;
      $("new-password").value = "";
      $("password-form-status").textContent = "Contraseña configurada. Podés cambiarla o eliminarla.";
      // Mostrar el botón de contraseña en el lock screen
      $("password-section").hidden = false;
      $("lock-description").textContent = "Desbloqueá con el método de seguridad del dispositivo o tu contraseña.";
    }
  }
  
  if (config) {
    $("unlock").disabled = !available;
    $("lock-status").textContent = available
      ? "Usá el botón para verificar tu identidad."
      : "La autenticación del dispositivo no está disponible en este navegador o contexto.";
  } else {
    await openApp();
  }
} catch (error) {
  showFailure($("lock-status"), error);
}

// Event listeners para la gestión de contraseña en settings
if ($("set-password")) {
  $("set-password").addEventListener("click", async (event) => {
    event.preventDefault();
    $("set-password").disabled = true;
    try {
      const password = $("new-password").value;
      await setPassword(password);
      await config; // Si config existe, necesitamos verificar que el usuario esté autenticado
      $("new-password").value = "";
      $("clear-password").hidden = false;
      $("password-form-status").textContent = "Contraseña guardada en este navegador.";
    } catch (error) {
      console.error("Error al guardar la contraseña.", error);
      showFailure($("password-form-status"), error);
    } finally {
      $("set-password").disabled = false;
    }
  });
}

if ($("clear-password")) {
  $("clear-password").addEventListener("click", async (event) => {
    event.preventDefault();
    $("clear-password").disabled = true;
    try {
      localStorage.removeItem(passwordKey);
      $("new-password").value = "";
      $("clear-password").hidden = true;
      $("password-form-status").textContent = "Contraseña eliminada. Se desactivó el desbloqueo con contraseña.";
    } catch (error) {
      console.error("Error al eliminar la contraseña.", error);
      showFailure($("password-form-status"), error);
    } finally {
      $("clear-password").disabled = false;
    }
  });
}
