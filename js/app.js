/* ============================================================================
 * app.js
 * ----------------------------------------------------------------------------
 * El COORDINADOR. Es el último script que se carga y el que "enciende" la app.
 *
 * Qué hace:
 *   - Guarda en memoria el estado (todos los datos) mientras la app está abierta.
 *   - Sabe qué pantalla está activa y la dibuja (delegando en los vista-*.js).
 *   - Ofrece a las pantallas un puñado de herramientas comunes:
 *       App.estado        -> los datos actuales
 *       App.guardar()     -> persiste en disco y vuelve a dibujar
 *       App.irA(nombre)   -> cambia de pantalla
 *       App.redibujar()   -> redibuja la pantalla activa
 *       App.aviso(txt)    -> muestra el mensajito flotante
 *       App.reemplazarEstado(nuevo) -> cambia TODOS los datos (importar,
 *                            borrar todo, llegada de datos de la nube)
 *
 * La sincronización con la nube la hace sincronizacion.js; acá solo se
 * le avisa de cada cambio y se muestra su indicador en la cabecera.
 *
 * Cada archivo vista-*.js se "anota" en Gastos.Vistas con un método montar().
 * ==========================================================================*/

(function () {
  "use strict";

  window.Gastos = window.Gastos || {};
  window.Gastos.Vistas = window.Gastos.Vistas || {};

  var Almacenamiento = window.Gastos.Almacenamiento;

  // Pantallas válidas y su orden. El nombre coincide con data-pantalla en el
  // HTML y con la clave dentro de Gastos.Vistas.
  var PANTALLAS = ["gastos", "diario", "ingresos", "proyeccion", "ajustes"];

  var App = {
    estado: null,            // se llena en iniciar()
    pantalla: "proyeccion",  // pantalla activa (la app abre en Proyección)

    // referencias al DOM que usamos seguido (se llenan en iniciar())
    _contenedor: null,
    _nav: null,
    _aviso: null,
    _avisoTimeoutId: null,
    _indicadorSync: null,    // el botón chiquito de la cabecera que dice si está todo subido
    _appArrancada: false,    // ¿ya se mostró la interfaz normal (no el login)?
    _redibujoDiferido: false, // ¿llegaron datos nuevos mientras la persona escribía?
    _diaDibujado: null,       // el día ("YYYY-MM-DD") en que se dibujó la pantalla por última vez

    // ¿estamos usando la nube (Supabase)? y ¿hay sesión iniciada?
    _modoNube: false,
    _sesionActiva: false,

    /* ------------------------------------------------------------------
     * iniciar()
     * Punto de entrada. Lo llama el listener de DOMContentLoaded (abajo).
     * ---------------------------------------------------------------- */
    iniciar: function () {
      this._contenedor = document.getElementById("contenido");
      this._nav = document.getElementById("nav");
      this._aviso = document.getElementById("aviso");
      this._indicadorSync = document.getElementById("sync-indicador");

      // Al volver a la app (otra pestaña, celular bloqueado): si cambió el
      // día desde el último dibujado, redibujamos para que "Hoy", el mes y
      // las fechas por defecto se actualicen.
      document.addEventListener("visibilitychange", this._alVolver.bind(this));
      // Tocar el indicador: si la app quedó vieja, recarga (así baja la
      // versión nueva); si no, fuerza una sincronización (reintento).
      var app = this;
      this._indicadorSync.addEventListener("click", function () {
        var Sincronizacion = window.Gastos.Sincronizacion;
        if (Sincronizacion.situacionActual() === "desactualizada") {
          window.location.reload();
          return;
        }
        if (app._sesionActiva) Sincronizacion.sincronizar();
      });

      // 1. Cargamos los datos locales (cache instantánea; si hay nube, después
      //    se reemplazan por los de la nube).
      this.estado = Almacenamiento.cargar();

      // 2. Nav + botón de tema (siempre).
      var self = this;
      this._nav.addEventListener("click", function (evento) {
        var boton = evento.target.closest("[data-pantalla]");
        if (boton) self.irA(boton.getAttribute("data-pantalla"));
      });
      this._temaToggle = document.getElementById("tema-toggle");
      if (this._temaToggle) {
        this._temaToggle.addEventListener("click", function () {
          window.Gastos.Tema.alternar();
          self._pintarTemaToggle();
          self.redibujar();
        });
        this._pintarTemaToggle();
        // Si el tema cambia por otro lado (Ajustes, o el sistema en modo
        // "Automático"), tema.js avisa con este evento y actualizamos el ícono.
        document.addEventListener("faro:tema", function () { self._pintarTemaToggle(); });
      }

      // 3. ¿Nube o modo local?
      var Nube = window.Gastos.Nube;
      var pidioLocal = false;
      try { pidioLocal = window.localStorage.getItem("gastos-sin-nube") === "1"; } catch (e) {}

      if (!Nube || !Nube.disponible() || pidioLocal) {
        // Modo local: arranca directo, como toda la vida.
        this._modoNube = false;
        this._arrancarApp();
        return;
      }

      // Modo nube: pedimos login antes de mostrar la app.
      this._modoNube = true;
      Nube.iniciar();
      Nube.alCambiarSesion(function (evento) {
        // PASSWORD_RECOVERY: la persona tocó el enlace de "olvidé mi
        // contraseña" que le mandamos por mail. Supabase ya le dio una
        // sesión (especial, solo sirve para esto) — en vez de entrar
        // directo a la app, le pedimos que elija la contraseña nueva.
        if (evento === "PASSWORD_RECOVERY") { self._mostrarNuevaPassword(); return; }
        if (evento === "SIGNED_IN") self._trasLogin();
        if (evento === "SIGNED_OUT") {
          self._sesionActiva = false;
          self._appArrancada = false;
          window.Gastos.Sincronizacion.detener();
          self._pintarIndicadorSync(null);
          self._mostrarLogin();
        }
      });
      Nube.sesion().then(function (s) {
        if (s) self._trasLogin();
        else self._mostrarLogin();
      });
    },

    // Pone en el botón de tema el ícono (SVG) del modo que se está viendo
    // ahora: luna si está oscuro, sol si está claro. El texto para lectores
    // de pantalla ya lo da el aria-label del botón (ver index.html).
    _pintarTemaToggle: function () {
      if (!this._temaToggle) return;
      var I = window.Gastos.Iconos;
      this._temaToggle.innerHTML = I.svg(window.Gastos.Tema.esOscuroAhora() ? "luna" : "sol", 18);
    },

    // El encabezado de las pantallas de login: isotipo + "Faro".
    _marcaLoginHTML: function () {
      return '<div class="login__marca"><span class="marca__iso" aria-hidden="true"></span>Faro</div>';
    },

    /* ------------------------------------------------------------------
     * _arrancarApp()
     * Muestra la interfaz normal (nav + pantalla). Se llama en modo local
     * directo, y en modo nube después de sincronizar.
     * ---------------------------------------------------------------- */
    _arrancarApp: function () {
      document.body.classList.remove("sin-sesion");
      this._appArrancada = true;
      this.irA("proyeccion");
    },

    /* ------------------------------------------------------------------
     * _trasLogin()
     * Hay sesión. Traemos los datos de la nube, los combinamos con lo local
     * y arrancamos la app.
     * ---------------------------------------------------------------- */
    _trasLogin: function () {
      var self = this;
      if (self._sesionActiva) return; // evitar hacerlo dos veces
      self._sesionActiva = true;

      // Mientras llegan los datos mostramos "esqueletos" (bloques grises con
      // un brillo) con la forma de la pantalla, en vez de un texto suelto.
      // El texto sigue estando, oculto, para lectores de pantalla.
      self._contenedor.innerHTML =
        '<div class="cargando" role="status">' +
          '<span class="sr-only">Sincronizando tus datos…</span>' +
          '<div class="esqueleto esqueleto--titulo" aria-hidden="true"></div>' +
          '<div class="esqueleto esqueleto--tarjeta" aria-hidden="true"></div>' +
          '<div class="esqueleto esqueleto--fila" aria-hidden="true"></div>' +
          '<div class="esqueleto esqueleto--fila" aria-hidden="true"></div>' +
          '<div class="esqueleto esqueleto--fila" aria-hidden="true"></div>' +
        '</div>';

      var Sincronizacion = window.Gastos.Sincronizacion;

      // Pedimos el id del usuario y arrancamos la sincronización con él.
      window.Gastos.Nube.usuarioId().then(function (id) {
        Sincronizacion.iniciar(id, {
          // Le damos acceso al estado de la app...
          obtenerEstado: function () { return self.estado; },
          // ...a la forma de reemplazarlo cuando llegan datos de la nube...
          reemplazarEstado: function (nuevo) { self.reemplazarEstado(nuevo, { desdeLaNube: true }); },
          // ...a la pregunta para la primera vez en un dispositivo con datos...
          preguntarUnir: function () {
            return window.confirm(
              "Este dispositivo tiene datos distintos a los de tu cuenta " +
              "(cargados sin cuenta, o de antes de esta actualización).\n\n" +
              "Aceptar: sumarlos a tu cuenta. No se pierde nada, pero puede quedar algún gasto " +
              "repetido o volver a aparecer algo que borraste en otro dispositivo.\n\n" +
              "Cancelar: usar solo los datos de tu cuenta (lo recomendable si ya venías usando " +
              "la cuenta en este dispositivo)."
            );
          },
          // ...y al indicador de la cabecera.
          alCambiarSituacion: function (situacion) { self._pintarIndicadorSync(situacion); },
        });
        // Primera sincronización: trae lo de la nube (o sube lo de acá).
        return Sincronizacion.sincronizar();
      }).then(function () {
        // Si hubo un problema, sincronizar() ya lo marcó en el indicador;
        // igual mostramos la app con lo que haya en este dispositivo.
        var s = Sincronizacion.situacionActual();
        if (s === "desactualizada") {
          self.aviso("Hay una versión nueva de Faro: tocá \u201cActualizá la app\u201d arriba.", "peligro");
        } else if (s === "sin-conexion" || s === "error") {
          self.aviso("No se pudo sincronizar. Sigo con los datos de este dispositivo.", "peligro");
        }
        self._arrancarApp();
      }).catch(function (err) {
        console.warn("No se pudo iniciar la sincronización:", err);
        self.aviso("No se pudo sincronizar. Sigo con los datos de este dispositivo.", "peligro");
        self._arrancarApp();
      });
    },

    /* ------------------------------------------------------------------
     * _mostrarLogin(modo)
     * Pantalla de inicio de sesión. Ocupa toda la pantalla y oculta la nav.
     *   modo: "entrar" (default) | "crear" (cuenta nueva) |
     *         "recuperar" (pedir el enlace para elegir otra contraseña).
     * ---------------------------------------------------------------- */
    _mostrarLogin: function (modo) {
      // Normalizamos: cualquier valor que no sea "crear" o "recuperar" cae en "entrar".
      if (modo !== "crear" && modo !== "recuperar") modo = "entrar";
      var self = this;
      document.body.classList.add("sin-sesion"); // esconde la nav (ver CSS)
      this.cerrarModal(); // por si había un modal abierto de la pantalla anterior

      // "recuperar" es una pantalla más chica (solo pide el email), así que
      // la armamos aparte para no llenar de "if (modo === ...)" el resto.
      if (modo === "recuperar") {
        this._mostrarRecuperar();
        return;
      }

      // Armamos el HTML de la pantalla. El texto y las etiquetas cambian según
      // el modo ("crear" cuenta vs. "entrar" con una existente), pero es el
      // mismo formulario (email + contraseña) en los dos casos.
      this._contenedor.innerHTML =
        '<div class="login surge">' +
          this._marcaLoginHTML() +
          '<p class="login__bajada">' + (modo === "crear"
            ? "Creá una cuenta para sincronizar tus gastos entre el celular y la compu."
            : "Iniciá sesión para sincronizar tus gastos entre el celular y la compu.") +
          '</p>' +
          '<form id="login-form" autocomplete="on">' +
            '<input type="email" id="login-email" required placeholder="tu@email.com" ' +
              'autocomplete="email" class="login__input" />' +
            // autocomplete "new-password" vs "current-password": le sugiere al
            // navegador si tiene que ofrecer generar una contraseña o autocompletar
            // una guardada.
            '<input type="password" id="login-password" required minlength="6" placeholder="Contraseña" ' +
              'autocomplete="' + (modo === "crear" ? "new-password" : "current-password") + '" ' +
              'class="login__input" />' +
            '<button type="submit" class="boton boton--primario login__boton" id="login-enviar">' +
              (modo === "crear" ? "Crear cuenta" : "Iniciar sesión") + '</button>' +
          '</form>' +
          '<p class="login__estado" id="login-estado" hidden></p>' +
          // "¿Olvidaste tu contraseña?" solo tiene sentido al INICIAR sesión
          // (al crear cuenta todavía no hay contraseña que olvidar).
          (modo === "entrar"
            ? '<button type="button" class="boton boton--fantasma login__cambiar" id="login-olvide">' +
                '¿Olvidaste tu contraseña?</button>'
            : '') +
          // Link para saltar al otro modo (crear <-> entrar) sin recargar la página.
          '<button type="button" class="boton boton--fantasma login__cambiar" id="login-cambiar-modo">' +
            (modo === "crear" ? "¿Ya tenés cuenta? Iniciá sesión" : "¿No tenés cuenta? Creá una") +
          '</button>' +
          '<button type="button" class="boton boton--fantasma login__local" id="login-sin-cuenta">' +
            'Seguir sin cuenta (solo en este dispositivo)</button>' +
        '</div>';

      // Referencias a los elementos que vamos a leer/actualizar al enviar el form.
      var form = this._contenedor.querySelector("#login-form");
      var estado = this._contenedor.querySelector("#login-estado");
      var boton = this._contenedor.querySelector("#login-enviar");
      var textoBoton = modo === "crear" ? "Crear cuenta" : "Iniciar sesión"; // para restaurar el botón si falla

      form.addEventListener("submit", function (e) {
        e.preventDefault(); // no queremos que el form recargue la página
        var email = self._contenedor.querySelector("#login-email").value.trim();
        var password = self._contenedor.querySelector("#login-password").value;
        if (!email || !password) return; // el "required" del input ya cubre esto, doble chequeo

        // Feedback visual: deshabilitamos el botón y avisamos que está en curso.
        estado.hidden = true;
        boton.disabled = true;
        boton.textContent = modo === "crear" ? "Creando…" : "Entrando…";

        // Según el modo, llamamos a una función distinta de Nube, pero el resto
        // del manejo (éxito / error) es igual para las dos.
        var Nube = window.Gastos.Nube;
        var accion = modo === "crear" ? Nube.registrarse(email, password) : Nube.iniciarSesion(email, password);

        accion.then(function () {
          // Chequeamos si ya quedamos con sesión iniciada (signInWithPassword
          // siempre la deja; signUp solo si "Confirm email" está desactivado
          // en el proyecto de Supabase).
          return Nube.sesion();
        }).then(function (s) {
          if (s) return; // hay sesión: alCambiarSesion() (en iniciar()) ya disparó _trasLogin()
          // No hay sesión: se creó la cuenta pero falta confirmar el email.
          estado.textContent = "Cuenta creada. Confirmá tu email (te mandamos un enlace) y después iniciá sesión.";
          estado.className = "login__estado login__estado--ok";
          estado.hidden = false;
          boton.disabled = false;
          boton.textContent = textoBoton;
        }).catch(function (err) {
          // Credenciales inválidas, email repetido, etc. (mensaje ya traducido
          // por traducirError() dentro de registrarse()/iniciarSesion()).
          estado.textContent = err.message || "Algo falló.";
          estado.className = "login__estado login__estado--error";
          estado.hidden = false;
          boton.disabled = false;
          boton.textContent = textoBoton;
        });
      });

      // "¿No tenés cuenta? Creá una" / "¿Ya tenés cuenta? Iniciá sesión":
      // redibuja la misma pantalla en el otro modo.
      this._contenedor.querySelector("#login-cambiar-modo").addEventListener("click", function () {
        self._mostrarLogin(modo === "crear" ? "entrar" : "crear");
      });

      // "¿Olvidaste tu contraseña?" (solo existe en modo "entrar").
      var linkOlvide = this._contenedor.querySelector("#login-olvide");
      if (linkOlvide) {
        linkOlvide.addEventListener("click", function () { self._mostrarLogin("recuperar"); });
      }

      // "Seguir sin cuenta": recuerda la elección en localStorage y recarga,
      // así iniciar() entra directo en modo local (ver más arriba).
      this._contenedor.querySelector("#login-sin-cuenta").addEventListener("click", function () {
        try { window.localStorage.setItem("gastos-sin-nube", "1"); } catch (e) {}
        window.location.reload();
      });
    },

    /* ------------------------------------------------------------------
     * _mostrarRecuperar()
     * Pantalla chica para pedir el enlace de "olvidé mi contraseña": solo
     * el email. La usa _mostrarLogin("recuperar"); no se llama directo.
     * ---------------------------------------------------------------- */
    _mostrarRecuperar: function () {
      var self = this;

      this._contenedor.innerHTML =
        '<div class="login surge">' +
          this._marcaLoginHTML() +
          '<p class="login__bajada">Te mandamos un enlace a tu email para elegir una contraseña nueva.</p>' +
          '<form id="recuperar-form" autocomplete="on">' +
            '<input type="email" id="recuperar-email" required placeholder="tu@email.com" ' +
              'autocomplete="email" class="login__input" />' +
            '<button type="submit" class="boton boton--primario login__boton" id="recuperar-enviar">' +
              'Enviarme el enlace</button>' +
          '</form>' +
          '<p class="login__estado" id="recuperar-estado" hidden></p>' +
          '<button type="button" class="boton boton--fantasma login__cambiar" id="recuperar-volver">' +
            'Volver a iniciar sesión</button>' +
        '</div>';

      var form = this._contenedor.querySelector("#recuperar-form");
      var estado = this._contenedor.querySelector("#recuperar-estado");
      var boton = this._contenedor.querySelector("#recuperar-enviar");

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var email = self._contenedor.querySelector("#recuperar-email").value.trim();
        if (!email) return;

        estado.hidden = true;
        boton.disabled = true;
        boton.textContent = "Enviando…";

        window.Gastos.Nube.enviarRecuperacion(email).then(function () {
          estado.textContent = "Listo. Si " + email + " tiene una cuenta, te va a llegar un enlace " +
            "para elegir una contraseña nueva. Abrilo en este mismo dispositivo.";
          estado.className = "login__estado login__estado--ok";
          estado.hidden = false;
          form.hidden = true; // ya se mandó; no tiene sentido dejar el form activo
        }).catch(function (err) {
          estado.textContent = err.message || "No se pudo enviar el enlace.";
          estado.className = "login__estado login__estado--error";
          estado.hidden = false;
          boton.disabled = false;
          boton.textContent = "Enviarme el enlace";
        });
      });

      this._contenedor.querySelector("#recuperar-volver").addEventListener("click", function () {
        self._mostrarLogin("entrar");
      });
    },

    /* ------------------------------------------------------------------
     * _mostrarNuevaPassword()
     * Se muestra cuando llega el evento PASSWORD_RECOVERY (la persona tocó
     * el enlace que le mandó enviarRecuperacion()). Solo pide la contraseña
     * nueva; ya hay una sesión (de recuperación) activa en ese momento.
     * ---------------------------------------------------------------- */
    _mostrarNuevaPassword: function () {
      var self = this;
      document.body.classList.add("sin-sesion");
      this.cerrarModal();

      this._contenedor.innerHTML =
        '<div class="login surge">' +
          this._marcaLoginHTML() +
          '<p class="login__bajada">Elegí una contraseña nueva para tu cuenta.</p>' +
          '<form id="nueva-password-form" autocomplete="off">' +
            '<input type="password" id="nueva-password" required minlength="6" placeholder="Contraseña nueva" ' +
              'autocomplete="new-password" class="login__input" />' +
            '<button type="submit" class="boton boton--primario login__boton" id="nueva-password-enviar">' +
              'Guardar contraseña</button>' +
          '</form>' +
          '<p class="login__estado" id="nueva-password-estado" hidden></p>' +
        '</div>';

      var form = this._contenedor.querySelector("#nueva-password-form");
      var estado = this._contenedor.querySelector("#nueva-password-estado");
      var boton = this._contenedor.querySelector("#nueva-password-enviar");

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var password = self._contenedor.querySelector("#nueva-password").value;
        if (!password) return;

        boton.disabled = true;
        boton.textContent = "Guardando…";

        window.Gastos.Nube.actualizarPassword(password).then(function () {
          // Ya quedamos logueados con la sesión de recuperación: entramos
          // directo a la app, como después de cualquier login normal.
          self.aviso("Contraseña actualizada", "ok");
          self._trasLogin();
        }).catch(function (err) {
          estado.textContent = err.message || "No se pudo actualizar la contraseña.";
          estado.className = "login__estado login__estado--error";
          estado.hidden = false;
          boton.disabled = false;
          boton.textContent = "Guardar contraseña";
        });
      });
    },

    /* ------------------------------------------------------------------
     * cerrarSesion()  -> la usa Ajustes
     * ---------------------------------------------------------------- */
    cerrarSesion: function () {
      var self = this;
      var Sincronizacion = window.Gastos.Sincronizacion;
      // Antes de salir, intentamos subir lo que haya quedado pendiente.
      Sincronizacion.sincronizar().then(function () {
        if (Sincronizacion.hayPendientes() &&
            !window.confirm("Hay cambios que todavía no se subieron a la nube (¿sin internet?). " +
              "Quedan guardados en este dispositivo y se suben la próxima vez que entres. ¿Cerrar sesión igual?")) {
          return;
        }
        Sincronizacion.detener();
        self._pintarIndicadorSync(null);
        return window.Gastos.Nube.salir().then(function () {
          self._sesionActiva = false;
          self._appArrancada = false;
          self._mostrarLogin();
        });
      });
    },

    /* ------------------------------------------------------------------
     * irA(nombre)
     * Cambia la pantalla activa y la dibuja desde cero.
     * ---------------------------------------------------------------- */
    irA: function (nombre) {
      if (PANTALLAS.indexOf(nombre) === -1) nombre = "proyeccion";
      this.pantalla = nombre;

      // marcar el botón activo en la nav
      var botones = this._nav.querySelectorAll(".nav__item");
      for (var i = 0; i < botones.length; i++) {
        var activo = botones[i].getAttribute("data-pantalla") === nombre;
        botones[i].classList.toggle("nav__item--activo", activo);
        if (activo) botones[i].setAttribute("aria-current", "page");
        else botones[i].removeAttribute("aria-current");
      }

      // dibujar (con primeraCarga = true: la pantalla recién se abre)
      this._dibujar(true);
      window.scrollTo(0, 0);
    },

    /* ------------------------------------------------------------------
     * redibujar()
     * Redibuja la pantalla activa SIN cambiar de pantalla. Se usa después
     * de modificar datos para reflejar el cambio.
     * ---------------------------------------------------------------- */
    redibujar: function () {
      this._dibujar(false);
    },

    /* ------------------------------------------------------------------
     * _dibujar(primeraCarga)
     * Función interna que comparten irA() y redibujar(): vacía la columna
     * central y le pide a la pantalla activa que se dibuje de nuevo.
     *   primeraCarga: true si la pantalla recién se abre (cierra el modal
     *                 y le avisa a la vista que arranque "de cero").
     * ---------------------------------------------------------------- */
    _dibujar: function (primeraCarga) {
      if (primeraCarga) this.cerrarModal(); // al cambiar de pantalla, cerrar modal
      this._diaDibujado = window.Gastos.Formato.hoyISO(); // ver _alVolver
      var vista = window.Gastos.Vistas[this.pantalla];
      this._contenedor.innerHTML = "";
      if (vista && typeof vista.montar === "function") {
        vista.montar(this._contenedor, { primeraCarga: primeraCarga });
      } else {
        this._contenedor.textContent = "No se encontró la pantalla “" + this.pantalla + "”.";
      }
    },

    /* ------------------------------------------------------------------
     * guardar()
     * Persiste el estado actual en el localStorage y redibuja. Si el
     * guardado falla (disco lleno, almacenamiento bloqueado), avisa.
     * ---------------------------------------------------------------- */
    guardar: function () {
      var ok = Almacenamiento.guardar(this.estado);
      if (!ok) {
        this.aviso("No se pudo guardar en este navegador", "peligro");
      }
      // Si hay sesión en la nube, anotamos el cambio como pendiente: la
      // sincronización lo sube enseguida, o cuando vuelva internet.
      if (this._modoNube && this._sesionActiva) {
        window.Gastos.Sincronizacion.marcarCambio();
      }
      this._redibujoDiferido = false; // este redibujado ya incluye lo que haya llegado
      this.redibujar();
    },

    /* ------------------------------------------------------------------
     * reemplazarEstado(nuevo, opciones)
     * Cambia TODOS los datos de la app por `nuevo`, los guarda en este
     * dispositivo y redibuja.
     *
     * Ojo: no reemplaza el OBJETO this.estado, sino su CONTENIDO. Las
     * pantallas guardan una referencia a this.estado cuando se dibujan
     * (por ejemplo, el formulario de Gastos); si cambiáramos el objeto,
     * un formulario abierto seguiría escribiendo en el viejo y el gasto
     * se perdería.
     *
     *   opciones.desdeLaNube: true si los datos llegaron de otro
     *     dispositivo. En ese caso NO se marca como cambio pendiente (no
     *     hay nada nuevo para subir) y, si la persona está escribiendo en
     *     un formulario, no se redibuja hasta que guarde, para no borrarle
     *     lo que está tipeando.
     * ---------------------------------------------------------------- */
    reemplazarEstado: function (nuevo, opciones) {
      var desdeLaNube = !!(opciones && opciones.desdeLaNube);
      var Fusion = window.Gastos.Fusion;

      // Si llegó de la nube y es igual a lo que ya tenemos, no hay nada que hacer.
      if (desdeLaNube && Fusion.iguales(this.estado, nuevo)) return;

      var estado = this.estado;
      // Borramos todas las claves del objeto actual...
      Object.keys(estado).forEach(function (clave) { delete estado[clave]; });
      // ...y copiamos las del nuevo (una copia, para no compartir objetos).
      var copia = Fusion.clonar(nuevo);
      Object.keys(copia).forEach(function (clave) { estado[clave] = copia[clave]; });

      if (!desdeLaNube) {
        // Cambio hecho por la persona (importar, borrar todo): se guarda,
        // se marca como pendiente y se redibuja, como cualquier cambio.
        this.guardar();
        return;
      }

      // Llegó de la nube: solo se guarda en este dispositivo.
      if (!Almacenamiento.guardar(estado)) this.aviso("No se pudo guardar en este navegador", "peligro");
      if (!this._appArrancada) return; // todavía en la pantalla de carga: se dibuja al arrancar

      if (this._estaEscribiendo()) {
        // Hay un campo con el foco: esperamos a que termine.
        this._redibujoDiferido = true;
        this.aviso("Llegaron cambios de otro dispositivo");
      } else {
        this.redibujar();
      }
    },

    /* ------------------------------------------------------------------
     * _alVolver()
     * Se llama cuando la pestaña cambia de visible a oculta o al revés.
     * Si quedó visible y la pantalla se dibujó otro día (la app estuvo
     * abierta pasada la medianoche), la redibujamos. Si la persona está
     * escribiendo, no la interrumpimos: los formularios igual toman el
     * hoy de ahora al guardar (ver Formato.fechaDelCampo).
     * ---------------------------------------------------------------- */
    _alVolver: function () {
      if (document.visibilityState !== "visible") return;
      if (!this._appArrancada || this._diaDibujado === window.Gastos.Formato.hoyISO()) return;
      if (this._estaEscribiendo()) return;
      this.redibujar();
    },

    /* ------------------------------------------------------------------
     * _estaEscribiendo()
     * ¿Tiene el foco un campo de texto, número o lista dentro de la
     * pantalla? (para no redibujar justo mientras la persona escribe).
     * ---------------------------------------------------------------- */
    _estaEscribiendo: function () {
      var activo = document.activeElement;
      if (!activo || !this._contenedor.contains(activo)) return false;
      return /^(INPUT|TEXTAREA|SELECT)$/.test(activo.tagName);
    },

    /* ------------------------------------------------------------------
     * _pintarIndicadorSync(situacion)
     * Actualiza el botón chiquito de la cabecera que dice si los datos
     * están subidos. Con situacion = null lo esconde (modo local o sin
     * sesión). Ver los valores posibles en sincronizacion.js.
     * ---------------------------------------------------------------- */
    _pintarIndicadorSync: function (situacion) {
      var el = this._indicadorSync;
      if (!el) return;
      if (!situacion) { el.hidden = true; return; }

      // Texto e ícono de cada situación.
      var TEXTOS = {
        "sincronizado": { texto: "Guardado", icono: "nubeOk" },
        "pendiente": { texto: "Guardando…", icono: "nube" },
        "sincronizando": { texto: "Guardando…", icono: "nube" },
        "sin-conexion": { texto: "Sin conexión", icono: "nubeNo" },
        "error": { texto: "No se pudo subir", icono: "nubeNo" },
        "desactualizada": { texto: "Actualizá la app", icono: "nubeNo" },
      };
      var info = TEXTOS[situacion] || TEXTOS.pendiente;

      el.hidden = false;
      el.className = "sync-indicador sync-indicador--" + situacion;
      el.innerHTML = window.Gastos.Iconos.svg(info.icono, 16) +
        '<span class="sync-indicador__texto">' + info.texto + '</span>';
      // El texto largo, para el tooltip y los lectores de pantalla.
      var detalle = situacion === "sincronizado"
        ? "Todo está guardado en la nube."
        : situacion === "sin-conexion"
          ? "Sin internet. Tus cambios quedan guardados acá y se suben solos al volver la conexión."
          : situacion === "error"
            ? "No se pudo subir a la nube. Tocá para reintentar."
            : situacion === "desactualizada"
              ? "Tus datos se guardaron con una versión más nueva de Faro. Tocá para actualizar; mientras tanto no se sube nada."
              : "Subiendo tus cambios a la nube…";
      el.title = detalle;
      el.setAttribute("aria-label", detalle);
    },

    // ¿En qué modo está la sincronización? Lo usa Ajustes para mostrar el estado.
    infoSync: function () {
      if (!this._modoNube) {
        var pidioLocal = false;
        try { pidioLocal = window.localStorage.getItem("gastos-sin-nube") === "1"; } catch (e) {}
        return { modo: pidioLocal ? "local-elegido" : "local" };
      }
      return { modo: this._sesionActiva ? "nube" : "nube-sin-sesion" };
    },

    // Reactivar la sincronización (si antes se eligió "seguir sin cuenta").
    activarSync: function () {
      try { window.localStorage.removeItem("gastos-sin-nube"); } catch (e) {}
      window.location.reload();
    },

    /* ------------------------------------------------------------------
     * aviso(texto, tipo)
     * Muestra el mensajito flotante abajo y lo esconde solo a los 2,5 s.
     *   tipo: undefined (neutro) | "ok" | "peligro"
     * ---------------------------------------------------------------- */
    aviso: function (texto, tipo) {
      var el = this._aviso;
      el.textContent = texto;
      el.className = "aviso" + (tipo ? " aviso--" + tipo : "");
      el.hidden = false;

      // reiniciamos la animación de entrada
      el.style.animation = "none";
      void el.offsetWidth;      // forzar "reflow" para que la animación reinicie
      el.style.animation = "";

      clearTimeout(this._avisoTimeoutId);
      this._avisoTimeoutId = setTimeout(function () { el.hidden = true; }, 2500);
    },

    /* ------------------------------------------------------------------
     * modal(titulo, htmlContenido)
     * Abre una ventana centrada por encima de todo. Se cierra con la X, con
     * un clic en el fondo oscuro o con la tecla Escape.
     *   htmlContenido: string de HTML (¡ya escapado por quien llama!)
     * Devuelve el elemento del modal, para poder buscar adentro sus
     * botones y campos y engancharles eventos.
     * ---------------------------------------------------------------- */
    modal: function (titulo, htmlContenido) {
      this.cerrarModal(); // por las dudas, cerramos cualquiera anterior

      var self = this;
      var fondo = document.createElement("div");
      fondo.className = "modal";
      fondo.innerHTML =
        '<div class="modal__panel" role="dialog" aria-modal="true" aria-label="' +
          String(titulo).replace(/"/g, "&quot;") + '">' +
          '<div class="modal__cabeza">' +
            '<h2 class="modal__titulo">' + titulo + '</h2>' +
            '<button type="button" class="boton-icono modal__cerrar" aria-label="Cerrar">' +
              window.Gastos.Iconos.svg("cerrar", 20) + '</button>' +
          '</div>' +
          '<div class="modal__cuerpo">' + htmlContenido + '</div>' +
        '</div>';

      fondo.addEventListener("click", function (e) {
        // clic en el fondo (no en el panel) o en la X => cerrar
        if (e.target === fondo || e.target.closest(".modal__cerrar")) self.cerrarModal();
      });

      this._modal = fondo;
      this._modalEsc = function (e) { if (e.key === "Escape") self.cerrarModal(); };
      document.addEventListener("keydown", this._modalEsc);

      document.body.appendChild(fondo);
      document.body.style.overflow = "hidden"; // que no scrollee el fondo
      return fondo; // para que quien lo abre pueda engancharle eventos
    },

    /* ------------------------------------------------------------------
     * cerrarModal()
     * Cierra el modal abierto (si hay) y deja de escuchar la tecla Escape.
     * ---------------------------------------------------------------- */
    cerrarModal: function () {
      if (this._modalEsc) {
        document.removeEventListener("keydown", this._modalEsc);
        this._modalEsc = null;
      }
      if (this._modal && this._modal.parentNode) {
        this._modal.parentNode.removeChild(this._modal);
      }
      this._modal = null;
      document.body.style.overflow = "";
    },

    /* ------------------------------------------------------------------
     * formatearInputMonto(input)
     * Reescribe el valor de un <input type="text"> de monto poniéndole los
     * puntos de miles mientras se tipea, y trata de dejar el cursor donde
     * estaba. Lo usan las pantallas Gastos e Ingresos.
     * ---------------------------------------------------------------- */
    formatearInputMonto: function (input) {
      var F = window.Gastos.Formato;
      // Lo que hay escrito ahora, tal cual (por ejemplo "45000").
      var crudo = input.value;
      // Dónde está el cursor (si el navegador no lo informa, al final).
      var caret = input.selectionStart == null ? crudo.length : input.selectionStart;
      // Cuántos DÍGITOS hay antes del cursor. Contamos dígitos y no
      // caracteres porque los puntos de miles se van a mover de lugar.
      var digitosAntes = crudo.slice(0, caret).replace(/\D/g, "").length;

      // El texto con los puntos puestos ("45.000").
      var fmt = F.miles(crudo);
      // Si ya estaba bien escrito, no tocamos nada (así el cursor no salta).
      if (fmt === crudo) return;
      input.value = fmt;

      // Buscamos en el texto nuevo la posición que deja la MISMA cantidad
      // de dígitos antes del cursor: avanzamos carácter por carácter
      // contando dígitos hasta llegar a digitosAntes.
      var pos = 0, vistos = 0;
      while (pos < fmt.length && vistos < digitosAntes) {
        if (fmt.charAt(pos) >= "0" && fmt.charAt(pos) <= "9") vistos++;
        pos++;
      }
      // Ponemos el cursor ahí (algunos navegadores no lo permiten en ciertos
      // tipos de campo; en ese caso, no pasa nada grave).
      try { input.setSelectionRange(pos, pos); } catch (e) { /* algunos navegadores */ }
    },
  };

  window.Gastos.App = App;

  // Arrancamos cuando el HTML terminó de parsearse.
  document.addEventListener("DOMContentLoaded", function () {
    App.iniciar();
  });
})();
