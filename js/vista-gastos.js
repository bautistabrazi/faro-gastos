/* ============================================================================
 * vista-gastos.js
 * ----------------------------------------------------------------------------
 * PANTALLA "GASTOS" — el registro. Tiene dos partes:
 *
 *   1) Alta rápida (arriba): un formulario chico para cargar un gasto en
 *      segundos. Solo "qué" y "cuánto" están a la vista; el resto (fecha,
 *      moneda, tarjeta, categoría) está plegado detrás de "Más opciones".
 *
 *   2) La lista (abajo): todos los gastos cargados, del más nuevo al más viejo,
 *      con botones Duplicar, Editar y Borrar en cada uno (y "Adelantar cuotas"
 *      en los gastos en cuotas o "Cambiar monto" en los fijos, que abren una
 *      ventana de dialogos.js).
 *
 * "Duplicar" copia un gasto al formulario (con la fecha de hoy) para cargar
 * rápido una compra que se repite; no se guarda hasta tocar "Agregar".
 *
 * El mismo formulario sirve para AGREGAR y para EDITAR. Cuando se está
 * editando, la variable `editandoId` guarda el id del gasto en cuestión.
 *
 * Se anota en Gastos.Vistas.gastos con un método montar(contenedor, ctx).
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
   * Estado LOCAL de esta pantalla (se conserva entre redibujados,
   * porque el archivo se carga una sola vez).
   * ---------------------------------------------------------------- */
  var editandoId = null;       // id del gasto que se está editando, o null
  var tipoActual = "unico";    // "unico" | "cuotas" | "fijo"
  var avanzadoAbierto = false; // ¿está desplegado el panel "más"?
  var filtroTexto = "";        // lo escrito en el buscador del registro
  var registroExpandido = false; // ¿se están mostrando TODOS los gastos, o solo los últimos 3?
  var recienAgregadoId = null; // id del gasto recién agregado (para el "destello" de su fila)
  var duplicandoId = null;     // id del gasto que se está copiando al formulario, o null
  var cuandoTocado = false;    // ¿la persona eligió a mano "¿Cuándo lo pagás?"? (ver alCambiarMedio)

  var TOPE_REGISTRO = 3;       // cuántos gastos se ven antes de "Ver todos"

  /* ==================================================================
   * MONTAR: dibuja toda la pantalla y engancha los eventos.
   * ================================================================*/
  function montar(contenedor, ctx) {
    var estado = window.Gastos.App.estado;

    // Si la pantalla recién se abre (no es un simple refresco), volvemos el
    // formulario a "modo agregar" y plegamos el panel "más".
    if (ctx && ctx.primeraCarga) {
      editandoId = null;
      avanzadoAbierto = false;
      registroExpandido = false;
    }

    // La plantilla siempre se dibuja con "Único" y "ARS" marcados. Si no estamos
    // editando, alineamos la variable con eso para que no haya desajuste visual.
    if (!editandoId) tipoActual = "unico";

    // La animación de entrada (.surge) solo cuando la pantalla recién se abre,
    // NO en cada redibujado (si no, todo "salta" cada vez que agregás un gasto).
    var anim = ctx && ctx.primeraCarga ? " surge" : "";

    contenedor.innerHTML =
      '<div class="vista-raiz' + anim + '">' +
        '<h1 class="pantalla__titulo">Gastos</h1>' +
        plantillaAlta(estado) +
        plantillaLista(estado) +
      '</div>';

    // El destello de la fila nueva se muestra UNA sola vez: en el próximo
    // redibujado ya no se marca.
    recienAgregadoId = null;

    engancharAlta(contenedor, estado);
    engancharLista(contenedor);
    engancharBuscador(contenedor);

    // Si veníamos de tocar "Duplicar", copiamos ese gasto al formulario
    // (en modo agregar). Se hace una sola vez: después se limpia.
    if (duplicandoId) {
      var original = Nucleo.buscarPorId(estado.gastos, duplicandoId);
      duplicandoId = null;
      if (original) cargarCopiaEnFormulario(contenedor, original);
    }

    // Si veníamos de tocar "Editar", cargamos ese gasto en el formulario.
    if (editandoId) {
      var g = Nucleo.buscarPorId(estado.gastos, editandoId);
      if (g) {
        cargarEnFormulario(contenedor, g);
      } else {
        editandoId = null; // el gasto ya no existe
      }
    }
  }

  /* ==================================================================
   * PLANTILLA: formulario de alta rápida
   * ================================================================*/
  function plantillaAlta(estado) {
    var opcionesMedio = '<option value="">— sin tarjeta / medio —</option>';
    estado.medios.forEach(function (m) {
      opcionesMedio += '<option value="' + F.escapar(m.id) + '">' + F.escapar(m.nombre) + '</option>';
    });

    var opcionesCategoria = '<option value="">— sin categoría —</option>';
    estado.categorias.forEach(function (c) {
      opcionesCategoria += '<option value="' + F.escapar(c.id) + '">' + F.escapar(c.nombre) + '</option>';
    });

    var hoyISO = F.hoyISO();

    return '' +
    '<form class="tarjeta alta" id="form-gasto" autocomplete="off" novalidate>' +
      '<h2 class="alta__titulo" id="alta-titulo">Agregar gasto</h2>' +

      // --- fila principal: descripción + monto ---
      '<div class="alta__principal">' +
        '<div class="campo alta__descripcion">' +
          '<label class="campo__etiqueta" for="gasto-descripcion">Qué compraste</label>' +
          '<input type="text" id="gasto-descripcion" required maxlength="80" placeholder="Ej: Zapatillas" />' +
        '</div>' +
        '<div class="campo alta__monto">' +
          '<label class="campo__etiqueta" for="gasto-monto" id="gasto-monto-etiqueta">Monto</label>' +
          '<input type="text" inputmode="decimal" id="gasto-monto" required placeholder="0" />' +
        '</div>' +
      '</div>' +
      '<p class="campo__ayuda" id="gasto-ayuda" hidden></p>' +

      '<div class="alta__division"></div>' +

      // --- tipo de gasto ---
      '<div class="campo">' +
        '<span class="campo__etiqueta">Cómo se paga</span>' +
        '<div class="segmentado segmentado--ancho" id="gasto-tipo" role="tablist">' +
          '<button type="button" class="segmentado__opcion segmentado__opcion--activo" data-tipo="unico">Único</button>' +
          '<button type="button" class="segmentado__opcion" data-tipo="cuotas">En cuotas</button>' +
          '<button type="button" class="segmentado__opcion" data-tipo="fijo">Fijo</button>' +
        '</div>' +
      '</div>' +

      // --- campo extra según el tipo (pagado / cuotas / hasta) ---
      '<div class="alta__extra" id="gasto-extra" hidden>' +
        // Solo en "Único": ¿ya se pagó? (ej.: el mecánico que todavía debés).
        // Lo "sin pagar" se separa en la Proyección (Este mes → Ver detalle).
        '<div class="campo" id="campo-pagado" hidden>' +
          '<span class="campo__etiqueta" id="gasto-pagado-etiqueta">¿Ya lo pagaste?</span>' +
          '<div class="segmentado segmentado--ancho" id="gasto-pagado" role="group" aria-labelledby="gasto-pagado-etiqueta">' +
            '<button type="button" class="segmentado__opcion segmentado__opcion--activo" data-pagado="si">Sí, ya lo pagué</button>' +
            '<button type="button" class="segmentado__opcion" data-pagado="no">Todavía no</button>' +
          '</div>' +
        '</div>' +
        '<div class="campo" id="campo-cuotas" hidden>' +
          '<label class="campo__etiqueta" for="gasto-cuotas">Cantidad de cuotas</label>' +
          '<input type="number" id="gasto-cuotas" min="1" max="120" step="1" value="12" />' +
          // Atajo para cargar algo que ya se venía pagando ANTES de empezar a
          // usar Faro (ej. "hoy instalo la app pero ya pagué 3 cuotas"). Solo
          // tiene sentido al agregar; cargarEnFormulario() lo esconde al
          // editar (ahí la fecha real ya está fijada y esto confundiría).
          '<div class="campo" id="campo-pagadas">' +
            '<label class="campo__etiqueta" for="gasto-pagadas">¿Ya pagaste alguna? (opcional)</label>' +
            '<input type="number" id="gasto-pagadas" min="0" max="119" step="1" value="0" />' +
            '<span class="campo__ayuda">Si la venías pagando antes de usar Faro, poné cuántas cuotas ' +
              'ya pagaste y calculamos la fecha de compra sola.</span>' +
          '</div>' +
          // al editar un gasto en cuotas, acá se muestra cuánto llevás pagado
          '<p class="campo__progreso" id="gasto-progreso" hidden></p>' +
        '</div>' +
        '<div class="campo" id="campo-hasta" hidden>' +
          '<label class="campo__etiqueta" for="gasto-hasta">Hasta (opcional)</label>' +
          '<input type="month" id="gasto-hasta" />' +
          '<span class="campo__ayuda">Dejalo vacío si no tiene fecha de fin.</span>' +
          // al editar un fijo con cambios de monto, acá se aclara cuáles hay
          '<span class="campo__ayuda" id="gasto-ayuda-cambios" hidden></span>' +
        '</div>' +
      '</div>' +

      // --- panel "más": fecha, moneda, tarjeta, categoría ---
      '<div class="alta__avanzado" id="gasto-avanzado" hidden>' +
        '<div class="campo-fila">' +
          '<div class="campo">' +
            '<label class="campo__etiqueta" for="gasto-fecha">Fecha de compra</label>' +
            '<input type="date" id="gasto-fecha" value="' + hoyISO + '" ' +
              'min="' + F.FECHA_MINIMA + '" max="' + F.FECHA_MAXIMA + '" />' +
          '</div>' +
          '<div class="campo">' +
            '<span class="campo__etiqueta">Moneda</span>' +
            '<div class="segmentado segmentado--ancho" id="gasto-moneda">' +
              '<button type="button" class="segmentado__opcion segmentado__opcion--activo" data-moneda="ARS">ARS</button>' +
              '<button type="button" class="segmentado__opcion" data-moneda="USD">USD</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="campo">' +
          '<label class="campo__etiqueta" for="gasto-medio">Tarjeta / medio</label>' +
          '<select id="gasto-medio">' + opcionesMedio + '</select>' +
        '</div>' +
        // ¿En qué mes se empieza a pagar? Con tarjeta de crédito, lo que
        // comprás hoy llega en el resumen del mes que viene. Se marca solo
        // según la tarjeta (ver alCambiarMedio), pero se puede cambiar.
        '<div class="campo">' +
          '<span class="campo__etiqueta" id="gasto-cuando-etiqueta">¿Cuándo lo pagás?</span>' +
          '<div class="segmentado segmentado--ancho" id="gasto-cuando" role="group" aria-labelledby="gasto-cuando-etiqueta">' +
            '<button type="button" class="segmentado__opcion segmentado__opcion--activo" data-cuando="este">Este mes</button>' +
            '<button type="button" class="segmentado__opcion" data-cuando="siguiente">El mes que viene</button>' +
          '</div>' +
          '<span class="campo__ayuda" id="gasto-cuando-ayuda">Con tarjeta de crédito, lo que comprás hoy suele llegar en el resumen del mes que viene.</span>' +
        '</div>' +
        '<div class="campo">' +
          '<label class="campo__etiqueta" for="gasto-categoria">Categoría</label>' +
          '<select id="gasto-categoria">' + opcionesCategoria + '</select>' +
        '</div>' +
      '</div>' +

      // --- pie: "más" + botones ---
      '<div class="alta__pie">' +
        // "Más opciones": el texto y aria-expanded los actualiza aplicarAvanzado()
        '<button type="button" class="boton boton--fantasma boton-mas" id="gasto-mas" ' +
          'aria-expanded="false" aria-controls="gasto-avanzado">' +
          '<span class="boton-mas__texto">Más opciones</span>' + I.svg("chevronAbajo", 16) +
        '</button>' +
        '<div class="acciones">' +
          '<button type="button" class="boton boton--secundario" id="gasto-cancelar" hidden>Cancelar</button>' +
          '<button type="submit" class="boton boton--primario" id="gasto-enviar">Agregar gasto</button>' +
        '</div>' +
      '</div>' +
    '</form>';
  }

  /* ==================================================================
   * PLANTILLA: la lista de gastos cargados
   * ================================================================*/
  function plantillaLista(estado) {
    var gastos = Nucleo.gastosOrdenados(estado);

    if (gastos.length === 0) {
      return '' +
      '<section class="seccion">' +
        '<div class="vacio">' +
          '<span class="vacio__icono" aria-hidden="true">' + I.svg("ticket", 26) + '</span>' +
          '<div class="vacio__titulo">Todavía no cargaste nada</div>' +
          '<p>Agregá tu primer gasto con el formulario de arriba.</p>' +
        '</div>' +
      '</section>';
    }

    var filas = gastos.map(function (g) { return filaGastoHTML(g, estado); }).join("");

    return '' +
    '<section class="seccion">' +
      // el contador ("24" o "3 de 24") lo actualiza aplicarVistaRegistro()
      '<h2 class="titulo-seccion">' +
        'Registro <span class="contador" id="registro-cuenta">' + gastos.length + '</span>' +
      '</h2>' +
      '<p class="pantalla__bajada">Lo más nuevo primero. Se muestran los últimos ' +
        TOPE_REGISTRO + '; el resto está a un clic.</p>' +
      // buscador con una lupa adentro (la lupa es decorativa)
      '<div class="buscador-caja">' +
        I.svg("lupa", 18) +
        '<input type="search" id="gasto-buscar" class="buscador" placeholder="Buscar en el registro…" ' +
          'aria-label="Buscar en el registro" value="' + F.escapar(filtroTexto) + '" />' +
      '</div>' +
      '<div class="gasto-lista">' + filas + '</div>' +
      '<button type="button" class="boton boton--fantasma lista-vermas" id="registro-vermas" hidden></button>' +
      '<p class="lista-sin-resultados" id="registro-sin-resultados" hidden>Nada coincide con la búsqueda.</p>' +
    '</section>';
  }

  // Una fila de la lista.
  function filaGastoHTML(g, estado) {
    var medio = Nucleo.buscarPorId(estado.medios, g.medioId);
    var categoria = Nucleo.buscarPorId(estado.categorias, g.categoriaId);

    // línea secundaria: "12 cuotas de $X · total $Y — 15 ago 2026 · Visa · Calzado"
    var meta = Nucleo.resumenDeGasto(g) + " — " + F.fechaCorta(g.fecha);
    if (medio) meta += " · " + F.escapar(medio.nombre);
    if (categoria) meta += " · " + F.escapar(categoria.nombre);

    var chipMoneda = g.moneda === "USD"
      ? ' <span class="gasto-item__moneda">USD</span>'
      : "";
    // Chip ámbar para las compras de un pago que todavía no se pagaron.
    var chipPendiente = g.pendiente
      ? ' <span class="gasto-item__pendiente">Sin pagar</span>'
      : "";

    var editando = g.id === editandoId;
    var nuevo = g.id === recienAgregadoId;

    // Avatar: las iniciales del medio de pago, teñidas con su color (--cat).
    // Sin medio de pago, las iniciales del gasto en un avatar neutro.
    var avatar = medio
      ? '<span class="gasto-item__avatar" aria-hidden="true" ' +
          'style="--cat:' + F.escapar(F.colorSeguro(medio.color, "var(--acento)")) + '">' +
          F.escapar(F.iniciales(medio.nombre)) + '</span>'
      : '<span class="gasto-item__avatar gasto-item__avatar--neutro" aria-hidden="true">' +
          F.escapar(F.iniciales(g.descripcion)) + '</span>';

    // texto por el que se puede buscar esta fila (descripción + medio + categoría)
    var buscable = (g.descripcion + " " +
      (medio ? medio.nombre : "") + " " +
      (categoria ? categoria.nombre : "")).toLowerCase();

    return '' +
    '<div class="gasto-item' + (editando ? ' gasto-item--editando' : '') + (nuevo ? ' gasto-item--nuevo' : '') +
      '" data-id="' + F.escapar(g.id) + '" ' +
      'data-buscar="' + F.escapar(buscable) + '">' +
      avatar +
      '<div class="gasto-item__cuerpo">' +
        '<div class="gasto-item__descripcion">' + F.escapar(g.descripcion) + chipMoneda + chipPendiente + '</div>' +
        '<div class="gasto-item__meta">' + meta + '</div>' +
      '</div>' +
      // En los fijos se muestra el monto de HOY (puede haber cambiado).
      '<div class="gasto-item__monto monto">' + F.moneda(Nucleo.montoVigente(g, Nucleo.mesActual()), g.moneda) + '</div>' +
      // botones solo-ícono: el aria-label dice qué hacen y sobre qué gasto
      '<div class="gasto-item__acciones">' +
        botonPagado(g) +
        botonAdelantar(g) +
        botonCambioMonto(g) +
        '<button class="boton-icono" data-accion="duplicar" type="button" ' +
          'aria-label="Duplicar ' + F.escapar(g.descripcion) + '" title="Duplicar">' + I.svg("copiar", 18) + '</button>' +
        '<button class="boton-icono" data-accion="editar" type="button" ' +
          'aria-label="Editar ' + F.escapar(g.descripcion) + '" title="Editar">' + I.svg("lapiz", 18) + '</button>' +
        '<button class="boton-icono boton-icono--peligro" data-accion="borrar" type="button" ' +
          'aria-label="Borrar ' + F.escapar(g.descripcion) + '" title="Borrar">' + I.svg("papelera", 18) + '</button>' +
      '</div>' +
    '</div>';
  }

  /* ------------------------------------------------------------------
   * botonAdelantar(g)
   * El botón "Adelantar cuotas" de una fila. Solo para gastos en cuotas a
   * los que les quedan cuotas o que tienen adelantos (para poder
   * deshacerlos). Para el resto devuelve "".
   * ---------------------------------------------------------------- */
  /* ------------------------------------------------------------------
   * botonPagado(g)
   * El botón "Marcar como pagado" (un tilde) de una fila. Solo aparece en
   * las compras de un pago marcadas como "Todavía no" (pendiente); para
   * el resto devuelve "".
   * ---------------------------------------------------------------- */
  function botonPagado(g) {
    if (!g.pendiente) return "";
    return '<button class="boton-icono boton-icono--ok" data-accion="pagado" type="button" ' +
      'aria-label="Marcar ' + F.escapar(g.descripcion) + ' como pagado" title="Marcar como pagado">' +
      I.svg("tilde", 18) + '</button>';
  }

  function botonAdelantar(g) {
    if (g.tipo !== "cuotas") return "";
    var p = Nucleo.progresoCuotas(g);
    if (p.restantes === 0 && !p.adelantadas) return "";
    return '<button class="boton-icono" data-accion="adelantar" type="button" ' +
      'aria-label="Adelantar cuotas de ' + F.escapar(g.descripcion) + '" title="Adelantar o cancelar cuotas">' +
      I.svg("adelantar", 18) + '</button>';
  }

  /* ------------------------------------------------------------------
   * botonCambioMonto(g)
   * El botón "Cambiar monto desde un mes" de una fila. Solo para gastos
   * fijos; para el resto devuelve "".
   * ---------------------------------------------------------------- */
  function botonCambioMonto(g) {
    if (g.tipo !== "fijo") return "";
    return '<button class="boton-icono" data-accion="cambiar-monto" type="button" ' +
      'aria-label="Cambiar el monto de ' + F.escapar(g.descripcion) + ' desde un mes" title="Cambiar el monto desde un mes">' +
      I.svg("cambioMonto", 18) + '</button>';
  }

  /* ==================================================================
   * EVENTOS del formulario de alta
   * ================================================================*/
  function engancharAlta(contenedor, estado) {
    var form = contenedor.querySelector("#form-gasto");
    var inputMonto = contenedor.querySelector("#gasto-monto");
    var inputCuotas = contenedor.querySelector("#gasto-cuotas");

    // --- segmentado "Cómo se paga" ---
    var grupoTipo = contenedor.querySelector("#gasto-tipo");
    grupoTipo.addEventListener("click", function (e) {
      var op = e.target.closest("[data-tipo]");
      if (!op) return;
      tipoActual = op.getAttribute("data-tipo");
      marcarActivo(grupoTipo, op);
      actualizarSegunTipo(contenedor);
    });

    // --- segmentado "¿Ya lo pagaste?" (solo en Único) ---
    var grupoPagado = contenedor.querySelector("#gasto-pagado");
    grupoPagado.addEventListener("click", function (e) {
      var op = e.target.closest("[data-pagado]");
      if (op) marcarActivo(grupoPagado, op);
    });

    // --- segmentado "¿Cuándo lo pagás?" ---
    var grupoCuando = contenedor.querySelector("#gasto-cuando");
    grupoCuando.addEventListener("click", function (e) {
      var op = e.target.closest("[data-cuando]");
      if (!op) return;
      cuandoTocado = true; // desde ahora, cambiar la tarjeta ya no lo pisa
      marcarActivo(grupoCuando, op);
    });
    contenedor.querySelector("#gasto-medio").addEventListener("change", function () {
      alCambiarMedio(contenedor);
    });
    cuandoTocado = false; // formulario recién dibujado: todavía nadie lo tocó

    // --- segmentado "Moneda" ---
    var grupoMoneda = contenedor.querySelector("#gasto-moneda");
    grupoMoneda.addEventListener("click", function (e) {
      var op = e.target.closest("[data-moneda]");
      if (op) marcarActivo(grupoMoneda, op);
    });

    // --- toggle "Más opciones" ---
    var botonMas = contenedor.querySelector("#gasto-mas");
    botonMas.addEventListener("click", function () {
      avanzadoAbierto = !avanzadoAbierto;
      aplicarAvanzado(contenedor);
    });
    aplicarAvanzado(contenedor); // aplica el estado guardado

    // --- formateo del monto en vivo (pone los puntos de miles al tipear) ---
    inputMonto.addEventListener("input", function () {
      window.Gastos.App.formatearInputMonto(inputMonto);
      actualizarAyuda(contenedor);
    });
    inputCuotas.addEventListener("input", function () { actualizarAyuda(contenedor); });
    contenedor.querySelector("#gasto-pagadas").addEventListener("input", function () { actualizarAyuda(contenedor); });

    // --- cancelar edición ---
    contenedor.querySelector("#gasto-cancelar").addEventListener("click", function () {
      editandoId = null;
      window.Gastos.App.redibujar();
    });

    // --- enviar (agregar o guardar edición) ---
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      enviar(contenedor, estado);
    });

    // aplicar el tipo actual (por si venimos de una edición)
    actualizarSegunTipo(contenedor);
  }

  // Muestra/oculta el campo de cuotas o el de "hasta", y adapta la etiqueta y la
  // ayuda del monto según el tipo elegido.
  function actualizarSegunTipo(contenedor) {
    var extra = contenedor.querySelector("#gasto-extra");
    var campoCuotas = contenedor.querySelector("#campo-cuotas");
    var campoHasta = contenedor.querySelector("#campo-hasta");
    var etiquetaMonto = contenedor.querySelector("#gasto-monto-etiqueta");

    campoCuotas.hidden = tipoActual !== "cuotas";
    campoHasta.hidden = tipoActual !== "fijo";
    contenedor.querySelector("#campo-pagado").hidden = tipoActual !== "unico";
    extra.hidden = false; // siempre hay un campo extra: pagado, cuotas o hasta

    if (tipoActual === "cuotas") etiquetaMonto.textContent = "Valor de la cuota";
    else if (tipoActual === "fijo") etiquetaMonto.textContent = "Monto por mes";
    else etiquetaMonto.textContent = "Monto";

    actualizarAyuda(contenedor);
  }

  // La ayuda gris: solo tiene sentido en "cuotas" -> muestra el total.
  function actualizarAyuda(contenedor) {
    var ayuda = contenedor.querySelector("#gasto-ayuda");
    if (tipoActual !== "cuotas") { ayuda.hidden = true; return; }

    var monto = F.parsearMonto(contenedor.querySelector("#gasto-monto").value);
    var cuotas = parseInt(contenedor.querySelector("#gasto-cuotas").value, 10);
    var moneda = monedaElegida(contenedor);

    if (isFinite(monto) && monto > 0 && isFinite(cuotas) && cuotas > 0) {
      var texto = "= " +
        '<span class="monto">' + F.moneda(monto * cuotas, moneda) + "</span>" +
        " en total (" + cuotas + " cuotas)";

      // Si se cargó "¿Ya pagaste alguna?" (solo existe al agregar, no al
      // editar), mostramos en qué cuota arrancaría, para confirmar antes de
      // guardar que la cuenta cierra como corresponde.
      var inputPagadas = !editandoId && contenedor.querySelector("#gasto-pagadas");
      var pagadas = inputPagadas ? parseInt(inputPagadas.value, 10) : 0;
      if (isFinite(pagadas) && pagadas > 0) {
        var proxima = Math.min(cuotas, pagadas + 1);
        texto += " · arrancarías en la cuota " + proxima + " de " + cuotas;
      }

      ayuda.innerHTML = texto;
      ayuda.hidden = false;
    } else {
      ayuda.hidden = true;
    }
  }

  // Muestra u oculta el panel "más" y actualiza el botón: su texto y
  // aria-expanded (el CSS usa aria-expanded para girar la flechita).
  function aplicarAvanzado(contenedor) {
    contenedor.querySelector("#gasto-avanzado").hidden = !avanzadoAbierto;
    var boton = contenedor.querySelector("#gasto-mas");
    boton.setAttribute("aria-expanded", String(avanzadoAbierto));
    boton.querySelector(".boton-mas__texto").textContent = avanzadoAbierto ? "Menos opciones" : "Más opciones";
  }

  /* ==================================================================
   * ENVIAR el formulario: valida y agrega/edita el gasto.
   * ================================================================*/
  function enviar(contenedor, estado) {
    var App = window.Gastos.App;

    var descripcion = contenedor.querySelector("#gasto-descripcion").value.trim();
    var monto = F.parsearMonto(contenedor.querySelector("#gasto-monto").value);

    if (descripcion === "") {
      App.aviso("Poné una descripción", "peligro");
      contenedor.querySelector("#gasto-descripcion").focus();
      return;
    }
    if (F.problemaConMonto(monto)) {
      App.aviso(F.problemaConMonto(monto), "peligro");
      contenedor.querySelector("#gasto-monto").focus();
      return;
    }

    // Armamos el objeto del gasto.
    var gasto = {
      id: editandoId || Almacenamiento.nuevoId("g"),
      descripcion: descripcion,
      monto: monto,
      moneda: monedaElegida(contenedor),
      tipo: tipoActual,
      // (si no se tocó la fecha, es el hoy de ahora; ver F.fechaDelCampo)
      fecha: F.fechaDelCampo(contenedor.querySelector("#gasto-fecha"), !!editandoId) ||
        Nucleo.mesActual() + "-01",
      medioId: contenedor.querySelector("#gasto-medio").value || null,
      categoriaId: contenedor.querySelector("#gasto-categoria").value || null,
    };
    // Las dos marcas opcionales: solo se guardan si son true.
    if (pagaMesSiguienteElegido(contenedor)) gasto.pagaMesSiguiente = true;
    if (tipoActual === "unico" && pendienteElegido(contenedor)) gasto.pendiente = true;

    if (tipoActual === "cuotas") {
      var c = parseInt(contenedor.querySelector("#gasto-cuotas").value, 10);
      gasto.cuotas = isFinite(c) && c >= 1 ? c : 1;

      // "¿Ya pagaste alguna?": si se cargó un número mayor a 0 (solo aplica
      // al AGREGAR, nunca al editar un gasto que ya tiene su fecha fijada),
      // recalculamos la fecha de compra para que el mes de hoy caiga en la
      // cuota correcta, en vez de depender de que la persona sepa/recuerde
      // la fecha exacta de la compra original.
      if (!editandoId) {
        var inputPagadas = contenedor.querySelector("#gasto-pagadas");
        var pagadas = inputPagadas ? parseInt(inputPagadas.value, 10) : 0;
        if (isFinite(pagadas) && pagadas > 0) {
          pagadas = Math.min(pagadas, gasto.cuotas - 1); // nunca "pagadas" >= total
          var iInicio = Nucleo.indiceMes(Nucleo.mesActual()) - pagadas;
          // Si se paga el mes siguiente a la compra, la compra fue un mes
          // antes del primer pago.
          if (gasto.pagaMesSiguiente) iInicio--;
          gasto.fecha = Nucleo.mesDesdeIndice(iInicio) + "-01";
        }
      }
    }
    if (tipoActual === "fijo") {
      gasto.hasta = contenedor.querySelector("#gasto-hasta").value || null;
    }

    // Una fecha imposible (año de 5 cifras, 31 de febrero) no se podría
    // guardar: avisamos en vez de perder el gasto al recargar.
    if (!F.fechaValida(gasto.fecha)) {
      App.aviso("La fecha no es válida", "peligro");
      return;
    }

    if (editandoId) {
      // Reemplazamos el gasto existente (conservando su posición).
      var i = indiceDe(estado.gastos, editandoId);
      if (i !== -1) {
        // Los adelantos no están en el formulario: los conservamos del
        // gasto viejo (si sigue siendo en cuotas).
        var viejo = estado.gastos[i];
        if (gasto.tipo === "cuotas" && viejo.adelantos) gasto.adelantos = viejo.adelantos;
        // Lo mismo con los cambios de monto de un fijo.
        if (gasto.tipo === "fijo" && viejo.cambios) gasto.cambios = viejo.cambios;
        estado.gastos[i] = gasto;
      }
      editandoId = null;
      App.aviso("Gasto actualizado", "ok");
    } else {
      estado.gastos.push(gasto);
      recienAgregadoId = gasto.id; // para que su fila "destelle" al redibujar
      App.aviso("Gasto agregado", "ok");
    }

    App.guardar(); // persiste + redibuja
  }

  /* ==================================================================
   * EVENTOS de la lista (Editar / Borrar) — con delegación.
   * ================================================================*/
  function engancharLista(contenedor) {
    var lista = contenedor.querySelector(".gasto-lista");
    if (!lista) return;

    lista.addEventListener("click", function (e) {
      var boton = e.target.closest("[data-accion]");
      if (!boton) return;

      var fila = boton.closest(".gasto-item");
      var id = fila.getAttribute("data-id");
      var accion = boton.getAttribute("data-accion");

      if (accion === "duplicar") {
        duplicandoId = id;
        editandoId = null;             // duplicar siempre es "agregar"
        avanzadoAbierto = true;        // así se ve la tarjeta y la categoría copiadas
        window.Gastos.App.redibujar();
        var formulario = contenedor.querySelector("#form-gasto");
        if (formulario) formulario.scrollIntoView({ behavior: "smooth", block: "start" });
        window.Gastos.App.aviso("Copiado al formulario: revisalo y tocá Agregar");
        return;
      }

      if (accion === "cambiar-monto") {
        window.Gastos.Dialogos.cambiarMonto("gastos", id);
        return;
      }

      if (accion === "adelantar") {
        window.Gastos.Dialogos.adelantarCuotas(id);
        return;
      }

      if (accion === "editar") {
        editandoId = id;
        avanzadoAbierto = true;        // al editar mostramos todos los campos
        window.Gastos.App.redibujar();
        // llevamos el formulario a la vista
        var form = contenedor.querySelector("#form-gasto");
        if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
      }

      if (accion === "pagado") {
        // Compra sin pagar -> pagada (se saca la marca).
        var pagado = Nucleo.buscarPorId(window.Gastos.App.estado.gastos, id);
        if (pagado) {
          delete pagado.pendiente;
          window.Gastos.App.aviso("Marcado como pagado", "ok");
          window.Gastos.App.guardar();
        }
        return;
      }

      if (accion === "borrar") {
        var estado = window.Gastos.App.estado;
        var g = Nucleo.buscarPorId(estado.gastos, id);
        var nombre = g ? g.descripcion : "este gasto";
        if (window.confirm('¿Borrar "' + nombre + '"? No se puede deshacer.')) {
          var i = indiceDe(estado.gastos, id);
          if (i !== -1) estado.gastos.splice(i, 1);
          if (editandoId === id) editandoId = null;
          window.Gastos.App.aviso("Gasto borrado");
          window.Gastos.App.guardar();
        }
      }
    });
  }

  /* ==================================================================
   * REGISTRO: buscador + "ver todos".
   * Se maneja mostrando/ocultando filas, SIN redibujar toda la pantalla
   * (así el cursor no se pierde mientras escribís). Reglas:
   *   - Sin búsqueda y sin expandir: se ven las primeras TOPE_REGISTRO.
   *   - Si buscás: se ven todas las que coinciden (se ignora el tope).
   *   - Si tocás "Ver todos": se ven todas.
   * ================================================================*/
  function engancharBuscador(contenedor) {
    var input = contenedor.querySelector("#gasto-buscar");
    var verMas = contenedor.querySelector("#registro-vermas");

    if (input) {
      input.addEventListener("input", function () {
        filtroTexto = input.value;
        aplicarVistaRegistro(contenedor);
      });
    }
    if (verMas) {
      verMas.addEventListener("click", function () {
        registroExpandido = !registroExpandido;
        aplicarVistaRegistro(contenedor);
      });
    }

    aplicarVistaRegistro(contenedor);
  }

  /* ------------------------------------------------------------------
   * aplicarVistaRegistro(contenedor)
   * Decide qué filas del registro se ven, según lo escrito en el buscador
   * y si se tocó "Ver todos" (ver las reglas arriba). También actualiza el
   * botón "Ver todos / Ver menos", el contador del título y el aviso de
   * "nada coincide".
   * ---------------------------------------------------------------- */
  function aplicarVistaRegistro(contenedor) {
    // Lo buscado, sin espacios en las puntas y en minúscula (las filas
    // guardan su texto buscable también en minúscula, en data-buscar).
    var termino = filtroTexto.trim().toLowerCase();
    var buscando = termino !== "";
    var filas = contenedor.querySelectorAll(".gasto-item");

    var coinciden = 0;   // cuántas matchean la búsqueda
    var mostradas = 0;   // cuántas quedan visibles

    for (var i = 0; i < filas.length; i++) {
      // ¿Esta fila coincide? Sin búsqueda, todas coinciden; con búsqueda,
      // si el término aparece en algún lugar de su texto buscable.
      var matchea = !buscando ||
        (filas[i].getAttribute("data-buscar") || "").indexOf(termino) !== -1;
      if (matchea) coinciden++;

      // El tope de 3 solo aplica cuando NO estás buscando y NO expandiste.
      var dentroDelTope = buscando || registroExpandido || mostradas < TOPE_REGISTRO;
      var visible = matchea && dentroDelTope;
      filas[i].hidden = !visible;
      if (visible) mostradas++;
    }

    // Botón "Ver todos / Ver menos"
    var verMas = contenedor.querySelector("#registro-vermas");
    if (verMas) {
      var hayMas = !buscando && filas.length > TOPE_REGISTRO;
      verMas.hidden = !hayMas;
      verMas.textContent = registroExpandido
        ? "Ver menos"
        : "Ver los " + filas.length + " gastos";
    }

    // Contador del título ("9" o "3 de 9")
    var cuenta = contenedor.querySelector("#registro-cuenta");
    if (cuenta) {
      cuenta.textContent = buscando ? coinciden + " de " + filas.length : String(filas.length);
    }

    var sinResultados = contenedor.querySelector("#registro-sin-resultados");
    if (sinResultados) sinResultados.hidden = !(buscando && coinciden === 0);
  }

  /* ==================================================================
   * Cargar un gasto existente en el formulario (modo edición).
   * ================================================================*/
  function cargarEnFormulario(contenedor, g) {
    contenedor.querySelector("#alta-titulo").textContent = "Editar gasto";
    contenedor.querySelector("#gasto-enviar").textContent = "Guardar cambios";
    contenedor.querySelector("#gasto-cancelar").hidden = false;

    contenedor.querySelector("#gasto-descripcion").value = g.descripcion;
    contenedor.querySelector("#gasto-monto").value = F.numero(g.monto);
    contenedor.querySelector("#gasto-fecha").value = g.fecha;

    // tipo
    tipoActual = g.tipo;
    var grupoTipo = contenedor.querySelector("#gasto-tipo");
    marcarActivo(grupoTipo, grupoTipo.querySelector('[data-tipo="' + g.tipo + '"]'));

    // moneda
    var grupoMoneda = contenedor.querySelector("#gasto-moneda");
    marcarActivo(grupoMoneda, grupoMoneda.querySelector('[data-moneda="' + (g.moneda || "ARS") + '"]'));

    if (g.tipo === "cuotas") contenedor.querySelector("#gasto-cuotas").value = g.cuotas || 1;
    if (g.tipo === "fijo") contenedor.querySelector("#gasto-hasta").value = g.hasta || "";
    avisoCambiosDeMonto(contenedor.querySelector("#gasto-ayuda-cambios"), g);

    // "¿Ya pagaste alguna?" es un atajo solo para cargar un gasto nuevo; al
    // editar, la fecha real ya está fijada y este campo solo confundiría
    // (además de que recalcularía la fecha de nuevo si se llegara a usar).
    contenedor.querySelector("#campo-pagadas").hidden = true;

    if (g.medioId) contenedor.querySelector("#gasto-medio").value = g.medioId;
    if (g.categoriaId) contenedor.querySelector("#gasto-categoria").value = g.categoriaId;

    // las marcas: se respeta lo guardado (los gastos viejos no las tienen:
    // "Este mes" y "Sí, ya lo pagué"), y cambiar la tarjeta ya no las pisa
    marcarCuando(contenedor, !!g.pagaMesSiguiente);
    marcarPagado(contenedor, !!g.pendiente);
    cuandoTocado = true;

    // progreso de las cuotas (solo si es un gasto en cuotas)
    var progreso = contenedor.querySelector("#gasto-progreso");
    var p = Nucleo.progresoCuotas(g);
    if (p && p.pagadas > 0) {
      progreso.textContent = "Vas por la cuota " + p.proxima + " de " + p.total + ". " +
        "Pagaste " + F.moneda(p.montoPagado, p.moneda) + " · " +
        "te falta " + F.moneda(p.montoRestante, p.moneda) + ".";
      progreso.hidden = false;
    } else {
      progreso.hidden = true;
    }

    aplicarAvanzado(contenedor);
    actualizarSegunTipo(contenedor);
  }

  /* ==================================================================
   * Copiar un gasto al formulario (Duplicar), en modo AGREGAR.
   * Copia todo menos la fecha (queda la de hoy, que ya trae la
   * plantilla), los adelantos y los cambios de monto: es una compra nueva.
   * ================================================================*/
  function cargarCopiaEnFormulario(contenedor, g) {
    contenedor.querySelector("#gasto-descripcion").value = g.descripcion;
    contenedor.querySelector("#gasto-monto").value = F.numero(g.monto);

    // tipo (Único / En cuotas / Fijo)
    tipoActual = g.tipo;
    var grupoTipo = contenedor.querySelector("#gasto-tipo");
    marcarActivo(grupoTipo, grupoTipo.querySelector('[data-tipo="' + g.tipo + '"]'));

    // moneda
    var grupoMoneda = contenedor.querySelector("#gasto-moneda");
    marcarActivo(grupoMoneda, grupoMoneda.querySelector('[data-moneda="' + (g.moneda || "ARS") + '"]'));

    // datos propios de cada tipo
    if (g.tipo === "cuotas") contenedor.querySelector("#gasto-cuotas").value = g.cuotas || 1;
    if (g.tipo === "fijo") contenedor.querySelector("#gasto-hasta").value = g.hasta || "";

    // tarjeta y categoría (si todavía existen)
    if (g.medioId) contenedor.querySelector("#gasto-medio").value = g.medioId;
    if (g.categoriaId) contenedor.querySelector("#gasto-categoria").value = g.categoriaId;

    // "¿Cuándo lo pagás?" se copia; "¿Ya lo pagaste?" arranca en "Sí"
    // (es una compra nueva).
    marcarCuando(contenedor, !!g.pagaMesSiguiente);
    cuandoTocado = true;

    aplicarAvanzado(contenedor);
    actualizarSegunTipo(contenedor);
    // El cursor en el monto, que es lo que más se suele cambiar.
    contenedor.querySelector("#gasto-monto").focus({ preventScroll: true });
  }

  /* ==================================================================
   * AUXILIARES chiquitos
   * ================================================================*/

  /* ------------------------------------------------------------------
   * avisoCambiosDeMonto(elemento, item)
   * Al editar un fijo que tiene cambios de monto, aclara en `elemento` que
   * el monto del formulario es el del primer mes y cuáles son los
   * cambios. Si no tiene cambios, oculta el elemento.
   * ---------------------------------------------------------------- */
  function avisoCambiosDeMonto(elemento, item) {
    if (!elemento) return;
    var cambios = item.cambios || [];
    if (item.tipo !== "fijo" || cambios.length === 0) { elemento.hidden = true; return; }
    elemento.textContent = "El monto de arriba es el del primer mes. Después cambia: " +
      cambios.map(function (c) { return "desde " + F.mesCorto(c.desde) + " " + F.moneda(c.monto, item.moneda); }).join(", ") +
      ". Para tocar esos cambios usá el botón del calendario en la lista.";
    elemento.hidden = false;
  }

  // Marca visualmente una opción de un segmentado y desmarca las demás.
  function marcarActivo(grupo, opcion) {
    if (!grupo || !opcion) return;
    var todas = grupo.querySelectorAll(".segmentado__opcion");
    for (var i = 0; i < todas.length; i++) {
      todas[i].classList.toggle("segmentado__opcion--activo", todas[i] === opcion);
    }
  }

  /* ------------------------------------------------------------------
   * alCambiarMedio(contenedor)
   * Al elegir una tarjeta, marca "El mes que viene" en "¿Cuándo lo
   * pagás?" (y al sacarla, "Este mes"). Solo mientras la persona no lo
   * haya elegido a mano: si lo tocó, se respeta su elección.
   * ---------------------------------------------------------------- */
  function alCambiarMedio(contenedor) {
    if (cuandoTocado) return;
    var conTarjeta = !!contenedor.querySelector("#gasto-medio").value;
    marcarCuando(contenedor, conTarjeta);
  }

  // Marca "El mes que viene" (siguiente = true) o "Este mes" (false).
  function marcarCuando(contenedor, siguiente) {
    var grupo = contenedor.querySelector("#gasto-cuando");
    marcarActivo(grupo, grupo.querySelector('[data-cuando="' + (siguiente ? "siguiente" : "este") + '"]'));
  }

  // ¿Está marcado "El mes que viene"?
  function pagaMesSiguienteElegido(contenedor) {
    var activo = contenedor.querySelector("#gasto-cuando .segmentado__opcion--activo");
    return !!activo && activo.getAttribute("data-cuando") === "siguiente";
  }

  // Marca "Sí, ya lo pagué" (pendiente = false) o "Todavía no" (true).
  function marcarPagado(contenedor, pendiente) {
    var grupo = contenedor.querySelector("#gasto-pagado");
    marcarActivo(grupo, grupo.querySelector('[data-pagado="' + (pendiente ? "no" : "si") + '"]'));
  }

  // ¿Está marcado "Todavía no" (sin pagar)?
  function pendienteElegido(contenedor) {
    var activo = contenedor.querySelector("#gasto-pagado .segmentado__opcion--activo");
    return !!activo && activo.getAttribute("data-pagado") === "no";
  }

  // La moneda marcada en el formulario: "USD" o "ARS".
  function monedaElegida(contenedor) {
    var activo = contenedor.querySelector("#gasto-moneda .segmentado__opcion--activo");
    return activo && activo.getAttribute("data-moneda") === "USD" ? "USD" : "ARS";
  }

  // Posición del elemento con ese id dentro de la lista, o -1.
  function indiceDe(lista, id) {
    for (var i = 0; i < lista.length; i++) if (lista[i].id === id) return i;
    return -1;
  }

  /* ================================================================*/
  window.Gastos.Vistas.gastos = { montar: montar };
})();
