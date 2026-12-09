/* ============================================================================
 * dialogos.js
 * ----------------------------------------------------------------------------
 * Ventanas (modales) para acciones puntuales sobre un gasto o un ingreso,
 * que no entran en el formulario de alta:
 *
 *   - adelantarCuotas(idGasto): adelantar algunas cuotas o cancelar el
 *     saldo de un gasto en cuotas, y deshacer adelantos.
 *
 * Usa App.modal() para abrir la ventana y App.guardar() para guardar.
 * Como todo lo que se dibuja con innerHTML, el texto escrito por la persona
 * pasa por F.escapar().
 * ==========================================================================*/

(function () {
  "use strict";

  window.Gastos = window.Gastos || {};

  var F = window.Gastos.Formato;
  var Nucleo = window.Gastos.Nucleo;

  /* ------------------------------------------------------------------
   * indiceDe(lista, id)
   * Posición del elemento con ese id dentro de la lista, o -1.
   * ---------------------------------------------------------------- */
  function indiceDe(lista, id) {
    for (var i = 0; i < lista.length; i++) if (lista[i].id === id) return i;
    return -1;
  }

  /* ------------------------------------------------------------------
   * mesMasN(mes, n)
   * "2026-10" + 3 -> "2027-01". Suma (o resta) meses.
   * ---------------------------------------------------------------- */
  function mesMasN(mes, n) {
    return Nucleo.mesDesdeIndice(Nucleo.indiceMes(mes) + n);
  }

  /* ==================================================================
   * ADELANTAR / CANCELAR CUOTAS
   * ================================================================*/

  /* ------------------------------------------------------------------
   * adelantarCuotas(idGasto)
   * Abre la ventana para adelantar cuotas del gasto con ese id. Muestra:
   *   - cuántas cuotas quedan y cuánta plata es;
   *   - un campo "cuántas adelantás" (por defecto, todas = cancelar);
   *   - la lista de adelantos ya hechos, cada uno con "Deshacer".
   * ---------------------------------------------------------------- */
  function adelantarCuotas(idGasto) {
    var App = window.Gastos.App;
    var estado = App.estado;
    var gasto = Nucleo.buscarPorId(estado.gastos, idGasto);
    if (!gasto || gasto.tipo !== "cuotas") return;

    var hoy = Nucleo.mesActual();
    var p = Nucleo.progresoCuotas(gasto, hoy);
    var moneda = p.moneda;

    // --- Texto de arriba: cómo viene el plan ---
    var html = '<div class="dialogo">' +
      '<p class="dialogo__texto">' +
        (p.restantes > 0
          ? 'Te quedan <strong>' + p.restantes + (p.restantes === 1 ? ' cuota' : ' cuotas') + '</strong> de ' +
            F.moneda(p.montoCuota, moneda) + ' (' +
            '<span class="monto">' + F.moneda(p.montoRestante, moneda) + '</span> en total), ' +
            'contando la de este mes.'
          : 'Este gasto ya está pagado por completo.') +
      '</p>';

    // --- Formulario para adelantar (solo si hay cuotas futuras) ---
    if (p.adelantables > 0) {
      html +=
        '<form class="dialogo__form" id="adelantar-form" autocomplete="off">' +
          '<div class="campo">' +
            '<label class="campo__etiqueta" for="adelantar-cantidad">¿Cuántas cuotas adelantás este mes?</label>' +
            '<input type="number" id="adelantar-cantidad" min="1" max="' + p.adelantables + '" step="1" ' +
              'value="' + p.adelantables + '" inputmode="numeric" />' +
            '<span class="campo__ayuda">Se pagan este mes junto con la cuota normal, y el plan termina ' +
              'antes. Podés adelantar hasta ' + p.adelantables + '.</span>' +
          '</div>' +
          // la ayuda de abajo la completa actualizarAyuda() mientras se tipea
          '<p class="dialogo__resultado" id="adelantar-resultado" aria-live="polite"></p>' +
          '<div class="acciones">' +
            '<button type="submit" class="boton boton--primario">Adelantar</button>' +
          '</div>' +
        '</form>';
    } else if (p.restantes > 0) {
      html += '<p class="dialogo__texto dialogo__texto--suave">No hay cuotas para adelantar: ' +
        'la de este mes es la última.</p>';
    }

    // --- Adelantos ya hechos, con "Deshacer" ---
    var adelantos = gasto.adelantos || [];
    if (adelantos.length > 0) {
      html += '<h3 class="dialogo__subtitulo">Adelantos hechos</h3><div class="dialogo__lista">';
      adelantos.forEach(function (a, i) {
        html += '<div class="dialogo__fila">' +
          '<span>' + F.escapar(F.nombreMes(a.mes)) + ' · ' + a.cantidad +
            (a.cantidad === 1 ? ' cuota' : ' cuotas') + '</span>' +
          '<button type="button" class="boton boton--fantasma" data-quitar-adelanto="' + i + '">Deshacer</button>' +
        '</div>';
      });
      html += '</div>';
    }
    html += '</div>';

    var ventana = App.modal("Adelantar cuotas · " + F.escapar(gasto.descripcion), html);

    /* actualizarAyuda(): debajo del campo, explica qué va a pasar con la
       cantidad que está escrita ("Cancelás el saldo..." o "Este mes pagás
       $X de más y la última cuota pasa a ser en ..."). */
    function actualizarAyuda() {
      var campo = ventana.querySelector("#adelantar-cantidad");
      var resultado = ventana.querySelector("#adelantar-resultado");
      if (!campo || !resultado) return;
      var n = parseInt(campo.value, 10);
      if (!(n >= 1) || n > p.adelantables) {
        resultado.textContent = "Poné un número entre 1 y " + p.adelantables + ".";
        return;
      }
      var extra = F.moneda(n * p.montoCuota, moneda);
      if (n === p.adelantables) {
        resultado.textContent = "Cancelás el saldo: este mes pagás " + extra + " de más y no debés nada más.";
      } else {
        // El plan termina n meses antes de su último mes actual.
        var nuevoFin = mesMasN(Nucleo.ultimoMesDe(gasto), -n);
        resultado.textContent = "Este mes pagás " + extra + " de más. La última cuota pasa a ser en " +
          F.nombreMes(nuevoFin) + ".";
      }
    }

    var form = ventana.querySelector("#adelantar-form");
    if (form) {
      ventana.querySelector("#adelantar-cantidad").addEventListener("input", actualizarAyuda);
      actualizarAyuda();

      // Al confirmar: calculamos el gasto con el adelanto y lo guardamos.
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var n = parseInt(ventana.querySelector("#adelantar-cantidad").value, 10);
        var nuevo = Nucleo.adelantarCuotas(gasto, hoy, n);
        if (!nuevo) { App.aviso("Esa cantidad no es válida", "peligro"); return; }
        reemplazarGasto(nuevo);
        App.cerrarModal();
        App.aviso(n === p.adelantables ? "Saldo cancelado" : "Cuotas adelantadas", "ok");
        App.guardar();
      });
    }

    // "Deshacer" un adelanto: lo sacamos de la lista y guardamos.
    ventana.addEventListener("click", function (e) {
      var boton = e.target.closest("[data-quitar-adelanto]");
      if (!boton) return;
      var i = parseInt(boton.getAttribute("data-quitar-adelanto"), 10);
      var copia = JSON.parse(JSON.stringify(gasto));
      copia.adelantos.splice(i, 1);
      if (copia.adelantos.length === 0) delete copia.adelantos; // sin adelantos, sin campo
      reemplazarGasto(copia);
      App.aviso("Adelanto deshecho");
      App.guardar();
      adelantarCuotas(idGasto); // volvemos a abrir la ventana, actualizada
    });
  }

  /* ------------------------------------------------------------------
   * reemplazarGasto(nuevo)
   * Pone `nuevo` en el lugar del gasto con el mismo id dentro del estado.
   * ---------------------------------------------------------------- */
  function reemplazarGasto(nuevo) {
    var gastos = window.Gastos.App.estado.gastos;
    var i = indiceDe(gastos, nuevo.id);
    if (i !== -1) gastos[i] = nuevo;
  }

  /* ================================================================*/
  window.Gastos.Dialogos = {
    adelantarCuotas: adelantarCuotas,
  };
})();
