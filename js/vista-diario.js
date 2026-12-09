/* ============================================================================
 * vista-diario.js
 * ----------------------------------------------------------------------------
 * PANTALLA "DIARIO": los gastos del día a día (café, súper, nafta, kiosco).
 *
 * Pensada para cargar en dos toques:
 *   1) Alta rápida: monto + categoría (con botones, sin abrir una lista). La
 *      descripción es opcional. La fecha (hoy) y la moneda (pesos) están
 *      plegadas en "Más opciones".
 *   2) El mes: un selector ‹ mes › para moverse entre meses, el total del mes
 *      y la lista agrupada por día (con el total de cada día).
 *
 * A diferencia de la pantalla Gastos, acá no hay cuotas, fijos ni tarjetas:
 * cada gasto diario se paga una vez, en el mes de su fecha. En la Proyección
 * se suman como "día a día", separados de lo "comprometido".
 *
 * Se anota en Gastos.Vistas.diario con un método montar(contenedor, ctx).
 * ==========================================================================*/

(function () {
  "use strict";

  window.Gastos = window.Gastos || {};
  window.Gastos.Vistas = window.Gastos.Vistas || {};

  var F = window.Gastos.Formato;
  var I = window.Gastos.Iconos;
  var Nucleo = window.Gastos.Nucleo;
  var Almacenamiento = window.Gastos.Almacenamiento;

  /* ------------------------------------------------------------------
   * Estado LOCAL de esta pantalla (se conserva entre redibujados).
   * ---------------------------------------------------------------- */
  var editandoId = null;        // id del gasto diario que se está editando, o null
  var categoriaElegida = null;  // id de la categoría marcada en el formulario, o null
  var avanzadoAbierto = false;  // ¿está desplegado "Más opciones"?
  var mesVista = null;          // mes que se está mirando ("YYYY-MM"); null = el actual
  var recienAgregadoId = null;  // id del recién agregado (para el "destello" de su fila)

  /* ==================================================================
   * MONTAR: dibuja toda la pantalla y engancha los eventos.
   * ================================================================*/
  function montar(contenedor, ctx) {
    var estado = window.Gastos.App.estado;

    // Al abrir la pantalla (no en un simple redibujado) arrancamos de cero:
    // formulario en modo agregar y mirando el mes actual.
    if (ctx && ctx.primeraCarga) {
      editandoId = null;
      categoriaElegida = null;
      avanzadoAbierto = false;
      mesVista = null;
    }
    if (!mesVista) mesVista = Nucleo.mesActual();

    // La animación de entrada, solo al abrir la pantalla.
    var anim = ctx && ctx.primeraCarga ? " surge" : "";

    contenedor.innerHTML =
      '<div class="vista-raiz' + anim + '">' +
        '<h1 class="pantalla__titulo">Diario</h1>' +
        '<p class="pantalla__bajada">Lo del día a día: café, súper, nafta. Se suma aparte de tus ' +
          'gastos fijos y cuotas, así ves cuánto se va en cada cosa.</p>' +
        plantillaAlta(estado) +
        plantillaMes(estado) +
      '</div>';

    // El destello de la fila nueva se muestra una sola vez.
    recienAgregadoId = null;

    engancharAlta(contenedor);
    engancharMes(contenedor);

    // Si veníamos de tocar "Editar", cargamos ese gasto en el formulario.
    if (editandoId) {
      var d = Nucleo.buscarPorId(estado.diarios, editandoId);
      if (d) cargarEnFormulario(contenedor, d);
      else editandoId = null; // ya no existe
    }
  }

  /* ==================================================================
   * PLANTILLA: formulario de alta rápida
   * ================================================================*/
  function plantillaAlta(estado) {
    return '' +
    '<form class="tarjeta alta" id="form-diario" autocomplete="off" novalidate>' +
      '<h2 class="alta__titulo" id="diario-titulo">Agregar gasto diario</h2>' +

      // --- monto primero (es lo único obligatorio) + descripción opcional ---
      '<div class="alta__principal alta__principal--diario">' +
        '<div class="campo alta__monto">' +
          '<label class="campo__etiqueta" for="diario-monto">Monto</label>' +
          '<input type="text" inputmode="decimal" id="diario-monto" required placeholder="0" />' +
        '</div>' +
        '<div class="campo alta__descripcion">' +
          '<label class="campo__etiqueta" for="diario-descripcion">Qué fue (opcional)</label>' +
          '<input type="text" id="diario-descripcion" maxlength="80" placeholder="Ej: Café" />' +
        '</div>' +
      '</div>' +

      // --- categoría con botones (un toque, sin desplegar una lista) ---
      '<div class="campo">' +
        '<span class="campo__etiqueta" id="diario-cat-etiqueta">Categoría</span>' +
        '<div class="chips-categoria" id="diario-categorias" role="group" aria-labelledby="diario-cat-etiqueta">' +
          chipsCategorias(estado) +
        '</div>' +
      '</div>' +

      // --- "Más opciones": fecha y moneda ---
      '<div class="alta__avanzado" id="diario-avanzado" hidden>' +
        '<div class="campo-fila">' +
          '<div class="campo">' +
            '<label class="campo__etiqueta" for="diario-fecha">Fecha</label>' +
            '<input type="date" id="diario-fecha" value="' + hoyISO() + '" ' +
              'min="' + F.FECHA_MINIMA + '" max="' + F.FECHA_MAXIMA + '" />' +
          '</div>' +
          '<div class="campo">' +
            '<span class="campo__etiqueta">Moneda</span>' +
            '<div class="segmentado segmentado--ancho" id="diario-moneda">' +
              '<button type="button" class="segmentado__opcion segmentado__opcion--activo" data-moneda="ARS">ARS</button>' +
              '<button type="button" class="segmentado__opcion" data-moneda="USD">USD</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // --- pie: "Más opciones" + botones ---
      '<div class="alta__pie">' +
        '<button type="button" class="boton boton--fantasma boton-mas" id="diario-mas" ' +
          'aria-expanded="false" aria-controls="diario-avanzado">' +
          '<span class="boton-mas__texto">Más opciones</span>' + I.svg("chevronAbajo", 16) +
        '</button>' +
        '<div class="acciones">' +
          '<button type="button" class="boton boton--secundario" id="diario-cancelar" hidden>Cancelar</button>' +
          '<button type="submit" class="boton boton--primario" id="diario-enviar">Agregar</button>' +
        '</div>' +
      '</div>' +
    '</form>';
  }

  /* ------------------------------------------------------------------
   * chipsCategorias(estado)
   * Un botón por categoría de gastos. El marcado tiene aria-pressed="true".
   * Si no hay categorías, un texto que lleva a Ajustes.
   * ---------------------------------------------------------------- */
  function chipsCategorias(estado) {
    if (!estado.categorias.length) {
      return '<span class="campo__ayuda">No tenés categorías. Podés crearlas en Ajustes.</span>';
    }
    return estado.categorias.map(function (c) {
      var marcado = c.id === categoriaElegida;
      return '<button type="button" class="chip-categoria' + (marcado ? ' chip-categoria--activo' : '') + '" ' +
        'data-categoria="' + F.escapar(c.id) + '" aria-pressed="' + marcado + '">' +
        F.escapar(c.nombre) + '</button>';
    }).join("");
  }

  /* ==================================================================
   * PLANTILLA: el mes (selector, total y lista por día)
   * ================================================================*/
  function plantillaMes(estado) {
    var diarios = Nucleo.diariosDeMes(estado, mesVista);
    var totales = Nucleo.totalesDiariosDeMes(estado, mesVista);
    var esActual = mesVista === Nucleo.mesActual();

    // --- encabezado: ‹ diciembre 2026 › ---
    var html = '' +
    '<section class="seccion">' +
      '<div class="diario-mes">' +
        '<button type="button" class="boton-icono" data-mover-mes="-1" aria-label="Mes anterior">' +
          '<span class="icono-girado">' + I.svg("chevronDerecha", 18) + '</span></button>' +
        '<h2 class="diario-mes__nombre">' + F.escapar(capitalizar(F.nombreMes(mesVista))) + '</h2>' +
        '<button type="button" class="boton-icono" data-mover-mes="1" aria-label="Mes siguiente">' +
          I.svg("chevronDerecha", 18) + '</button>' +
      '</div>';

    // --- resumen del mes ---
    html += resumenMesHTML(estado, totales, esActual);

    // --- lista vacía ---
    if (diarios.length === 0) {
      html += '' +
        '<div class="vacio">' +
          '<span class="vacio__icono" aria-hidden="true">' + I.svg("taza", 26) + '</span>' +
          '<div class="vacio__titulo">' + (esActual ? 'Todavía no cargaste nada este mes' : 'No hay gastos diarios este mes') + '</div>' +
          (esActual ? '<p>Anotá el primero con el formulario de arriba.</p>' : '') +
        '</div>' +
      '</section>';
      return html;
    }

    // --- lista agrupada por día ---
    html += '<div class="diario-dias">';
    agruparPorDia(diarios).forEach(function (dia) {
      html += '' +
        '<div class="diario-dia">' +
          '<h3 class="diario-dia__titulo">' +
            '<span>' + F.escapar(nombreDia(dia.fecha)) + '</span>' +
            '<span class="diario-dia__total monto">' + montosHTML(dia.totales) + '</span>' +
          '</h3>' +
          '<div class="gasto-lista">' +
            dia.items.map(function (d) { return filaDiarioHTML(d, estado); }).join("") +
          '</div>' +
        '</div>';
    });
    html += '</div></section>';
    return html;
  }

  /* ------------------------------------------------------------------
   * resumenMesHTML(estado, totales, esActual)
   * La tarjetita con el total del mes en el día a día y, debajo, cuánto
   * va hoy (solo en el mes actual) y el promedio por día.
   * ---------------------------------------------------------------- */
  function resumenMesHTML(estado, totales, esActual) {
    // Promedio por día: en el mes actual se divide por los días que van;
    // en otros meses, por los días que tiene el mes. Los dólares cuentan
    // convertidos si hay cotización cargada.
    var dias = esActual ? new Date().getDate() : diasDelMes(mesVista);
    var enPesos = Nucleo.pesosParaComparar(totales, estado);
    var promedio = dias > 0 ? enPesos / dias : 0;

    var linea2 = [];
    if (esActual) {
      var hoy = Nucleo.diariosDeMes(estado, mesVista).filter(function (d) { return d.fecha === hoyISO(); });
      var totalHoy = { ARS: 0, USD: 0 };
      hoy.forEach(function (d) { totalHoy[d.moneda] += d.monto; });
      linea2.push('Hoy <span class="monto">' + montosHTML(totalHoy) + '</span>');
    }
    if (enPesos > 0) linea2.push('Promedio por día <span class="monto">' + F.moneda(Math.round(promedio), "ARS") + '</span>');

    return '' +
    '<div class="diario-resumen">' +
      '<div class="diario-resumen__etiqueta">' + (esActual ? 'Llevás gastado en el día a día' : 'Gastaste en el día a día') + '</div>' +
      '<div class="diario-resumen__cifra monto">' + montosHTML(totales) + '</div>' +
      (linea2.length ? '<div class="diario-resumen__detalle">' + linea2.join('<span aria-hidden="true"> · </span>') + '</div>' : '') +
    '</div>';
  }

  /* ------------------------------------------------------------------
   * filaDiarioHTML(d, estado)
   * Una fila de la lista: avatar con las iniciales de la categoría, el
   * texto (la descripción, o el nombre de la categoría si no hay), el
   * monto y los botones Editar / Borrar.
   * ---------------------------------------------------------------- */
  function filaDiarioHTML(d, estado) {
    var categoria = Nucleo.buscarPorId(estado.categorias, d.categoriaId);
    // Título: la descripción; si no hay, la categoría; si tampoco, "Gasto".
    var titulo = d.descripcion || (categoria ? categoria.nombre : "Gasto");
    // Debajo, la categoría (solo si el título no es ya la categoría).
    var meta = d.descripcion && categoria ? categoria.nombre : (categoria ? "" : "Sin categoría");
    var chipMoneda = d.moneda === "USD" ? ' <span class="gasto-item__moneda">USD</span>' : "";

    return '' +
    '<div class="gasto-item' + (d.id === editandoId ? ' gasto-item--editando' : '') +
      (d.id === recienAgregadoId ? ' gasto-item--nuevo' : '') + '" data-id="' + F.escapar(d.id) + '">' +
      '<span class="gasto-item__avatar gasto-item__avatar--neutro" aria-hidden="true">' +
        F.escapar(F.iniciales(categoria ? categoria.nombre : titulo)) + '</span>' +
      '<div class="gasto-item__cuerpo">' +
        '<div class="gasto-item__descripcion">' + F.escapar(titulo) + chipMoneda + '</div>' +
        (meta ? '<div class="gasto-item__meta">' + F.escapar(meta) + '</div>' : '') +
      '</div>' +
      '<div class="gasto-item__monto monto">' + F.moneda(d.monto, d.moneda) + '</div>' +
      '<div class="gasto-item__acciones">' +
        '<button class="boton-icono" data-accion="editar" type="button" ' +
          'aria-label="Editar ' + F.escapar(titulo) + '" title="Editar">' + I.svg("lapiz", 18) + '</button>' +
        '<button class="boton-icono boton-icono--peligro" data-accion="borrar" type="button" ' +
          'aria-label="Borrar ' + F.escapar(titulo) + '" title="Borrar">' + I.svg("papelera", 18) + '</button>' +
      '</div>' +
    '</div>';
  }

  /* ==================================================================
   * EVENTOS del formulario
   * ================================================================*/
  function engancharAlta(contenedor) {
    var form = contenedor.querySelector("#form-diario");
    var inputMonto = contenedor.querySelector("#diario-monto");

    // --- categorías: un toque marca, otro toque en la misma desmarca ---
    var chips = contenedor.querySelector("#diario-categorias");
    chips.addEventListener("click", function (e) {
      var chip = e.target.closest("[data-categoria]");
      if (!chip) return;
      var id = chip.getAttribute("data-categoria");
      categoriaElegida = categoriaElegida === id ? null : id;
      pintarCategorias(contenedor);
    });

    // --- moneda ---
    var grupoMoneda = contenedor.querySelector("#diario-moneda");
    grupoMoneda.addEventListener("click", function (e) {
      var op = e.target.closest("[data-moneda]");
      if (op) marcarActivo(grupoMoneda, op);
    });

    // --- "Más opciones" ---
    contenedor.querySelector("#diario-mas").addEventListener("click", function () {
      avanzadoAbierto = !avanzadoAbierto;
      aplicarAvanzado(contenedor);
    });
    aplicarAvanzado(contenedor);

    // --- puntos de miles mientras se escribe ---
    inputMonto.addEventListener("input", function () {
      window.Gastos.App.formatearInputMonto(inputMonto);
    });

    // --- cancelar edición ---
    contenedor.querySelector("#diario-cancelar").addEventListener("click", function () {
      editandoId = null;
      categoriaElegida = null;
      window.Gastos.App.redibujar();
    });

    // --- enviar ---
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      enviar(contenedor);
    });
  }

  /* ------------------------------------------------------------------
   * pintarCategorias(contenedor)
   * Marca el botón de la categoría elegida y desmarca los demás, sin
   * redibujar toda la pantalla (así no se pierde lo escrito).
   * ---------------------------------------------------------------- */
  function pintarCategorias(contenedor) {
    var botones = contenedor.querySelectorAll("#diario-categorias [data-categoria]");
    for (var i = 0; i < botones.length; i++) {
      var marcado = botones[i].getAttribute("data-categoria") === categoriaElegida;
      botones[i].classList.toggle("chip-categoria--activo", marcado);
      botones[i].setAttribute("aria-pressed", String(marcado));
    }
  }

  /* ------------------------------------------------------------------
   * aplicarAvanzado(contenedor)
   * Muestra u oculta "Más opciones" y actualiza el texto del botón y su
   * aria-expanded (el CSS lo usa para girar la flechita).
   * ---------------------------------------------------------------- */
  function aplicarAvanzado(contenedor) {
    contenedor.querySelector("#diario-avanzado").hidden = !avanzadoAbierto;
    var boton = contenedor.querySelector("#diario-mas");
    boton.setAttribute("aria-expanded", String(avanzadoAbierto));
    boton.querySelector(".boton-mas__texto").textContent = avanzadoAbierto ? "Menos opciones" : "Más opciones";
  }

  /* ------------------------------------------------------------------
   * enviar(contenedor)
   * Valida el monto, arma el gasto diario y lo agrega (o reemplaza el que
   * se estaba editando). Después guarda y redibuja.
   * ---------------------------------------------------------------- */
  function enviar(contenedor) {
    var App = window.Gastos.App;
    var estado = App.estado;

    var monto = F.parsearMonto(contenedor.querySelector("#diario-monto").value);
    var problema = F.problemaConMonto(monto);
    if (problema) {
      App.aviso(isFinite(monto) ? problema : "Poné un monto", "peligro");
      contenedor.querySelector("#diario-monto").focus();
      return;
    }

    // Fecha vacía = hoy. Si escribieron una fecha imposible (año de 5
    // cifras, 31 de febrero), avisamos en vez de guardarla.
    var fecha = F.fechaDelCampo(contenedor.querySelector("#diario-fecha"), !!editandoId) || hoyISO();
    if (!F.fechaValida(fecha)) {
      App.aviso("La fecha no es válida", "peligro");
      avanzadoAbierto = true;
      aplicarAvanzado(contenedor);
      contenedor.querySelector("#diario-fecha").focus();
      return;
    }

    var activoMoneda = contenedor.querySelector("#diario-moneda .segmentado__opcion--activo");
    var diario = {
      id: editandoId || Almacenamiento.nuevoId("d"),
      monto: monto,
      moneda: activoMoneda && activoMoneda.getAttribute("data-moneda") === "USD" ? "USD" : "ARS",
      categoriaId: categoriaElegida,
      descripcion: contenedor.querySelector("#diario-descripcion").value.trim(),
      fecha: fecha,
    };

    if (editandoId) {
      // Reemplazamos el existente, en su misma posición.
      var i = indiceDe(estado.diarios, editandoId);
      if (i !== -1) estado.diarios[i] = diario;
      editandoId = null;
      App.aviso("Gasto actualizado", "ok");
    } else {
      estado.diarios.push(diario);
      recienAgregadoId = diario.id;
      App.aviso("Anotado", "ok");
    }

    // Después de cargar: formulario limpio (y plegado) y mirando el mes del gasto.
    categoriaElegida = null;
    avanzadoAbierto = false;
    mesVista = Nucleo.mesDe(diario.fecha);
    App.guardar();
  }

  /* ==================================================================
   * EVENTOS del mes: cambiar de mes, editar y borrar (con delegación)
   * ================================================================*/
  function engancharMes(contenedor) {
    var seccion = contenedor.querySelector(".seccion");
    if (!seccion) return;

    seccion.addEventListener("click", function (e) {
      var App = window.Gastos.App;

      // ‹ / ›: mes anterior o siguiente.
      var mover = e.target.closest("[data-mover-mes]");
      if (mover) {
        var paso = parseInt(mover.getAttribute("data-mover-mes"), 10);
        mesVista = Nucleo.mesDesdeIndice(Nucleo.indiceMes(mesVista) + paso);
        App.redibujar();
        return;
      }

      var boton = e.target.closest("[data-accion]");
      if (!boton) return;
      var id = boton.closest(".gasto-item").getAttribute("data-id");
      var accion = boton.getAttribute("data-accion");

      if (accion === "editar") {
        editandoId = id;
        App.redibujar();
        var form = contenedor.querySelector("#form-diario");
        if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
      }

      if (accion === "borrar") {
        var d = Nucleo.buscarPorId(App.estado.diarios, id);
        var nombre = d && d.descripcion ? '"' + d.descripcion + '"' : "este gasto";
        if (!window.confirm("¿Borrar " + nombre + "? No se puede deshacer.")) return;
        var i = indiceDe(App.estado.diarios, id);
        if (i !== -1) App.estado.diarios.splice(i, 1);
        if (editandoId === id) editandoId = null;
        App.aviso("Gasto borrado");
        App.guardar();
      }
    });
  }

  /* ==================================================================
   * Cargar un gasto diario en el formulario (modo edición).
   * ================================================================*/
  function cargarEnFormulario(contenedor, d) {
    contenedor.querySelector("#diario-titulo").textContent = "Editar gasto diario";
    contenedor.querySelector("#diario-enviar").textContent = "Guardar cambios";
    contenedor.querySelector("#diario-cancelar").hidden = false;

    contenedor.querySelector("#diario-monto").value = F.numero(d.monto);
    contenedor.querySelector("#diario-descripcion").value = d.descripcion || "";
    contenedor.querySelector("#diario-fecha").value = d.fecha;

    var grupoMoneda = contenedor.querySelector("#diario-moneda");
    marcarActivo(grupoMoneda, grupoMoneda.querySelector('[data-moneda="' + d.moneda + '"]'));

    categoriaElegida = d.categoriaId;
    pintarCategorias(contenedor);

    // Al editar mostramos la fecha y la moneda.
    avanzadoAbierto = true;
    aplicarAvanzado(contenedor);
  }

  /* ==================================================================
   * AUXILIARES
   * ================================================================*/

  /* ------------------------------------------------------------------
   * agruparPorDia(diarios)
   * Recibe los gastos ya ordenados del más nuevo al más viejo y los junta
   * por fecha. Devuelve [{ fecha, items, totales: { ARS, USD } }].
   * ---------------------------------------------------------------- */
  function agruparPorDia(diarios) {
    var grupos = [];
    var actual = null; // el grupo del día que se está armando
    diarios.forEach(function (d) {
      // Si cambia la fecha, empieza un grupo nuevo.
      if (!actual || actual.fecha !== d.fecha) {
        actual = { fecha: d.fecha, items: [], totales: { ARS: 0, USD: 0 } };
        grupos.push(actual);
      }
      actual.items.push(d);
      actual.totales[d.moneda] += d.monto;
    });
    return grupos;
  }

  /* ------------------------------------------------------------------
   * nombreDia(fecha)
   * "Hoy", "Ayer" o "Lunes 7" para el título de cada día.
   * ---------------------------------------------------------------- */
  function nombreDia(fecha) {
    if (fecha === hoyISO()) return "Hoy";
    var ayer = new Date();
    ayer.setDate(ayer.getDate() - 1);
    if (fecha === aISO(ayer)) return "Ayer";
    // Armamos la fecha con números (no con el texto) para no depender de
    // la zona horaria.
    var d = new Date(parseInt(fecha.slice(0, 4), 10), parseInt(fecha.slice(5, 7), 10) - 1, parseInt(fecha.slice(8, 10), 10));
    var DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
    return DIAS[d.getDay()] + " " + d.getDate();
  }

  // "$ 4.500", "US$ 3" o "$ 4.500 · US$ 3" según qué monedas tengan algo.
  function montosHTML(totales) {
    var partes = [];
    if (totales.ARS > 0) partes.push(F.moneda(totales.ARS, "ARS"));
    if (totales.USD > 0) partes.push(F.moneda(totales.USD, "USD"));
    return partes.length ? partes.join(" · ") : F.moneda(0, "ARS");
  }

  // Cuántos días tiene un mes "YYYY-MM" (el día 0 del mes siguiente es el último).
  function diasDelMes(mes) {
    return new Date(parseInt(mes.slice(0, 4), 10), parseInt(mes.slice(5, 7), 10), 0).getDate();
  }

  // Una fecha (objeto Date) como "YYYY-MM-DD", en hora local.
  function aISO(fecha) {
    return fecha.getFullYear() + "-" + String(fecha.getMonth() + 1).padStart(2, "0") + "-" +
      String(fecha.getDate()).padStart(2, "0");
  }

  // La fecha de hoy como "YYYY-MM-DD".
  function hoyISO() {
    return F.hoyISO();
  }

  // "diciembre 2026" -> "Diciembre 2026".
  function capitalizar(texto) {
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  // Marca visualmente una opción de un segmentado y desmarca las demás.
  function marcarActivo(grupo, opcion) {
    if (!grupo || !opcion) return;
    var todas = grupo.querySelectorAll(".segmentado__opcion");
    for (var i = 0; i < todas.length; i++) {
      todas[i].classList.toggle("segmentado__opcion--activo", todas[i] === opcion);
    }
  }

  // Posición del elemento con ese id dentro de la lista, o -1.
  function indiceDe(lista, id) {
    for (var i = 0; i < lista.length; i++) if (lista[i].id === id) return i;
    return -1;
  }

  /* ================================================================*/
  window.Gastos.Vistas.diario = { montar: montar };
})();
