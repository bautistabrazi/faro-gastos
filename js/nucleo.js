/* ============================================================================
 * nucleo.js
 * ----------------------------------------------------------------------------
 * El "cerebro" de la app: todos los cálculos sobre los gastos.
 *
 * Reglas de este archivo:
 *   - NO toca el DOM (nada de document.*).
 *   - NO toca el localStorage.
 *   - Solo recibe datos y devuelve datos.
 *
 * Gracias a eso, el día que llevemos la app al celular, este archivo se puede
 * reutilizar tal cual.
 *
 * ----------------------------------------------------------------------------
 * MODELO DE UN GASTO (así se guarda cada uno):
 *
 *   {
 *     id:          "g_abc123",       // identificador único
 *     descripcion: "Zapatillas",
 *     monto:       45000,            // valor de UNA ocurrencia (ver abajo)
 *     moneda:      "ARS",            // "ARS" o "USD"
 *     tipo:        "cuotas",         // "unico" | "cuotas" | "fijo"
 *     fecha:       "2026-08-15",     // fecha de compra / primer mes que impacta
 *     cuotas:      12,               // solo si tipo === "cuotas"
 *     hasta:       "2027-06",        // solo si tipo === "fijo" (opcional, YYYY-MM)
 *     adelantos:   [ { mes: "2026-10", cantidad: 3 } ],
 *                                     // solo tipo "cuotas", opcional (ver abajo)
 *     cambios:     [ { desde: "2027-03", monto: 52000 } ],
 *                                     // solo tipo "fijo", opcional (ver abajo)
 *     medioId:     "m_visa" | null,  // tarjeta / medio de pago (opcional)
 *     categoriaId: "c_calzado" | null,
 *     pagaMesSiguiente: true,         // opcional: se empieza a pagar el mes
 *                                     // siguiente a la compra (tarjeta)
 *     pendiente:   true               // opcional, solo "unico": todavía no se pagó
 *   }
 *
 * "El mes de `fecha`" abajo quiere decir el MES DE INICIO (ver mesDeInicio): el
 * de la fecha de compra, o el siguiente si el gasto tiene pagaMesSiguiente.
 *
 * Qué significa "monto" según el tipo:
 *   - "unico":  se paga una sola vez, ese monto, en el mes de `fecha`.
 *   - "cuotas": se paga ESE monto cada mes, durante `cuotas` meses, arrancando en
 *               el mes de `fecha`. (Es "12 cuotas de $45.000", no el total.)
 *   - "fijo":   se paga ESE monto todos los meses, desde el mes de `fecha`, hasta
 *               `hasta` inclusive. Si no hay `hasta`, es indefinido.
 *
 * ADELANTOS (solo en cuotas): "en octubre adelanté 3 cuotas" se guarda como
 * { mes: "2026-10", cantidad: 3 }. Las cuotas adelantadas son siempre las
 * ÚLTIMAS del plan: en octubre se paga la cuota normal de ese mes MÁS las 3
 * adelantadas, y el plan termina 3 meses antes. Cancelar el saldo es
 * adelantar todas las que quedan.
 *
 * GASTOS DIARIOS (lista aparte, `estado.diarios`): lo del día a día (café,
 * súper, nafta). Son más simples que un gasto: siempre se pagan una sola vez,
 * en el mes de su fecha, y no tienen tarjeta:
 *   { id: "d_abc", monto: 3500, moneda: "ARS", categoriaId: "c_comida" | null,
 *     descripcion: "Café" (puede ser ""), fecha: "2026-12-09" }
 *
 * Al unificar, lo que se paga en un mes se divide en dos grupos:
 *   - COMPROMETIDO: todo lo de la pantalla Gastos (fijos, cuotas y compras).
 *   - DÍA A DÍA:    los gastos diarios.
 * Los meses futuros solo muestran lo real (no se estiman los diarios).
 *
 * CAMBIOS DE MONTO (solo en fijos, gastos e ingresos): "desde marzo 2027 el
 * sueldo pasa a ser $52.000" se guarda como { desde: "2027-03", monto: 52000 }.
 * Antes de marzo vale `monto`; desde marzo, el del cambio. Puede haber varios:
 * en cada mes vale el último cambio que ya empezó.
 * ==========================================================================*/

