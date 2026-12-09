/* ============================================================================
 * tests/sincronizacion.test.js
 * ----------------------------------------------------------------------------
 * Pruebas de js/sincronizacion.js con una NUBE FALSA en memoria (no toca
 * Supabase). Reproducen los casos en los que antes se perdían datos:
 *   - cargar algo sin internet y volver a abrir con internet;
 *   - dos dispositivos cambiando cosas a la vez.
 * Correr con:  node --test
 * ==========================================================================*/

"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var path = require("path");
var Gastos = require("./preparar.js");

/* ----------------------------------------------------------------------------
 * Ambiente falso del navegador: localStorage en memoria y eventos que no
 * hacen nada. sincronizacion.js los usa, así que los creamos antes de cargarlo.
 * --------------------------------------------------------------------------*/
var memoria = {};
global.window.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(memoria, k) ? memoria[k] : null; },
  setItem: function (k, v) { memoria[k] = String(v); },
  removeItem: function (k) { delete memoria[k]; },
};
global.window.addEventListener = function () {};
global.document = { addEventListener: function () {}, visibilityState: "visible" };
// navigator ya existe en Node 22 (con onLine indefinido), alcanza así.

require(path.join(__dirname, "..", "js", "sincronizacion.js"));
var Sinc = Gastos.Sincronizacion;
var Almacenamiento = Gastos.Almacenamiento;

/* ----------------------------------------------------------------------------
 * crearNube()
 * Una nube falsa con la misma "forma" que Gastos.Nube (cargar y subir),
 * incluida la subida condicional por versión. `caida = true` simula que no
 * hay internet.
 * --------------------------------------------------------------------------*/
function crearNube() {
  var nube = {
    fila: null,     // { datos, actualizado } o null si la cuenta no tiene datos
    contador: 0,    // para generar versiones distintas
    caida: false,   // true = sin internet
    // cargar(): devuelve lo que hay en la nube (o falla si está caída)
    cargar: function () {
      if (nube.caida) return Promise.reject(new Error("Failed to fetch"));
      var f = nube.fila;
      return Promise.resolve(f ? { datos: JSON.parse(JSON.stringify(f.datos)), actualizado: f.actualizado } : { datos: null, actualizado: null });
    },
    // subir(): guarda solo si la versión coincide (igual que Supabase)
    subir: function (datos, versionBase) {
      if (nube.caida) return Promise.reject(new Error("Failed to fetch"));
      var actual = nube.fila ? nube.fila.actualizado : null;
      if (actual !== versionBase) return Promise.resolve({ conflicto: true });
      nube.contador++;
      nube.fila = { datos: JSON.parse(JSON.stringify(datos)), actualizado: "v" + nube.contador };
      return Promise.resolve({ conflicto: false, version: nube.fila.actualizado });
    },
  };
  return nube;
}

/* ----------------------------------------------------------------------------
 * crearDispositivo(nube)
 * Simula un dispositivo: su estado local y las funciones que app.js le pasa
 * a Sincronizacion.iniciar(). Como el módulo de sincronización es uno solo,
 * cada dispositivo tiene su propio localStorage que se "enchufa" al usarlo.
 * --------------------------------------------------------------------------*/
function crearDispositivo(nube) {
  var disp = {
    estado: Almacenamiento.estadoInicial(),
    almacen: {},   // el localStorage de ESTE dispositivo
    // usar(): pone este dispositivo como el activo (su localStorage y su nube)
    usar: function () {
      memoria = disp.almacen;
      Gastos.Nube = nube;
      Sinc.detener();
      Sinc.iniciar("usuario-1", {
        obtenerEstado: function () { return disp.estado; },
        reemplazarEstado: function (nuevo) { disp.estado = JSON.parse(JSON.stringify(nuevo)); },
        preguntarUnir: function () { return true; },
        alCambiarSituacion: function () {},
      });
    },
    // agregar(id, descripcion): carga un gasto y avisa el cambio
    agregar: function (id, descripcion) {
      disp.estado.gastos.push({ id: id, descripcion: descripcion, monto: 100, moneda: "ARS", tipo: "unico", fecha: "2026-05-01", medioId: null, categoriaId: null });
      Sinc.marcarCambio();
    },
  };
  return disp;
}

/* ----------------------------------------------------------------------------
 * idsDe(estado)
 * Los ids de los gastos de un estado, ordenados.
 * --------------------------------------------------------------------------*/
