# Faro · Control de gastos

Registro personal de gastos. Cargás cada consumo (pago único, en cuotas o gasto
fijo), tu sueldo y demás ingresos, y en la pantalla **Proyección** ves cuánto
tenés que pagar mes a mes y cuánto te queda este mes después de pagar todo.

HTML, CSS y JavaScript puro, sin framework ni paso de compilación. Funciona de
dos maneras:

- **Local (por defecto):** abrís `index.html` y listo. Los datos viven solo en
  ese navegador. No hay servidor ni cuenta.
- **Con sincronización (opcional):** si completás `js/config.js` con un proyecto
  de Supabase, la app pide iniciar sesión con tu email y sincroniza los datos
  entre el celular y la compu. Ver *"Publicar en internet"* más abajo.

> El nombre del proyecto es **Faro**; la carpeta en disco quedó como `Gastos`.
> Podés renombrarla sin problema (todas las rutas internas son relativas).

---

## Cómo se usa

1. Abrí `index.html` haciendo doble clic (se abre en tu navegador).
2. En **Gastos** cargás lo que compraste. El registro muestra los **últimos 3**;
   "Ver los N gastos" abre la lista completa, y el buscador filtra sobre todos.
   Al **editar** un gasto en cuotas ves cuánto llevás pagado y cuánto falta.
   Al **agregar** uno en cuotas, si ya la venías pagando antes de usar Faro,
   completá "¿Ya pagaste alguna?" y la fecha de compra se calcula sola.
   Botones de cada fila:
   - **Duplicar** (dos hojas): copia el gasto al formulario con la fecha de
     hoy, para cargar rápido una compra que se repite.
   - **Adelantar cuotas** (flechas dobles, solo en cuotas): adelantás algunas
     cuotas o cancelás el saldo. Se pagan este mes y el plan termina antes.
     Desde la misma ventana se deshace un adelanto.
   - **Cambiar monto** (calendario, solo en fijos): "desde marzo sale $X".
     Los meses anteriores no cambian.
   - **Marcar como pagado** (tilde, solo en compras de un pago "sin pagar").

   Dos opciones del formulario:
   - **"¿Ya lo pagaste?"** (solo en "Único"): marcá "Todavía no" para algo que
     debés, como el arreglo del mecánico. La fila muestra "Sin pagar" y en la
     Proyección "Este mes" dice cuánto te falta pagar.
   - **"¿Cuándo lo pagás?"** (en "Más opciones"): "Este mes" o "El mes que
     viene". Con tarjeta de crédito, lo que comprás hoy llega en el resumen
     del mes siguiente: cargás la fecha real de compra y elegís "El mes que
     viene". Al elegir una tarjeta se marca solo, pero lo podés cambiar. Los
     gastos cargados antes de esta opción no se mueven.
3. En **Diario** anotás lo del día a día (café, súper, nafta) en dos toques:
   el monto y la categoría (con botones). La descripción es opcional; la
   fecha (hoy) y la moneda están en "Más opciones". Ves el total del mes, lo
   de hoy, el promedio por día y la lista agrupada por día ("Hoy", "Ayer",
   "Lunes 7"), y con ‹ › te movés entre meses. Estos gastos no tienen cuotas
   ni tarjeta: se cuentan en el mes de su fecha.
4. En **Ingresos** cargás el sueldo y cualquier otra entrada de plata. Los
   ingresos fijos también tienen **Cambiar monto** (para un aumento).
