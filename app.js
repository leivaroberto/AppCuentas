import {
  parseAmount, formatAmount, localDate, extractTicket, extractQrTicket, calculateShares, filterExpenses,
  calculateBudgetStatuses, calculatePercentageShares, groupExpensesByCategory,
  buildExpensesCsv, advanceUntilFuture
} from "./expense-utils.js";

const $ = id => document.getElementById(id);
let db;
let photoUrl;
let scanning = false;
let jsQrPromise;

function activateTab(selectedTab, focus = false) {
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    const active = tab === selectedTab;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    tab.classList.toggle("active", active);
    $(tab.getAttribute("aria-controls")).hidden = !active;
  }
  if (focus) selectedTab.focus();
  selectedTab.scrollIntoView({ block: "nearest", inline: "nearest" });
}

for (const tab of document.querySelectorAll('[role="tab"]')) {
  tab.addEventListener("click", () => activateTab(tab));
  tab.addEventListener("keydown", event => {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(tab);
    let next;
    if (event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
    else if (event.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
    else if (event.key === "Home") next = tabs[0];
    else if (event.key === "End") next = tabs[tabs.length - 1];
    if (next) {
      event.preventDefault();
      activateTab(next, true);
    }
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mis-tickets", 2);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("expenses")) database.createObjectStore("expenses", { keyPath: "id", autoIncrement: true });
      if (!database.objectStoreNames.contains("budgets")) database.createObjectStore("budgets", { keyPath: "category" });
      if (!database.objectStoreNames.contains("recurring")) database.createObjectStore("recurring", { keyPath: "id", autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Cerrá otras pestañas de la app y volvé a intentarlo."));
  });
}

function transaction(mode, action, storeNames = "expenses") {
  return new Promise((resolve, reject) => {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    const tx = db.transaction(names, mode);
    const stores = Array.isArray(storeNames)
      ? Object.fromEntries(names.map(name => [name, tx.objectStore(name)]))
      : tx.objectStore(storeNames);
    const request = action(stores);
    tx.oncomplete = () => resolve(request && request.result);
    tx.onerror = () => reject(tx.error || (request && request.error));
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
  $("ticket-text").value = "";
  $("ticket-text-section").hidden = true;
  $("ticket-text-section").open = false;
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

function loadJsQr() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (jsQrPromise) return jsQrPromise;
  jsQrPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js";
    script.onload = () => {
      if (window.jsQR) resolve(window.jsQR);
      else {
        jsQrPromise = undefined;
        reject(new Error("No se pudo iniciar el lector de QR."));
      }
    };
    script.onerror = () => {
      script.remove();
      jsQrPromise = undefined;
      reject(new Error("No se pudo cargar el lector de QR. Revisá tu conexión a internet."));
    };
    document.head.appendChild(script);
  });
  return jsQrPromise;
}

async function readQr(file) {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    if ("BarcodeDetector" in window) {
      try {
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const codes = await detector.detect(image);
        if (codes.length) return codes[0].rawValue;
      } catch (error) {
        console.warn("El lector QR integrado no está disponible; se usará la alternativa.", error);
      }
    }

    const scale = Math.min(1, 2800 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("No se pudo preparar la imagen para leer el QR.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jsQR = await loadJsQr();
    const result = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, {
      inversionAttempts: "attemptBoth"
    });
    return result ? result.data : "";
  } finally {
    image.close();
  }
}

async function enhancePhoto(file, { maxSide = 3600, filter = "grayscale(1) contrast(1.5)" } = {}) {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(2, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No se pudo preparar la imagen.");
    context.filter = filter;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    image.close();
  }
}

function monthOffset(value, offset) {
  const [year, month] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function renderChart(container, rows, emptyText) {
  container.replaceChildren();
  if (!rows.length || rows.every(row => !row.amount)) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = emptyText;
    container.append(empty);
    return;
  }
  const max = Math.max(...rows.map(row => row.amount), 1);
  for (const item of rows) {
    const row = document.createElement("div");
    row.className = "chart-row";
    const label = document.createElement("div");
    label.className = "chart-label";
    const name = document.createElement("span");
    name.textContent = item.label;
    const amount = document.createElement("strong");
    amount.textContent = formatAmount(item.amount);
    label.append(name, amount);
    const track = document.createElement("div");
    track.className = "chart-track";
    const bar = document.createElement("span");
    bar.style.width = `${Math.max(2, item.amount / max * 100)}%`;
    track.append(bar);
    row.append(label, track);
    container.append(row);
  }
}

function getFilters() {
  const minText = $("filter-min").value.trim();
  const maxText = $("filter-max").value.trim();
  const minAmount = minText ? parseAmount(minText) : null;
  const maxAmount = maxText ? parseAmount(maxText) : null;
  if (minText && minAmount === null) throw new Error("Ingresá un importe mínimo válido.");
  if (maxText && maxAmount === null) throw new Error("Ingresá un importe máximo válido.");
  if (minAmount !== null && maxAmount !== null && minAmount > maxAmount) {
    throw new Error("El importe mínimo no puede superar al máximo.");
  }
  const from = $("filter-from").value;
  const to = $("filter-to").value;
  if (from && to && from > to) throw new Error("La fecha inicial no puede ser posterior a la final.");
  return {
    month: $("month").value,
    query: $("filter-query").value,
    category: $("filter-category").value,
    from, to, minAmount, maxAmount
  };
}

function getSplitDetails() {
  const mode = $("split-mode").value;
  const input = $("split-people").value.trim();
  if (mode === "equal") {
    return {
      splitMode: mode,
      splitWith: [...new Set(input.split(",").map(person => person.trim()).filter(Boolean))],
      splitPercentages: []
    };
  }
  const entries = input ? input.split(";").map(value => value.trim()).filter(Boolean) : [];
  const seen = new Set();
  const splitPercentages = entries.map(entry => {
    const match = entry.match(/^(.+?)\s*:\s*(\d{1,3})\s*%?$/);
    if (!match) throw new Error("Usá el formato Nombre: porcentaje; por ejemplo, Ana: 50; Luis: 25.");
    const person = match[1].trim();
    const percentage = Number(match[2]);
    const key = person.toLocaleLowerCase("es");
    if (!person || percentage < 1 || percentage > 100 || seen.has(key)) {
      throw new Error("Ingresá nombres únicos y porcentajes enteros entre 1 y 100.");
    }
    seen.add(key);
    return { person, basisPoints: percentage * 100 };
  });
  if (splitPercentages.reduce((sum, item) => sum + item.basisPoints, 0) > 10000) {
    throw new Error("Los porcentajes no pueden sumar más de 100 %; el resto corresponde a vos.");
  }
  return { splitMode: mode, splitWith: [], splitPercentages };
}

function renderBudgetProgress(expenses, budgets) {
  const selectedMonth = $("month").value;
  const statuses = calculateBudgetStatuses(expenses, budgets, selectedMonth);
  const summary = $("budget-summary");
  summary.replaceChildren();
  for (const item of statuses) {
    const row = document.createElement("div");
    row.className = "budget-item";
    const line = document.createElement("div");
    line.className = "budget-line";
    const label = document.createElement("strong");
    label.textContent = item.category === "*" ? "Presupuesto general" : item.category;
    const value = document.createElement("span");
    value.textContent = `${formatAmount(item.spent)} de ${formatAmount(item.amount)} · ${item.progress}%`;
    line.append(label, value);
    const track = document.createElement("div");
    track.className = "budget-track";
    const bar = document.createElement("span");
    bar.className = item.status;
    bar.style.width = `${item.progress}%`;
    track.append(bar);
    row.append(line, track);
    if (item.status !== "ok") {
      const alert = document.createElement("p");
      alert.className = "budget-alert";
      alert.textContent = item.status === "exceeded"
        ? item.spent > item.amount
          ? `Superaste el límite de ${label.textContent.toLocaleLowerCase("es")}.`
          : `Alcanzaste el límite de ${label.textContent.toLocaleLowerCase("es")}.`
        : `Estás cerca del límite de ${label.textContent.toLocaleLowerCase("es")}.`;
      row.append(alert);
    }
    summary.append(row);
  }
}

function renderBudgetList(budgets) {
  const container = $("budgets");
  container.replaceChildren();
  for (const budget of budgets) {
    const row = document.createElement("div");
    row.className = "expense";
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = budget.category === "*" ? "General" : budget.category;
    const detail = document.createElement("span");
    detail.textContent = `Límite mensual: ${formatAmount(budget.amount)}`;
    info.append(name, detail);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete";
    remove.textContent = "Quitar";
    remove.addEventListener("click", async () => {
      try {
        await transaction("readwrite", store => store.delete(budget.category), "budgets");
        await render();
      } catch (error) {
        showError($("form-status"), "No se pudo quitar el presupuesto.", error);
      }
    });
    row.append(info, remove);
    container.append(row);
  }
}

function renderRecurringList(rules) {
  const container = $("recurring-list");
  container.replaceChildren();
  const today = localDate();
  for (const rule of rules) {
    const row = document.createElement("div");
    row.className = "recurring-item";
    const line = document.createElement("div");
    line.className = "recurring-line";
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = rule.merchant;
    const due = document.createElement("span");
    due.textContent = `${formatAmount(rule.amount)} · ${rule.category} · Próximo: ${rule.nextDate}`;
    info.append(name, due);
    line.append(info);
    row.append(line);
    if (rule.nextDate <= today) {
      const actions = document.createElement("div");
      actions.className = "recurring-actions";
      const add = document.createElement("button");
      add.type = "button";
      add.className = "secondary";
      add.textContent = "Confirmar gasto";
      add.addEventListener("click", async () => {
        add.disabled = true;
        try {
          const nextDate = advanceUntilFuture(rule.nextDate, rule.frequency, localDate(), rule.anchorDay, rule.anchorMonth);
          await transaction("readwrite", stores => {
            stores.expenses.add({
              merchant: rule.merchant, amount: rule.amount, category: rule.category,
              date: rule.nextDate, photo: null, splitWith: []
            });
            stores.recurring.put({ ...rule, nextDate });
          }, ["expenses", "recurring"]);
          await render();
        } catch (error) {
          add.disabled = false;
          showError($("form-status"), "No se pudo registrar el gasto recurrente.", error);
        }
      });
      const skip = document.createElement("button");
      skip.type = "button";
      skip.className = "text-button";
      skip.textContent = "Saltear este vencimiento";
      skip.addEventListener("click", async () => {
        skip.disabled = true;
        try {
          const nextDate = advanceUntilFuture(rule.nextDate, rule.frequency, localDate(), rule.anchorDay, rule.anchorMonth);
          await transaction("readwrite", store => store.put({ ...rule, nextDate }), "recurring");
          await render();
        } catch (error) {
          skip.disabled = false;
          showError($("form-status"), "No se pudo actualizar el recordatorio.", error);
        }
      });
      actions.append(add, skip);
      row.append(actions);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button";
    remove.textContent = "Eliminar recordatorio";
    remove.addEventListener("click", async () => {
      if (!confirm(`¿Eliminar el recordatorio de ${rule.merchant}?`)) return;
      try {
        await transaction("readwrite", store => store.delete(rule.id), "recurring");
        await render();
      } catch (error) {
        showError($("form-status"), "No se pudo eliminar el recordatorio.", error);
      }
    });
    row.append(remove);
    container.append(row);
  }
}

function createExpenseRow(item) {
  const row = document.createElement("article");
  row.className = "expense";
  const info = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = item.merchant;
  const detail = document.createElement("span");
  const [year, month, day] = item.date.split("-");
  detail.textContent = `${day}/${month}/${year}`;
  info.append(name, detail);
  if (item.ticketText) {
    const ticketText = document.createElement("details");
    const summary = document.createElement("summary");
    const text = document.createElement("p");
    summary.textContent = "Texto del ticket";
    text.className = "recognized-text";
    text.textContent = item.ticketText;
    ticketText.append(summary, text);
    info.append(ticketText);
  }
  if ((item.splitWith && item.splitWith.length) || (item.splitPercentages && item.splitPercentages.length)) {
    const split = document.createElement("span");
    split.className = "split-detail";
    const shares = item.splitMode === "percent"
      ? calculatePercentageShares(item.amount, item.splitPercentages)
      : calculateShares(item.amount, item.splitWith || []);
    const percentages = new Map((item.splitPercentages || []).map(value => [value.person, value.basisPoints]));
    split.textContent = shares.map(share => {
      const percentage = percentages.get(share.person);
      const label = percentage === undefined ? share.person : `${share.person} (${percentage / 100}%)`;
      return `${label}: ${formatAmount(share.amount)}`;
    }).join(" · ");
    info.append(split);
  }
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
  return row;
}

function renderExpenses(expenses) {
  const container = $("expenses");
  container.replaceChildren();
  if (!expenses.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No hay gastos que coincidan con los filtros.";
    container.append(empty);
    return;
  }
  for (const [category, items] of groupExpensesByCategory(expenses)) {
    const group = document.createElement("details");
    group.className = "expense-group";
    const summary = document.createElement("summary");
    const title = document.createElement("strong");
    title.textContent = category;
    const count = document.createElement("span");
    count.textContent = `${items.length} ${items.length === 1 ? "gasto" : "gastos"} · ${formatAmount(items.reduce((sum, item) => sum + item.amount, 0))}`;
    summary.append(title, count);
    group.append(summary);
    for (const item of items) group.append(createExpenseRow(item));
    container.append(group);
  }
}

async function render() {
  const [expenses, budgets, recurring] = await Promise.all([
    transaction("readonly", store => store.getAll()),
    transaction("readonly", store => store.getAll(), "budgets"),
    transaction("readonly", store => store.getAll(), "recurring")
  ]);
  const month = $("month").value;
  const monthly = expenses.filter(item => item.date.startsWith(month));
  const total = monthly.reduce((sum, item) => sum + item.amount, 0);
  $("monthly-total").textContent = formatAmount(total);
  $("monthly-count").textContent = `${monthly.length} ${monthly.length === 1 ? "gasto registrado" : "gastos registrados"}`;
  $("category-summary").replaceChildren();
  const categories = new Map();
  monthly.forEach(item => categories.set(item.category, (categories.get(item.category) || 0) + item.amount));
  for (const [category, amount] of categories) {
    const tag = document.createElement("span");
    tag.textContent = `${category}: ${formatAmount(amount)}`;
    $("category-summary").append(tag);
  }
  renderBudgetProgress(expenses, budgets);
  renderBudgetList(budgets);

  const categoryRows = [...categories].map(([label, amount]) => ({ label, amount }));
  renderChart($("category-chart"), categoryRows, "Todavía no hay gastos en este mes.");
  const merchants = new Map();
  monthly.forEach(item => merchants.set(item.merchant, (merchants.get(item.merchant) || 0) + item.amount));
  const merchantRows = [...merchants].map(([label, amount]) => ({ label, amount }))
    .sort((a, b) => b.amount - a.amount).slice(0, 10);
  renderChart($("merchant-chart"), merchantRows, "Todavía no hay gastos por comercio en este mes.");
  const monthlyRows = Array.from({ length: 6 }, (_, index) => monthOffset(month, index - 5))
    .map(key => ({
      label: `${key.slice(5)}/${key.slice(2, 4)}`,
      amount: expenses.filter(item => item.date.startsWith(key)).reduce((sum, item) => sum + item.amount, 0)
    }));
  renderChart($("monthly-chart"), monthlyRows, "Todavía no hay datos para mostrar.");
  renderRecurringList(recurring.sort((a, b) => a.nextDate.localeCompare(b.nextDate)));

  try {
    const filtered = filterExpenses(expenses, getFilters())
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    $("filter-status").textContent = `${filtered.length} ${filtered.length === 1 ? "resultado" : "resultados"}`;
    renderExpenses(filtered);
  } catch (error) {
    $("filter-status").textContent = error.message;
    renderExpenses(monthly.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id));
  }
}

$("date").value = localDate();
$("recurring-date").value = localDate();
$("month").value = localDate().slice(0, 7);
$("save").disabled = true;
$("split-mode").addEventListener("change", () => {
  const percentageMode = $("split-mode").value === "percent";
  $("split-people").value = "";
  $("split-people").placeholder = percentageMode ? "Ana: 50; Luis: 25" : "Ana, Luis (opcional)";
  $("split-help").textContent = percentageMode
    ? "Ingresá porcentajes enteros; el resto del gasto corresponde a vos."
    : "Se divide en partes iguales entre vos y las personas ingresadas.";
});

$("photo").addEventListener("change", () => {
  const file = $("photo").files[0];
  $("ticket-text").value = "";
  $("ticket-text-section").hidden = true;
  $("ticket-text-section").open = false;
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

function applyTicketData(data) {
  if (data.merchant) $("merchant").value = data.merchant;
  if (data.date) $("date").value = data.date;
  if (data.amount !== null) $("amount").value = formatAmount(data.amount);
  const missing = [];
  if (!data.merchant) missing.push("comercio");
  if (!data.date) missing.push("fecha");
  if (data.amount === null) missing.push("importe");
  return missing;
}

$("extract-text").addEventListener("click", () => {
  const text = $("ticket-text").value.trim();
  if (!text) {
    $("scan-status").textContent = "El texto del ticket está vacío. Corregilo antes de extraer los datos.";
    return;
  }
  const missing = applyTicketData(extractTicket(text));
  $("scan-status").textContent = `Datos extraídos del texto. ${missing.length ? `No se pudo identificar: ${missing.join(", ")}. ` : ""}Revisá todos los datos antes de guardar.`;
});

$("scan").addEventListener("click", async () => {
  const file = $("photo").files[0];
  if (!file || scanning) return;
  scanning = true;
  $("scan").disabled = true;
  $("photo").disabled = true;
  $("clear-photo").disabled = true;
  $("ticket-text").disabled = true;
  $("extract-text").disabled = true;
  $("save").disabled = true;
  
  let worker;
  let qrData = { merchant: "", date: "", amount: null };
  let qrReadWarning = "";
  try {
    $("scan-status").textContent = "Buscando un código QR...";
    try {
      const qrValue = await readQr(file);
      if (qrValue) qrData = extractQrTicket(qrValue);
    } catch (error) {
      console.error("No se pudo leer el QR; se intentará con el texto de la factura.", error);
      qrReadWarning = "No se pudo iniciar la lectura QR; se intentará leer el texto. ";
    }
    const hasQrData = qrData.merchant || qrData.date || qrData.amount !== null;
    if (hasQrData && qrData.merchant && qrData.date && qrData.amount !== null) {
      const missing = applyTicketData(qrData);
      $("scan-status").textContent = `Datos extraídos del QR. ${missing.length ? `No se pudo identificar: ${missing.join(", ")}. ` : ""}Revisá los datos antes de guardar.`;
      return;
    }
    if (hasQrData) applyTicketData(qrData);

    $("scan-status").textContent = hasQrData
      ? "QR detectado; preparando el OCR para completar los datos..."
      : `${qrReadWarning}No se detectó un QR con datos; preparando el lector de texto...`;
    const tesseract = await loadTesseract();
    worker = await tesseract.createWorker("spa", 1, {
      logger: message => {
        if (message.status === "recognizing text") $("scan-status").textContent = `Leyendo ticket: ${Math.round(message.progress * 100)} %`;
      }
    });
    $("scan-status").textContent = "Preparando la imagen...";
    const prepared = await enhancePhoto(file, { maxSide: 2200, filter: "grayscale(1) contrast(1.2)" });
    const result = await worker.recognize(prepared);
    const data = extractTicket(result.data.text);
    $("scan-status").textContent = "Mejorando la imagen para una segunda lectura...";
    const enhanced = await enhancePhoto(file);
    await worker.setParameters({ tessedit_pageseg_mode: "3" });
    const secondResult = await worker.recognize(enhanced);
    const second = extractTicket(secondResult.data.text);
    const warnings = [];
    if (!data.merchant) data.merchant = second.merchant;
    else if (second.merchant && data.merchant.toLocaleLowerCase("es") !== second.merchant.toLocaleLowerCase("es")) warnings.push("comercio");
    if (!data.date) data.date = second.date;
    else if (second.date && data.date !== second.date) warnings.push("fecha");
    if (data.amount === null) data.amount = second.amount;
    else if (second.amount !== null && data.amount !== second.amount) warnings.push("importe");
    for (const field of ["merchant", "date", "amount"]) {
      if (qrData[field]) {
        if (data[field] && data[field] !== qrData[field]) warnings.push(field === "merchant" ? "comercio" : field === "date" ? "fecha" : "importe");
        data[field] = qrData[field];
      }
    }
    const missing = applyTicketData(data);
    $("ticket-text").value = result.data.text.trim() || secondResult.data.text.trim();
    $("ticket-text-section").hidden = !$("ticket-text").value;
    const details = [];
    if (hasQrData) details.push("Se combinaron los datos del QR y del texto; se priorizaron los del QR.");
    else if (qrReadWarning) details.push(qrReadWarning.trim());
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
    $("ticket-text").disabled = false;
    $("extract-text").disabled = false;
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
  let splitDetails;
  try {
    splitDetails = getSplitDetails();
  } catch (error) {
    $("form-status").textContent = error.message;
    return;
  }
  $("save").disabled = true;
  $("form-status").textContent = "";
  try {
    const date = $("date").value;
    await transaction("readwrite", store => store.add({
      merchant, date, amount, category: $("category").value, photo: $("photo").files[0] || null,
      ticketText: $("photo").files[0] ? $("ticket-text").value.trim() : "",
      ...splitDetails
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

$("apply-filters").addEventListener("click", () => render().catch(error => showError($("form-status"), "No se pudieron filtrar los gastos.", error)));

$("clear-filters").addEventListener("click", () => {
  $("filter-query").value = "";
  $("filter-category").value = "";
  $("filter-from").value = "";
  $("filter-to").value = "";
  $("filter-min").value = "";
  $("filter-max").value = "";
  render().catch(error => showError($("form-status"), "No se pudieron cargar los gastos.", error));
});
$("export-csv").addEventListener("click", async () => {
  try {
    const expenses = await transaction("readonly", store => store.getAll());
    const selected = filterExpenses(expenses, getFilters())
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    const blob = new Blob([buildExpensesCsv(selected)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `mis-gastos-${$("month").value || "todos"}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $("filter-status").textContent = `Se exportaron ${selected.length} gastos a CSV.`;
  } catch (error) {
    showError($("filter-status"), "No se pudo exportar el CSV.", error);
  }
});
$("budget-form").addEventListener("submit", async event => {
  event.preventDefault();
  const amount = parseAmount($("budget-amount").value);
  if (amount === null) {
    $("form-status").textContent = "Ingresá un límite válido mayor que cero.";
    return;
  }
  try {
    const category = $("budget-category").value;
    await transaction("readwrite", store => store.put({ category, amount }), "budgets");
    $("budget-amount").value = "";
    $("form-status").textContent = "";
    await render();
  } catch (error) {
    showError($("form-status"), "No se pudo guardar el presupuesto.", error);
  }
});
$("recurring-form").addEventListener("submit", async event => {
  event.preventDefault();
  const amount = parseAmount($("recurring-amount").value);
  const merchant = $("recurring-merchant").value.trim();
  if (amount === null || !merchant) {
    $("form-status").textContent = "Ingresá un concepto y un importe válido para el recordatorio.";
    return;
  }
  const nextDate = $("recurring-date").value;
  const [anchorYear, anchorMonth, anchorDay] = nextDate.split("-").map(Number);
  try {
    await transaction("readwrite", store => store.add({
      merchant, amount, category: $("recurring-category").value,
      frequency: $("recurring-frequency").value, nextDate, anchorDay, anchorMonth, anchorYear
    }), "recurring");
    $("recurring-form").reset();
    $("recurring-date").value = localDate();
    $("form-status").textContent = "";
    await render();
  } catch (error) {
    showError($("form-status"), "No se pudo guardar el recordatorio.", error);
  }
});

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