function idsDe(estado) {
  return (estado.gastos || []).map(function (x) { return x.id; }).sort();
}

test("un gasto cargado sin internet NO se pierde al volver la conexión", async function () {
  var nube = crearNube();
  var celu = crearDispositivo(nube);
  celu.usar();
  await Sinc.sincronizar();                 // primera vez: sube el estado vacío

  nube.caida = true;                        // se corta internet
  celu.agregar("g_offline", "Café sin señal");
  await Sinc.sincronizar();                 // falla, queda pendiente
  assert.equal(Sinc.hayPendientes(), true);

  nube.caida = false;                       // vuelve internet (o se reabre la app)
  await Sinc.sincronizar();
  assert.equal(Sinc.hayPendientes(), false);
  assert.deepEqual(idsDe(nube.fila.datos), ["g_offline"]);
  assert.deepEqual(idsDe(celu.estado), ["g_offline"]);
});

test("dos dispositivos que cargan a la vez no se pisan", async function () {
  var nube = crearNube();
  var celu = crearDispositivo(nube);
  var compu = crearDispositivo(nube);

  // Los dos arrancan sincronizados con la misma nube.
  celu.usar(); await Sinc.sincronizar();
  compu.usar(); await Sinc.sincronizar();

  // El celular carga algo y lo sube.
  celu.usar(); celu.agregar("g_celu", "Del celular"); await Sinc.sincronizar();

  // La compu (que todavía no vio lo del celular) carga otra cosa y sube.
  compu.usar(); compu.agregar("g_compu", "De la compu"); await Sinc.sincronizar();

  // En la nube están los dos, y la compu también los tiene.
  assert.deepEqual(idsDe(nube.fila.datos), ["g_celu", "g_compu"]);
  assert.deepEqual(idsDe(compu.estado), ["g_celu", "g_compu"]);

  // El celular, al volver a la app, trae lo de la compu.
  celu.usar(); await Sinc.sincronizar();
  assert.deepEqual(idsDe(celu.estado), ["g_celu", "g_compu"]);
});

test("al entrar con un dispositivo nuevo se adoptan los datos de la cuenta", async function () {
  var nube = crearNube();
  var compu = crearDispositivo(nube);
  compu.usar(); compu.agregar("g_viejo", "Ya estaba"); await Sinc.sincronizar();

  var nuevo = crearDispositivo(nube); // sin nada cargado
  nuevo.usar(); await Sinc.sincronizar();
  assert.deepEqual(idsDe(nuevo.estado), ["g_viejo"]);
});

test("los datos de otra cuenta en el mismo dispositivo no se suben ni se mezclan", async function () {
  var nubeA = crearNube();
  var disp = crearDispositivo(nubeA);
  disp.usar();
  disp.agregar("g_de_A", "Gasto de la cuenta A");
  await Sinc.sincronizar();

  // Cierra sesión A y entra la cuenta B (otra nube, vacía) en el mismo dispositivo.
  var nubeB = crearNube();
  Gastos.Nube = nubeB;
  Sinc.detener();
  Sinc.iniciar("usuario-2", {
    obtenerEstado: function () { return disp.estado; },
    reemplazarEstado: function (nuevo) { disp.estado = JSON.parse(JSON.stringify(nuevo)); },
    preguntarUnir: function () { return true; }, // aunque diga que sí, no debe preguntarse
    alCambiarSituacion: function () {},
  });
  await Sinc.sincronizar();
  assert.deepEqual(idsDe(nubeB.fila.datos), []);
  assert.deepEqual(idsDe(disp.estado), []);
});

test("si la nube es de una versión más nueva de la app, no se adopta ni se pisa", async function () {
  var nube = crearNube();
  var futuro = Almacenamiento.estadoInicial();
  futuro.version = Almacenamiento.VERSION + 1;
  futuro.listaDelFuturo = [{ id: "x1" }];
  nube.fila = { datos: futuro, actualizado: "v-futuro" };

  var disp = crearDispositivo(nube);
  disp.usar();
  disp.agregar("g_local", "Cargado en la versión vieja");
  await Sinc.sincronizar();

  assert.equal(Sinc.situacionActual(), "desactualizada");
  assert.equal(nube.fila.actualizado, "v-futuro");          // no se subió nada
  assert.deepEqual(nube.fila.datos.listaDelFuturo, [{ id: "x1" }]);
  assert.deepEqual(idsDe(disp.estado), ["g_local"]);         // y lo local sigue
});