5. En **Proyección** mirás lo que viene mes a mes. La idea es ver pocos
   números y abrir el resto con un toque:
   - **"Este mes"**: la cifra grande es lo que **te queda** (ingresos − gastos);
     sin ingresos, lo que pagás. Debajo, una sola barra con lo
     **Comprometido** (fijos, cuotas y compras de la pantalla Gastos) y lo del
     **Día a día** (pantalla Diario), y esos dos montos. **"Ver detalle"** abre
     las cuentas completas con porcentajes, los dólares, cuántos consumos hay,
     el mes más pesado que viene y la lista de consumos.
   - **Dólares, una sola regla**: si cargaste la cotización en Ajustes, todas
     las cifras están en pesos con los dólares sumados. Si no, las cifras son
     solo en pesos y un aviso chico te dice que hay dólares aparte.
   - **"Este mes, por tarjeta"**: cuánto pagás con cada tarjeta este mes (solo
     si algún consumo del mes tiene tarjeta). **Tocá una tarjeta** para ver sus
     consumos del mes y lo que viene con ella en los próximos 3 meses.
   - **"Cuotas pendientes"**: el total que te falta pagar sumando todas las
     cuotas (los gastos fijos no cuentan como deuda: se pueden cancelar).
   - **"Lo que viene"**: un número por mes, lo que te queda (con ingresos) o lo
     que pagás (sin ingresos). Tiene un filtro de horizonte (**6 meses / 1 año
     / 2 años / Todo**). Tocás un mes para ver cuánto pagás y el desglose; la
     **cuota** de cada consumo se ve como un recuadro ("cuota 3/12"). Al final
     del desglose, "Día a día · N gastos" lleva a la pantalla Diario.
   - Los meses futuros solo tienen lo real (no el día a día). El interruptor
     **"Sumar el día a día estimado"** le suma a cada mes tu promedio de los
     últimos meses completos, para ver una cifra más realista. La elección se
     recuerda en ese navegador.
   - Al final, **"Meses anteriores"**: los últimos 6 meses ya pasados con lo
     que pagaste en cada uno, dividido en comprometido y día a día.
6. En **Ajustes** administrás tarjetas y categorías, cargás (si querés) la
   **cotización del dólar**, elegís el tema y **descargás un respaldo**. Con
   una cotización cargada, la Proyección suma los dólares en pesos para darte
   un total ("Todo en pesos: te quedan $X"), sin dejar de mostrarlos aparte.

> **Importante (modo local):** los datos viven en *este* navegador y *esta*
> compu. Si limpiás los datos del navegador, cambiás de máquina o de navegador,
> se pierden. Conviene entrar cada tanto a **Ajustes → Exportar respaldo**.
> Con la sincronización activada esto deja de ser un problema, pero un respaldo
> nunca está de más.

---

## Los tres tipos de gasto

| Tipo         | Qué significa                                                        | Qué ponés en "Monto"        |
|--------------|---------------------------------------------------------------------|-----------------------------|
| **Único**    | Se paga una sola vez, el mes de la compra.                          | El precio total.            |
| **En cuotas**| Se paga en varios meses iguales, arrancando el mes de la compra.   | El valor de **una** cuota.  |
| **Fijo**     | Se paga todos los meses (un servicio, una suscripción).            | El valor mensual.           |

- En **cuotas**, aparece un campo para la cantidad de cuotas y, debajo del monto,
  una ayuda te muestra el total ("= $540.000 en total").
- En **fijo**, podés poner una fecha "hasta" (opcional) si sabés cuándo se corta.

Un **ingreso** es más simple: solo puede ser **Una vez** (un aguinaldo, una venta
puntual) o **Todos los meses** (el sueldo), y no tiene cuotas ni medio de pago.

---

## Estructura de archivos

