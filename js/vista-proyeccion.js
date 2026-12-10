/* ============================================================================
 * vista-proyeccion.js
 * ----------------------------------------------------------------------------
 * PANTALLA "PROYECCIÓN" — cuánto tenés que pagar cada mes, de acá en adelante.
 *
 * IDEA GENERAL: pocos números a la vista y el resto a un toque. Cada bloque
 * tiene UNA cifra protagonista; los detalles se abren al tocar.
 *
 * DÓLARES, UNA SOLA REGLA (ver aPesos): si cargaste la cotización, todas las
 * cifras de la pantalla están en pesos con los dólares sumados. Si no, las
 * cifras son solo en pesos y un único aviso chico dice que hay dólares.
 *
 *   1) "Este mes"  -> una tarjeta arriba de todo. Si cargaste ingresos, la
 *      cifra grande es lo que TE QUEDA (entra − pagás); si no, lo que pagás.
 *      Debajo, UNA barra apilada con lo "comprometido" (fijos, cuotas y
 *      compras de la pantalla Gastos) y lo del "día a día" (pantalla
 *      Diario), y solo esos dos montos. Si hay compras de un pago sin
 *      pagar, una línea dice cuánto falta pagar. "Ver detalle" abre las
 *      cuentas completas, lo ya pagado y lo que falta, los dólares, el mes
 *      más pesado y la lista de consumos.
 *
 *   1b) "Este mes, por tarjeta" -> cuánto se paga con cada tarjeta este
 *      mes (solo si algún consumo del mes tiene tarjeta asignada). Tocando
 *      una tarjeta se abre una ventana con sus consumos de este mes y lo
 *      que se viene con ella en los próximos meses.
 *
 *   2) "Lo que viene" -> un renglón por mes futuro con UN número: lo que
 *      te queda (con ingresos) o lo que pagás (sin ingresos), y una mini
 *      barra que compara ese mes contra el más caro. Tocás un mes y se abre
 *      el desglose (si tiene muchos consumos, una preview y un botón para
 *      verlos todos en una ventana).
 *
 *      Los meses futuros solo tienen lo real (no el día a día). Si hay un
 *      promedio de meses anteriores, un interruptor "Sumar el día a día
 *      estimado" lo suma a cada mes: cambian las cifras, no se agregan
 *      renglones.
 *
 *   3) "Meses anteriores" -> los últimos 6 meses ya pasados, cada uno con lo
 *      que se pagó dividido en comprometido y día a día.
 *
 * La lista llega hasta el último mes con cuotas o gastos fijos con fin. Los
 * fijos indefinidos aparecen en todos los meses pero no estiran la lista.
 * ==========================================================================*/

