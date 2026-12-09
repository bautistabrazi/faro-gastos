/* ============================================================================
 * nube.js
 * ----------------------------------------------------------------------------
 * Sincronización opcional con Supabase.
 *
 * Cómo funciona, en criollo:
 *   - Si NO hay configuración (js/config.js vacío) o la página se abrió como
 *     archivo local (file://), este módulo se "apaga": disponible() devuelve
 *     false y la app corre 100% local.
 *   - Si SÍ hay configuración, la app pide iniciar sesión con email + contraseña
 *     (o crear una cuenta si todavía no existe).
 *   - Los datos se guardan como UN solo JSON por usuario en la tabla `estados`
 *     (ver supabase/schema.sql). Es simple a propósito: no hay tablas separadas.
 *
 * Este archivo NO toca el DOM. Solo habla con Supabase y con localStorage
 * (a través de Almacenamiento). La orquestación (mostrar el login, etc.) la
 * hace app.js.
 * ==========================================================================*/

(function () {
  "use strict";

  window.Gastos = window.Gastos || {};

  var cliente = null;      // el cliente de Supabase, una vez creado
  var listo = false;       // ¿ya se llamó a iniciar()?

  /* ------------------------------------------------------------------
   * disponible()
   * ¿Se puede usar la nube? Solo si:
   *   - hay url + anonKey en config.js
   *   - existe la librería de Supabase (js/vendor/supabase.js)
   *   - la página NO se abrió como archivo local (file://)
   * ---------------------------------------------------------------- */
  function disponible() {
    return diagnostico() === null;
  }

  /* ------------------------------------------------------------------
   * diagnostico()
   * Como disponible(), pero en vez de sí/no explica POR QUÉ no está
   * disponible, en un código que la pantalla (Ajustes) traduce a un
   * mensaje para la persona, sin exponer detalles técnicos:
   *   "sin-config"   -> nunca se completó js/config.js (app puramente local)
   *   "archivo-local"-> se abrió como archivo (file://), no como sitio web
   *   "sin-libreria" -> config.js está pero la librería de Supabase no cargó
   *                     (sin internet, CDN caído, etc.) — es TEMPORAL
   *   null           -> todo bien, se puede usar la nube
   * ---------------------------------------------------------------- */
  function diagnostico() {
    var cfg = window.GASTOS_CONFIG || {};
    if (!cfg.url || !cfg.anonKey) return "sin-config";
    if (window.location.protocol === "file:") return "archivo-local";
    if (typeof window.supabase === "undefined" || !window.supabase.createClient) return "sin-libreria";
    return null;
  }

  /* ------------------------------------------------------------------
   * iniciar()
   * Crea el cliente de Supabase. Hay que llamarlo una vez, al arranque,
   * y solo si disponible() dio true.
   * ---------------------------------------------------------------- */
  function iniciar() {
    if (listo) return;
    var cfg = window.GASTOS_CONFIG;
    cliente = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    listo = true;
  }

  /* ------------------------------------------------------------------
   * sesion()
   * Devuelve una promesa con la sesión actual (o null si no hay).
   * ---------------------------------------------------------------- */
  function sesion() {
    if (!cliente) return Promise.resolve(null);
    return cliente.auth.getSession().then(function (r) {
      return (r && r.data && r.data.session) || null;
    });
  }

  /* ------------------------------------------------------------------
   * emailActual()
   * El email del usuario logueado, o "" si no hay sesión.
   * ---------------------------------------------------------------- */
  function emailActual() {
    return sesion().then(function (s) {
      return (s && s.user && s.user.email) || "";
    });
  }

  /* ------------------------------------------------------------------
   * registrarse(email, password)
   * Crea una cuenta nueva. Si el proyecto de Supabase tiene "Confirm email"
   * activado, la cuenta queda creada pero SIN sesión hasta que se confirme
   * por mail (usar sesion() para saber si ya quedó logueado). Se rechaza
   * con un Error legible si el email ya existe o la contraseña es débil.
   * ---------------------------------------------------------------- */
  function registrarse(email, password) {
    if (!cliente) return Promise.reject(new Error("La nube no está configurada."));
    return cliente.auth.signUp({ email: email, password: password }).then(function (r) {
      if (r.error) throw new Error(traducirError(r.error.message));
      return true;
    });
  }

  /* ------------------------------------------------------------------
   * iniciarSesion(email, password)
   * Inicia sesión con email + contraseña. Se rechaza con un Error legible
   * si las credenciales no son válidas.
   * ---------------------------------------------------------------- */
  function iniciarSesion(email, password) {
    if (!cliente) return Promise.reject(new Error("La nube no está configurada."));
    return cliente.auth.signInWithPassword({ email: email, password: password }).then(function (r) {
      if (r.error) throw new Error(traducirError(r.error.message));
      return true;
    });
  }

  /* ------------------------------------------------------------------
   * enviarRecuperacion(email)
   * Pide a Supabase que mande un mail con un enlace para elegir una
   * contraseña nueva. El enlace vuelve a ESTA misma página; cuando se abre,
   * Supabase establece una sesión especial de "recuperación" y dispara el
   * evento PASSWORD_RECOVERY (ver alCambiarSesion, y _mostrarNuevaPassword
   * en app.js). No hace falta que el email exista de verdad: por seguridad,
   * Supabase resuelve igual aunque no exista (así nadie puede usar esto
   * para adivinar qué emails están registrados).
   * ---------------------------------------------------------------- */
  function enviarRecuperacion(email) {
    if (!cliente) return Promise.reject(new Error("La nube no está configurada."));
    var volverA = window.location.origin + window.location.pathname;
    return cliente.auth.resetPasswordForEmail(email, { redirectTo: volverA }).then(function (r) {
      if (r.error) throw new Error(traducirError(r.error.message));
      return true;
    });
  }

  /* ------------------------------------------------------------------
   * actualizarPassword(password)
   * Cambia la contraseña de la cuenta ya logueada. Se usa tanto después de
   * tocar el enlace de recuperación (sesión de recuperación) como si en el
   * futuro se agrega un "cambiar contraseña" dentro de la app ya logueada.
   * ---------------------------------------------------------------- */
  function actualizarPassword(password) {
    if (!cliente) return Promise.reject(new Error("La nube no está configurada."));
    return cliente.auth.updateUser({ password: password }).then(function (r) {
      if (r.error) throw new Error(traducirError(r.error.message));
      return true;
    });
  }

  /* ------------------------------------------------------------------
   * salir()
   * Cierra la sesión.
   * ---------------------------------------------------------------- */
  function salir() {
    if (!cliente) return Promise.resolve();
    return cliente.auth.signOut();
  }

  /* ------------------------------------------------------------------
   * alCambiarSesion(callback)
   * Llama a callback(evento, sesion) cuando el usuario entra o sale
   * (por ejemplo justo después de iniciarSesion()).
   * ---------------------------------------------------------------- */
  function alCambiarSesion(callback) {
    if (!cliente) return;
    cliente.auth.onAuthStateChange(function (evento, sesion) {
      callback(evento, sesion);
    });
  }

  /* ------------------------------------------------------------------
   * cargar()
   * Trae el JSON de datos del usuario desde la tabla `estados`.
   * Devuelve una promesa con:
   *   { datos: <objeto o null>, actualizado: <ISO o null> }
   * ---------------------------------------------------------------- */
  function cargar() {
    if (!cliente) return Promise.resolve({ datos: null, actualizado: null });
    return sesion().then(function (s) {
      if (!s) return { datos: null, actualizado: null };
      return cliente
        .from("estados")
        .select("datos, actualizado")
        .eq("user_id", s.user.id)
        .maybeSingle()
        .then(function (r) {
          if (r.error) throw new Error(r.error.message);
          if (!r.data) return { datos: null, actualizado: null };
          return { datos: r.data.datos, actualizado: r.data.actualizado };
        });
    });
  }

  /* ------------------------------------------------------------------
   * usuarioId()
   * Promesa con el id del usuario logueado, o null si no hay sesión.
   * Lo usa sincronizacion.js para no mezclar los datos de dos cuentas
   * distintas que se usaron en el mismo dispositivo.
   * ---------------------------------------------------------------- */
  function usuarioId() {
    return sesion().then(function (s) {
      return (s && s.user && s.user.id) || null;
    });
  }

  /* ------------------------------------------------------------------
   * subir(estado, versionBase)
   * Sube el JSON completo del estado, pero SOLO si la nube sigue estando
   * como este dispositivo la vio por última vez. Así nunca se pisa algo
   * que guardó otro dispositivo en el medio.
   *
   *   versionBase: el valor de la columna `actualizado` que este
   *                dispositivo leyó la última vez (o null si cree que la
   *                fila todavía no existe).
   *
   * Devuelve una promesa con:
   *   { conflicto: false, version: "<nuevo actualizado>" } -> se guardó
   *   { conflicto: true }  -> otro dispositivo guardó antes; hay que
   *                           volver a leer, fusionar y reintentar
   * Se rechaza (error) si no hay internet o Supabase devolvió un error.
   * ---------------------------------------------------------------- */
  function subir(estado, versionBase) {
    if (!cliente) return Promise.reject(new Error("Sin cliente"));
    return sesion().then(function (s) {
      if (!s) throw new Error("Sin sesión");

      // La nueva "versión" es la fecha y hora de este guardado.
      var nuevaVersion = new Date().toISOString();
      var consulta;

      if (versionBase) {
        // Actualizar la fila del usuario SOLO SI su `actualizado` sigue
        // siendo el que conocemos. Si otro dispositivo guardó en el medio,
        // el filtro no encuentra ninguna fila y no se modifica nada.
        // .select() hace que Supabase devuelva las filas que modificó.
        consulta = cliente.from("estados")
          .update({ datos: estado, actualizado: nuevaVersion })
          .eq("user_id", s.user.id)
          .eq("actualizado", versionBase)
          .select("actualizado");
      } else {
        // Creemos que la fila no existe: la creamos. Si en realidad ya
        // existía (otro dispositivo la creó), Supabase responde con el
        // error 23505 ("clave repetida") y lo tratamos como conflicto.
        consulta = cliente.from("estados")
          .insert({ user_id: s.user.id, datos: estado, actualizado: nuevaVersion })
          .select("actualizado");
      }

      return consulta.then(function (r) {
        if (r.error) {
          if (!versionBase && r.error.code === "23505") return { conflicto: true };
          throw new Error(r.error.message);
        }
        // Ninguna fila modificada = la versión ya no era la que conocíamos.
        if (!r.data || r.data.length === 0) return { conflicto: true };
        return { conflicto: false, version: r.data[0].actualizado };
      });
    });
  }

  /* ------------------------------------------------------------------
   * Auxiliar: mensajes de error más entendibles.
   * ---------------------------------------------------------------- */
  function traducirError(msg) {
    msg = String(msg || "");
    if (/rate limit|too many/i.test(msg)) return "Demasiados intentos. Esperá unos minutos.";
    if (/invalid email/i.test(msg)) return "Ese email no parece válido.";
    if (/invalid login credentials/i.test(msg)) return "Email o contraseña incorrectos.";
    if (/already registered|already.*exists/i.test(msg)) return "Ya existe una cuenta con ese email. Iniciá sesión.";
    if (/password.*(at least|should be|weak)/i.test(msg)) return "La contraseña debe tener al menos 6 caracteres.";
    if (/email not confirmed/i.test(msg)) return "Confirmá tu email (te mandamos un enlace) antes de entrar.";
    return "Algo falló. " + msg;
  }

  /* ================================================================*/
  window.Gastos.Nube = {
    disponible: disponible,
    diagnostico: diagnostico,
    iniciar: iniciar,
    sesion: sesion,
    emailActual: emailActual,
    registrarse: registrarse,
    iniciarSesion: iniciarSesion,
    enviarRecuperacion: enviarRecuperacion,
    actualizarPassword: actualizarPassword,
    salir: salir,
    alCambiarSesion: alCambiarSesion,
    cargar: cargar,
    usuarioId: usuarioId,
    subir: subir,
  };
})();
