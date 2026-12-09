import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  parseAmount, extractTicket, extractQrTicket, calculateShares, calculatePercentageShares, filterExpenses, calculateBudgetStatuses,
  groupExpensesByCategory, buildExpensesCsv, advanceRecurrenceDate, advanceUntilFuture
} from "./expense-utils.js";

test("interpreta importes habituales y rechaza valores inválidos", () => {
  assert.equal(parseAmount("1.250,50"), 125050);
  assert.equal(parseAmount("1250,5"), 125050);
  assert.equal(parseAmount("1250.50"), 125050);
  assert.equal(parseAmount("5,664.00"), 566400);
  assert.equal(parseAmount("1.250"), 125000);
  for (const value of ["", "0", "-1", "12,345", "1.2.3", "12abc"]) assert.equal(parseAmount(value), null);
});

test("reconoce importes internacionales y descarta fechas futuras mal leídas", () => {
  assert.deepEqual(extractTicket("A , EA\na COMERCIO Facturas B Original\nFecha: 24/11/2073\nRedondeo $ 0.00 Total: $ 5,664.00", "2026-12-03"), {
    merchant: "COMERCIO", date: "", amount: 566400
  });
  assert.equal(extractTicket("Comercio\nFecha: 24/11/2023", "2026-12-03").date, "2023-11-24");
  assert.equal(extractTicket("Comercio\nTotal: pendiente\nRedondeo 5,00", "2026-12-03").amount, null);
});

test("extrae el total, no el subtotal, y valida la fecha", () => {
  assert.deepEqual(extractTicket("Almacén\n12/08/2026\nSUBTOTAL 1.100,00\nTOTAL $ 1.250,50"), {
    merchant: "Almacén", date: "2026-08-12", amount: 125050
  });
  assert.deepEqual(extractTicket("Tienda\n31/02/2026\nSUBTOTAL 15,00"), {
    merchant: "Tienda", date: "", amount: null
  });
});

test("extrae importes cuando el valor del total aparece en la línea siguiente", () => {
  assert.equal(extractTicket("Almacén\nTOTAL A PAGAR\n$ 1.250,50").amount, 125050);
  assert.equal(extractTicket("Tienda\nSUBTOTAL 900,00\nTOTAL: 1.250,50 21%").amount, 125050);
});

test("prefiere el total a pagar y evita confundir impuestos o cantidades con importes", () => {
  const text = "Comercio\nTOTAL A PAGAR: ARS 1.250,50\nTOTAL IVA 21% $ 216,99\nTOTAL ARTICULOS: 3";
  assert.equal(extractTicket(text).amount, 125050);
  assert.equal(extractTicket("Comercio\nTOTAL: 3 artículos").amount, null);
  assert.equal(extractTicket("Comercio\nTOTAL IVA 21% $ 100,00").amount, null);
  assert.equal(extractTicket("Comercio\nTOTAL\n15/12/2026").amount, null);
  assert.equal(extractTicket("Comercio\nTOTAL FINAL\nARS 200,50").amount, 20050);
});

test("ignora vencimientos y busca otra fecha válida cuando la indicada no se puede usar", () => {
  assert.equal(extractTicket("Comercio\nFecha vencimiento: 01/01/2027\n2026-12-03", "2026-12-04").date, "2026-12-03");
  assert.equal(extractTicket("Comercio\nFecha: 31/02/2026\n01/12/2026", "2026-12-04").date, "2026-12-01");
  assert.equal(extractTicket("Comercio\nFecha: 05/12/2026 03/12/2026", "2026-12-04").date, "2026-12-03");
});