(function () {
  "use strict";

  window.Gastos = window.Gastos || {};
  window.Gastos.Vistas = window.Gastos.Vistas || {};

  var F = window.Gastos.Formato;
  var I = window.Gastos.Iconos;
  var Nucleo = window.Gastos.Nucleo;

  // Cuántos consumos se muestran "inline" al abrir un mes antes de pasar a modal.
  var PREVIEW = 5;

  // Qué meses están desplegados. Se conserva entre redibujados.
  var abiertos = {};

  // Horizonte de la lista "Lo que viene": cuántos meses mostrar.
  //   "6" | "12" | "24" | "todo"
  var horizonte = "6";
  var HORIZONTES = [
    { valor: "6", texto: "6 meses" },
    { valor: "12", texto: "1 año" },
    { valor: "24", texto: "2 años" },
    { valor: "todo", texto: "Todo" },
  ];

  // ¿Sumar el día a día estimado a los meses futuros? (el interruptor de
  // "Lo que viene"). Se recuerda en este navegador entre visitas.
  var CLAVE_ESTIMAR = "faro-estimar-diario";
  var estimarDiario = leerPreferencia(CLAVE_ESTIMAR);

  /* ==================================================================
   * MONTAR
   * ================================================================*/
  function montar(contenedor, ctx) {
    var estado = window.Gastos.App.estado;

    var anim = ctx && ctx.primeraCarga ? " surge" : "";

    var html =
      '<div class="proy-raiz' + anim + '">' +
      '<h1 class="pantalla__titulo">Proyección</h1>' +
      '<p class="pantalla__bajada">Cuánto vas a pagar cada mes, de acá en adelante. ' +
        'Tocá un mes para ver qué lo compone.</p>';

    // Sin gastos (ni comunes ni diarios) no hay nada que proyectar: mostramos
    // un estado vacío con un botón que lleva directo a cargar el primer gasto.
    if (estado.gastos.length === 0 && estado.diarios.length === 0) {
      html +=
        '<div class="vacio">' +
          '<span class="vacio__icono" aria-hidden="true">' + I.svg("tendencia", 26) + '</span>' +
          '<div class="vacio__titulo">Todavía no hay nada para proyectar</div>' +
          '<p>Cargá tu primer gasto y acá vas a ver, mes a mes, cuánto tenés que ' +
          'pagar y cuánto te queda.</p>' +
          '<button type="button" class="boton boton--primario vacio__accion" data-ir-a="gastos">' +
            'Agregar mi primer gasto</button>' +
        '</div></div>';
      contenedor.innerHTML = html;
      enganchar(contenedor);
      return;
    }

    var filas = Nucleo.proyeccion(estado);
    var esteMes = filas[0];
    var futurosTodos = filas.slice(1);

    // el "pico" y la deuda se calculan siempre sobre TODO, no sobre lo filtrado
    html += tarjetaEsteMes(estado, esteMes, futurosTodos);
    html += bloquePorTarjeta(estado, esteMes.mes);
    html += bloqueDeuda(estado);

    if (futurosTodos.length > 0) {
      // recortamos la lista según el horizonte elegido
      var futuros = horizonte === "todo"
        ? futurosTodos
        : futurosTodos.slice(0, parseInt(horizonte, 10));

      html += '<div class="proy-seccion-fila">' +
        '<h2 class="proy-seccion">Lo que viene</h2>' +
        segmentoHorizonte() +
      '</div>';

      // Qué es el número de cada mes (así no hace falta repetirlo en cada renglón).
      html += '<p class="proy-subtitulo">' +
        (Nucleo.hayIngresos(estado) ? 'Lo que te queda cada mes.' : 'Lo que pagás cada mes.') + '</p>';

      // El día a día estimado (solo si hay un promedio para estimar).
      var promedio = Nucleo.promedioDiarioMensual(estado, 3);
      var hayPromedio = !!(promedio && promedio.promedio > 0);
      if (hayPromedio) html += interruptorEstimadoHTML(promedio);
      var extra = hayPromedio && estimarDiario ? Math.round(promedio.promedio) : 0;

      // El mes más caro de lo que se muestra: es el 100% de las mini barras.
      var maxGasto = 0;
      futuros.forEach(function (f) { maxGasto = Math.max(maxGasto, gastoDelMes(estado, f, extra)); });

      html += '<div class="proy-lista">';
      futuros.forEach(function (fila) { html += filaMes(estado, fila, maxGasto, extra); });
      html += '</div>';

      // Si hay dólares en los meses que vienen y no hay cotización, el aviso.
      html += avisoDolaresHTML(estado, futuros.some(function (f) { return f.totales.USD > 0; }));

      if (futuros.length < futurosTodos.length) {
        html += '<p class="proy-nota-horizonte">Mostrando ' + futuros.length + ' de ' +
          futurosTodos.length + ' meses. La deuda total de arriba cuenta todos.</p>';
      }
    }

    html += bloqueHistorial(estado);

    html += '</div>';
    contenedor.innerHTML = html;

    enganchar(contenedor);
  }

  /* ==================================================================
   * BLOQUE "MESES ANTERIORES"
   * Un renglón por mes ya pasado: el total y, debajo, una barra partida
   * en comprometido / día a día con los dos montos. No se muestra si
   * todavía no hay meses anteriores con datos.
   *
   * Los meses de ANTES de empezar a usar el Diario no muestran "$ 0" en el
   * día a día (parecería que no gastaste nada): muestran "sin anotar".
   * ================================================================*/
  function bloqueHistorial(estado) {
    var meses = Nucleo.historial(estado, 6);
    if (meses.length === 0) return "";

    // Desde qué mes se anota el día a día (null = todavía nunca).
    var primerDiario = Nucleo.primerMesDiario(estado);

    var filas = meses.map(function (m) {
      // ¿Ese mes ya se anotaba el día a día? ("YYYY-MM" se compara como texto)
      var anotado = primerDiario !== null && m.mes >= primerDiario;
      // Porcentaje de lo comprometido sobre el total en pesos (con los
      // dólares convertidos si hay cotización); el resto es día a día.
      var compPesos = Nucleo.pesosParaComparar(m.comprometido, estado);
      var totalARS = compPesos + Nucleo.pesosParaComparar(m.diario, estado);
      var pctComp = totalARS > 0 ? Math.round(compPesos / totalARS * 100) : 0;
      return '' +
      '<div class="historial__fila">' +
        '<div class="historial__cabeza">' +
          '<span class="historial__mes">' + F.escapar(capitalizar(nombreMesRelativo(m.mes))) + '</span>' +
          '<span class="historial__total monto">' + montosHTML(m.total, estado) + '</span>' +
        '</div>' +
        (totalARS > 0 && anotado
          ? '<div class="division__barra" aria-hidden="true">' +
              '<span class="division__parte division__parte--comprometido" style="--pct:' + pctComp + '"></span>' +
              '<span class="division__parte division__parte--diario" style="--pct:' + (100 - pctComp) + '"></span>' +
            '</div>'
          : '') +
        '<div class="historial__detalle">' +
          '<span><span class="division__punto division__punto--comprometido" aria-hidden="true"></span>' +
            'Comprometido <span class="monto">' + montosHTML(m.comprometido, estado) + '</span></span>' +
          '<span><span class="division__punto division__punto--diario" aria-hidden="true"></span>' +
            'Día a día ' + (anotado
              ? '<span class="monto">' + montosHTML(m.diario, estado) + '</span>'
              : '<span class="historial__sin-anotar">sin anotar</span>') + '</span>' +
        '</div>' +
      '</div>';
    }).join("");

    return '' +
    '<h2 class="proy-seccion proy-seccion--historial">Meses anteriores</h2>' +
    '<p class="proy-nota-horizonte">Lo que pagaste cada mes: comprometido (fijos, cuotas y compras) y día a día.</p>' +
    '<div class="proy-lista historial">' + filas + '</div>';
  }

  /* ==================================================================
   * BLOQUE "CUOTAS PENDIENTES" (la deuda total, sin desglosar)
   * ================================================================*/
  function bloqueDeuda(estado) {
    var deuda = Nucleo.deudaEnCuotas(estado);
    if (deuda.ARS <= 0 && deuda.USD <= 0) return "";

    // Con cotización, un solo total en pesos; sin cotización, cada moneda.
    return '<div class="proy-deuda">' +
      '<span class="proy-deuda__etiqueta">Cuotas pendientes</span>' +
      '<span class="proy-deuda__monto"><span class="monto">' + montosHTML(deuda, estado) + '</span></span>' +
    '</div>';
  }

  /* ==================================================================
   * BLOQUE "ESTE MES, POR TARJETA"
   * Una fila por tarjeta con lo que se paga este mes. Si ningún consumo
   * del mes tiene tarjeta, no se muestra (no aportaría nada). Cada fila es
   * un botón: abre el detalle de esa tarjeta (ver detalleTarjetaHTML).
   * ================================================================*/
  function bloquePorTarjeta(estado, mes) {
    var grupos = Nucleo.totalesPorMedio(estado, mes);
    // ¿Hay al menos un consumo con tarjeta? Si no, no mostramos el bloque.
    var hayTarjetas = grupos.some(function (gr) { return gr.medio; });
    if (!hayTarjetas) return "";

    var filas = grupos.map(function (gr) {
      // Nombre y color: los de la tarjeta, o "Sin tarjeta" en gris.
      var nombre = gr.medio ? gr.medio.nombre : "Sin tarjeta";
      var color = gr.medio ? F.colorSeguro(gr.medio.color, "var(--acento)") : "var(--texto-3)";
      // data-tarjeta: el id de la tarjeta, o "" para "Sin tarjeta".
      return '' +
      '<button type="button" class="proy-tarjetas__fila" data-tarjeta="' + F.escapar(gr.medio ? gr.medio.id : "") + '" ' +
        'data-mes-tarjeta="' + F.escapar(mes) + '" aria-label="' + F.escapar('Ver los consumos de ' + nombre) + '">' +
        '<span class="proy-tarjetas__color" aria-hidden="true" style="--cat:' + F.escapar(color) + '"></span>' +
        '<span class="proy-tarjetas__nombre">' + F.escapar(nombre) + '</span>' +
        '<span class="proy-tarjetas__cuenta">' + gr.items + (gr.items === 1 ? ' consumo' : ' consumos') + '</span>' +
        '<span class="proy-tarjetas__monto monto">' + montosHTML(gr, estado) + '</span>' +
        '<span class="proy-tarjetas__chevron" aria-hidden="true">' + I.svg("chevronDerecha", 16) + '</span>' +
      '</button>';
    }).join("");

    return '' +
    '<section class="proy-tarjetas" aria-labelledby="proy-tarjetas-titulo">' +
      '<h2 class="proy-tarjetas__titulo" id="proy-tarjetas-titulo">Este mes, por tarjeta</h2>' +
      filas +
    '</section>';
  }

  /* ------------------------------------------------------------------
   * aPesos(montos, estado)
   * LA regla de los dólares en esta pantalla: un { ARS, USD } pasado a un
   * solo número en pesos. Con cotización, los dólares se suman
   * convertidos; sin cotización, quedan afuera (y se avisa una sola vez,
   * ver avisoDolaresHTML).
   * ---------------------------------------------------------------- */
  function aPesos(montos, estado) {
    return Nucleo.pesosParaComparar(montos, estado);
  }

  /* ------------------------------------------------------------------
   * montosHTML(totales, estado)
   * Un monto { ARS, USD } listo para mostrar:
   *   - con cotización cargada: un solo número en pesos ("$ 59.400");
   *   - sin cotización: cada moneda aparte ("$ 45.000 · US$ 12"), porque
   *     no hay forma de sumarlas. Sin nada, "$ 0".
   * ---------------------------------------------------------------- */
  function montosHTML(totales, estado) {
    if (estado && Nucleo.valorDolar(estado)) return F.moneda(aPesos(totales, estado), "ARS");
    var partes = [];
    if (totales.ARS > 0) partes.push(F.moneda(totales.ARS, "ARS"));
    if (totales.USD > 0) partes.push(F.moneda(totales.USD, "USD"));
    return partes.length ? partes.join(" · ") : F.moneda(0, "ARS");
  }

  /* ------------------------------------------------------------------
   * detalleTarjetaHTML(estado, idMedio, mes)
   * El contenido de la ventana que se abre al tocar una tarjeta:
   *   1) Cuánto se paga con ella ese mes y en cuántos consumos.
   *   2) Sus consumos de ese mes, del más caro al más barato, con el chip
   *      de la cuota ("cuota 3/12") o "fijo".
   *   3) "Lo que viene con esta tarjeta": el total de los próximos 3 meses,
   *      para ver si el resumen baja o sube.
   *   idMedio: el id de la tarjeta, o "" para los consumos sin tarjeta.
   * ---------------------------------------------------------------- */
  function detalleTarjetaHTML(estado, idMedio, mes) {
    // consumosDe(m): los consumos de ese mes que van con esta tarjeta.
    function consumosDe(m) {
      return Nucleo.detalleDeMes(estado, m).filter(function (d) {
        return (d.medio ? d.medio.id : "") === idMedio;
      });
    }
    // totalDe(lista): la suma de una lista de consumos, por moneda.
    function totalDe(lista) {
      var t = { ARS: 0, USD: 0 };
      lista.forEach(function (d) { t[d.moneda] += d.monto; });
      return t;
    }

    // 1) y 2): los consumos de este mes, del más caro al más barato.
    var consumos = consumosDe(mes).sort(function (a, b) {
      return aPesos(totalDe([b]), estado) - aPesos(totalDe([a]), estado);
    });
    var html = '<p class="tarjeta-detalle__resumen">Pagás <strong class="monto">' +
      montosHTML(totalDe(consumos), estado) + '</strong> en ' + consumos.length +
      (consumos.length === 1 ? ' consumo.' : ' consumos.') + '</p>' +
      '<div class="proy-desglose proy-desglose--modal">' +
        consumos.map(function (d) { return lineaHTML(d, mes); }).join("") +
      '</div>';

    // 3) Los próximos 3 meses con esta tarjeta.
    var proximos = [];
    for (var i = 1; i <= 3; i++) {
      var m = Nucleo.mesDesdeIndice(Nucleo.indiceMes(mes) + i);
      var lista = consumosDe(m);
      proximos.push('<div class="ahora__renglon"><span>' + F.escapar(capitalizar(nombreMesRelativo(m))) +
        ' <span class="ahora__renglon-extra">' + lista.length + (lista.length === 1 ? ' consumo' : ' consumos') + '</span></span>' +
        '<span class="monto">' + montosHTML(totalDe(lista), estado) + '</span></div>');
    }
    html += '<h3 class="tarjeta-detalle__subtitulo">Lo que viene con esta tarjeta</h3>' +
      '<div class="ahora__cuentas">' + proximos.join("") + '</div>';
    return html;
  }

  /* ------------------------------------------------------------------
   * resumenTarjetasHTML(estado, mes)
   * Línea chica que va arriba del desglose de un mes:
   *   "Por tarjeta: Visa $ 30.000 · Master $ 12.000 · Sin tarjeta $ 5.000"
   * Solo si algún consumo de ese mes tiene tarjeta. (En el celular el
   * nombre de la tarjeta de cada consumo no entra, así que esto ayuda.)
   * ---------------------------------------------------------------- */
  function resumenTarjetasHTML(estado, mes) {
    var grupos = Nucleo.totalesPorMedio(estado, mes);
    if (!grupos.some(function (gr) { return gr.medio; })) return "";
    var partes = grupos.map(function (gr) {
      return '<span class="proy-desglose__tarjeta">' +
        F.escapar(gr.medio ? gr.medio.nombre : "Sin tarjeta") + ' ' +
        '<span class="monto">' + montosHTML(gr, estado) + '</span></span>';
    });
    return '<p class="proy-desglose__tarjetas">' + partes.join('<span aria-hidden="true"> · </span>') + '</p>';
  }

  // El selector de horizonte (6 meses / 1 año / 2 años / Todo).
  function segmentoHorizonte() {
    var ops = HORIZONTES.map(function (h) {
      var activo = h.valor === horizonte ? " segmentado__opcion--activo" : "";
      return '<button type="button" class="segmentado__opcion' + activo + '" ' +
        'data-horizonte="' + h.valor + '">' + h.texto + '</button>';
    }).join("");
    return '<div class="segmentado segmentado--chico" id="proy-horizonte">' + ops + '</div>';
  }

  /* ==================================================================
   * TARJETA "ESTE MES"
   * Pensada para leerse de un vistazo, con pocos números:
   *   - La cifra grande: lo que te queda (con ingresos) o lo que pagás.
   *   - UNA barra apilada: cuánto se lleva lo comprometido y cuánto el día
   *     a día. Con ingresos, la barra entera son tus ingresos y lo que no
   *     se pinta es lo que te queda.
   *   - Debajo, solo dos montos: comprometido y día a día.
   *   - Todo lo demás (ingresos, porcentajes, dólares, cuántos consumos,
   *     el mes más pesado y la lista de consumos) está en "Ver detalle".
   * ================================================================*/
  function tarjetaEsteMes(estado, fila, futuros) {
    var abierta = !!abiertos[fila.mes];
    var hayIngresos = Nucleo.hayIngresos(estado);
    var bal = Nucleo.balanceDeMes(estado, fila.mes);

    // Los números del mes, ya en la moneda de la pantalla (ver aPesos):
    // con cotización, los dólares sumados en pesos; sin cotización, solo pesos.
    var ingresos = aPesos({ ARS: bal.ARS.ingresos, USD: bal.USD.ingresos }, estado);
    var comprometido = aPesos(fila.comprometido, estado);
    var diario = aPesos(fila.diario, estado);
    var gastos = comprometido + diario;
    var neto = ingresos - gastos;
    var negativo = hayIngresos && neto < 0;

    // --- la cifra grande ---
    var cifra = hayIngresos ? Math.abs(neto) : gastos;
    var bajada = !hayIngresos
      ? 'vas a pagar este mes'
      : negativo ? 'te faltan para cubrir los gastos del mes' : 'te quedan después de pagar todo';
    var claseCifra = !hayIngresos ? '' : negativo ? ' ahora__cifra--negativo' : ' ahora__cifra--positivo';

    // --- la barra apilada ---
    // La base (el 100% de la barra) son los ingresos; si los gastos los
    // superan, la base son los gastos (y la barra se llena entera).
    // Sin ingresos, la base son los gastos: la barra solo muestra la mezcla.
    var base = hayIngresos ? Math.max(ingresos, gastos) : gastos;
    var pctComp = base > 0 ? comprometido / base * 100 : 0;
    var pctDia = base > 0 ? diario / base * 100 : 0;
    var textoBarra = hayIngresos
      ? 'Comprometido ' + Math.round(pctComp) + '% y día a día ' + Math.round(pctDia) + '% de tus ingresos'
      : 'Comprometido ' + Math.round(pctComp) + '%, día a día ' + Math.round(pctDia) + '%';
    var barra = gastos > 0
      ? '<div class="barra-apilada' + (negativo ? ' barra-apilada--negativa' : '') + '" role="img" ' +
          'aria-label="' + F.escapar(textoBarra) + '">' +
          '<span class="barra-apilada__parte barra-apilada__parte--comprometido" style="--pct:' + pctComp.toFixed(2) + '"></span>' +
          '<span class="barra-apilada__parte barra-apilada__parte--diario" style="--pct:' + pctDia.toFixed(2) + '"></span>' +
        '</div>' +
        '<div class="ahora__leyenda">' +
          leyenda("comprometido", "Comprometido", comprometido) +
          leyenda("diario", "Día a día", diario) +
        '</div>'
      : '';

    // --- compras de un pago sin pagar: cuánto falta (si hay alguna) ---
    var unicos = Nucleo.unicosDeMes(estado, fila.mes);
    var faltaPagar = unicos.pendientes > 0
      ? '<p class="ahora__pendiente">Te falta pagar <span class="monto">' +
          F.moneda(aPesos(unicos.pendiente, estado), "ARS") + '</span> en ' + unicos.pendientes +
          (unicos.pendientes === 1 ? ' compra' : ' compras') + '.</p>'
      : '';

    // --- dólares sin cotización: un solo aviso chico ---
    var avisoUSD = avisoDolaresHTML(estado, bal.USD.gastos + bal.USD.ingresos > 0);

    // --- ver / ocultar el detalle ---
    var toggle = '<button type="button" class="ahora__toggle" data-mes="' + F.escapar(fila.mes) + '" ' +
      'aria-expanded="' + abierta + '">' + (abierta ? 'Ocultar detalle' : 'Ver detalle') + '</button>';
    var detalle = abierta ? detalleEsteMesHTML(estado, fila, futuros, bal, {
      hayIngresos: hayIngresos, ingresos: ingresos, comprometido: comprometido,
      diario: diario, gastos: gastos, neto: neto,
    }) : '';

    return '' +
    '<article class="ahora">' +
      // "Este mes  [septiembre 2026]" (la píldora la capitaliza el CSS)
      '<div class="ahora__eyebrow">Este mes ' +
        '<span class="ahora__mes">' + F.escapar(F.nombreMes(fila.mes)) + '</span></div>' +
      '<div class="ahora__cifra monto' + claseCifra + '">' + F.monedaHTML(cifra, "ARS") + '</div>' +
      '<p class="ahora__bajada">' + bajada + '</p>' +
      barra +
      faltaPagar +
      avisoUSD +
      toggle +
      detalle +
    '</article>';
  }

  /* ------------------------------------------------------------------
   * leyenda(clase, nombre, monto)
   * Un elemento de la leyenda de la barra: puntito de color, nombre y monto.
   * ---------------------------------------------------------------- */
  function leyenda(clase, nombre, monto) {
    return '<span class="ahora__leyenda-item">' +
      '<span class="division__punto division__punto--' + clase + '" aria-hidden="true"></span>' +
      nombre + ' <span class="monto">' + F.moneda(monto, "ARS") + '</span></span>';
  }

  /* ------------------------------------------------------------------
   * detalleEsteMesHTML(estado, fila, futuros, bal, n)
   * Lo que se abre con "Ver detalle" en la tarjeta Este mes:
   *   1) Las cuentas del mes, renglón por renglón (ingresos, comprometido,
   *      día a día con su porcentaje, y el resultado).
   *   2) Los dólares: cuántos hay y a qué cotización se pasaron a pesos.
   *   3) Cuántos consumos hay y cuántos terminan; el mes más pesado.
   *   4) La lista de consumos (el desglose de siempre).
   *   n: los números ya calculados por tarjetaEsteMes (en pesos).
   * ---------------------------------------------------------------- */
  function detalleEsteMesHTML(estado, fila, futuros, bal, n) {
    // Porcentaje de cada grupo sobre el total de gastos (suman 100).
    var pctComp = n.gastos > 0 ? Math.round(n.comprometido / n.gastos * 100) : 0;
    var pctDia = n.gastos > 0 ? 100 - pctComp : 0;

    // renglon(nombre, monto, extra, clase): una fila de la tablita.
    function renglon(nombre, monto, extra, clase) {
      return '<div class="ahora__renglon' + (clase ? ' ' + clase : '') + '">' +
        '<span>' + nombre + (extra ? ' <span class="ahora__renglon-extra">' + extra + '</span>' : '') + '</span>' +
        '<span class="monto">' + monto + '</span></div>';
    }

    var cuentas = '';
    if (n.hayIngresos) cuentas += renglon('Ingresos', F.moneda(n.ingresos, "ARS"));
    cuentas += renglon('Comprometido', (n.hayIngresos ? '− ' : '') + F.moneda(n.comprometido, "ARS"),
      'fijos, cuotas y compras · ' + pctComp + '%');
    cuentas += renglon('Día a día', (n.hayIngresos ? '− ' : '') + F.moneda(n.diario, "ARS"),
      'pantalla Diario · ' + pctDia + '%');
    cuentas += n.hayIngresos
      ? renglon(n.neto < 0 ? 'Te faltan' : 'Te quedan', F.moneda(Math.abs(n.neto), "ARS"), '', 'ahora__renglon--total')
      : renglon('Total', F.moneda(n.gastos, "ARS"), '', 'ahora__renglon--total');

    // Compras de un pago: ya pagadas y sin pagar (solo si hay sin pagar;
    // si están todas pagadas, no hace falta separar nada).
    var unicos = Nucleo.unicosDeMes(estado, fila.mes);
    if (unicos.pendientes > 0) {
      cuentas += '<div class="ahora__subcuentas">' +
        renglon('Compras de un pago ya pagadas', F.moneda(aPesos(unicos.pagado, estado), "ARS")) +
        renglon('Sin pagar', F.moneda(aPesos(unicos.pendiente, estado), "ARS"),
          unicos.pendientes + (unicos.pendientes === 1 ? ' compra' : ' compras'), 'ahora__renglon--pendiente') +
      '</div>';
    }

    // Dólares: solo si hubo movimiento en USD este mes y hay cotización
    // (sin cotización ya lo dice el aviso de la tarjeta).
    var dolar = Nucleo.valorDolar(estado);
    var notas = [];
    if (dolar && (bal.USD.gastos > 0 || bal.USD.ingresos > 0)) {
      var partes = [];
      if (bal.USD.ingresos > 0) partes.push(F.moneda(bal.USD.ingresos, "USD") + ' de ingresos');
      if (bal.USD.gastos > 0) partes.push(F.moneda(bal.USD.gastos, "USD") + ' de gastos');
      notas.push('Incluye ' + partes.join(' y ') + ', a ' + F.moneda(dolar, "ARS") + ' por dólar.');
    }

    // Consumos y los que terminan este mes.
    var consumos = fila.items + fila.diarios;
    var meta = consumos + (consumos === 1 ? ' consumo' : ' consumos');
    if (fila.terminan > 0) {
      meta += ' · ' + fila.terminan + (fila.terminan === 1 ? ' termina este mes' : ' terminan este mes');
    }
    notas.push(meta + '.');

    // El/los mes/es más caro/s que se vienen (si varios empatan, todos).
    var maxPesos = 0;
    futuros.forEach(function (f) {
      var v = Math.round(aPesos(f.totales, estado) * 100);
      if (v > maxPesos) maxPesos = v;
    });
    if (maxPesos > 0) {
      var mesesPico = futuros
        .filter(function (f) { return Math.round(aPesos(f.totales, estado) * 100) === maxPesos; })
        .map(function (f) { return nombreMesRelativo(f.mes); });
      notas.push((mesesPico.length > 1 ? 'Los meses más pesados que vienen: ' : 'El mes más pesado que viene: ') +
        '<strong>' + F.escapar(unirNombres(mesesPico)) + '</strong>, ' +
        '<span class="monto">' + F.moneda(maxPesos / 100, "ARS") + '</span>.');
    }

    return '' +
    '<div class="ahora__detalle">' +
      '<div class="ahora__cuentas">' + cuentas + '</div>' +
      notas.map(function (t) { return '<p class="ahora__nota">' + t + '</p>'; }).join("") +
      (consumos > 0 ? '<div class="proy-desglose">' + desgloseHTML(estado, fila.mes, PREVIEW) + '</div>' : '') +
    '</div>';
  }

  /* ------------------------------------------------------------------
   * avisoDolaresHTML(estado, hayDolares)
   * La ÚNICA mención de los dólares cuando no hay cotización cargada:
   * avisa que las cifras son solo en pesos y cómo sumarlos. Con cotización
   * (o sin dólares) no muestra nada: los dólares ya van sumados en pesos.
   * ---------------------------------------------------------------- */
  function avisoDolaresHTML(estado, hayDolares) {
    if (!hayDolares || Nucleo.valorDolar(estado)) return '';
    return '<p class="proy-aviso-usd">Las cifras son solo en pesos: tenés movimientos en dólares. ' +
      'Cargá la cotización en <button type="button" class="enlace" data-ir-a="ajustes">Ajustes</button> para sumarlos.</p>';
  }

  /* ==================================================================
   * UN RENGLÓN DE "LO QUE VIENE"
   * Un solo número por mes:
   *   - con ingresos: lo que te queda (con signo, verde o rojo);
   *   - sin ingresos: lo que pagás.
   * Debajo, una mini barra (el gasto del mes comparado con el más caro de
   * la lista) y el chip "N terminan". El resto, al tocar el mes.
   * ================================================================*/
  //   maxGasto: el gasto (en pesos) del mes más caro de la lista; es el
  //             100% de la mini barra.
  //   extra:    cuánto se suma por mes de día a día estimado (0 si el
  //             interruptor está apagado). Solo a meses sin diarios reales.
  function filaMes(estado, fila, maxGasto, extra) {
    var abierta = !!abiertos[fila.mes];
    var hayIngresos = Nucleo.hayIngresos(estado);

    // Gasto del mes en pesos, más el día a día estimado si corresponde.
    var gasto = gastoDelMes(estado, fila, extra);

    // El número del renglón.
    var negativo = false;
    var cifra;
    if (hayIngresos) {
      var bal = Nucleo.balanceDeMes(estado, fila.mes);
      var neto = aPesos({ ARS: bal.ARS.ingresos, USD: bal.USD.ingresos }, estado) - gasto;
      negativo = neto < 0;
      cifra = '<span class="proy-mes__cifra monto ' + (negativo ? 'proy-mes__cifra--negativa' : 'proy-mes__cifra--positiva') + '">' +
        // el lector de pantalla escucha "Te quedan"/"Te faltan"; en pantalla se ve el signo
        '<span class="sr-only">' + (negativo ? "Te faltan " : "Te quedan ") + '</span>' +
        '<span aria-hidden="true">' + (negativo ? "− " : "+ ") + '</span>' +
        F.moneda(Math.abs(neto), "ARS") + '</span>';
    } else {
      cifra = '<span class="proy-mes__cifra monto">' + F.moneda(gasto, "ARS") + '</span>';
    }

    // Mini barra: el gasto de este mes en relación al mes más caro.
    var pct = maxGasto > 0 ? Math.round(gasto / maxGasto * 100) : 0;
    var barra =
      '<span class="proy-mes__barra' + (negativo ? ' proy-mes__barra--negativa' : '') + '" aria-hidden="true">' +
        '<span class="proy-mes__barra-relleno" style="--pct:' + pct + '"></span>' +
      '</span>';

    // Chip ámbar: cuántos pagos se terminan este mes.
    var chip = fila.terminan > 0
      ? '<span class="proy-mes__chip">' + fila.terminan + (fila.terminan === 1 ? " termina" : " terminan") + '</span>'
      : '';

    // Al abrir el mes: cuánto se paga (para no perder ese dato) y el desglose.
    var detalle = abierta
      ? '<div class="proy-mes__extra">' +
          '<p class="proy-mes__resumen">Pagás <span class="monto">' + F.moneda(gasto, "ARS") + '</span>' +
            (extra > 0 && fila.diarios === 0
              ? ', con <span class="monto">' + F.moneda(extra, "ARS") + '</span> de día a día estimado'
              : '') + '.</p>' +
          '<div class="proy-desglose">' + desgloseHTML(estado, fila.mes, PREVIEW) + '</div>' +
        '</div>'
      : '';

    // Nota: acá NO pasamos por F.escapar() las cifras porque no vienen de
    // texto escrito por la persona (son plantillas fijas + números).
    return '' +
    '<div class="proy-mes" data-mes="' + F.escapar(fila.mes) + '">' +
      // todo el bloque del mes es un solo botón: se toca en cualquier parte
      '<button type="button" class="proy-mes__fila" aria-expanded="' + abierta + '">' +
        '<span class="proy-mes__nombre">' + F.escapar(nombreMesRelativo(fila.mes)) + '</span>' +
        cifra +
        '<span class="proy-mes__chevron" aria-hidden="true">' + I.svg("chevronDerecha", 16) + '</span>' +
        '<span class="proy-mes__mini">' + barra + chip + '</span>' +
      '</button>' +
      detalle +
    '</div>';
  }

  /* ------------------------------------------------------------------
   * gastoDelMes(estado, fila, extra)
   * Lo que se paga en un mes de la proyección, en pesos (ver aPesos), más
   * el día a día estimado `extra` si ese mes no tiene diarios reales.
   * ---------------------------------------------------------------- */
  function gastoDelMes(estado, fila, extra) {
    return aPesos(fila.totales, estado) + (fila.diarios === 0 ? extra : 0);
  }

  /* ------------------------------------------------------------------
   * interruptorEstimadoHTML(promedio)
   * El interruptor "Sumar el día a día estimado" arriba de "Lo que viene".
   * Los meses futuros solo tienen lo real; prendiéndolo, a cada mes se le
   * suma tu promedio del día a día, así ves una cifra más realista.
   * ---------------------------------------------------------------- */
  function interruptorEstimadoHTML(promedio) {
    var detalle = 'tu promedio ' + (promedio.meses === 1 ? 'del último mes' : 'de los últimos ' + promedio.meses + ' meses') +
      ': <span class="monto">' + F.moneda(Math.round(promedio.promedio), "ARS") + '</span> por mes';
    return '' +
    '<label class="interruptor">' +
      '<input type="checkbox" class="interruptor__input" id="proy-estimar"' + (estimarDiario ? ' checked' : '') + ' />' +
      '<span class="interruptor__pista" aria-hidden="true"></span>' +
      '<span class="interruptor__texto">Sumar el día a día estimado' +
        '<span class="interruptor__ayuda">' + detalle + '</span></span>' +
    '</label>';
  }

  /* ==================================================================
   * DESGLOSE de un mes.
   *   limite: cuántas filas mostrar como máximo. Si hay más, agrega un botón
   *           "+ N consumos más" que abre la lista completa en un modal.
   *           Pasá Infinity para que muestre todo (lo usa el modal).
   * ================================================================*/
  function desgloseHTML(estado, mes, limite) {
    var detalle = Nucleo.detalleDeMes(estado, mes);
    var diarios = Nucleo.totalesDiariosDeMes(estado, mes);
    if (detalle.length === 0 && diarios.items === 0) return '<p class="proy-vacio">Sin pagos este mes.</p>';

    var muestra = isFinite(limite) ? detalle.slice(0, limite) : detalle;
    var html = resumenTarjetasHTML(estado, mes) +
      muestra.map(function (d) { return lineaHTML(d, mes); }).join("");

    var ocultos = detalle.length - muestra.length;
    if (ocultos > 0) {
      html += '<button type="button" class="proy-desglose__mas" data-ver-mes="' + F.escapar(mes) + '">' +
        '+ ' + ocultos + (ocultos === 1 ? ' consumo más' : ' consumos más') + ' — ver todo</button>';
    }

    // Al final, los gastos diarios del mes en UNA línea (el detalle está en
    // la pantalla Diario; tocarla lleva ahí).
    if (diarios.items > 0) {
      html += '<button type="button" class="proy-linea proy-linea--diario" data-ir-a="diario">' +
        '<span class="proy-linea__nombre">Día a día</span>' +
        '<span class="proy-linea__fijo">' + diarios.items + (diarios.items === 1 ? ' gasto' : ' gastos') + '</span>' +
        '<span class="proy-linea__monto monto">' + montosHTML(diarios, estado) + '</span>' +
      '</button>';
    }
    return html;
  }

  /* ------------------------------------------------------------------
   * textoCuota(etiqueta)
   * Arma el texto del chip a partir de Nucleo.etiquetaCuota():
   *   "3/12"                   -> "cuota 3/12"
   *   "3/12 + 2 adelantadas"   -> "cuota 3/12 + 2 adelantadas"
   *   "+ 2 adelantadas"        -> "2 adelantadas" (ese mes no hay cuota normal)
   * ---------------------------------------------------------------- */
  function textoCuota(etiqueta) {
    return etiqueta.charAt(0) === "+" ? etiqueta.slice(2) : "cuota " + etiqueta;
  }

  /* ------------------------------------------------------------------
   * lineaHTML(d, mes)
   * Una línea del desglose: nombre del consumo (+ tarjeta), el chip de la
   * cuota o "fijo", y el monto. `d` es un elemento de Nucleo.detalleDeMes.
   * ---------------------------------------------------------------- */
  function lineaHTML(d, mes) {
    var esUltimo = Nucleo.ultimoMesDe(d.gasto) === mes;

    // La CUOTA se muestra como "chip" bien visible (es el dato que más se busca
    // al leer el resumen). El "fijo" queda como texto liviano.
    var tagHTML = "";
    if (d.gasto.tipo === "cuotas") {
      tagHTML = '<span class="proy-linea__cuota' + (esUltimo ? ' proy-linea__cuota--fin' : '') + '">' +
        F.escapar(textoCuota(d.cuota)) + (esUltimo ? ' · última' : '') + '</span>';
    } else if (d.gasto.tipo === "unico" && d.gasto.pendiente) {
      // compra de un pago que todavía no se pagó
      tagHTML = '<span class="proy-linea__cuota proy-linea__cuota--fin">sin pagar</span>';
    } else if (d.gasto.tipo === "fijo") {
      tagHTML = '<span class="proy-linea__fijo' + (esUltimo ? ' proy-linea__fijo--fin' : '') + '">' +
        (esUltimo ? "fijo · último" : "fijo") + '</span>';
    }

    var medioHTML = d.medio
      ? '<span class="proy-linea__medio">' + F.escapar(d.medio.nombre) + '</span>'
      : '';

    return '' +
    '<div class="proy-linea">' +
      '<span class="proy-linea__nombre">' + F.escapar(d.gasto.descripcion) + medioHTML + '</span>' +
      tagHTML +
      '<span class="proy-linea__monto monto">' + F.moneda(d.monto, d.moneda) + '</span>' +
    '</div>';
  }

  /* ==================================================================
   * EVENTOS
   * ================================================================*/
  function enganchar(contenedor) {
    var raiz = contenedor.querySelector(".proy-raiz");
    if (!raiz) return;

    // El interruptor "Sumar el día a día estimado".
    var interruptor = raiz.querySelector("#proy-estimar");
    if (interruptor) {
      interruptor.addEventListener("change", function () {
        estimarDiario = interruptor.checked;
        guardarPreferencia(CLAVE_ESTIMAR, estimarDiario);
        window.Gastos.App.redibujar();
      });
    }

    raiz.addEventListener("click", function (e) {
      // ir a otra pantalla (botón del estado vacío)
      var irA = e.target.closest("[data-ir-a]");
      if (irA) { window.Gastos.App.irA(irA.getAttribute("data-ir-a")); return; }

      // 0) cambiar el horizonte de la lista (6 meses / 1 año / ...)
      var opHorizonte = e.target.closest("[data-horizonte]");
      if (opHorizonte) {
        horizonte = opHorizonte.getAttribute("data-horizonte");
        window.Gastos.App.redibujar();
        return;
      }

      // 0b) tocar una tarjeta de "Este mes, por tarjeta" -> su detalle
      var tarjeta = e.target.closest("[data-tarjeta]");
      if (tarjeta) {
        var idMedio = tarjeta.getAttribute("data-tarjeta");
        var mesT = tarjeta.getAttribute("data-mes-tarjeta");
        var est = window.Gastos.App.estado;
        var medio = idMedio ? Nucleo.buscarPorId(est.medios, idMedio) : null;
        var tituloT = F.escapar(medio ? medio.nombre : "Sin tarjeta") + " · " + F.escapar(capitalizar(nombreMesRelativo(mesT)));
        window.Gastos.App.modal(tituloT, detalleTarjetaHTML(est, idMedio, mesT));
        return;
      }

      // 1) "ver todo" -> abrir el modal con el desglose completo del mes
      var verTodo = e.target.closest("[data-ver-mes]");
      if (verTodo) {
        var m = verTodo.getAttribute("data-ver-mes");
        var estado = window.Gastos.App.estado;
        var tot = Nucleo.divisionDeMes(estado, m).total; // comprometido + día a día
        var titulo = F.escapar(capitalizar(F.nombreMes(m))) + " · " + montosHTML(tot, estado);
        window.Gastos.App.modal(titulo,
          '<div class="proy-desglose proy-desglose--modal">' + desgloseHTML(estado, m, Infinity) + '</div>');
        return;
      }

      // 2) tocar un mes (o el toggle de la tarjeta) -> abrir/cerrar el desglose
      var disparador = e.target.closest(".ahora__toggle, .proy-mes__fila");
      if (!disparador) return;

      var mes = disparador.getAttribute("data-mes") ||
        (disparador.closest("[data-mes]") && disparador.closest("[data-mes]").getAttribute("data-mes"));
      if (!mes) return;

      if (abiertos[mes]) delete abiertos[mes];
      else abiertos[mes] = true;

      window.Gastos.App.redibujar();
    });
  }

  /* ==================================================================
   * AUXILIARES
   * ================================================================*/

  // Lee una preferencia sí/no guardada en este navegador (false si no hay
  // o si el navegador no deja usar el almacenamiento).
  function leerPreferencia(clave) {
    try { return window.localStorage.getItem(clave) === "1"; } catch (e) { return false; }
  }

  // Guarda una preferencia sí/no en este navegador (si se puede).
  function guardarPreferencia(clave, valor) {
    try { window.localStorage.setItem(clave, valor ? "1" : "0"); } catch (e) { /* sin almacenamiento */ }
  }

  // "septiembre 2026" -> "septiembre" (si es de este año); "enero 2027" si no.
  function nombreMesRelativo(mes) {
    var anioActual = Nucleo.mesActual().slice(0, 4);
    var nombre = F.nombreMes(mes);
    return mes.slice(0, 4) === anioActual ? nombre.replace(" " + anioActual, "") : nombre;
  }

  // "septiembre 2026" -> "Septiembre 2026" (primera letra en mayúscula).
  function capitalizar(texto) {
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  // ["sep"] -> "sep" ; ["sep","oct"] -> "sep y oct" ;
  // ["sep","oct","nov"] -> "sep, oct y nov" ;
  // más de 3 -> "sep, oct y 4 meses más"
  function unirNombres(arr) {
    if (arr.length === 0) return "";
    if (arr.length === 1) return arr[0];
    if (arr.length === 2) return arr[0] + " y " + arr[1];
    if (arr.length === 3) return arr[0] + ", " + arr[1] + " y " + arr[2];
    return arr[0] + ", " + arr[1] + " y " + (arr.length - 2) + " meses más";
  }

  /* ================================================================*/
  window.Gastos.Vistas.proyeccion = { montar: montar };
})();
