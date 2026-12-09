/* ============================================================================
 * sincronizacion.js
 * ----------------------------------------------------------------------------
 * Mantiene sincronizados los datos de este dispositivo con la nube, SIN
 * perder cambios. Reemplaza al esquema anterior ("la última copia que se
 * guarda pisa todo"), que podía perder gastos en estos casos:
 *   - cargar algo sin internet y abrir la app más tarde con internet;
 *   - cerrar la app antes de que terminara de subir el cambio;
 *   - tener la app abierta en dos dispositivos a la vez.
 *
 * Cómo lo resuelve:
 *   1) Cada cambio local queda MARCADO como "pendiente" (en el localStorage),
 *      así sobrevive aunque se cierre la app o no haya internet.
 *   2) Se guarda la BASE: la última versión de los datos que este
 *      dispositivo sabe que estaba en la nube, y su número de versión (la
 *      columna `actualizado` de Supabase).
 *   3) Al sincronizar se lee la nube y se compara su versión con la base:
 *        - igual: nadie más tocó nada -> se sube lo local (si hay pendiente);
 *        - distinta y sin pendientes: se adopta lo de la nube;
 *        - distinta y con pendientes: se FUSIONAN las dos (ver fusion.js) y
 *          se sube el resultado.
 *   4) La subida es condicional (ver Nube.subir): si justo otro dispositivo
 *      guardó en el medio, se vuelve al paso 3.
 *
 * Cuándo se sincroniza:
 *   - al iniciar sesión;
 *   - poco después de cada cambio (se juntan los cambios seguidos);
 *   - al volver a la app (por si otro dispositivo cambió algo);
 *   - al minimizar o cerrar la app (si hay algo pendiente);
 *   - cuando vuelve la conexión a internet;
 *   - a los 30 segundos de un error, si quedó algo pendiente.
 *
 * Este archivo NO dibuja nada: avisa los cambios de estado (para el
 * indicador de la cabecera) por medio de las funciones que le pasa app.js.
 * ==========================================================================*/

