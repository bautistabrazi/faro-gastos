/* ============================================================================
 * tests/nucleo.test.js
 * ----------------------------------------------------------------------------
 * Pruebas automáticas de js/nucleo.js (los cálculos de la app).
 *
 * Cómo correrlas (desde la carpeta del proyecto):
 *   node --test
 *
 * Usan el corredor de pruebas que trae Node (node:test), así que no hace
 * falta instalar nada. Cada `test(...)` describe en su nombre qué comprueba.
 * Las fechas están fijas (no dependen del día de hoy) salvo donde se usa
 * mesActual() a propósito.
 * ==========================================================================*/

"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var Gastos = require("./preparar.js");
var N = Gastos.Nucleo;

/* ----------------------------------------------------------------------------
 * gasto(datos)
 * Arma un gasto de prueba con valores por defecto, para no repetir todos los
 * campos en cada prueba. Lo que se pase en `datos` pisa los valores por defecto.
 * --------------------------------------------------------------------------*/
function gasto(datos) {
  var base = {
    id: "g_prueba", descripcion: "Prueba", monto: 1000, moneda: "ARS",
    tipo: "unico", fecha: "2026-01-10", medioId: null, categoriaId: null,
  };
  return Object.assign(base, datos);
}

/* ----------------------------------------------------------------------------
 * estado(datos)
 * Arma un estado completo de prueba (sin medios ni categorías salvo que se
 * pasen), para las funciones que reciben todo el estado.
 * --------------------------------------------------------------------------*/
function estado(datos) {
  return Object.assign({
    version: 3, medios: [], categorias: [], categoriasIngreso: [],
    gastos: [], ingresos: [], cotizacion: null,
  }, datos);
}

/* ======================== Herramientas de meses ======================== */

test("indiceMes y mesDesdeIndice son operaciones inversas", function () {
  assert.equal(N.mesDesdeIndice(N.indiceMes("2026-08")), "2026-08");
  assert.equal(N.mesDesdeIndice(N.indiceMes("2026-12") + 1), "2027-01");
  assert.ok(isNaN(N.indiceMes("basura")));
});

/* ======================== Impacto de cada tipo ======================== */

test("un gasto único impacta solo en el mes de la compra", function () {
  var g = gasto({ tipo: "unico", fecha: "2026-03-15" });
  assert.equal(N.impactoEnMes(g, "2026-02"), 0);
  assert.equal(N.impactoEnMes(g, "2026-03"), 1000);
  assert.equal(N.impactoEnMes(g, "2026-04"), 0);
});

test("un gasto en cuotas impacta durante exactamente N meses", function () {
  var g = gasto({ tipo: "cuotas", cuotas: 3, fecha: "2026-01-10" });
  assert.equal(N.impactoEnMes(g, "2025-12"), 0);
  assert.equal(N.impactoEnMes(g, "2026-01"), 1000);
  assert.equal(N.impactoEnMes(g, "2026-03"), 1000);
  assert.equal(N.impactoEnMes(g, "2026-04"), 0);
  assert.equal(N.etiquetaCuota(g, "2026-02"), "2/3");
  assert.equal(N.ultimoMesDe(g), "2026-03");
});

test("un gasto fijo sigue hasta su mes 'hasta' inclusive", function () {
  var g = gasto({ tipo: "fijo", fecha: "2026-01-01", hasta: "2026-06" });
  assert.equal(N.impactoEnMes(g, "2026-06"), 1000);
  assert.equal(N.impactoEnMes(g, "2026-07"), 0);
  assert.equal(N.ultimoMesDe(gasto({ tipo: "fijo", hasta: null })), null);
});

/* ======================== Totales y balance ======================== */

test("los totales separan pesos y dólares", function () {
  var e = estado({
    gastos: [
      gasto({ id: "a", monto: 500, fecha: "2026-05-01" }),
      gasto({ id: "b", monto: 20, moneda: "USD", fecha: "2026-05-02" }),
    ],
  });
  assert.deepEqual(N.totalesDeMes(e, "2026-05"), { ARS: 500, USD: 20 });
});

test("balanceDeMes resta gastos de ingresos en cada moneda", function () {
  var e = estado({
    gastos: [gasto({ monto: 300, fecha: "2026-05-01" })],
    ingresos: [{ id: "i", descripcion: "Sueldo", monto: 1000, moneda: "ARS", tipo: "fijo", fecha: "2026-01-01", hasta: null }],
  });
  var b = N.balanceDeMes(e, "2026-05");
  assert.equal(b.ARS.neto, 700);
  assert.equal(b.USD.neto, 0);
});