```
Gastos/
├── index.html               Punto de entrada. Carga los CSS y los JS en orden.
├── manifest.webmanifest      Datos para instalarla como app en el celular.
├── sw.js                     Service Worker: cache offline (ver js/registro-sw.js).
├── vercel.json               Config del hosting (cache de js/css sin guardar).
├── .vercelignore             Lo que NO se publica (la carpeta tests/).
├── .gitignore
├── README.md                 Este archivo.
│
├── supabase/
│   └── schema.sql            SQL para crear la tabla de sincronización.
│
├── tests/                    PRUEBAS AUTOMÁTICAS (se corren con `node --test`)
│   ├── preparar.js           Carga la lógica de js/ dentro de Node.
│   ├── nucleo.test.js        Cálculos: cuotas, adelantos, fijos, proyección…
│   ├── fusion.test.js        Cómo se juntan datos de dos dispositivos.
│   └── sincronizacion.test.js  Sincronización con una nube simulada.
│
├── assets/
│   ├── icono.svg             Ícono de la app (un faro). Favicon y manifest.
│   ├── icono-maskable.svg    Misma imagen, a sangre completa, para Android/iOS
│   │                         (ver PNGs derivados abajo).
│   ├── icono-192.png / icono-512.png                    PNGs del ícono normal.
│   ├── icono-maskable-192.png / icono-maskable-512.png  PNGs "maskable".
│   └── apple-touch-icon.png  Ícono para "Agregar a inicio" en iPhone.
│
├── css/                      ESTILOS  (se cargan en este orden)
│   ├── base.css             Variables de color/tipografía (los "tokens"),
│   │                        tema claro/oscuro, reset. Para cambiar el look,
│   │                        casi siempre se toca acá.
│   ├── componentes.css      Las piezas: botones, formularios, el selector
│   │                        Único/Cuotas/Fijo, las filas de la lista, el
│   │                        buscador, la tarjeta "Este mes", la lista de
│   │                        proyección, el aviso flotante y el modal.
│   └── layout.css           La estructura general: cabecera, navegación
│                            (barra abajo en el celular), la columna central.
│
└── js/                      LÓGICA  (se cargan en este orden)
    ├── tema-inicial.js       Se carga en <head>: aplica el tema ANTES de
    │                         pintar, para que no parpadee. Aparte de tema.js
    │                         para no necesitar 'unsafe-inline' en el CSP.
    ├── config.js             Claves de Supabase. Vacío = modo 100% local.
    ├── vendor/
    │   └── supabase.js       Cliente de Supabase, alojado acá (no por CDN).
    ├── formato.js            Formatea plata, fechas y texto. Parsea montos.
    ├── nucleo.js             EL CEREBRO. Todos los cálculos: en qué meses
    │                         impacta cada gasto/ingreso, la proyección, el
    │                         balance del mes (te queda), el progreso y la deuda
    │                         de las cuotas. No toca la pantalla.
    ├── almacenamiento.js     Guardado LOCAL (localStorage). Cargar, guardar,
    │                         exportar e importar respaldos, y "sanear" datos.
    ├── fusion.js             Junta los datos de este dispositivo con los de la
    │                         nube sin perder nada (fusión de tres vías). Puro.
    ├── tema.js               Tema claro / oscuro / automático.
    ├── nube.js               Habla con Supabase (OPCIONAL): login por email +
    │                         traer el JSON y subirlo de forma condicional.
    ├── sincronizacion.js     Decide cuándo subir y cuándo bajar, marca los
    │                         cambios pendientes y fusiona si hubo cambios en
    │                         dos dispositivos. Maneja el indicador "Guardado".
    ├── dialogos.js           Ventanas de acciones puntuales: adelantar cuotas
    │                         y cambiar el monto de un fijo desde un mes.
    ├── vista-gastos.js       Pantalla "Gastos": alta rápida + registro + buscador.
    ├── vista-diario.js       Pantalla "Diario": gastos del día a día, agrupados por día.
    ├── vista-ingresos.js     Pantalla "Ingresos": alta rápida + lista.
    ├── vista-proyeccion.js   Pantalla "Proyección": tarjeta "Este mes" + deuda
    │                         + lista de meses + desglose (con modal si son muchos).
    ├── vista-ajustes.js      Pantalla "Ajustes".
    ├── app.js                EL COORDINADOR. Se carga último. Estado en memoria,
    │                         login (si hay nube), navegación, modal, y las
    │                         herramientas comunes para las pantallas.
    └── registro-sw.js        Instala el Service Worker (sw.js) para que la
                              app se pueda usar offline e instalar.
```

### Cómo se conecta todo

- Todo cuelga de un único objeto global: `window.Gastos`.
  - `Gastos.Formato`, `Gastos.Nucleo`, `Gastos.Almacenamiento`, `Gastos.Tema`
  - `Gastos.Fusion`, `Gastos.Nube`, `Gastos.Sincronizacion`, `Gastos.Dialogos`
  - `Gastos.App` — el coordinador
  - `Gastos.Vistas.gastos` / `.ingresos` / `.proyeccion` / `.ajustes` — cada pantalla
