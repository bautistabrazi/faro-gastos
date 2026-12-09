/* ============================================================================
 * fusion.js
 * ----------------------------------------------------------------------------
 * Junta dos versiones de los datos (la de ESTE dispositivo y la de la NUBE)
 * sin perder lo que se cargó en ninguna de las dos.
 *
 * ¿Cuándo hace falta? Ejemplo: cargás un gasto en el celular sin internet, y
 * mientras tanto cargás otro en la compu. Cuando el celular vuelve a tener
 * señal, la nube ya no es la que él conocía. En vez de que una versión pise a
 * la otra (como pasaba antes), se combinan las dos.
 *
 * Cómo se combina ("fusión de tres vías"):
 *   Además de las dos versiones, se usa la BASE: la última versión que este
 *   dispositivo sabe que estaba en la nube (la guarda sincronizacion.js). Con
 *   la base se puede saber QUIÉN cambió cada cosa:
 *     - Si solo un lado cambió un elemento, gana ese lado.
 *     - Si los dos lo cambiaron, gana este dispositivo (es lo último que hizo
 *       la persona acá).
 *     - Si un lado lo borró y el otro lo editó, gana la edición (perder un
 *       borrado es menos grave que perder datos).
 *     - Lo que se agregó de cualquier lado, se conserva.
 *
 * Igual que nucleo.js: NO toca la pantalla ni el localStorage. Solo recibe
 * datos y devuelve datos (por eso tiene pruebas en tests/fusion.test.js).
 * ==========================================================================*/

