/* ============================================================================
 * tests/preparar.js
 * ----------------------------------------------------------------------------
 * Carga los archivos de lógica de la app (los que NO tocan la pantalla) dentro
 * de Node, para poder probarlos sin abrir un navegador.
 *
 * Los archivos de js/ están escritos para el navegador: se "cuelgan" de
 * `window.Gastos`. En Node no existe `window`, así que acá creamos uno falso
 * (un objeto vacío) y después cargamos cada archivo en el mismo orden que
 * index.html.
 *
 * Uso desde una prueba:
 *   var Gastos = require("./preparar.js");
 *   Gastos.Nucleo.impactoEnMes(...);
 * ==========================================================================*/

"use strict";

var path = require("path");

/* ----------------------------------------------------------------------------
 * cargarLogica()
 * Crea el `window` falso, carga los módulos de lógica y devuelve
 * window.Gastos ya armado. Si se llama dos veces, devuelve el mismo objeto
 * (Node guarda los archivos ya cargados y no los vuelve a ejecutar).
 * --------------------------------------------------------------------------*/
function cargarLogica() {
  // Si ya existe (otra prueba lo cargó antes), lo reutilizamos.
  if (global.window && global.window.Gastos && global.window.Gastos.Nucleo) {
    return global.window.Gastos;
  }

  // El "window" falso: alcanza con un objeto vacío, porque los módulos de
  // lógica solo lo usan para colgar Gastos.
  global.window = {};

  // Carpeta js/ del proyecto (un nivel arriba de tests/).
  var carpetaJs = path.join(__dirname, "..", "js");

  // Mismo orden que index.html: formato antes que nucleo (nucleo lo usa para
  // armar textos), y almacenamiento + fusion después.
  ["formato.js", "nucleo.js", "almacenamiento.js", "fusion.js"].forEach(function (archivo) {
    try {
      require(path.join(carpetaJs, archivo));
    } catch (error) {
      // fusion.js puede no existir todavía en versiones viejas: lo ignoramos.
      if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
  });

  return global.window.Gastos;
}

module.exports = cargarLogica();