/* ======================== Progreso y deuda de cuotas ======================== */

test("progresoCuotas cuenta como pagadas solo las de meses ya pasados", function () {
  var g = gasto({ tipo: "cuotas", cuotas: 6, fecha: "2026-01-10" });
  var p = N.progresoCuotas(g, "2026-03"); // ene y feb pagadas, mar pendiente
  assert.equal(p.pagadas, 2);
  assert.equal(p.restantes, 4);
  assert.equal(p.montoRestante, 4000);
  assert.equal(p.proxima, 3);
});

test("deudaEnCuotas no cuenta los gastos fijos", function () {
  var e = estado({
    gastos: [
      gasto({ id: "c", tipo: "cuotas", cuotas: 3, fecha: "2026-01-01" }),
      gasto({ id: "f", tipo: "fijo", fecha: "2026-01-01", hasta: null }),
    ],
  });
  assert.deepEqual(N.deudaEnCuotas(e, "2026-02"), { ARS: 2000, USD: 0 });
});

/* ======================== Proyección ======================== */

test("la proyección arranca en el mes actual y llega a la última cuota", function () {
  var hoy = N.mesActual();
  var e = estado({
    gastos: [gasto({ tipo: "cuotas", cuotas: 12, fecha: hoy + "-01" })],
  });
  var filas = N.proyeccion(e);
  assert.equal(filas[0].mes, hoy);
  assert.equal(filas[0].esActual, true);
  assert.equal(filas.length, 12);
  assert.equal(filas[11].terminan, 1);
});

/* ======================== Resumen por tarjeta ======================== */

test("totalesPorMedio agrupa por tarjeta y deja 'sin tarjeta' al final", function () {
  var visa = { id: "m_visa", nombre: "Visa", color: "#00f" };
  var master = { id: "m_master", nombre: "Master", color: "#f00" };
  var e = estado({
    medios: [visa, master],
    gastos: [
      gasto({ id: "1", monto: 100, medioId: "m_visa", fecha: "2026-05-01" }),
      gasto({ id: "2", monto: 300, medioId: "m_master", fecha: "2026-05-01" }),
      gasto({ id: "3", monto: 50, medioId: "m_visa", moneda: "USD", fecha: "2026-05-01" }),
      gasto({ id: "4", monto: 999, medioId: null, fecha: "2026-05-01" }),
      gasto({ id: "5", monto: 777, medioId: "m_visa", fecha: "2026-06-01" }), // otro mes
    ],
  });
  var grupos = N.totalesPorMedio(e, "2026-05");
  assert.equal(grupos.length, 3);
  assert.equal(grupos[0].medio.nombre, "Master");
  assert.deepEqual([grupos[1].ARS, grupos[1].USD, grupos[1].items], [100, 50, 2]);
  assert.equal(grupos[2].medio, null);
  assert.equal(grupos[2].ARS, 999);
});

/* ======================== Adelantar / cancelar cuotas ======================== */

test("adelantar cuotas: se pagan juntas ese mes y el plan termina antes", function () {
  // 6 cuotas desde enero. En marzo se adelantan 2 (las de mayo y junio).
  var g = gasto({ tipo: "cuotas", cuotas: 6, fecha: "2026-01-10" });
  var conAdelanto = N.adelantarCuotas(g, "2026-03", 2);
  assert.ok(conAdelanto);
  assert.equal(g.adelantos, undefined); // el original no se toca

  assert.equal(N.impactoEnMes(conAdelanto, "2026-03"), 3000); // cuota 3 + 2 adelantadas
  assert.equal(N.impactoEnMes(conAdelanto, "2026-04"), 1000); // cuota 4
  assert.equal(N.impactoEnMes(conAdelanto, "2026-05"), 0);    // ya adelantada
  assert.equal(N.ultimoMesDe(conAdelanto), "2026-04");
  assert.equal(N.etiquetaCuota(conAdelanto, "2026-03"), "3/6 + 2 adelantadas");

  // En total se sigue pagando lo mismo: 6 cuotas.
  var total = 0;
  for (var i = 0; i < 8; i++) total += N.impactoEnMes(conAdelanto, N.mesDesdeIndice(N.indiceMes("2026-01") + i));
  assert.equal(total, 6000);
});