- Cada pantalla expone un método `montar(contenedor, ctx)` que:
  1. arma el HTML y lo mete en la columna central,
  2. engancha los eventos (clics, envío de formularios).
- Cuando algo cambia (agregás un gasto, borrás) se llama a
  `Gastos.App.guardar()`, que **persiste** en el navegador, **avisa a la
  sincronización** (si hay nube) y **vuelve a dibujar** la pantalla activa
  (`Gastos.App.redibujar()`).
- Para cambiar TODOS los datos de una vez (importar un respaldo, borrar todo,
  datos que llegan de otro dispositivo) se usa `Gastos.App.reemplazarEstado()`.
  Cambia el *contenido* del objeto `App.estado`, no el objeto: así un
  formulario abierto sigue escribiendo en el lugar correcto.

### El modelo de datos (lo que se guarda)

Una sola clave en `localStorage`: **`gastos-app-v1`** (el nombre de la clave no
cambió; adentro `version` es **4**: la 2 agregó los ingresos, la 3 los
adelantos, los cambios de monto y la cotización, la 4 los gastos diarios). Forma:

```js
{
  version: 4,
  cotizacion: { valor, fecha } | null,        // pesos por dólar (opcional)
  medios: [ { id, nombre, color } ],          // tarjetas / medios de pago
  categorias: [ { id, nombre } ],             // categorías de gastos
  categoriasIngreso: [ { id, nombre } ],      // categorías de ingresos
  gastos: [
    {
      id, descripcion, monto, moneda,          // "ARS" | "USD"
      tipo,                                     // "unico" | "cuotas" | "fijo"
      fecha,                                    // "YYYY-MM-DD"
      cuotas,                                   // solo tipo "cuotas"
      adelantos: [ { mes, cantidad } ],         // solo "cuotas", opcional
      hasta,                                    // solo tipo "fijo" (opcional, "YYYY-MM")
      cambios: [ { desde, monto } ],            // solo "fijo", opcional
      medioId, categoriaId,                     // opcionales (pueden ser null)
      pagaMesSiguiente: true,                   // opcional: se empieza a pagar el mes siguiente
      pendiente: true                           // opcional, solo "unico": todavía no se pagó
    }
  ],
  ingresos: [
    {
      id, descripcion, monto, moneda,          // "ARS" | "USD"
      tipo,                                     // "unico" | "fijo"
      fecha,                                    // "YYYY-MM-DD"
      hasta,                                    // solo tipo "fijo" (opcional, "YYYY-MM")
      cambios: [ { desde, monto } ],            // solo "fijo", opcional
      categoriaId                               // opcional (puede ser null)
    }
  ],
  diarios: [                                    // gastos del día a día
    {
      id, monto, moneda,                        // "ARS" | "USD"
      fecha,                                    // "YYYY-MM-DD"
      descripcion,                              // puede ser ""
      categoriaId                               // usa las categorías de gastos (o null)
    }
  ]
}
```

Los respaldos viejos (sin `ingresos`, `categoriasIngreso`, `adelantos`,
`cambios`, `cotizacion` ni `diarios`) se abren igual: `normalizar()` les completa lo que
falta.

- **Adelantos:** `{ mes: "2026-10", cantidad: 3 }` = en octubre se adelantaron
  3 cuotas. Son siempre las ÚLTIMAS del plan: se pagan ese mes junto con la
  cuota normal y el plan termina 3 meses antes.
- **Cambios de monto:** `{ desde: "2027-03", monto: 52000 }` = desde marzo
  2027 el fijo vale $52.000. Antes vale `monto`.

El tema se guarda aparte, en la clave `gastos-tema` (`"auto"` / `"claro"` /
`"oscuro"`), porque es una preferencia del dispositivo, no un dato para respaldar.

**Con sincronización**, ese mismo JSON se guarda además en Supabase, en la tabla
`estados` (columna `datos jsonb`), una fila por usuario. Cómo se evita perder
datos (ver `js/sincronizacion.js`):

- Cada cambio queda marcado como **pendiente** en la clave `gastos-sync` del
  localStorage hasta que llega a la nube. Esa clave también guarda la
  **base**: la última versión que este dispositivo vio en la nube.