(function () {
  "use strict";

  window.Gastos = window.Gastos || {};

  // Las partes del estado que son listas de elementos con `id`.
  var LISTAS = ["medios", "categorias", "categoriasIngreso", "gastos", "ingresos", "diarios"];

  // Las partes del estado que son un valor suelto (no una lista).
  var SUELTOS = ["cotizacion"];

  /* --------------------------------------------------------------------------
   * canonico(valor)
   * Convierte cualquier valor a un texto JSON "ordenado": las claves de los
   * objetos van siempre en orden alfabético. Sirve para comparar dos objetos
   * sin que importe en qué orden se escribieron sus campos
   * ({a:1, b:2} y {b:2, a:1} dan el mismo texto).
   * ------------------------------------------------------------------------*/
  function canonico(valor) {
    // Los valores simples (texto, número, null, true/false) se escriben tal cual.
    if (valor === null || typeof valor !== "object") return JSON.stringify(valor);
    // Las listas: cada elemento en canónico, en el mismo orden.
    if (Array.isArray(valor)) return "[" + valor.map(canonico).join(",") + "]";
    // Los objetos: claves ordenadas, y se saltean las que valen undefined
    // (JSON.stringify también las saltea, así {a:1} y {a:1, b:undefined}
    // se consideran iguales).
    var claves = Object.keys(valor).filter(function (k) { return valor[k] !== undefined; }).sort();
    return "{" + claves.map(function (k) {
      return JSON.stringify(k) + ":" + canonico(valor[k]);
    }).join(",") + "}";
  }

  /* --------------------------------------------------------------------------
   * iguales(a, b)
   * ¿Tienen a y b el mismo contenido? (comparación profunda, sin importar el
   * orden de las claves). undefined y null se consideran iguales entre sí,
   * porque los dos significan "no hay nada".
   * ------------------------------------------------------------------------*/
  function iguales(a, b) {
    if (a == null && b == null) return true;
    return canonico(a) === canonico(b);
  }

  /* --------------------------------------------------------------------------
   * clonar(valor)
   * Copia profunda de datos JSON (objetos, listas, textos, números). La copia
   * se puede modificar sin tocar el original.
   * ------------------------------------------------------------------------*/
  function clonar(valor) {
    return valor === undefined ? undefined : JSON.parse(JSON.stringify(valor));
  }

  /* --------------------------------------------------------------------------
   * indexarPorId(lista)
   * Pasa una lista de elementos a un "diccionario" { id: elemento }, para
   * encontrar cualquiera por su id sin recorrer la lista cada vez.
   * ------------------------------------------------------------------------*/
  function indexarPorId(lista) {
    var mapa = {};
    (lista || []).forEach(function (x) {
      if (x && typeof x.id === "string") mapa[x.id] = x;
    });
    return mapa;
  }

  /* --------------------------------------------------------------------------
   * fusionarLista(base, local, remota)
   * Fusiona UNA lista (por ejemplo, los gastos) aplicando las reglas del
   * encabezado del archivo. Devuelve una lista nueva.
   *
   * El orden del resultado: primero los elementos en el orden de la nube, y
   * al final los que solo existen en este dispositivo.
   * ------------------------------------------------------------------------*/
  function fusionarLista(base, local, remota) {
    var enBase = indexarPorId(base);     // cómo estaba cada elemento la última vez
    var enLocal = indexarPorId(local);   // cómo está en este dispositivo
    var salida = [];                     // el resultado
    var vistos = {};                     // ids que ya pasaron por el paso 1

    // PASO 1: recorremos los elementos que hay en la nube.
    (remota || []).forEach(function (r) {
      var id = r.id;
      vistos[id] = true;
      var b = enBase[id];
      var l = enLocal[id];

      if (l) {
        // Está en los dos lados. Si este dispositivo lo cambió respecto de la
        // base (o no hay base), gana la versión local; si no, la de la nube
        // (que puede haberlo cambiado o no: en los dos casos es la correcta).
        salida.push(!b || !iguales(l, b) ? l : r);
        return;
      }

      // Está en la nube pero NO en este dispositivo.
      if (b) {
        // Estaba en la base -> este dispositivo lo borró.
        // Si la nube no lo tocó, el borrado se respeta (no lo agregamos).
        if (iguales(r, b)) return;
        // Si la nube lo editó, la edición gana al borrado.
        salida.push(r);
        return;
      }

      // No estaba en la base -> lo agregó otro dispositivo. Se conserva.
      salida.push(r);
    });

    // PASO 2: los elementos de este dispositivo que NO están en la nube.
    (local || []).forEach(function (l) {
      if (vistos[l.id]) return; // ya se resolvió en el paso 1
      var b = enBase[l.id];

      // No estaba en la base -> lo agregó este dispositivo. Se conserva.
      if (!b) { salida.push(l); return; }

      // Estaba en la base -> lo borró otro dispositivo.
      // Si acá no lo tocamos, el borrado se respeta.
      if (iguales(l, b)) return;
      // Si acá lo editamos, la edición gana al borrado.
      salida.push(l);
    });

    return salida;
  }

  /* --------------------------------------------------------------------------
   * limpiarReferencias(estado)
   * Después de fusionar puede quedar un gasto que apunta a una tarjeta o
   * categoría que se borró en el otro dispositivo. Esta función deja esas
   * referencias en null (como hace Ajustes cuando borrás una tarjeta).
   * Modifica el estado recibido y no devuelve nada.
   * ------------------------------------------------------------------------*/
  function limpiarReferencias(estado) {
    var medios = indexarPorId(estado.medios);
    var categorias = indexarPorId(estado.categorias);
    var categoriasIngreso = indexarPorId(estado.categoriasIngreso);

    (estado.gastos || []).forEach(function (g) {
      if (g.medioId && !medios[g.medioId]) g.medioId = null;
      if (g.categoriaId && !categorias[g.categoriaId]) g.categoriaId = null;
    });
    (estado.ingresos || []).forEach(function (i) {
      if (i.categoriaId && !categoriasIngreso[i.categoriaId]) i.categoriaId = null;
    });
    // Los gastos diarios usan las mismas categorías que los gastos.
    (estado.diarios || []).forEach(function (d) {
      if (d.categoriaId && !categorias[d.categoriaId]) d.categoriaId = null;
    });
  }

  /* --------------------------------------------------------------------------
   * fusionar(base, local, remoto)
   * La función principal: fusiona dos estados completos usando la base.
   *   base:   lo último que este dispositivo vio en la nube (puede ser null)
   *   local:  el estado de este dispositivo
   *   remoto: el estado que hay ahora en la nube
   * Devuelve un estado NUEVO (no modifica los que recibe).
   * ------------------------------------------------------------------------*/
  function fusionar(base, local, remoto) {
    // Copias, para no modificar los objetos originales.
    base = clonar(base) || {};
    local = clonar(local) || {};
    remoto = clonar(remoto) || {};

    // Partimos de la nube, así se conservan campos que esta versión de la
    // app no conozca (por si otro dispositivo tiene una versión más nueva).
    var salida = {};
    Object.keys(remoto).forEach(function (k) { salida[k] = remoto[k]; });

    // Cada lista se fusiona elemento por elemento.
    LISTAS.forEach(function (clave) {
      salida[clave] = fusionarLista(base[clave], local[clave], remoto[clave]);
    });

    // Cada valor suelto: si este dispositivo lo cambió, gana el local; si
    // no, el de la nube.
    SUELTOS.forEach(function (clave) {
      salida[clave] = iguales(local[clave], base[clave]) ? remoto[clave] : local[clave];
      if (salida[clave] === undefined) salida[clave] = null;
    });

    // La versión del formato: la más nueva de las dos.
    salida.version = Math.max(Number(local.version) || 0, Number(remoto.version) || 0);

    limpiarReferencias(salida);
    return salida;
  }

  /* --------------------------------------------------------------------------
   * normalizarNombre(texto)
   * "  Visa  " -> "visa". Para comparar nombres de tarjetas o categorías sin
   * que importen mayúsculas ni espacios de más.
   * ------------------------------------------------------------------------*/
  function normalizarNombre(texto) {
    return String(texto || "").trim().toLowerCase();
  }

  /* --------------------------------------------------------------------------
   * unir(local, remoto)
   * Suma los datos de este dispositivo a los de la cuenta cuando NO hay base
   * (por ejemplo: usaste la app sin cuenta y después iniciaste sesión en una
   * cuenta que ya tenía datos). Como no hay base, no se puede saber qué se
   * borró: simplemente se agrega todo lo que falte.
   *
   * Las tarjetas y categorías con el MISMO nombre se toman como la misma
   * (así no quedan dos "Supermercado"), y los gastos que apuntaban a la
   * versión local pasan a apuntar a la de la cuenta.
   * Devuelve un estado NUEVO.
   * ------------------------------------------------------------------------*/
  function unir(local, remoto) {
    local = clonar(local) || {};
    var salida = clonar(remoto) || {};

    // equivalencias: id local -> id que quedó en el resultado. Los ids de
    // tarjetas (m_), categorías (c_) e ingresos (ci_) tienen prefijos
    // distintos, así que pueden compartir este mismo diccionario sin chocar.
    var equivalencias = {};

    // 1) Tarjetas y categorías: se unen por nombre.
    ["medios", "categorias", "categoriasIngreso"].forEach(function (clave) {
      salida[clave] = salida[clave] || [];
      // nombre normalizado -> id del elemento que ya está en el resultado
      var porNombre = {};
      salida[clave].forEach(function (x) { porNombre[normalizarNombre(x.nombre)] = x.id; });

      (local[clave] || []).forEach(function (x) {
        var existente = porNombre[normalizarNombre(x.nombre)];
        if (existente) {
          // Ya hay una con ese nombre: usamos esa.
          equivalencias[x.id] = existente;
          return;
        }
        // No hay: la agregamos tal cual (con su mismo id).
        salida[clave].push(x);
        porNombre[normalizarNombre(x.nombre)] = x.id;
        equivalencias[x.id] = x.id;
      });
    });

    // 2) Gastos, ingresos y diarios: se agregan los que no estén (por id),
    //    corrigiendo a qué tarjeta y categoría apuntan.
    ["gastos", "ingresos", "diarios"].forEach(function (clave) {
      salida[clave] = salida[clave] || [];
      var yaEstan = indexarPorId(salida[clave]);
      (local[clave] || []).forEach(function (x) {
        if (yaEstan[x.id]) return; // es el mismo movimiento: no se duplica
        if (x.medioId && equivalencias[x.medioId]) x.medioId = equivalencias[x.medioId];
        if (x.categoriaId && equivalencias[x.categoriaId]) x.categoriaId = equivalencias[x.categoriaId];
        salida[clave].push(x);
      });
    });

    // 3) La cotización: si la cuenta no tiene, se usa la de este dispositivo.
    if (salida.cotizacion == null && local.cotizacion != null) salida.cotizacion = local.cotizacion;

    limpiarReferencias(salida);
    return salida;
  }

  /* ==========================================================================
   * EXPORTACIÓN del módulo.
   * ========================================================================*/
  window.Gastos.Fusion = {
    iguales: iguales,
    clonar: clonar,
    fusionar: fusionar,
    fusionarLista: fusionarLista,
    unir: unir,
  };
})();
