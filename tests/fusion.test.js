/* ============================================================================
 * tests/fusion.test.js
 * ----------------------------------------------------------------------------
 * Pruebas de js/fusion.js: cómo se juntan los datos de este dispositivo con
 * los de la nube sin perder nada. Correr con:  node --test
 * ==========================================================================*/

"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var Gastos = require("./preparar.js");
var Fusion = Gastos.Fusion;

/* ----------------------------------------------------------------------------
 * g(id, descripcion, monto)
 * Arma un gasto mínimo para las pruebas.
 * --------------------------------------------------------------------------*/
function g(id, descripcion, monto) {
  return { id: id, descripcion: descripcion, monto: monto || 100, moneda: "ARS", tipo: "unico", fecha: "2026-05-01", medioId: null, categoriaId: null };
}

/* ----------------------------------------------------------------------------
 * estado(gastos, extra)
 * Arma un estado con esos gastos (y lo que se pase en `extra`).
 * --------------------------------------------------------------------------*/
function estado(gastos, extra) {
  return Object.assign({ version: 3, medios: [], categorias: [], categoriasIngreso: [], gastos: gastos, ingresos: [], cotizacion: null }, extra);
}

/* ----------------------------------------------------------------------------
 * ids(e)
 * Los ids de los gastos de un estado, ordenados (para comparar sin que
 * importe el orden).
 * --------------------------------------------------------------------------*/
function ids(e) {
  return e.gastos.map(function (x) { return x.id; }).sort();
}

test("iguales() no depende del orden de las claves", function () {
  assert.ok(Fusion.iguales({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.ok(!Fusion.iguales({ a: 1 }, { a: 2 }));
  assert.ok(Fusion.iguales(null, undefined));
});

test("lo agregado en cada dispositivo se conserva", function () {
  var base = estado([g("a", "Pan")]);
  var local = estado([g("a", "Pan"), g("celu", "Agregado en el celular")]);
  var remoto = estado([g("a", "Pan"), g("compu", "Agregado en la compu")]);
  assert.deepEqual(ids(Fusion.fusionar(base, local, remoto)), ["a", "celu", "compu"]);
});

test("un borrado se respeta si el otro lado no tocó el elemento", function () {
  var base = estado([g("a", "Pan"), g("b", "Leche")]);
  var local = estado([g("a", "Pan")]);                 // acá se borró "b"
  var remoto = estado([g("a", "Pan"), g("b", "Leche")]); // la nube no lo tocó
  assert.deepEqual(ids(Fusion.fusionar(base, local, remoto)), ["a"]);
});

test("si un lado borró y el otro editó, gana la edición", function () {
  var base = estado([g("b", "Leche", 100)]);
  var local = estado([]);                       // acá se borró
  var remoto = estado([g("b", "Leche", 250)]);  // allá se editó el monto
  var r = Fusion.fusionar(base, local, remoto);
  assert.equal(r.gastos.length, 1);
  assert.equal(r.gastos[0].monto, 250);
});

test("si solo la nube editó, gana la nube; si los dos, gana este dispositivo", function () {
  var base = estado([g("a", "Pan", 100), g("b", "Leche", 100)]);
  var local = estado([g("a", "Pan", 100), g("b", "Leche", 300)]);
  var remoto = estado([g("a", "Pan", 200), g("b", "Leche", 400)]);
  var r = Fusion.fusionar(base, local, remoto);
  var porId = {};
  r.gastos.forEach(function (x) { porId[x.id] = x.monto; });
  assert.equal(porId.a, 200); // solo cambió en la nube
  assert.equal(porId.b, 300); // cambió en los dos: gana el local
});

test("se limpian las referencias a tarjetas borradas en el otro dispositivo", function () {
  var visa = { id: "m_visa", nombre: "Visa", color: "#000" };
  var base = estado([], { medios: [visa] });
  var conVisa = g("nuevo", "Compra");
  conVisa.medioId = "m_visa";
  var local = estado([conVisa], { medios: [visa] }); // acá se usó la Visa
  var remoto = estado([], { medios: [] });            // allá se borró la Visa
  var r = Fusion.fusionar(base, local, remoto);
  assert.equal(r.medios.length, 0);
  assert.equal(r.gastos[0].medioId, null);
});

test("la cotización cambiada en este dispositivo gana", function () {
  var base = estado([], { cotizacion: null });
  var local = estado([], { cotizacion: { valor: 1200, fecha: "2026-12-01" } });
  var remoto = estado([], { cotizacion: null });
  assert.equal(Fusion.fusionar(base, local, remoto).cotizacion.valor, 1200);
});

test("unir() suma lo local a la cuenta sin duplicar tarjetas del mismo nombre", function () {
  var local = estado([Object.assign(g("l1", "Local"), { medioId: "m_local" })], {
    medios: [{ id: "m_local", nombre: "visa ", color: "#111" }],
  });
  var remoto = estado([g("r1", "Remoto")], {
    medios: [{ id: "m_remoto", nombre: "Visa", color: "#222" }],
  });
  var r = Fusion.unir(local, remoto);
  assert.equal(r.medios.length, 1);
  assert.deepEqual(ids(r), ["l1", "r1"]);
  var gastoLocal = r.gastos.filter(function (x) { return x.id === "l1"; })[0];
  assert.equal(gastoLocal.medioId, "m_remoto"); // ahora apunta a la tarjeta de la cuenta
});

test("fusionar() no modifica los objetos que recibe", function () {
  var base = estado([g("a", "Pan")]);
  var local = estado([g("a", "Pan"), g("b", "Leche")]);
  var remoto = estado([g("a", "Pan")]);
  var copiaLocal = JSON.stringify(local);
  Fusion.fusionar(base, local, remoto);
  assert.equal(JSON.stringify(local), copiaLocal);
});

test("los gastos diarios se fusionan y se limpian sus categorías borradas", function () {
  var cafe = { id: "c_cafe", nombre: "Café" };
  var base = estado([], { categorias: [cafe], diarios: [] });
  var local = estado([], { categorias: [cafe], diarios: [{ id: "d_celu", monto: 10, moneda: "ARS", categoriaId: "c_cafe", descripcion: "", fecha: "2026-05-01" }] });
  var remoto = estado([], { categorias: [], diarios: [{ id: "d_compu", monto: 20, moneda: "ARS", categoriaId: null, descripcion: "", fecha: "2026-05-01" }] });
  var r = Fusion.fusionar(base, local, remoto);
  assert.deepEqual(r.diarios.map(function (d) { return d.id; }).sort(), ["d_celu", "d_compu"]);
  var delCelu = r.diarios.filter(function (d) { return d.id === "d_celu"; })[0];
  assert.equal(delCelu.categoriaId, null); // la categoría se borró en la compu
});