test("progresoCuotas cuenta los adelantos y no deja adelantar de más", function () {
  var g = gasto({ tipo: "cuotas", cuotas: 6, fecha: "2026-01-10" });
  // En marzo quedan para adelantar las de abril a junio: 3.
  assert.equal(N.progresoCuotas(g, "2026-03").adelantables, 3);
  assert.equal(N.adelantarCuotas(g, "2026-03", 4), null);

  // Cancelar el saldo en marzo = adelantar las 3.
  var cancelado = N.adelantarCuotas(g, "2026-03", 3);
  var enMarzo = N.progresoCuotas(cancelado, "2026-03");
  assert.equal(enMarzo.restantes, 4);     // la de marzo + 3 adelantadas, se pagan este mes
  assert.equal(enMarzo.adelantables, 0);
  var enAbril = N.progresoCuotas(cancelado, "2026-04");
  assert.equal(enAbril.restantes, 0);     // ya no se debe nada
  assert.equal(enAbril.pagadas, 6);
});

test("normalizar descarta adelantos inválidos o que superan el total", function () {
  var A = Gastos.Almacenamiento;
  var limpio = A.normalizarGasto(gasto({
    tipo: "cuotas", cuotas: 4,
    adelantos: [{ mes: "2026-02", cantidad: 2 }, { mes: "basura", cantidad: 1 }, { mes: "2026-03", cantidad: 5 }],
  }));
  assert.deepEqual(limpio.adelantos, [{ mes: "2026-02", cantidad: 2 }]);
  // Sin adelantos válidos, el campo directamente no se guarda.
  assert.equal(A.normalizarGasto(gasto({ tipo: "cuotas", cuotas: 3, adelantos: [] })).adelantos, undefined);
});

/* ======================== Cambios de monto de los fijos ======================== */

test("un fijo con cambio de monto vale el nuevo monto desde ese mes", function () {
  var sueldo = { id: "i", descripcion: "Sueldo", monto: 1000, moneda: "ARS", tipo: "fijo", fecha: "2026-01-01", hasta: null };
  var conAumento = N.agregarCambioDeMonto(sueldo, "2026-04", 1500);
  conAumento = N.agregarCambioDeMonto(conAumento, "2026-08", 2000);
  assert.equal(N.impactoEnMes(conAumento, "2026-03"), 1000);
  assert.equal(N.impactoEnMes(conAumento, "2026-04"), 1500);
  assert.equal(N.impactoEnMes(conAumento, "2026-07"), 1500);
  assert.equal(N.impactoEnMes(conAumento, "2026-09"), 2000);
  assert.equal(N.proximoCambio(conAumento, "2026-05").desde, "2026-08");
  assert.equal(N.proximoCambio(conAumento, "2026-08"), null);
  // No se puede "cambiar" desde el primer mes (para eso se edita el monto).
  assert.equal(N.agregarCambioDeMonto(sueldo, "2026-01", 5), null);
});

test("un cambio de monto en el mismo mes reemplaza al anterior", function () {
  var g = gasto({ tipo: "fijo", fecha: "2026-01-01", hasta: null });
  var c = N.agregarCambioDeMonto(N.agregarCambioDeMonto(g, "2026-05", 1200), "2026-05", 1300);
  assert.deepEqual(c.cambios, [{ desde: "2026-05", monto: 1300 }]);
});

/* ======================== Cotización del dólar ======================== */

test("enPesos suma los dólares convertidos solo si hay cotización", function () {
  var sinCotizacion = estado({ cotizacion: null });
  var conCotizacion = estado({ cotizacion: { valor: 1000, fecha: "2026-12-01" } });
  assert.equal(N.enPesos({ ARS: 500, USD: 0 }, sinCotizacion), 500);   // sin dólares no hace falta
  assert.equal(N.enPesos({ ARS: 500, USD: 2 }, sinCotizacion), null);  // no se puede convertir
  assert.equal(N.enPesos({ ARS: 500, USD: 2 }, conCotizacion), 2500);
  assert.equal(N.valorDolar(conCotizacion), 1000);
});

test("normalizar limpia la cotización y la vuelve null si es inválida", function () {
  var A = Gastos.Almacenamiento;
  assert.deepEqual(A.normalizar({ cotizacion: { valor: "1200", fecha: "2026-12-09" } }).cotizacion, { valor: 1200, fecha: "2026-12-09" });
  assert.equal(A.normalizar({ cotizacion: { valor: -3 } }).cotizacion, null);
  assert.equal(A.normalizar({}).cotizacion, null);
});

/* ======================== Gastos diarios ======================== */

/* ----------------------------------------------------------------------------
 * diario(datos)
 * Arma un gasto diario de prueba con valores por defecto.
 * --------------------------------------------------------------------------*/
