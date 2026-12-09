export function parseAmount(input) {
  let value = input.trim().replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(value)) return null;
  if (value.includes(",") && value.includes(".") && value.lastIndexOf(".") > value.lastIndexOf(",")) {
    if (!/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(value)) return null;
    value = value.replace(/,/g, "");
  } else if (value.includes(",")) {
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value)) return null;
    value = value.replace(/\./g, "").replace(",", ".");
  } else if (value.includes(".")) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(value)) value = value.replace(/\./g, "");
    else if (!/^\d+\.\d{1,2}$/.test(value)) return null;
  }
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function formatAmount(cents) {
  return new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
}

export function calculateShares(amount, people) {
  const participants = ["Vos", ...new Set(people.map(person => person.trim()).filter(Boolean))];
  const base = Math.floor(amount / participants.length);
  let remainder = amount % participants.length;
  return participants.map(person => ({
    person,
    amount: base + (remainder-- > 0 ? 1 : 0)
  }));
}

export function calculatePercentageShares(amount, allocations) {
  if (allocations.some(item => !Number.isInteger(item.basisPoints) || item.basisPoints < 0)) {
    throw new Error("Los porcentajes deben ser números enteros no negativos.");
  }
  const assigned = allocations.reduce((sum, item) => sum + item.basisPoints, 0);
  if (assigned > 10000) throw new Error("Los porcentajes no pueden sumar más de 100 %.");
  const participants = [
    { person: "Vos", basisPoints: 10000 - assigned },
    ...allocations
  ].map((item, index) => {
    const wholeAmount = Math.floor(amount / 10000) * item.basisPoints;
    const partialAmount = (amount % 10000) * item.basisPoints;
    return {
      person: item.person,
      index,
      fraction: partialAmount % 10000,
      amount: wholeAmount + Math.floor(partialAmount / 10000)
    };
  });
  let remainder = amount - participants.reduce((sum, item) => sum + item.amount, 0);
  const distributionOrder = [...participants].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let index = 0; index < remainder; index += 1) distributionOrder[index].amount += 1;
  return participants.map(({ person, amount: shareAmount }) => ({ person, amount: shareAmount }));
}

export function filterExpenses(expenses, filters) {
  const query = filters.query.trim().toLocaleLowerCase("es");
  return expenses.filter(item =>
    (!filters.month || item.date.startsWith(filters.month)) &&
    (!query || item.merchant.toLocaleLowerCase("es").includes(query)) &&
    (!filters.category || item.category === filters.category) &&
    (!filters.from || item.date >= filters.from) &&
    (!filters.to || item.date <= filters.to) &&
    (filters.minAmount === null || item.amount >= filters.minAmount) &&
    (filters.maxAmount === null || item.amount <= filters.maxAmount)
  );
}

export function groupExpensesByCategory(expenses) {
  const groups = new Map();
  for (const item of expenses) {
    if (!groups.has(item.category)) groups.set(item.category, []);
    groups.get(item.category).push(item);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, "es"));
}

export function calculateBudgetStatuses(expenses, budgets, month, threshold = 0.8) {
  return budgets.map(budget => {
    const spent = expenses
      .filter(item => item.date.startsWith(month) && (budget.category === "*" || item.category === budget.category))
      .reduce((sum, item) => sum + item.amount, 0);
    return {
      ...budget,
      spent,
      progress: Math.min(100, Math.round(spent / budget.amount * 100)),
      status: spent >= budget.amount ? "exceeded" : spent >= budget.amount * threshold ? "approaching" : "ok"
    };
  });
}

export function buildExpensesCsv(expenses) {
  const escape = value => `"${String(value).replace(/"/g, '""')}"`;
  const rows = [
    ["Fecha", "Comercio", "Categoría", "Importe", "Personas para dividir"],
    ...expenses.map(item => [
      item.date,
      item.merchant,
      item.category,
      formatAmount(item.amount),
      item.splitMode === "percent"
        ? (item.splitPercentages || []).map(item => `${item.person}: ${item.basisPoints / 100}%`).join(", ")
        : (item.splitWith || []).join(", ")
    ])
  ];
  return `\uFEFF${rows.map(row => row.map(escape).join(";")).join("\r\n")}`;
}

export function advanceRecurrenceDate(date, frequency, anchorDay, anchorMonth) {
  const [year, month, day] = date.split("-").map(Number);
  const current = new Date(Date.UTC(year, month - 1, day));
  if (frequency === "weekly") {
    current.setUTCDate(current.getUTCDate() + 7);
  } else if (frequency === "monthly") {
    current.setUTCDate(1);
    current.setUTCMonth(current.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 0)).getUTCDate();
    current.setUTCDate(Math.min(anchorDay, lastDay));
  } else {
    current.setUTCFullYear(current.getUTCFullYear() + 1);
    current.setUTCMonth(anchorMonth - 1, 1);
    const lastDay = new Date(Date.UTC(current.getUTCFullYear(), anchorMonth, 0)).getUTCDate();
    current.setUTCDate(Math.min(anchorDay, lastDay));
  }
  return `${current.getUTCFullYear()}-${String(current.getUTCMonth() + 1).padStart(2, "0")}-${String(current.getUTCDate()).padStart(2, "0")}`;
}