(function () {
  "use strict";

  window.Gastos = window.Gastos || {};

  // Clave del localStorage donde se guarda la información de sincronización:
  //   { usuario, version, base, pendiente }
  var CLAVE_META = "gastos-sync";

  // Cuánto esperar después de un cambio antes de subirlo (en milisegundos).
  // Sirve para juntar varios cambios seguidos en una sola subida.
  var DEMORA_SUBIDA = 1200;

  // Cuánto esperar para reintentar después de un error (en milisegundos).
  var DEMORA_REINTENTO = 30000;

  // Cuántas veces seguidas se reintenta si la nube cambia justo mientras
  // subimos (debería pasar muy rara vez; es un tope de seguridad).
  var MAX_CONFLICTOS = 3;

  /* ------------------------------------------------------------------
   * Estado interno del módulo (vive mientras la app está abierta).
   * ---------------------------------------------------------------- */
  var activo = false;          // ¿hay una sesión y se está sincronizando?
  var usuario = null;          // id del usuario logueado
  var opciones = null;         // funciones que pasa app.js (ver iniciar())
  var enCurso = null;          // promesa de la sincronización que está corriendo, o null
  var repetir = false;         // ¿hay que volver a sincronizar al terminar la actual?
  var contadorCambios = 0;     // sube 1 con cada cambio local (para detectar cambios durante una subida)
  var temporizador = null;     // el setTimeout de la subida demorada
  var temporizadorReintento = null; // el setTimeout del reintento tras un error
  var situacion = "sincronizado";   // lo que muestra el indicador (ver ponerSituacion)
  var eventosEnganchados = false;   // ¿ya se engancharon los eventos del navegador?

  /* ------------------------------------------------------------------
   * leerMeta()
   * Lee del localStorage la información de sincronización. Si no hay, o
   * está rota, devuelve una vacía.
   * ---------------------------------------------------------------- */
  function leerMeta() {
    try {
      var texto = window.localStorage.getItem(CLAVE_META);
      var meta = texto ? JSON.parse(texto) : null;
      if (meta && typeof meta === "object") return meta;
    } catch (e) { /* JSON roto o almacenamiento bloqueado */ }
    return { usuario: null, version: null, base: null, pendiente: false };
  }

  /* ------------------------------------------------------------------
   * guardarMeta(meta)
   * Escribe la información de sincronización en el localStorage.
   * ---------------------------------------------------------------- */
  function guardarMeta(meta) {
    try {
      window.localStorage.setItem(CLAVE_META, JSON.stringify(meta));
    } catch (e) {
      console.warn("No se pudo guardar el estado de sincronización:", e);
    }
  }

  /* ------------------------------------------------------------------
   * ponerSituacion(nueva)
   * Cambia lo que se muestra en el indicador y le avisa a app.js.
   *   "sincronizado"  -> todo está en la nube
   *   "pendiente"     -> hay cambios esperando a subirse
   *   "sincronizando" -> subiendo / bajando en este momento
   *   "sin-conexion"  -> no hay internet (los cambios quedan guardados acá)
   *   "error"         -> la nube respondió con un error
   *   "desactualizada"-> la nube tiene datos de una versión más nueva de la
   *                      app: no se sube nada hasta recargar (ver esMasNuevo)
   * ---------------------------------------------------------------- */
  function ponerSituacion(nueva) {
    situacion = nueva;
    if (opciones && opciones.alCambiarSituacion) opciones.alCambiarSituacion(nueva);
  }

  /* ------------------------------------------------------------------
   * esMasNuevo(datos)
   * ¿Estos datos los guardó una versión de la app más nueva que esta?
   * Si es así, esta versión no los entiende del todo (por ejemplo, la que
   * no conocía los gastos diarios los habría borrado), así que no hay que
   * adoptarlos ni subir nada encima: hay que recargar para actualizarse.
   * ---------------------------------------------------------------- */
  function esMasNuevo(datos) {
    var version = datos && Number(datos.version);
    return isFinite(version) && version > window.Gastos.Almacenamiento.VERSION;
  }

  /* ------------------------------------------------------------------
   * tieneContenido(datos)
   * ¿Este estado tiene algo cargado por la persona (gastos, diarios,
   * ingresos o tarjetas)? Las categorías no cuentan porque vienen de fábrica.
   * ---------------------------------------------------------------- */
  function tieneContenido(datos) {
    if (!datos || typeof datos !== "object") return false;
    return (Array.isArray(datos.gastos) && datos.gastos.length > 0) ||
      (Array.isArray(datos.diarios) && datos.diarios.length > 0) ||
      (Array.isArray(datos.ingresos) && datos.ingresos.length > 0) ||
      (Array.isArray(datos.medios) && datos.medios.length > 0);
  }

  /* ------------------------------------------------------------------
   * iniciar(idUsuario, opcionesDeApp)
   * Arranca la sincronización para un usuario (se llama al iniciar sesión).
   *   opcionesDeApp: {
   *     obtenerEstado():          devuelve el estado actual de la app
   *     reemplazarEstado(nuevo):  pone `nuevo` como estado de la app, lo
   *                               guarda en este dispositivo y redibuja
   *     preguntarUnir():          pregunta si sumar los datos de este
   *                               dispositivo a los de la cuenta (true/false)
   *     alCambiarSituacion(s):    para actualizar el indicador
   *   }
   * ---------------------------------------------------------------- */
  function iniciar(idUsuario, opcionesDeApp) {
    usuario = idUsuario;
    opciones = opcionesDeApp;
    activo = true;
    engancharEventos();
    // Si quedó algo pendiente de una sesión anterior, lo mostramos ya.
    var meta = leerMeta();
    ponerSituacion(meta.pendiente && meta.usuario === usuario ? "pendiente" : "sincronizado");
  }

  /* ------------------------------------------------------------------
   * detener()
   * Corta la sincronización (al cerrar sesión). No borra la información
   * guardada: si la persona vuelve a entrar, se retoma desde ahí.
   * ---------------------------------------------------------------- */
  function detener() {
    activo = false;
    usuario = null;
    clearTimeout(temporizador);
    clearTimeout(temporizadorReintento);
  }

  /* ------------------------------------------------------------------
   * marcarCambio()
   * La llama app.js cada vez que la persona cambia algo (agrega, edita,
   * borra). Deja el cambio anotado como pendiente y programa la subida.
   * ---------------------------------------------------------------- */
  function marcarCambio() {
    if (!activo) return;
    contadorCambios++;                          // para detectar cambios durante una subida
    var meta = leerMeta();
    meta.pendiente = true;                      // queda anotado aunque se cierre la app
    guardarMeta(meta);
    if (situacion !== "sincronizando") ponerSituacion("pendiente");
    clearTimeout(temporizador);                 // si había una subida programada, la reemplazamos
    temporizador = setTimeout(sincronizar, DEMORA_SUBIDA);
  }

  /* ------------------------------------------------------------------
   * hayPendientes()
   * ¿Quedaron cambios de este dispositivo sin subir a la nube?
   * ---------------------------------------------------------------- */
  function hayPendientes() {
    return !!leerMeta().pendiente;
  }

  /* ------------------------------------------------------------------
   * sincronizar()
   * Hace UNA sincronización completa (leer, fusionar si hace falta, subir).
   * Si ya hay una en curso, no arranca otra en paralelo: anota que hay que
   * repetir al terminar y devuelve la promesa de la que está corriendo.
   * Devuelve una promesa que se resuelve al terminar (bien o mal: los
   * errores se manejan acá adentro y se reflejan en el indicador).
   * ---------------------------------------------------------------- */
  function sincronizar() {
    if (!activo) return Promise.resolve();

    // Ya hay una corriendo: pedimos que se repita al final y esperamos esa.
    if (enCurso) { repetir = true; return enCurso; }

    clearTimeout(temporizador);          // la subida programada ya no hace falta
    clearTimeout(temporizadorReintento); // ni el reintento
    ponerSituacion("sincronizando");

    enCurso = ciclo(0)
      .then(function (resultado) {
        // La app quedó vieja respecto de la nube: no se tocó nada.
        if (resultado === "desactualizada") { ponerSituacion("desactualizada"); return; }
        // Terminó bien. Si durante la subida hubo cambios nuevos, quedan
        // pendientes y se vuelve a sincronizar enseguida (ver abajo).
        ponerSituacion(hayPendientes() ? "pendiente" : "sincronizado");
      })
      .catch(function (error) {
        console.warn("No se pudo sincronizar:", error);
        // ¿Fue por falta de internet o por otra cosa?
        var sinRed = (typeof navigator !== "undefined" && navigator.onLine === false) ||
          /fetch|network|red/i.test(String(error && error.message));
        ponerSituacion(sinRed ? "sin-conexion" : "error");
        // Si quedó algo sin subir, reintentamos más tarde.
        if (hayPendientes()) temporizadorReintento = setTimeout(sincronizar, DEMORA_REINTENTO);
      })
      .then(function () {
        enCurso = null;
        // Si alguien pidió sincronizar mientras corría esta, arrancamos otra.
        if (repetir) { repetir = false; sincronizar(); }
      });

    return enCurso;
  }

  /* ------------------------------------------------------------------
   * ciclo(intento)
   * El corazón de la sincronización (pasos 3 y 4 del encabezado).
   *   intento: cuántas veces seguidas hubo conflicto (empieza en 0).
   * Devuelve una promesa.
   * ---------------------------------------------------------------- */
  function ciclo(intento) {
    var Nube = window.Gastos.Nube;
    var Fusion = window.Gastos.Fusion;
    var Almacenamiento = window.Gastos.Almacenamiento;

    // Tope de seguridad contra un bucle de conflictos.
    if (intento > MAX_CONFLICTOS) return Promise.reject(new Error("La nube cambió demasiadas veces seguidas."));

    return Nube.cargar().then(function (remoto) {
      // Leemos la meta y el estado local RECIÉN AHORA (no antes de pedir la
      // nube), por si la persona cambió algo mientras esperábamos.
      var meta = leerMeta();
      var local = opciones.obtenerEstado();

      // Si la nube (o lo de este dispositivo) es de una versión más nueva de
      // la app, no hacemos nada: ni adoptar ni subir. Así una versión vieja
      // que quedó en caché nunca borra datos que no entiende.
      if (esMasNuevo(remoto.datos) || esMasNuevo(local)) return "desactualizada";

      // ¿Tenemos una base válida para ESTA cuenta? Si no (primera vez en
      // este dispositivo, o antes se usó otra cuenta), no sabemos qué cambió.
      var conBase = !!meta.version && meta.usuario === usuario;

      // ¿Los datos de este dispositivo son de OTRA cuenta? (se cerró sesión
      // y entró otra persona). Esos datos nunca se suben ni se mezclan.
      var deOtraCuenta = !!meta.usuario && meta.usuario !== usuario;

      // --- Caso 1: la cuenta todavía no tiene datos en la nube ---------
      if (!remoto.datos) {
        if (deOtraCuenta) {
          // Cuenta nueva en un dispositivo con datos de otra: arranca vacía.
          var vacio = Almacenamiento.estadoInicial();
          opciones.reemplazarEstado(vacio);
          return subirYAnotar(vacio, null, intento);
        }
        // Subimos lo de este dispositivo (creando la fila).
        return subirYAnotar(local, null, intento);
      }

      var remotoNormalizado = Almacenamiento.normalizar(remoto.datos);

      // --- Caso 2: no hay base -------------------------------------------
      if (!conBase) {
        // Si acá no hay nada propio, o es igual a la nube, o la persona
        // prefiere quedarse con lo de la cuenta: adoptamos la nube.
        // (Los datos de otra cuenta nunca se ofrecen para sumar.)
        if (deOtraCuenta ||
            !tieneContenido(local) ||
            Fusion.iguales(local, remotoNormalizado) ||
            !opciones.preguntarUnir()) {
          adoptar(remotoNormalizado, remoto.actualizado);
          return;
        }
        // Si quiere sumar lo de este dispositivo: unimos y subimos.
        var unido = Almacenamiento.normalizar(Fusion.unir(local, remotoNormalizado));
        opciones.reemplazarEstado(unido);
        return subirYAnotar(unido, remoto.actualizado, intento);
      }

      // --- Caso 3: la nube sigue igual que la última vez -------------------
      if (remoto.actualizado === meta.version) {
        if (!meta.pendiente) return;                       // nada que hacer
        return subirYAnotar(local, meta.version, intento); // subir lo nuevo de acá
      }

      // --- Caso 4: otro dispositivo guardó algo ---------------------------
      if (!meta.pendiente) {
        // Acá no hay cambios propios: simplemente traemos lo de la nube.
        adoptar(remotoNormalizado, remoto.actualizado);
        return;
      }
      // Cambios de los dos lados: fusionamos y subimos el resultado.
      var fusionado = Almacenamiento.normalizar(Fusion.fusionar(meta.base, local, remotoNormalizado));
      opciones.reemplazarEstado(fusionado);
      return subirYAnotar(fusionado, remoto.actualizado, intento);
    });
  }

  /* ------------------------------------------------------------------
   * adoptar(datos, version)
   * Pone los datos de la nube como estado de la app y anota que este
   * dispositivo quedó al día con esa versión.
   * ---------------------------------------------------------------- */
  function adoptar(datos, version) {
    opciones.reemplazarEstado(datos);
    guardarMeta({
      usuario: usuario,
      version: version,
      base: window.Gastos.Fusion.clonar(datos),
      pendiente: false,
    });
  }

  /* ------------------------------------------------------------------
   * subirYAnotar(datos, versionBase, intento)
   * Sube `datos` a la nube (de forma condicional) y, si sale bien, anota
   * la nueva versión y la nueva base. Si hubo conflicto, vuelve a empezar
   * el ciclo. Devuelve una promesa.
   * ---------------------------------------------------------------- */
  function subirYAnotar(datos, versionBase, intento) {
    // Copia de lo que se sube: es lo que va a quedar como base.
    var foto = window.Gastos.Fusion.clonar(datos);
    // Recordamos cuántos cambios había al empezar a subir.
    var cambiosAlEmpezar = contadorCambios;

    return window.Gastos.Nube.subir(foto, versionBase).then(function (r) {
      // Otro dispositivo guardó justo en el medio: volvemos a leer y fusionar.
      if (r.conflicto) return ciclo(intento + 1);

      // ¿La persona cambió algo mientras subíamos? Entonces lo local ya no
      // es igual a lo subido: queda pendiente para la próxima vuelta.
      var cambioEnElMedio = contadorCambios !== cambiosAlEmpezar;
      guardarMeta({
        usuario: usuario,
        version: r.version,
        base: foto,
        pendiente: cambioEnElMedio,
      });
      if (cambioEnElMedio) repetir = true;
    });
  }

  /* ------------------------------------------------------------------
   * engancharEventos()
   * Escucha los eventos del navegador que disparan una sincronización.
   * Se enganchan una sola vez (aunque se inicie sesión varias veces).
   * ---------------------------------------------------------------- */
  function engancharEventos() {
    if (eventosEnganchados) return;
    eventosEnganchados = true;

    // Volvió internet: subimos lo que haya quedado pendiente.
    window.addEventListener("online", function () { sincronizar(); });

    // La app pasa a segundo plano o vuelve a verse.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        // Se minimiza o se cierra: si hay algo sin subir, lo subimos YA
        // (sin esperar la demora), para no depender de volver a abrirla.
        if (hayPendientes()) sincronizar();
      } else {
        // Vuelve a verse: traemos lo que otro dispositivo haya cambiado.
        sincronizar();
      }
    });

    // Último aviso antes de cerrar la pestaña (algunos navegadores no
    // disparan visibilitychange en ese caso).
    window.addEventListener("pagehide", function () {
      if (hayPendientes()) sincronizar();
    });
  }

  /* ------------------------------------------------------------------
   * situacionActual()
   * Lo que muestra el indicador ahora (ver ponerSituacion).
   * ---------------------------------------------------------------- */
  function situacionActual() {
    return situacion;
  }

  /* ================================================================*/
  window.Gastos.Sincronizacion = {
    iniciar: iniciar,
    detener: detener,
    marcarCambio: marcarCambio,
    sincronizar: sincronizar,
    hayPendientes: hayPendientes,
    situacionActual: situacionActual,
    tieneContenido: tieneContenido,
  };
})();