(function () {
  "use strict";

  window.Gastos = window.Gastos || {};

  // Tope de seguridad: por más raros que sean los datos, la proyección nunca
  // mostrará más de estos meses hacia adelante (10 años).
  var MAX_MESES_PROYECCION = 120;

  /* ==========================================================================
   * 1. HERRAMIENTAS DE MESES
   * Trabajamos con meses como texto "YYYY-MM" (ej. "2026-08") porque es fácil de
   * leer y de ordenar. Para hacer cuentas (sumar meses, restar) lo pasamos a un
   * número entero absoluto con indiceMes().
   * ========================================================================*/

  // "2026-08-15" o "2026-08" -> "2026-08"
  function mesDe(fechaOMes) {
    return String(fechaOMes || "").slice(0, 7);
  }

  // "2026-08" -> 24316  (año * 12 + mes-0). Sirve para comparar y sumar meses.
  function indiceMes(mes) {
    var a = parseInt(String(mes).slice(0, 4), 10);
    var m = parseInt(String(mes).slice(5, 7), 10);
    if (!a || !m) return NaN;
    return a * 12 + (m - 1);
  }

  // 24316 -> "2026-08"  (la operación inversa de indiceMes)
  function mesDesdeIndice(indice) {
    var a = Math.floor(indice / 12);
    var m = (indice % 12) + 1;
    return a + "-" + (m < 10 ? "0" + m : String(m));
  }

  // El mes en el que estamos hoy, según la hora LOCAL de la compu (no UTC).
  function mesActual() {
    var d = new Date();
    var m = d.getMonth() + 1;
    return d.getFullYear() + "-" + (m < 10 ? "0" + m : String(m));
  }

  /**
   * mesDeInicio(gasto)
   * El mes ("YYYY-MM") en que se EMPIEZA a pagar un gasto. Normalmente es el
   * mes de la fecha de compra; si el gasto tiene `pagaMesSiguiente: true`
   * (por ejemplo, una compra con tarjeta de crédito que llega en el resumen
   * del mes que viene), es el mes siguiente. Todo lo que calcula en qué mes
   * cae una cuota o un fijo arranca desde acá.
   * Sirve también para ingresos y diarios (que nunca tienen esa marca).
   */
  function mesDeInicio(gasto) {
    var mes = mesDe(gasto.fecha);
    return gasto.pagaMesSiguiente ? mesDesdeIndice(indiceMes(mes) + 1) : mes;
  }

  /* ==========================================================================
   * 2. IMPACTO DE UN GASTO EN UN MES
   * ========================================================================*/

  /**
   * impactoEnMes(gasto, mes)
   * ¿Cuánta plata representa este gasto en ese mes puntual?
   * Devuelve un número (0 si ese mes el gasto no impacta).
   */
  function impactoEnMes(gasto, mes) {
    if (!gasto) return 0;

    var iMes = indiceMes(mes);
    var iInicio = indiceMes(mesDeInicio(gasto)); // el mes en que se empieza a pagar
    if (isNaN(iMes) || isNaN(iInicio)) return 0;

    // Antes de la compra nunca hay impacto.
    if (iMes < iInicio) return 0;

    var monto = Number(gasto.monto) || 0;

    if (gasto.tipo === "unico") {
      // Solo el mes exacto de la compra.
      return iMes === iInicio ? monto : 0;
    }

    if (gasto.tipo === "cuotas") {
      // Las cuotas que se pagan en su mes normal: todas menos las adelantadas.
      var regulares = cuotasRegulares(gasto);
      // Número de cuota que cae en este mes: 1 en el mes de compra, 2 al
      // siguiente, etc.
      var numeroCuota = iMes - iInicio + 1;
      // La cuota normal del mes (si todavía no se pasó de las regulares)...
      var normal = numeroCuota <= regulares ? monto : 0;
      // ...más las cuotas que se hayan adelantado justo en este mes.
      return normal + adelantadasEnMes(gasto, mes) * monto;
    }

    if (gasto.tipo === "fijo") {
      // Todos los meses desde la fecha. Si hay "hasta", cortamos después.
      if (gasto.hasta) {
        var iHasta = indiceMes(gasto.hasta);
        if (!isNaN(iHasta) && iMes > iHasta) return 0;
      }
      // El monto de ESE mes (puede haber cambiado, ver montoVigente).
      return montoVigente(gasto, mes);
    }

    return 0;
  }

  /**
   * etiquetaCuota(gasto, mes)
   * Texto tipo "3/12" para mostrar en qué cuota va ese mes. Devuelve "" si el
   * gasto no es en cuotas o no impacta ese mes.
   */
  function etiquetaCuota(gasto, mes) {
    if (!gasto || gasto.tipo !== "cuotas") return "";
    var iMes = indiceMes(mes);
    var iInicio = indiceMes(mesDeInicio(gasto)); // el mes en que se empieza a pagar
    if (isNaN(iMes) || isNaN(iInicio)) return "";
    var numeroCuota = iMes - iInicio + 1;
    var total = parseInt(gasto.cuotas, 10) || 1;
    var adelantadas = adelantadasEnMes(gasto, mes);

    // Parte 1: la cuota normal de este mes ("3/12"), si la hay.
    var partes = [];
    if (numeroCuota >= 1 && numeroCuota <= cuotasRegulares(gasto)) {
      partes.push(numeroCuota + "/" + total);
    }
    // Parte 2: las adelantadas de este mes ("+ 4 adelantadas"), si las hay.
    if (adelantadas > 0) {
      partes.push("+ " + adelantadas + (adelantadas === 1 ? " adelantada" : " adelantadas"));
    }
    return partes.join(" ");
  }

  /**
   * montoVigente(item, mes)
   * El monto mensual que vale en ese mes un gasto o ingreso FIJO, teniendo
   * en cuenta sus cambios de monto. Para los demás tipos devuelve `monto`.
   */
  function montoVigente(item, mes) {
    var monto = Number(item && item.monto) || 0;
    if (!item || item.tipo !== "fijo" || !Array.isArray(item.cambios)) return monto;

    var iMes = indiceMes(mes);
    var mejor = -Infinity; // el "desde" más reciente que ya empezó, hasta ahora
    for (var i = 0; i < item.cambios.length; i++) {
      var iDesde = indiceMes(item.cambios[i].desde);
      // Sirve si ya empezó (desde <= mes) y es más reciente que el anterior.
      if (!isNaN(iDesde) && iDesde <= iMes && iDesde >= mejor) {
        mejor = iDesde;
        monto = Number(item.cambios[i].monto) || 0;
      }
    }
    return monto;
  }

  /**
   * proximoCambio(item, mesRef)
   * El próximo cambio de monto que todavía no empezó (desde > mesRef), o
   * null si no hay. Sirve para avisar "desde mar 27: $ X" en la lista.
   */
  function proximoCambio(item, mesRef) {
    if (!item || item.tipo !== "fijo" || !Array.isArray(item.cambios)) return null;
    var iRef = indiceMes(mesRef || mesActual());
    var proximo = null;
    for (var i = 0; i < item.cambios.length; i++) {
      var c = item.cambios[i];
      var iDesde = indiceMes(c.desde);
      // Es futuro y es el más cercano que encontramos hasta ahora.
      if (iDesde > iRef && (!proximo || iDesde < indiceMes(proximo.desde))) proximo = c;
    }
    return proximo;
  }

  /**
   * agregarCambioDeMonto(item, desde, monto)
   * Devuelve una COPIA del gasto/ingreso fijo con un cambio de monto desde
   * ese mes (si ya había uno ese mismo mes, lo reemplaza). Devuelve null si
   * no se puede: no es fijo, el monto no es válido, o `desde` no es
   * posterior al mes en que empieza.
   */
  function agregarCambioDeMonto(item, desde, monto) {
    monto = Number(monto);
    if (!item || item.tipo !== "fijo" || !isFinite(monto) || monto <= 0) return null;
    // Tiene que ser después del primer mes (para cambiar el primero, se edita).
    if (!(indiceMes(desde) > indiceMes(mesDeInicio(item)))) return null;

    var copia = JSON.parse(JSON.stringify(item));
    // Sacamos un cambio anterior del mismo mes (si había) y agregamos el nuevo.
    copia.cambios = (copia.cambios || []).filter(function (c) { return c.desde !== mesDe(desde); });
    copia.cambios.push({ desde: mesDe(desde), monto: monto });
    copia.cambios.sort(function (a, b) { return a.desde < b.desde ? -1 : 1; });
    return copia;
  }

  /**
   * totalAdelantadas(gasto)
   * Cuántas cuotas se adelantaron en total, sumando todos los adelantos.
   * 0 si no es en cuotas o no tiene adelantos.
   */
  function totalAdelantadas(gasto) {
    if (!gasto || gasto.tipo !== "cuotas" || !Array.isArray(gasto.adelantos)) return 0;
    var suma = 0;
    for (var i = 0; i < gasto.adelantos.length; i++) {
      suma += parseInt(gasto.adelantos[i].cantidad, 10) || 0;
    }
    return suma;
  }

  /**
   * adelantadasEnMes(gasto, mes)
   * Cuántas cuotas se adelantaron justo en ese mes (0 si ninguna).
   */
  function adelantadasEnMes(gasto, mes) {
    if (!gasto || gasto.tipo !== "cuotas" || !Array.isArray(gasto.adelantos)) return 0;
    var suma = 0;
    for (var i = 0; i < gasto.adelantos.length; i++) {
      if (mesDe(gasto.adelantos[i].mes) === mesDe(mes)) {
        suma += parseInt(gasto.adelantos[i].cantidad, 10) || 0;
      }
    }
    return suma;
  }

  /**
   * cuotasRegulares(gasto)
   * Cuántas cuotas se pagan en su mes normal: el total menos las adelantadas
   * (nunca menos que 0).
   */
  function cuotasRegulares(gasto) {
    var total = parseInt(gasto.cuotas, 10) || 1;
    return Math.max(0, total - totalAdelantadas(gasto));
  }

  /**
   * ultimoMesDe(gasto)
   * El último mes "YYYY-MM" en que este gasto impacta. Para los fijos SIN fecha
   * de fin devuelve null (son indefinidos).
   */
  function ultimoMesDe(gasto) {
    var iInicio = indiceMes(mesDeInicio(gasto)); // el mes en que se empieza a pagar
    if (isNaN(iInicio)) return null;

    if (gasto.tipo === "unico") return mesDesdeIndice(iInicio);
    if (gasto.tipo === "cuotas") {
      // El último mes es el más tardío entre la última cuota regular y el
      // último adelanto (normalmente es la cuota regular).
      var regulares = cuotasRegulares(gasto);
      var ultimo = regulares > 0 ? iInicio + regulares - 1 : iInicio;
      (gasto.adelantos || []).forEach(function (a) {
        var iAdelanto = indiceMes(a.mes);
        if (!isNaN(iAdelanto) && iAdelanto > ultimo) ultimo = iAdelanto;
      });
      return mesDesdeIndice(ultimo);
    }
    if (gasto.tipo === "fijo") {
      if (gasto.hasta && !isNaN(indiceMes(gasto.hasta))) return mesDe(gasto.hasta);
      return null; // indefinido
    }
    return null;
  }

  /* ==========================================================================
   * 3. AGRUPAR Y SUMAR
   * ========================================================================*/

  /**
   * detalleDeMes(estado, mes)
   * Lista de todo lo que se paga en ese mes, ya "resuelto" (con el objeto del
   * medio y de la categoría enganchados para poder mostrar sus nombres).
   *
   * Devuelve un array de:
   *   { gasto, monto, moneda, cuota, medio, categoria }
   */
  function detalleDeMes(estado, mes) {
    var salida = [];
    var gastos = (estado && estado.gastos) || [];

    for (var i = 0; i < gastos.length; i++) {
      var g = gastos[i];
      var monto = impactoEnMes(g, mes);
      if (monto === 0) continue; // este mes no cuenta

      salida.push({
        gasto: g,
        monto: monto,
        moneda: g.moneda === "USD" ? "USD" : "ARS",
        cuota: etiquetaCuota(g, mes),
        medio: buscarPorId((estado && estado.medios) || [], g.medioId),
        categoria: buscarPorId((estado && estado.categorias) || [], g.categoriaId),
      });
    }

    // Ordenamos de mayor a menor monto: lo más pesado del mes primero.
    salida.sort(function (a, b) { return b.monto - a.monto; });
    return salida;
  }

  /**
   * totalesDeMes(estado, mes)
   * Cuánto se paga ese mes, separado por moneda (nunca convertimos USD a ARS).
   * Devuelve { ARS: number, USD: number }.
   */
  function totalesDeMes(estado, mes) {
    var total = { ARS: 0, USD: 0 };
    var detalle = detalleDeMes(estado, mes);
    for (var i = 0; i < detalle.length; i++) {
      total[detalle[i].moneda] += detalle[i].monto;
    }
    return total;
  }

  /**
   * unicosDeMes(estado, mes)
   * Las compras de UN solo pago (tipo "unico") que se pagan ese mes,
   * separadas en ya pagadas y sin pagar (las que tienen `pendiente: true`,
   * como el arreglo del mecánico que todavía debés). Las cuotas y los
   * fijos no entran: no tienen esa marca.
   * Devuelve { pagado: { ARS, USD }, pendiente: { ARS, USD }, pendientes }
   * (pendientes = cuántas compras sin pagar hay).
   */
  function unicosDeMes(estado, mes) {
    var salida = { pagado: { ARS: 0, USD: 0 }, pendiente: { ARS: 0, USD: 0 }, pendientes: 0 };
    detalleDeMes(estado, mes).forEach(function (d) {
      if (d.gasto.tipo !== "unico") return;
      if (d.gasto.pendiente) {
        salida.pendiente[d.moneda] += d.monto;
        salida.pendientes++;
      } else {
        salida.pagado[d.moneda] += d.monto;
      }
    });
    return salida;
  }

  /**
   * diariosDeMes(estado, mes)
   * Los gastos diarios cuya fecha cae en ese mes, del más nuevo al más viejo
   * (por fecha y, a igual fecha, por id, que incluye la hora de carga).
   */
  function diariosDeMes(estado, mes) {
    var lista = ((estado && estado.diarios) || []).filter(function (d) {
      return mesDe(d.fecha) === mesDe(mes);
    });
    lista.sort(function (a, b) {
      if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
    return lista;
  }

  /**
   * totalesDiariosDeMes(estado, mes)
   * Cuánto se gastó en el día a día ese mes, separado por moneda.
   * Devuelve { ARS, USD, items } (items = cuántos gastos diarios hay).
   */
  function totalesDiariosDeMes(estado, mes) {
    var total = { ARS: 0, USD: 0, items: 0 };
    diariosDeMes(estado, mes).forEach(function (d) {
      total[d.moneda === "USD" ? "USD" : "ARS"] += Number(d.monto) || 0;
      total.items++;
    });
    return total;
  }

  /**
   * divisionDeMes(estado, mes)
   * Lo que se paga ese mes, dividido en los dos grupos (ver encabezado):
   *   {
   *     comprometido: { ARS, USD },   // pantalla Gastos: fijos, cuotas, compras
   *     diario:       { ARS, USD },   // pantalla Diario
   *     total:        { ARS, USD }    // la suma de los dos
   *   }
   */
  function divisionDeMes(estado, mes) {
    var comprometido = totalesDeMes(estado, mes);
    var d = totalesDiariosDeMes(estado, mes);
    var diario = { ARS: d.ARS, USD: d.USD };
    return {
      comprometido: comprometido,
      diario: diario,
      total: { ARS: comprometido.ARS + diario.ARS, USD: comprometido.USD + diario.USD },
    };
  }

  /**
   * totalesPorMedio(estado, mes)
   * Cuánto se paga ese mes con cada tarjeta / medio de pago, separado por
   * moneda. Lo usa la Proyección para el resumen "Este mes por tarjeta".
   *
   * Devuelve un array ordenado de mayor a menor (por pesos) de:
   *   { medio, ARS, USD, items }
   *     medio: el objeto de la tarjeta, o null para los gastos sin tarjeta
   *     items: cuántos consumos de ese medio caen ese mes
   * El grupo "sin tarjeta" (medio null) va siempre al final.
   */
  function totalesPorMedio(estado, mes) {
    var detalle = detalleDeMes(estado, mes);
    var grupos = {};   // id del medio (o "" si no tiene) -> grupo
    var orden = [];    // los grupos en el orden en que aparecieron

    for (var i = 0; i < detalle.length; i++) {
      var d = detalle[i];
      // La clave del grupo: el id de la tarjeta, o "" para "sin tarjeta".
      var clave = d.medio ? d.medio.id : "";
      // Si es la primera vez que aparece este medio, creamos su grupo.
      if (!grupos[clave]) {
        grupos[clave] = { medio: d.medio, ARS: 0, USD: 0, items: 0 };
        orden.push(grupos[clave]);
      }
      // Sumamos el consumo en su moneda y contamos uno más.
      grupos[clave][d.moneda] += d.monto;
      grupos[clave].items++;
    }

    // Ordenamos: primero las tarjetas de mayor a menor (en pesos; si
    // empatan, en dólares) y al final "sin tarjeta".
    orden.sort(function (a, b) {
      if (!a.medio !== !b.medio) return a.medio ? -1 : 1;
      if (b.ARS !== a.ARS) return b.ARS - a.ARS;
      return b.USD - a.USD;
    });
    return orden;
  }

  /* ==========================================================================
   * 3b. INGRESOS
   * Un ingreso solo puede ser "unico" o "fijo", así que impactoEnMes() (que ya
   * sabe manejar esos dos tipos) sirve tal cual para calcular su impacto mensual.
   * ========================================================================*/

  /**
   * detalleIngresosDeMes(estado, mes)
   * Lista de las entradas de plata de ese mes, con la categoría enganchada.
   * Devuelve un array de: { ingreso, monto, moneda, categoria }
   */
  function detalleIngresosDeMes(estado, mes) {
    var salida = [];
    var ingresos = (estado && estado.ingresos) || [];

    for (var i = 0; i < ingresos.length; i++) {
      var ing = ingresos[i];
      var monto = impactoEnMes(ing, mes);
      if (monto === 0) continue;

      salida.push({
        ingreso: ing,
        monto: monto,
        moneda: ing.moneda === "USD" ? "USD" : "ARS",
        categoria: buscarPorId((estado && estado.categoriasIngreso) || [], ing.categoriaId),
      });
    }

    salida.sort(function (a, b) { return b.monto - a.monto; });
    return salida;
  }

  /**
   * totalesIngresosDeMes(estado, mes) -> { ARS, USD }
   */
  function totalesIngresosDeMes(estado, mes) {
    var total = { ARS: 0, USD: 0 };
    var detalle = detalleIngresosDeMes(estado, mes);
    for (var i = 0; i < detalle.length; i++) {
      total[detalle[i].moneda] += detalle[i].monto;
    }
    return total;
  }

  /**
   * balanceDeMes(estado, mes)
   * El "¿me alcanza?" de un mes puntual: lo que entra menos lo que se paga ESE
   * mes (sin arrastrar saldos ni restar cuotas de meses futuros). Los gastos
   * incluyen los dos grupos: comprometido + día a día.
   * Devuelve:
   *   {
   *     ARS: { ingresos, gastos, neto, comprometido, diario },
   *     USD: { ingresos, gastos, neto, comprometido, diario }
   *   }
   */
  function balanceDeMes(estado, mes) {
    var ing = totalesIngresosDeMes(estado, mes);
    var div = divisionDeMes(estado, mes);
    // armar(moneda): el balance de una moneda a partir de los totales.
    function armar(moneda) {
      return {
        ingresos: ing[moneda],
        gastos: div.total[moneda],
        neto: ing[moneda] - div.total[moneda],
        comprometido: div.comprometido[moneda],
        diario: div.diario[moneda],
      };
    }
    return { ARS: armar("ARS"), USD: armar("USD") };
  }

  /**
   * ingresosOrdenados(estado)
   * Todos los ingresos, del más nuevo al más viejo.
   */
  function ingresosOrdenados(estado) {
    var copia = ((estado && estado.ingresos) || []).slice();
    copia.sort(function (a, b) {
      if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
    return copia;
  }

  /**
   * textoProximoCambio(item)
   * "  ·  desde mar 27: $ 52.000" si el fijo tiene un cambio de monto que
   * todavía no empezó; "" si no.
   */
  function textoProximoCambio(item) {
    var F = window.Gastos.Formato;
    var c = proximoCambio(item);
    return c ? "  ·  desde " + F.mesCorto(c.desde) + ": " + F.moneda(c.monto, item.moneda) : "";
  }

  /**
   * resumenDeIngreso(ingreso) -> texto para la lista.
   */
  function resumenDeIngreso(ingreso) {
    var F = window.Gastos.Formato;
    if (ingreso.tipo === "fijo") {
      return (ingreso.hasta ? "Fijo hasta " + F.mesCorto(ingreso.hasta) : "Fijo mensual") +
        textoProximoCambio(ingreso);
    }
    return "Único";
  }

  /* ==========================================================================
   * 3c. CUOTAS: progreso y deuda
   * ========================================================================*/

  /**
   * progresoCuotas(gasto, mesRef)
   * Para un gasto en cuotas: cuántas van pagadas, cuántas faltan y la plata.
   * "Pagadas" = las cuotas cuyo mes ya pasó (antes del mes de referencia). La
   * cuota del mes en curso todavía cuenta como "por pagar".
   * Devuelve null si el gasto no es en cuotas.
   */
  function progresoCuotas(gasto, mesRef) {
    if (!gasto || gasto.tipo !== "cuotas") return null;

    var iRef = indiceMes(mesRef || mesActual());
    var iInicio = indiceMes(mesDeInicio(gasto)); // el mes en que se empieza a pagar
    var total = parseInt(gasto.cuotas, 10) || 1;
    var monto = Number(gasto.monto) || 0;
    var regulares = cuotasRegulares(gasto);

    // Cuotas regulares ya pagadas: las de los meses anteriores al de
    // referencia (sin pasarse de las regulares ni bajar de 0).
    var regularesPagadas = Math.max(0, Math.min(regulares, iRef - iInicio));

    // Cuotas adelantadas ya pagadas: las de adelantos en meses anteriores.
    // (Un adelanto de ESTE mes todavía se está pagando: cuenta como pendiente,
    // igual que la cuota normal de este mes.)
    var adelantadasPagadas = 0;
    (gasto.adelantos || []).forEach(function (a) {
      if (indiceMes(a.mes) < iRef) adelantadasPagadas += parseInt(a.cantidad, 10) || 0;
    });

    var pagadas = Math.min(total, regularesPagadas + adelantadasPagadas);
    var restantes = total - pagadas;

    // Cuántas se pueden adelantar hoy: las regulares que caen DESPUÉS de este
    // mes (la de este mes ya se paga este mes de todos modos).
    var regularesHastaEsteMes = Math.max(0, Math.min(regulares, iRef - iInicio + 1));
    var adelantables = regulares - regularesHastaEsteMes;

    return {
      total: total,
      pagadas: pagadas,
      restantes: restantes,
      adelantadas: totalAdelantadas(gasto),
      adelantables: adelantables,
      montoCuota: monto,
      montoPagado: monto * pagadas,
      montoRestante: monto * restantes,
      proxima: Math.min(total, pagadas + 1),
      moneda: gasto.moneda === "USD" ? "USD" : "ARS",
    };
  }

  /**
   * adelantarCuotas(gasto, mes, cantidad)
   * Devuelve una COPIA del gasto con `cantidad` cuotas adelantadas en `mes`
   * (no modifica el original). Si ya había un adelanto ese mes, se suman.
   * Devuelve null si no se puede (no es en cuotas, cantidad inválida, o se
   * quieren adelantar más cuotas de las que quedan después de ese mes).
   */
  function adelantarCuotas(gasto, mes, cantidad) {
    var p = progresoCuotas(gasto, mes);
    cantidad = parseInt(cantidad, 10);
    if (!p || !(cantidad >= 1) || cantidad > p.adelantables) return null;

    // Copia del gasto y de su lista de adelantos.
    var copia = JSON.parse(JSON.stringify(gasto));
    copia.adelantos = copia.adelantos || [];

    // ¿Ya hay un adelanto en ese mes? Lo sumamos ahí; si no, agregamos uno.
    var existente = null;
    for (var i = 0; i < copia.adelantos.length; i++) {
      if (copia.adelantos[i].mes === mesDe(mes)) existente = copia.adelantos[i];
    }
    if (existente) existente.cantidad += cantidad;
    else copia.adelantos.push({ mes: mesDe(mes), cantidad: cantidad });

    // Ordenados por mes, para que se lean en orden.
    copia.adelantos.sort(function (a, b) { return a.mes < b.mes ? -1 : 1; });
    return copia;
  }

  /**
   * deudaEnCuotas(estado, mesRef) -> { ARS, USD }
   * Cuánta plata te falta pagar sumando TODAS las cuotas pendientes (no incluye
   * gastos fijos: esos los podés cancelar, no son una deuda).
   */
  function deudaEnCuotas(estado, mesRef) {
    var total = { ARS: 0, USD: 0 };
    var gastos = (estado && estado.gastos) || [];
    for (var i = 0; i < gastos.length; i++) {
      var p = progresoCuotas(gastos[i], mesRef);
      if (p) total[p.moneda] += p.montoRestante;
    }
    return total;
  }

  /**
   * proyeccion(estado)
   * El corazón de la pantalla "Proyección". Devuelve un renglón por mes, desde el
   * mes actual hasta el último mes en que quede algo por pagar.
   *
   * Devuelve un array de:
   *   {
   *     mes:      "2026-09",
   *     esActual: true/false,
   *     totales:  { ARS, USD },     // comprometido + día a día
   *     comprometido: { ARS, USD }, // solo lo de la pantalla Gastos
   *     diario:   { ARS, USD },     // solo los gastos diarios
   *     items:    número de gastos (de la pantalla Gastos) que caen ese mes,
   *     diarios:  número de gastos diarios de ese mes,
   *     terminan: número de cuotas/fijos que se pagan por ÚLTIMA vez ese mes
   *   }
   */
  function proyeccion(estado) {
    var gastos = (estado && estado.gastos) || [];
    var desde = indiceMes(mesActual());

    // Buscamos hasta dónde llegar: el último mes de fin entre todos los gastos.
    // Los fijos indefinidos no estiran el horizonte (si no, sería infinito).
    var hasta = desde;
    for (var i = 0; i < gastos.length; i++) {
      var fin = ultimoMesDe(gastos[i]);
      if (fin) {
        var iFin = indiceMes(fin);
        if (!isNaN(iFin) && iFin > hasta) hasta = iFin;
      }
    }

    // Piso: si hay algún gasto recurrente (cuotas o fijo) mostramos al menos
    // 6 meses, aunque no haya ninguna fecha de fin (si no, los fijos
    // indefinidos se verían en un solo mes y la pantalla parecería vacía).
    var hayRecurrente = gastos.some(function (g) {
      return g.tipo === "cuotas" || g.tipo === "fijo";
    });
    if (hayRecurrente && hasta - desde < 5) hasta = desde + 5;

    // Techo de seguridad.
    if (hasta - desde > MAX_MESES_PROYECCION) hasta = desde + MAX_MESES_PROYECCION;

    var filas = [];
    for (var idx = desde; idx <= hasta; idx++) {
      var mes = mesDesdeIndice(idx);
      var detalle = detalleDeMes(estado, mes);

      // Lo comprometido del mes (pantalla Gastos) y cuántos terminan.
      var comprometido = { ARS: 0, USD: 0 };
      var terminan = 0;
      for (var j = 0; j < detalle.length; j++) {
        comprometido[detalle[j].moneda] += detalle[j].monto;
        var ultimo = ultimoMesDe(detalle[j].gasto);
        if (ultimo === mes) terminan++;
      }

      // Lo del día a día (en los meses futuros normalmente es 0: solo lo real).
      var diario = totalesDiariosDeMes(estado, mes);

      filas.push({
        mes: mes,
        esActual: idx === desde,
        totales: { ARS: comprometido.ARS + diario.ARS, USD: comprometido.USD + diario.USD },
        comprometido: comprometido,
        diario: { ARS: diario.ARS, USD: diario.USD },
        items: detalle.length,
        diarios: diario.items,
        terminan: terminan,
      });
    }
    return filas;
  }

  /**
   * historial(estado, cantidad)
   * Los meses ANTERIORES al actual (del más reciente al más viejo), hasta
   * `cantidad` meses, con lo que se pagó en cada uno dividido en
   * comprometido y día a día. No va más atrás del primer mes con algún
   * gasto cargado (así no aparecen meses vacíos de antes de usar la app).
   *
   * Devuelve un array de:
   *   { mes, comprometido: { ARS, USD }, diario: { ARS, USD }, total: { ARS, USD } }
   */
  function historial(estado, cantidad) {
    var actual = indiceMes(mesActual());

    // El primer mes con algo cargado (gasto o diario).
    var primero = Infinity;
    var todos = ((estado && estado.gastos) || []).concat((estado && estado.diarios) || []);
    for (var i = 0; i < todos.length; i++) {
      var iMes = indiceMes(mesDeInicio(todos[i]));
      if (!isNaN(iMes) && iMes < primero) primero = iMes;
    }

    // Desde el mes pasado hacia atrás, sin pasar del primero ni del tope.
    var hastaAtras = Math.max(primero, actual - (cantidad || 6));
    var salida = [];
    for (var idx = actual - 1; idx >= hastaAtras; idx--) {
      var mes = mesDesdeIndice(idx);
      var div = divisionDeMes(estado, mes);
      salida.push({ mes: mes, comprometido: div.comprometido, diario: div.diario, total: div.total });
    }
    return salida;
  }

  /* ==========================================================================
   * 4. VISTA "GASTOS" (la lista de lo que cargaste)
   * ========================================================================*/

  /**
   * gastosOrdenados(estado)
   * Todos los gastos, del más nuevo al más viejo (por fecha de compra, y como
   * desempate por el id que incluye la hora de creación).
   */
  function gastosOrdenados(estado) {
    var copia = ((estado && estado.gastos) || []).slice();
    copia.sort(function (a, b) {
      if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
    return copia;
  }

  /**
   * resumenDeGasto(gasto)
   * Una línea de texto que describe el gasto para la lista:
   *   - único:  "Pago único"
   *   - cuotas: "12 cuotas de $45.000  ·  total $540.000"
   *   - fijo:   "Fijo mensual" (o "Fijo hasta jun 2027")
   */
  function resumenDeGasto(gasto) {
    var F = window.Gastos.Formato;
    // Si se empieza a pagar el mes siguiente, lo aclaramos al final.
    var desde = gasto.pagaMesSiguiente ? "  ·  se paga en " + F.mesCorto(mesDeInicio(gasto)) : "";
    if (gasto.tipo === "unico") {
      return "Pago único" + (gasto.pendiente ? "  ·  sin pagar" : "") + desde;
    }
    if (gasto.tipo === "cuotas") {
      var total = (Number(gasto.monto) || 0) * (parseInt(gasto.cuotas, 10) || 1);
      var texto = gasto.cuotas + " cuotas de " + F.moneda(gasto.monto, gasto.moneda) +
        "  ·  total " + F.moneda(total, gasto.moneda);
      // Si se adelantaron cuotas, lo agregamos ("· 3 adelantadas").
      var adelantadas = totalAdelantadas(gasto);
      if (adelantadas > 0) texto += "  ·  " + adelantadas + (adelantadas === 1 ? " adelantada" : " adelantadas");
      return texto + desde;
    }
    if (gasto.tipo === "fijo") {
      return (gasto.hasta
        ? "Fijo hasta " + F.mesCorto(gasto.hasta)
        : "Fijo mensual") + textoProximoCambio(gasto) + desde;
    }
    return "";
  }

  /* ==========================================================================
   * 5. AUXILIARES
   * ========================================================================*/

  // Busca un elemento por su id dentro de una lista. Devuelve el objeto o null.
  function buscarPorId(lista, id) {
    if (!id) return null;
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].id === id) return lista[i];
    }
    return null;
  }

  // ¿Qué monedas hay realmente en uso? Siempre incluimos "ARS". Sirve para
  // mostrar u ocultar los totales en dólares.
  function monedasEnUso(estado) {
    var set = { ARS: true };
    // Gastos, diarios e ingresos: si alguno está en dólares, hay USD.
    var gastos = ((estado && estado.gastos) || []).concat((estado && estado.diarios) || []);
    var ingresos = (estado && estado.ingresos) || [];
    for (var i = 0; i < gastos.length; i++) {
      if (gastos[i].moneda === "USD") set.USD = true;
    }
    for (var j = 0; j < ingresos.length; j++) {
      if (ingresos[j].moneda === "USD") set.USD = true;
    }
    return Object.keys(set);
  }

  /**
   * valorDolar(estado)
   * Cuántos pesos vale un dólar según la cotización cargada en Ajustes, o
   * null si no se cargó ninguna.
   */
  function valorDolar(estado) {
    var c = estado && estado.cotizacion;
    var valor = c ? Number(c.valor) : NaN;
    return isFinite(valor) && valor > 0 ? valor : null;
  }

  /**
   * enPesos(montos, estado)
   * Convierte { ARS, USD } a un solo número en pesos, usando la cotización
   * cargada: ARS + USD × cotización. Devuelve null si hay dólares y no hay
   * cotización (no se puede convertir). Sin dólares, devuelve ARS tal cual.
   */
  function enPesos(montos, estado) {
    var ars = Number(montos && montos.ARS) || 0;
    var usd = Number(montos && montos.USD) || 0;
    if (usd === 0) return ars;
    var dolar = valorDolar(estado);
    return dolar === null ? null : ars + usd * dolar;
  }

  /**
   * pesosParaComparar(montos, estado)
   * Un solo número en pesos para comparar o sacar porcentajes: si hay
   * cotización, los dólares se suman convertidos; si no, se dejan afuera
   * (no hay forma de compararlos). A diferencia de enPesos(), nunca
   * devuelve null.
   */
  function pesosParaComparar(montos, estado) {
    var ars = Number(montos && montos.ARS) || 0;
    var usd = Number(montos && montos.USD) || 0;
    var dolar = valorDolar(estado);
    return dolar === null ? ars : ars + usd * dolar;
  }

  /**
   * primerMesDiario(estado)
   * El primer mes ("YYYY-MM") con algún gasto diario, o null si no hay
   * ninguno. Marca desde cuándo la persona anota el día a día.
   */
  function primerMesDiario(estado) {
    var primero = null;
    ((estado && estado.diarios) || []).forEach(function (d) {
      var mes = mesDe(d.fecha);
      if (primero === null || mes < primero) primero = mes;
    });
    return primero;
  }

  /**
   * promedioDiarioMensual(estado, cantidad)
   * Cuánto se va por mes, en promedio, en el día a día. Usa los últimos
   * `cantidad` meses COMPLETOS (el actual no, porque está a medias), pero
   * solo desde que se empezó a anotar (los meses de antes no son $ 0: son
   * "no anotado"). Los dólares cuentan si hay cotización.
   * Devuelve { promedio, meses } o null si todavía no hay ningún mes
   * completo con datos.
   */
  function promedioDiarioMensual(estado, cantidad) {
    var primero = primerMesDiario(estado);
    if (primero === null) return null;

    var actual = indiceMes(mesActual());
    // Desde el mes pasado hacia atrás, sin pasar del primero anotado.
    var desde = Math.max(indiceMes(primero), actual - (cantidad || 3));
    var suma = 0, meses = 0;
    for (var idx = actual - 1; idx >= desde; idx--) {
      suma += pesosParaComparar(totalesDiariosDeMes(estado, mesDesdeIndice(idx)), estado);
      meses++;
    }
    return meses > 0 ? { promedio: suma / meses, meses: meses } : null;
  }

  // ¿Hay al menos un ingreso cargado? Sirve para mostrar/ocultar el bloque
  // "Te queda" en la tarjeta de la Proyección.
  function hayIngresos(estado) {
    return !!(estado && estado.ingresos && estado.ingresos.length > 0);
  }

  /* ==========================================================================
   * EXPORTACIÓN: lo que el resto de la app puede usar.
   * ========================================================================*/
  window.Gastos.Nucleo = {
    // meses
    mesDe: mesDe,
    indiceMes: indiceMes,
    mesDesdeIndice: mesDesdeIndice,
    mesActual: mesActual,
    // impacto
    impactoEnMes: impactoEnMes,
    etiquetaCuota: etiquetaCuota,
    ultimoMesDe: ultimoMesDe,
    // agregados
    detalleDeMes: detalleDeMes,
    totalesDeMes: totalesDeMes,
    totalesPorMedio: totalesPorMedio,
    // gastos diarios y la división comprometido / día a día
    diariosDeMes: diariosDeMes,
    totalesDiariosDeMes: totalesDiariosDeMes,
    divisionDeMes: divisionDeMes,
    historial: historial,
    mesDeInicio: mesDeInicio,
    unicosDeMes: unicosDeMes,
    primerMesDiario: primerMesDiario,
    promedioDiarioMensual: promedioDiarioMensual,
    pesosParaComparar: pesosParaComparar,
    proyeccion: proyeccion,
    // ingresos
    detalleIngresosDeMes: detalleIngresosDeMes,
    totalesIngresosDeMes: totalesIngresosDeMes,
    balanceDeMes: balanceDeMes,
    ingresosOrdenados: ingresosOrdenados,
    resumenDeIngreso: resumenDeIngreso,
    hayIngresos: hayIngresos,
    // cambios de monto de los fijos
    montoVigente: montoVigente,
    proximoCambio: proximoCambio,
    agregarCambioDeMonto: agregarCambioDeMonto,
    // cuotas
    progresoCuotas: progresoCuotas,
    totalAdelantadas: totalAdelantadas,
    adelantadasEnMes: adelantadasEnMes,
    adelantarCuotas: adelantarCuotas,
    deudaEnCuotas: deudaEnCuotas,
    // lista de gastos
    gastosOrdenados: gastosOrdenados,
    resumenDeGasto: resumenDeGasto,
    // auxiliares
    buscarPorId: buscarPorId,
    monedasEnUso: monedasEnUso,
    // cotización del dólar
    valorDolar: valorDolar,
    enPesos: enPesos,
  };
})();