export function advanceUntilFuture(date, frequency, today, anchorDay, anchorMonth) {
  let nextDate = date;
  for (let count = 0; nextDate <= today && count < 10000; count += 1) {
    nextDate = advanceRecurrenceDate(nextDate, frequency, anchorDay, anchorMonth);
  }
  if (nextDate <= today) throw new Error("No se pudo actualizar la fecha del gasto recurrente.");
  return nextDate;
}

export function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function findMerchant(lines) {
  for (const line of lines.slice(0, 8)) {
    const candidate = line
      .replace(/^\s*(?:[^\p{L}]*\p{L}[^\p{L}]+)?/u, "")
      .split(/\b(?:facturas?|tickets?|original|duplicado|n[uú]mero|fecha|cuit)\b/i)[0]
      .replace(/[^\p{L}\d\s&.'-]+/gu, " ")
      .trim();
    if (candidate.split(/\s+/).some(word => /^\p{L}{4,}$/u.test(word))) return candidate.slice(0, 100);
  }
  return "";
}

export function extractTicket(text, today = localDate()) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  let amount = null;
  let amountPriority = 0;
  const amountPattern = /^(?:(?:ARS|AR\$|USD|\$)\s*)?(\d[\d.,]*)(?![\d.,])/i;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const labels = line.matchAll(/\b(?:sub[\s-]*)?total\b/gi);
    for (const label of labels) {
      if (!/^total$/i.test(label[0])) continue;
      const afterTotal = line.slice(label.index + label[0].length);
      const suffix = afterTotal.match(/^\s*(?:(a\s+pagar|general|final|de\s+(?:la\s+)?compra|del\s+comprobante)\b)?\s*[:\-]?\s*/i);
      const remainder = afterTotal.slice(suffix[0].length);
      const candidate = remainder || (lines[index + 1] || "");
      const match = candidate.match(amountPattern);
      if (!match) continue;
      const trailing = candidate.slice(match[0].length).trim();
      if (trailing.startsWith("%") || /^\s*(?:art[ií]culos|productos|unidades|items)\b/i.test(trailing) || (!remainder && trailing)) continue;
      const parsed = parseAmount(match[1]);
      const priority = suffix[1] || /\b(?:importe|monto)\s*$/i.test(line.slice(0, label.index)) ? 2 : 1;
      if (parsed !== null && priority >= amountPriority) {
        amount = parsed;
        amountPriority = priority;
      }
    }
  }
  let date = "";
  const eligibleDates = lines.filter(line => !/\b(?:vencimiento|vence|inicio)\b/i.test(line));
  const dateLines = [
    ...eligibleDates.filter(line => /\bfecha\b/i.test(line)),
    ...eligibleDates.filter(line => !/\bfecha\b/i.test(line))
  ];
  for (const line of dateLines) {
    for (const match of line.matchAll(/\b(?:(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})|(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2}))\b/g)) {
      const yearText = match[1] || match[6];
      const year = Number(yearText.length === 2 ? `20${yearText}` : yearText);
      const month = Number(match[2] || match[5]);
      const day = Number(match[3] || match[4]);
      const candidate = new Date(year, month - 1, day);
      if (candidate.getFullYear() === year && candidate.getMonth() === month - 1 && candidate.getDate() === day) {
        const value = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        if (value <= today) {
          date = value;
          break;
        }
      }
    }
    if (date) break;
  }
  return { merchant: findMerchant(lines), date, amount };
}

function decodeQrPayload(value) {
  try {
    const url = new URL(value);
    const encoded = url.searchParams.get("p");
    if (!encoded) return null;
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function firstValue(source, keys) {
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

export function extractQrTicket(value, today = localDate()) {
  const text = String(value).trim();
  let payload = decodeQrPayload(text);
  if (!payload) {
    try {
      payload = JSON.parse(text);
    } catch {
      if (/^https?:\/\//i.test(text)) return { merchant: "", date: "", amount: null };
      return extractTicket(text, today);
    }
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { merchant: "", date: "", amount: null };
  }

  const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
  const merchant = firstValue(data, ["merchant", "comercio", "razonSocial", "razon_social", "businessName"]);
  const rawDate = firstValue(data, ["fecha", "date", "fechaEmision", "issueDate"]);
  const rawAmount = firstValue(data, ["importe", "amount", "total", "monto"]);
  const date = rawDate ? extractTicket(`Fecha: ${rawDate}`, today).date : "";
  const amountText = rawAmount === undefined ? "" : String(rawAmount).replace(/^(?:ARS|AR\$|USD|\$)\s*/i, "");
  const amount = amountText ? parseAmount(amountText) : null;

  return {
    merchant: typeof merchant === "string" ? merchant.trim().slice(0, 100) : "",
    date,
    amount
  };
}