function diario(datos) {
  return Object.assign({ id: "d_x", monto: 100, moneda: "ARS", categoriaId: null, descripcion: "", fecha: "2026-05-10" }, datos);
}

test("divisionDeMes separa lo comprometido del día a día", function () {
  var e = estado({
    gastos: [gasto({ tipo: "fijo", monto: 1000, fecha: "2026-01-01", hasta: null })],
    diarios: [
      diario({ id: "d1", monto: 300, fecha: "2026-05-02" }),
      diario({ id: "d2", monto: 200, fecha: "2026-05-20" }),
      diario({ id: "d3", monto: 5, moneda: "USD", fecha: "2026-05-21" }),
      diario({ id: "d4", monto: 999, fecha: "2026-06-01" }), // otro mes
    ],
  });
  var div = N.divisionDeMes(e, "2026-05");
  assert.deepEqual(div.comprometido, { ARS: 1000, USD: 0 });
  assert.deepEqual(div.diario, { ARS: 500, USD: 5 });
  assert.deepEqual(div.total, { ARS: 1500, USD: 5 });
  // El más nuevo primero.
  assert.deepEqual(N.diariosDeMes(e, "2026-05").map(function (d) { return d.id; }), ["d3", "d2", "d1"]);
});

test("el balance del mes resta también los gastos diarios", function () {
  var e = estado({
    gastos: [gasto({ monto: 300, fecha: "2026-05-01" })],
    diarios: [diario({ monto: 200, fecha: "2026-05-15" })],
    ingresos: [{ id: "i", descripcion: "Sueldo", monto: 1000, moneda: "ARS", tipo: "fijo", fecha: "2026-01-01", hasta: null }],
  });
  var b = N.balanceDeMes(e, "2026-05").ARS;
  assert.deepEqual([b.gastos, b.comprometido, b.diario, b.neto], [500, 300, 200, 500]);
});

test("la proyección suma los diarios del mes actual y no estima los futuros", function () {
  var hoy = N.mesActual();
  var e = estado({
    gastos: [gasto({ tipo: "fijo", monto: 1000, fecha: hoy + "-01", hasta: null })],
    diarios: [diario({ monto: 250, fecha: hoy + "-01" })],
  });
  var filas = N.proyeccion(e);
  assert.deepEqual([filas[0].totales.ARS, filas[0].comprometido.ARS, filas[0].diario.ARS, filas[0].diarios], [1250, 1000, 250, 1]);
  assert.equal(filas[1].diario.ARS, 0);   // solo lo real
  assert.equal(filas[1].totales.ARS, 1000);
});

test("normalizar acepta diarios sin descripción y descarta los inválidos", function () {
  var A = Gastos.Almacenamiento;
  var r = A.normalizar({ diarios: [
    { id: "d1", monto: "350", fecha: "2026-05-01" },
    { id: "d2", monto: 0, fecha: "2026-05-01" },
    { id: "d3", monto: 10, fecha: "mayo" },
  ] });
  assert.deepEqual(r.diarios, [{ id: "d1", monto: 350, moneda: "ARS", categoriaId: null, descripcion: "", fecha: "2026-05-01" }]);
  assert.deepEqual(A.normalizar({}).diarios, []);
});

test("historial devuelve los meses pasados con su división, sin ir antes del primer dato", function () {
  var hoy = N.mesActual();
  var mesPasado = N.mesDesdeIndice(N.indiceMes(hoy) - 1);
  var hace2 = N.mesDesdeIndice(N.indiceMes(hoy) - 2);
  var e = estado({
    gastos: [gasto({ tipo: "fijo", monto: 1000, fecha: hace2 + "-01", hasta: null })],
    diarios: [diario({ monto: 300, fecha: mesPasado + "-15" })],
  });
  var h = N.historial(e, 6);
  assert.deepEqual(h.map(function (m) { return m.mes; }), [mesPasado, hace2]); // no va más atrás
  assert.deepEqual([h[0].comprometido.ARS, h[0].diario.ARS, h[0].total.ARS], [1000, 300, 1300]);
  assert.deepEqual(N.historial(estado({}), 6), []);
});

test("normalizar conserva las listas que no conoce (de una versión futura)", function () {
  var A = Gastos.Almacenamiento;
  var r = A.normalizar({ version: A.VERSION + 1, gastos: [], algoNuevo: [{ id: "n1", x: 1 }] });
  assert.deepEqual(r.algoNuevo, [{ id: "n1", x: 1 }]);
  assert.equal(r.version, A.VERSION + 1); // recuerda que vino de una versión más nueva
  assert.equal(A.normalizar({ version: 1 }).version, A.VERSION);
});