test("extrae fecha e importe del QR fiscal de factura", () => {
  const payload = {
    ver: 1,
    fecha: "2026-12-01",
    cuit: 30123456789,
    importe: 1250.5,
    moneda: "PES"
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  assert.deepEqual(extractQrTicket(`https://www.afip.gob.ar/fe/qr/?p=${encoded}`, "2026-12-09"), {
    merchant: "", date: "2026-12-01", amount: 125050
  });
});

test("lee datos de QR JSON y omite fechas futuras e importes inválidos", () => {
  assert.deepEqual(extractQrTicket(JSON.stringify({
    comercio: "Almacén",
    fecha: "2026-12-01",
    importe: "AR$ 1.250,50"
  }), "2026-12-09"), {
    merchant: "Almacén", date: "2026-12-01", amount: 125050
  });
  assert.deepEqual(extractQrTicket(JSON.stringify({
    comercio: "Almacén",
    fecha: "2027-01-01",
    importe: "no disponible"
  }), "2026-12-09"), {
    merchant: "Almacén", date: "", amount: null
  });
});

test("divide importes en partes iguales y distribuye los centavos restantes", () => {
  assert.deepEqual(calculateShares(100, ["Ana", "Luis"]), [
    { person: "Vos", amount: 34 }, { person: "Ana", amount: 33 }, { person: "Luis", amount: 33 }
  ]);
  assert.equal(calculateShares(100, ["Ana", "Ana", " "]).length, 2);
});

test("calcula divisiones porcentuales y conserva el total en centavos", () => {
  assert.deepEqual(calculatePercentageShares(10001, [
    { person: "Ana", basisPoints: 5000 }, { person: "Luis", basisPoints: 2500 }
  ]), [
    { person: "Vos", amount: 2500 }, { person: "Ana", amount: 5001 }, { person: "Luis", amount: 2500 }
  ]);
  assert.throws(() => calculatePercentageShares(100, [{ person: "Ana", basisPoints: 10001 }]));
});

test("filtra gastos por mes, comercio, categoría, fechas e importes", () => {
  const expenses = [
    { merchant: "Super Uno", date: "2026-12-01", amount: 5000, category: "Hogar" },
    { merchant: "Super Dos", date: "2026-11-15", amount: 3000, category: "Alimentación" }
  ];
  const found = filterExpenses(expenses, {
    month: "2026-12", query: "super", category: "Hogar", from: "", to: "",
    minAmount: 4000, maxAmount: null
  });
  assert.deepEqual(found, [expenses[0]]);
});

test("agrupa los movimientos por categoría", () => {
  const expenses = [
    { merchant: "Taxi", category: "Transporte" },
    { merchant: "Verdulería", category: "Alimentación" },
    { merchant: "Colectivo", category: "Transporte" }
  ];
  assert.deepEqual(groupExpensesByCategory(expenses), [
    ["Alimentación", [expenses[1]]],
    ["Transporte", [expenses[0], expenses[2]]]
  ]);
});

test("calcula avance y alerta de presupuesto mensual", () => {
  const result = calculateBudgetStatuses(
    [{ date: "2026-12-01", amount: 8000, category: "Hogar" }],
    [{ category: "Hogar", amount: 10000 }],
    "2026-12"
  );
  assert.equal(result[0].status, "approaching");
  assert.equal(result[0].progress, 80);
});

test("genera CSV escapando separadores y comillas", () => {
  const csv = buildExpensesCsv([{
    date: "2026-12-01", merchant: 'Tienda; "Centro"', category: "Hogar", amount: 125050, splitWith: ["Ana"]
  }]);
  assert.match(csv, /"Tienda; ""Centro"""/);
  assert.match(csv, /"1\.250,50"/);
  assert.match(csv, /"Ana"/);
});

test("avanza recurrencias respetando el día ancla y salta vencimientos pasados", () => {
  assert.equal(advanceRecurrenceDate("2026-01-31", "monthly", 31, 1), "2026-02-28");
  assert.equal(advanceRecurrenceDate("2026-02-28", "monthly", 31, 1), "2026-03-31");
  assert.equal(advanceUntilFuture("2026-10-01", "monthly", "2026-12-04", 1, 10), "2027-01-01");
});
