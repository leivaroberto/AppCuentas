import { test } from "node:test";
import { strict as assert } from "node:assert";
import { parseAmount, extractTicket } from "./expense-utils.js";

test("interpreta importes habituales y rechaza valores inválidos", () => {
  assert.equal(parseAmount("1.250,50"), 125050);
  assert.equal(parseAmount("1250,5"), 125050);
  assert.equal(parseAmount("1250.50"), 125050);
  assert.equal(parseAmount("1.250"), 125000);
  for (const value of ["", "0", "-1", "12,345", "1.2.3", "12abc"]) assert.equal(parseAmount(value), null);
});

test("extrae el total, no el subtotal, y valida la fecha", () => {
  assert.deepEqual(extractTicket("Almacén\n12/08/2026\nSUBTOTAL 1.100,00\nTOTAL $ 1.250,50"), {
    merchant: "Almacén", date: "2026-08-12", amount: 125050
  });
  assert.deepEqual(extractTicket("Tienda\n31/02/2026\nSUBTOTAL 15,00"), {
    merchant: "Tienda", date: "", amount: null
  });
});