- La subida es **condicional**: solo guarda si la columna `actualizado` sigue
  siendo la que este dispositivo leyó. Si otro dispositivo guardó en el medio,
  se vuelve a leer, se **fusionan** las dos versiones (`js/fusion.js`) y se
  reintenta. En la fusión, lo agregado en cada lado se conserva y, si un lado
  borró algo que el otro editó, gana la edición.
- Se sincroniza ~1 s después de cada cambio, al volver a la app, al
  minimizarla o cerrarla, cuando vuelve internet y 30 s después de un error.
- El indicador de la cabecera dice si está todo **Guardado**, si está
  **Sin conexión** (los cambios quedan acá y se suben solos) o si **No se pudo
  subir** (tocándolo se reintenta).
- La primera vez que se entra con una cuenta en un dispositivo que ya tenía
  datos propios, se pregunta si sumarlos a la cuenta o usar solo los de la
  cuenta.

---

## Si algo falla

1. **Abrí la consola del navegador**: tecla `F12` → pestaña *Console*. Los errores
   aparecen ahí en rojo, con el archivo y la línea.
2. **Corré las pruebas automáticas**: desde la carpeta del proyecto,
   `node --test` (hace falta tener Node.js instalado; no hay que instalar nada
   más). Si algo de los cálculos o de la sincronización se rompió, te dice qué.
3. Los archivos de lógica (`formato.js`, `nucleo.js`, `fusion.js`) son
   **funciones puras**: les das datos y devuelven datos. Son los más fáciles de
   probar sueltos desde la consola, por ejemplo:
   ```js
   Gastos.Nucleo.impactoEnMes({ tipo:"cuotas", monto:1000, cuotas:3, fecha:"2026-01-10" }, "2026-02")
   // -> 1000
   ```
4. **Después de editar un CSS o un JS**, el navegador puede seguir usando la
   versión vieja de la caché. Subí el número de `?v=21` a `?v=22` (etc.) en
   `index.html` y en la lista `PRECARGA` de `sw.js`, y subí también
   `CACHE_VERSION` en `sw.js`. Para probar en tu compu alcanza con `Ctrl + F5`.
5. Si los datos quedaron raros, **exportá un respaldo primero** y después probá
   *Ajustes → Borrar todo*. Podés volver a importar el respaldo.
6. Ver los datos crudos: consola → `JSON.parse(localStorage.getItem("gastos-app-v1"))`.
7. **"Actualizá la app" en la cabecera**: los datos de tu cuenta los guardó una
   versión más nueva de Faro que la que tenés abierta (por ejemplo, un celular
   con la app vieja en caché). Mientras se vea ese aviso no se sube nada, para
   no borrar datos que esta versión no entiende. Tocalo para recargar.
8. **Validaciones al cargar**: no se aceptan montos de más de 10.000 millones
   ni fechas imposibles (años de 5 cifras, 31 de febrero); la app avisa en vez
   de guardarlos.

---

## Publicar en internet (GitHub + Supabase + Vercel)

Esto es para poder probar la app desde el celular y la compu con **los mismos
datos**. Es modo testeo: funciona, pero no está pulido para "producción" de
verdad.

### 1) Subir el código a GitHub

El repo ya está listo (con `git init` y un primer commit). Falta conectarlo a
GitHub:

```bash
# creá un repo vacío en github.com (por ejemplo: faro-gastos), y después:
git remote add origin https://github.com/TU-USUARIO/faro-gastos.git
git branch -M main
git push -u origin main
```

> Podés hacerlo **privado**. La `anon key` de Supabase que va en `js/config.js`
> es pública igual (la protege el Row Level Security), pero si el repo es privado
> te quedás más tranquilo.

### 2) Crear el proyecto de Supabase

