import { parseAmount, formatAmount, localDate, extractTicket } from "./expense-utils.js";

const $ = id => document.getElementById(id);
let db;
let photoUrl;
let scanning = false;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mis-tickets", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("expenses", { keyPath: "id", autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Cerrá otras pestañas de la app y volvé a intentarlo."));
  });
}

function transaction(mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("expenses", mode);
    const request = action(tx.objectStore("expenses"));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error || request.error);
    tx.onabort = () => reject(tx.error || new Error("Operación cancelada."));
  });
}

function showError(element, prefix, error) {
  console.error(prefix, error);
  element.textContent = `${prefix} ${error.message || "Intentá nuevamente."}`;
}

function clearPhoto() {
  $("photo").value = "";
  $("photo-area").hidden = true;
  $("photo-preview").removeAttribute("src");
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = undefined;
}

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => {
      script.remove();
      reject(new Error("No se pudo cargar el lector. Revisá tu conexión a internet."));
    };
    document.head.appendChild(script);
  });
}

async function enhancePhoto(file) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(2, 3600 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No se pudo preparar la imagen.");
    context.filter = "grayscale(1) contrast(1.5)";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    image.close();
  }
}

async function render() {
  const expenses = await transaction("readonly", store => store.getAll());
  const selected = expenses.filter(item => item.date.startsWith($("month").value))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const total = selected.reduce((sum, item) => sum + item.amount, 0);
  $("monthly-total").textContent = formatAmount(total);
  $("monthly-count").textContent = `${selected.length} ${selected.length === 1 ? "gasto registrado" : "gastos registrados"}`;
  $("category-summary").replaceChildren();
  const categories = new Map();
  selected.forEach(item => categories.set(item.category, (categories.get(item.category) || 0) + item.amount));
  for (const [category, amount] of categories) {
    const tag = document.createElement("span");
    tag.textContent = `${category}: ${formatAmount(amount)}`;
    $("category-summary").append(tag);
  }
  const container = $("expenses");
  container.replaceChildren();
  if (!selected.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Todavía no hay gastos en este mes.";
    container.append(empty);
    return;
  }
  for (const item of selected) {
    const row = document.createElement("article");
    row.className = "expense";
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = item.merchant;
    const detail = document.createElement("span");
    const [year, month, day] = item.date.split("-");
    detail.textContent = `${day}/${month}/${year} · ${item.category}`;
    info.append(name, detail);
    const right = document.createElement("div");
    right.className = "expense-right";
    const amount = document.createElement("strong");
    amount.textContent = formatAmount(item.amount);
    const actions = document.createElement("div");
    actions.className = "expense-actions";
    if (item.photo) {
      const view = document.createElement("button");
      view.type = "button";
      view.textContent = "Ver ticket";
      view.addEventListener("click", () => {
        const url = URL.createObjectURL(item.photo);
        const viewer = window.open(url, "_blank");
        if (!viewer) {
          URL.revokeObjectURL(url);
          $("form-status").textContent = "No se pudo abrir la foto. Permití las ventanas emergentes e intentá nuevamente.";
        } else {
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
      });
      actions.append(view);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete";
    remove.textContent = "Eliminar";
    remove.addEventListener("click", async () => {
      if (!confirm(`¿Eliminar el gasto de ${item.merchant}?`)) return;
      try {
        await transaction("readwrite", store => store.delete(item.id));
        await render();
      } catch (error) {
        showError($("form-status"), "No se pudo eliminar el gasto.", error);
      }
    });
    actions.append(remove);
    right.append(amount, actions);
    row.append(info, right);
    container.append(row);
  }
}

$("date").value = localDate();
$("month").value = localDate().slice(0, 7);
$("save").disabled = true;

$("photo").addEventListener("change", () => {
  const file = $("photo").files[0];
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = undefined;
  if (!file) {
    $("photo-area").hidden = true;
    return;
  }
  if (!file.type.startsWith("image/")) {
    clearPhoto();
    $("scan-status").textContent = "Elegí un archivo de imagen.";
    return;
  }
  photoUrl = URL.createObjectURL(file);
  $("photo-preview").src = photoUrl;
  $("photo-area").hidden = false;
  $("scan-status").textContent = "Podés leer el ticket o completar los datos manualmente.";
});
$("clear-photo").addEventListener("click", clearPhoto);
$("scan").addEventListener("click", async () => {
  const file = $("photo").files[0];
  if (!file || scanning) return;
  scanning = true;
  $("scan").disabled = true;
  $("photo").disabled = true;
  $("clear-photo").disabled = true;
  $("save").disabled = true;
  let worker;
  try {
    $("scan-status").textContent = "Preparando el lector; la primera vez puede tardar...";
    const tesseract = await loadTesseract();
    worker = await tesseract.createWorker("spa", 1, {
      logger: message => {
        if (message.status === "recognizing text") $("scan-status").textContent = `Leyendo ticket: ${Math.round(message.progress * 100)} %`;
      }
    });
    const result = await worker.recognize(file);
    const data = extractTicket(result.data.text);
    $("scan-status").textContent = "Mejorando la imagen para una segunda lectura...";
    const enhanced = await enhancePhoto(file);
    await worker.setParameters({ tessedit_pageseg_mode: "3" });
    const secondResult = await worker.recognize(enhanced);
    const second = extractTicket(secondResult.data.text);
    const warnings = [];
    if (!data.date) data.date = second.date;
    else if (second.date && data.date !== second.date) warnings.push("fecha");
    if (data.amount === null) data.amount = second.amount;
    else if (second.amount !== null && data.amount !== second.amount) warnings.push("importe");
    if (data.merchant) $("merchant").value = data.merchant;
    if (data.date) $("date").value = data.date;
    if (data.amount !== null) $("amount").value = formatAmount(data.amount);
    const missing = [];
    if (!data.merchant) missing.push("comercio");
    if (!data.date) missing.push("fecha");
    if (data.amount === null) missing.push("importe");
    const details = [];
    if (missing.length) details.push(`No se pudo identificar: ${missing.join(", ")}.`);
    if (warnings.length) details.push(`Hay dudas sobre: ${warnings.join(", ")}.`);
    $("scan-status").textContent = `Lectura terminada. ${details.join(" ")} Revisá todos los datos antes de guardar.`;
  } catch (error) {
    showError($("scan-status"), "No se pudo leer el ticket. Podés cargar los datos manualmente.", error);
  } finally {
    if (worker) {
      try { await worker.terminate(); } catch (error) { console.error("No se pudo cerrar el lector.", error); }
    }
    scanning = false;
    $("scan").disabled = false;
    $("photo").disabled = false;
    $("clear-photo").disabled = false;
    $("save").disabled = !db;
  }
});

$("expense-form").addEventListener("submit", async event => {
  event.preventDefault();
  const amount = parseAmount($("amount").value);
  if (amount === null) {
    $("form-status").textContent = "Ingresá un importe válido mayor que cero, por ejemplo 1.250,50.";
    return;
  }
  const merchant = $("merchant").value.trim();
  if (!merchant) {
    $("form-status").textContent = "Ingresá el nombre del comercio.";
    return;
  }
  $("save").disabled = true;
  $("form-status").textContent = "";
  try {
    const date = $("date").value;
    await transaction("readwrite", store => store.add({
      merchant, date, amount, category: $("category").value, photo: $("photo").files[0] || null
    }));
    $("expense-form").reset();
    clearPhoto();
    $("date").value = localDate();
    $("month").value = date.slice(0, 7);
    $("scan-status").textContent = "Gasto guardado. Podés agregar otro ticket.";
    try {
      await render();
    } catch (error) {
      showError($("form-status"), "El gasto se guardó, pero no se pudo actualizar la lista.", error);
    }
  } catch (error) {
    showError($("form-status"), "No se pudo guardar el gasto.", error);
  } finally {
    $("save").disabled = !db;
  }
});
$("month").addEventListener("change", () => render().catch(error => showError($("form-status"), "No se pudieron cargar los gastos.", error)));

try {
  db = await openDatabase();
  await render();
  $("save").disabled = false;
} catch (error) {
  showError($("form-status"), "No se pudo abrir el almacenamiento local.", error);
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js").catch(error => {
    console.error("No se pudo activar el modo sin conexión.", error);
    $("form-status").textContent = "No se pudo activar el modo sin conexión; la app necesita internet para abrirse.";
  });
}
