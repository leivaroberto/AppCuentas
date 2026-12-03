export function parseAmount(input) {
  let value = input.trim().replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(value)) return null;
  if (value.includes(",")) {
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

export function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function extractTicket(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  let amount = null;
  for (const line of lines) {
    if (!/\btotal\b/i.test(line) || /\b(subtotal|sub\s+total)\b/i.test(line)) continue;
    const values = line.match(/\d[\d.,]*/g);
    if (values) {
      const parsed = parseAmount(values[values.length - 1]);
      if (parsed !== null) amount = parsed;
    }
  }
  const dateMatch = text.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})\b/);
  let date = "";
  if (dateMatch) {
    const day = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const year = Number(dateMatch[3].length === 2 ? `20${dateMatch[3]}` : dateMatch[3]);
    const candidate = new Date(year, month - 1, day);
    if (candidate.getFullYear() === year && candidate.getMonth() === month - 1 && candidate.getDate() === day) {
      date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return { merchant: lines[0]?.slice(0, 100) || "", date, amount };
}