1. Entrá a [supabase.com](https://supabase.com) → **New project**. Elegí una
   región cercana (por ejemplo *South America (São Paulo)*).
2. Cuando esté listo: **SQL Editor → New query**, pegá todo el contenido de
   `supabase/schema.sql` y **Run**.
3. **Project Settings → API**: copiá
   - **Project URL** → va en `js/config.js` como `url`
   - **anon / public key** → va en `js/config.js` como `anonKey`
4. **Authentication → URL Configuration**:
   - *Site URL:* `https://TU-APP.vercel.app` (lo vas a saber después del paso 3)
   - *Redirect URLs:* `https://TU-APP.vercel.app/**`
5. Editá `js/config.js`, poné los dos valores, y `git commit -am "config" && git push`.

### 3) Hostear en Vercel

1. Entrá a [vercel.com](https://vercel.com) con tu cuenta de GitHub.
2. **Add New → Project** → elegí el repo `faro-gastos`.
3. **Framework Preset: Other**. No hace falta build command ni output directory
   (es un sitio estático). **Deploy**.
4. Te queda una URL tipo `https://faro-gastos.vercel.app`. Ponela en el paso 2.4
   de Supabase (Site URL y Redirect URLs) si todavía no lo hiciste.

Cada `git push` a `main` vuelve a desplegar solo.

### 4) Probar

- Abrí la URL de Vercel en la compu. Te pide email + contraseña → "¿No tenés
  cuenta? Creá una" → entrás.
- Abrí la misma URL en el celular, iniciá sesión con el mismo email y
  contraseña → ves los mismos datos.
- En el celular, "Agregar a la pantalla de inicio" para que quede como una app
  (ver *"Instalarla en el celular"* más abajo).

### Volver a modo local

En **Ajustes → Sincronización → "Seguir sin cuenta"**, o dejá `js/config.js`
vacío otra vez.

---

## Instalarla en el celular (PWA)

Faro es una **PWA** (Progressive Web App): se instala directo desde el
navegador, sin pasar por App Store ni Play Store, sin aprobación de nadie y
sin costo. Una vez instalada, anda offline (muestra los últimos datos que
haya podido cargar) y abre en pantalla completa, como cualquier app.

Requiere que esté servida por https (Vercel cumple esto); no funciona
abriendo `index.html` como archivo local.

- **Android (Chrome):** entrás a la URL → aparece un cartel "Agregar a la
  pantalla de inicio" (o Menú ⋮ → "Instalar app" / "Agregar a pantalla de inicio").
- **iPhone (Safari):** entrás a la URL → botón compartir (el cuadradito con la
  flecha) → "Agregar a pantalla de inicio". Safari no ofrece instalar PWAs desde
  otro navegador (Chrome/Firefox en iOS) ni un cartel automático: este paso es
  siempre manual.

Qué hace posible esto (por si hay que tocarlo):
- `manifest.webmanifest` — nombre, ícono e ícono "maskable" (se adapta a la
  forma que le pida Android), color de fondo, `display: standalone`.
- `sw.js` + `js/registro-sw.js` — el Service Worker: cachea la app la primera
  vez que se abre y la sirve desde ahí si después no hay conexión. Los pedidos
  a Supabase nunca se cachean (siempre van a internet, tal cual).
- `assets/apple-touch-icon.png` — ícono específico para iOS (Safari no lee el
  manifest para esto).

**¿Y publicarla en las tiendas (App Store / Play Store)?** Es un paso aparte,
no obligatorio: significa empaquetar esta misma web con **Capacitor** (o un
TWA para solo Android) y sí pasar por la revisión de Apple/Google (cuenta de
Apple Developer $99/año + Google Play ~$25 única vez). No hace falta para que
la app se pueda instalar y usar hoy — la PWA ya cubre eso.

---

## Seguridad

- **RLS en Supabase**: la tabla `estados` tiene Row Level Security con una
  política `auth.uid() = user_id` en lectura y escritura. Aunque alguien arme
  un pedido a mano a la API con la `anon key` (que es pública a propósito),
  solo puede ver y tocar SU PROPIA fila.
- **Contra XSS**: `js/formato.js` tiene `escapar()`, y es la regla de oro del
  proyecto — todo dato que haya escrito una persona pasa por ahí antes de
  meterse en un template de HTML. Se usa consistentemente en las 5 pantallas.
- **Headers de seguridad** (`vercel.json`):
  - `Content-Security-Policy`: solo deja ejecutar JS propio (`script-src 'self'`,
    sin excepciones — ver el punto de `js/vendor/` abajo), y bloquea que la
    página se abra dentro de un `<iframe>` de otro sitio (`frame-ancestors
    'none'`, protección contra *clickjacking*).
  - `X-Frame-Options: DENY` — lo mismo, para navegadores viejos que no leen
    `frame-ancestors`.
  - `Strict-Transport-Security` — fuerza https siempre (Vercel ya lo hace por
    su cuenta en `*.vercel.app`, esto lo deja explícito).
  - `Permissions-Policy` — apaga cámara, micrófono, ubicación, etc. que la
    app no usa.
  - Por eso `js/tema-inicial.js` es un archivo aparte y no un `<script>`
    inline: así el CSP no necesita `'unsafe-inline'` en `script-src`.
- **`js/vendor/supabase.js`**: el cliente de Supabase está alojado en el
  propio proyecto en vez de cargarlo por CDN (como se estila habitualmente).
  Se cambió así porque cargarlo desde `cdn.jsdelivr.net` resultó poco
  confiable en la práctica (fallos intermitentes al pedirlo como `<script>`),
  y es una pieza demasiado crítica (sin esto no hay login ni sincronización)
  para depender de un tercero. De paso, permite que el CSP no necesite
  permitir ningún dominio externo en `script-src`. Para actualizar la
  versión, ver el comentario al principio de ese archivo.

**Pendiente de decisión (son config del panel de Supabase, no código)**:
- **"Confirm email" está desactivado** (a pedido, para no tener que verificar
  el mail en cada prueba). Mientras esté así, cualquiera puede crear una
  cuenta con el email de otra persona sin comprobar que le pertenece — no
  puede ver los datos de esa persona (el RLS lo impide), pero sí "ocupa" ese
  email. Si el proyecto pasa a tener usuarios de verdad, conviene reactivarlo
  en **Authentication → Providers → Email**.
- **Contraseña mínima**: hoy 6 caracteres (default de Supabase y de
  `js/app.js`). Se puede subir en **Authentication → Policies**.
- **Protección extra de login**, apagadas por default en Supabase: chequeo de
  contraseñas filtradas (HaveIBeenPwned) y CAPTCHA en el formulario, ambas en
  **Authentication → Settings**.

---

## Decisiones de diseño y límites conocidos

- **Los meses se cuentan por mes calendario**, no por ciclo de facturación de la
  tarjeta. Si comprás el 28 y cierra el 20, esta app imputa la cuota a ese mismo
  mes. Es una simplificación a propósito para que sea fácil de cargar.
- **Los pesos y los dólares se muestran siempre por separado.** Si cargás una
  cotización en Ajustes, además se muestra un total unificado en pesos. La
  cotización se carga a mano (no se busca en internet): hay varios tipos de
  dólar y cada persona usa el suyo.
- **La proyección no incluye** los gastos fijos sin fecha de fin para decidir
  *hasta dónde* llegar (serían infinitos), pero sí los muestra en cada mes.
- **El "te queda"/"te falta" es de CADA mes por separado**, tanto en "Este
  mes" como en cada renglón de "Lo que viene" (si hay ingresos cargados). No
  arrastra saldo de un mes a otro: cada mes contesta "¿me alcanza ESE mes?",
  de forma independiente — no es un acumulado ni un saldo corrido.
- **No hay análisis ni gráficos** a propósito: es un registro, no un tablero.
- **Responsive:** el layout se adapta a celular. La navegación pasa a una barra
  inferior por debajo de 620 px; los formularios se apilan en una columna por
  debajo de 480 px; y la marca se acorta a "Faro" por debajo de 380 px. Los
  montos grandes se achican solos (`clamp()`) para no desbordar.

---

## Futuro (ideas, no hechas todavía)

- Un tablero rápido estilo resumen.
- Tablas normalizadas en Supabase en vez de un solo JSON (para "producción" de
  verdad, con varios usuarios o consultas).
- Empaquetarla como app mobile (Capacitor u otra). El `nucleo.js` está aislado
  justamente para poder reutilizarlo sin cambios.