test("fechaValida rechaza años de 5 cifras y días que no existen", function () {
  var F = Gastos.Formato;
  assert.equal(F.fechaValida("2026-12-09"), true);
  assert.equal(F.fechaValida("2028-02-29"), true);   // bisiesto
  assert.equal(F.fechaValida("2026-02-29"), false);
  assert.equal(F.fechaValida("20266-01-01"), false);
  assert.equal(F.fechaValida("1999-12-31"), false);
  assert.equal(F.fechaValida(""), false);
});

test("problemaConMonto frena montos inválidos y gigantes", function () {
  var F = Gastos.Formato;
  assert.equal(F.problemaConMonto(3500), null);
  assert.equal(F.problemaConMonto(NaN), "El monto no es válido");
  assert.equal(F.problemaConMonto(-5), "El monto no es válido");
  assert.equal(F.problemaConMonto(F.MONTO_MAXIMO + 1), "El monto es demasiado grande");
});

test("promedioDiarioMensual usa meses completos desde que se empezó a anotar", function () {
  var hoy = N.mesActual();
  var mes = function (n) { return N.mesDesdeIndice(N.indiceMes(hoy) - n); };
  var e = estado({
    diarios: [
      diario({ id: "a", monto: 300, fecha: mes(2) + "-05" }),   // primer mes anotado
      diario({ id: "b", monto: 100, fecha: mes(1) + "-05" }),
      diario({ id: "c", monto: 9999, fecha: hoy + "-01" }),     // el actual no cuenta
    ],
  });
  assert.deepEqual(N.promedioDiarioMensual(e, 3), { promedio: 200, meses: 2 });
  assert.equal(N.primerMesDiario(e), mes(2));
  // Solo el mes actual: todavía no hay promedio.
  assert.equal(N.promedioDiarioMensual(estado({ diarios: [diario({ fecha: hoy + "-01" })] }), 3), null);
});

test("pesosParaComparar suma los dólares solo si hay cotización", function () {
  assert.equal(N.pesosParaComparar({ ARS: 100, USD: 2 }, estado({})), 100);
  assert.equal(N.pesosParaComparar({ ARS: 100, USD: 2 }, estado({ cotizacion: { valor: 1000, fecha: "2026-12-01" } })), 2100);
});

/* ============ Pago desde el mes siguiente y compras sin pagar ============ */

test("pagaMesSiguiente corre el inicio de las cuotas un mes", function () {
  var g = gasto({ tipo: "cuotas", cuotas: 3, monto: 100, fecha: "2026-12-09", pagaMesSiguiente: true });
  assert.equal(N.mesDeInicio(g), "2027-01");
  assert.equal(N.impactoEnMes(g, "2026-12"), 0);
  assert.equal(N.impactoEnMes(g, "2027-01"), 100);
  assert.equal(N.ultimoMesDe(g), "2027-03");
  assert.equal(N.etiquetaCuota(g, "2027-01"), "1/3");
  // Sin la marca, sigue como siempre (los gastos viejos no cambian).
  assert.equal(N.mesDeInicio(gasto({ fecha: "2026-12-09" })), "2026-12");
});

test("unicosDeMes separa las compras pagadas de las sin pagar", function () {
  var e = estado({ gastos: [
    gasto({ id: "a", monto: 500, fecha: "2026-05-02" }),
    gasto({ id: "b", monto: 80000, fecha: "2026-05-10", pendiente: true }),
    gasto({ id: "c", tipo: "fijo", monto: 1000, fecha: "2026-01-01", hasta: null }),
  ] });
  var u = N.unicosDeMes(e, "2026-05");
  assert.deepEqual(u, { pagado: { ARS: 500, USD: 0 }, pendiente: { ARS: 80000, USD: 0 }, pendientes: 1 });
});

test("normalizar guarda pagaMesSiguiente y pendiente solo cuando corresponde", function () {
  var A = Gastos.Almacenamiento;
  var r = A.normalizar({ gastos: [
    { id: "a", descripcion: "Mecánico", monto: 1, tipo: "unico", fecha: "2026-05-01", pendiente: true, pagaMesSiguiente: true },
    { id: "b", descripcion: "Cuota", monto: 1, tipo: "cuotas", cuotas: 2, fecha: "2026-05-01", pendiente: true },
  ] }).gastos;
  assert.equal(r[0].pendiente, true);
  assert.equal(r[0].pagaMesSiguiente, true);
  assert.equal("pendiente" in r[1], false); // solo los de un pago
});
