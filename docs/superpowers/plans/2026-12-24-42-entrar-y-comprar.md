# Plan 42: entrar y comprar (fase 3 de la segunda ronda)

Detalle de la fase 3 de la [hoja de ruta](2026-12-24-40-segunda-ronda-hoja-de-ruta.md): M-55 y M-54 de [`docs/mejoras.md`](../../mejoras.md), más el pendiente del [plan 41](2026-12-24-41-ensenarlo-y-entenderlo.md) sobre el nombre de un fragmento. Se ejecuta tarea a tarea, con el test que falla primero.

**Objetivo:** que crear la cuenta te deje dentro, con tu diseño abierto, y que apuntar un producto de tienda cueste segundos.

**Enfoque:** M-55 cambia la API y la web; M-54 y el nombre del fragmento, solo la web. No se tocan `web/src/nucleo` ni `textos.edicion`, lo único de `textos.ts` que usa el MCP: **el MCP no se publica**. Sin migraciones.

## Límites

- Regla de dependencias de siempre; `openapi.json` y `esquema.d.ts` se regeneran y van en git.
- Arranque: 48 000 B de CSS (hoy 43 394) y 620 kB de JS.
- El JWT no va nunca a una URL, un log o la analítica. El token del enlace llega en la URL del correo, que se limpia al abrirla (ver «Resultado» sobre el log de nginx).
- Un diseño del navegador nunca se descarta sin saber que está en la cuenta.
- El formato del documento no cambia: `proveedor` sigue siendo obligatorio.

## Diagnóstico

| Punto | Lo que pasa hoy |
|---|---|
| Alta | `POST /cuentas/registro/confirmar` responde solo un mensaje. `ConfirmarRegistro.tsx` manda a «Entrar», donde hay que escribir el correo y la contraseña que se acaban de elegir, y de ahí a Mis diseños, donde hay que buscar el diseño |
| Límite | Es el único endpoint público de cuentas sin límite de peticiones |
| Tienda | El formulario enseña a la vez enlace, tienda, nombre, referencia, texto de medidas, precio, fecha y tres medidas o más. Las medidas, lo que de verdad cambia el plano, van al final |
| Tienda desconocida | `leerEnlace` solo reconoce ocho tiendas: con cualquier otra hay que escribirla a mano |
| Fragmento | El build agrupa `analitica.ts` y `textos.ts` en `analitica-….js`, que carga `index.html`. Un bloqueador que filtrara ese nombre dejaría la web en blanco |

## Decisiones

**1. La tienda sigue siendo obligatoria y a la vista.** La idea inicial era plegarla. No conviene: el validador del documento la exige y la usan la hoja, la vista compartida, Mis productos y el MCP; hacerla opcional obliga a cambiar todo eso y a publicar el MCP. Y un campo obligatorio escondido es peor que uno visible. En su lugar, **casi siempre se rellena sola**: con un dominio desconocido se pone el propio dominio (`mueblesgarcia.es`). Se pliegan referencia, precio y fecha.

**2. La sesión la da la propia confirmación.** Llamar después a `POST /sesiones` desde la web exigiría saber el correo, que la página no conoce, y haría dos peticiones. Quien confirma ya ha demostrado que lee ese correo y acaba de elegir la contraseña: no gana ningún permiso que no tuviera un minuto después.

**3. Restablecer la contraseña no inicia sesión.** Queda fuera: ahí la cuenta ya tiene contenido y el correo puede llevar tiempo en manos de otra persona.

## Tarea 1: el nombre del fragmento

**Ficheros:** `web/vite.config.ts`, `web/pruebas-build/presupuesto.test.ts`.

- `build.rolldownOptions.output.chunkFileNames`: el fragmento `analitica` sale como `assets/comun-[hash].js`; los demás, igual que ahora. Probado en un build temporal: solo cambia ese nombre y el service worker lo precarga.
- Test, sobre los `.js` y `.css` que enlaza `index.html`: ningún nombre cumple `/anal[iy]t|track|metric|advert|\bads?\b/i`. Tiene que fallar antes del cambio.

**Por qué no renombrar `analitica.ts`:** el nombre lo elige el empaquetador según qué módulos agrupa. El test es lo que evita que vuelva.

## Tarea 2: confirmar devuelve la sesión (API, M-55)

**Ficheros:** `CompletarRegistro.cs`, `ContratosDeRegistro.cs`, `RegistroEndpoints.cs`, `openapi.json`, `esquema.d.ts`; tests en `CompletarRegistroTests.cs`, `RegistroConDisenoTests.cs`, `AltaYSesionTests.cs`, `LimiteDePeticionesTests.cs` y la construcción a mano de `PersistenciaConPostgresTests.cs`.

**Interfaz:**

```csharp
public sealed record AltaCompletada(ResultadoDeCompletarRegistro Resultado, AccesoEmitido? Acceso = null, string? Correo = null, Guid? DisenoId = null);
// CompletarRegistro recibe además IEmisorDeAcceso; EjecutarAsync devuelve Task<AltaCompletada>

public sealed record RespuestaDeRegistroConfirmado(string Mensaje, string Token, DateTimeOffset Caducidad, string Correo, Guid? DisenoId);
```

- El acceso se emite **después** de `usuarios.AnadirAsync` y de guardar la solicitud, y solo con `Completado`. `Mensaje` se conserva: una web antigua guardada en el navegador sigue funcionando.
- La respuesta lleva `Cache-Control: no-store`.
- `RequireRateLimiting(LimitesDePeticiones.InicioDeSesion)` y su 429 en el OpenAPI: desde ahora el endpoint da sesiones y comparte cubo con `/sesiones` (10 por IP cada 5 minutos).
- Sigue sin pedir autorización: no cambia la lista de `AlcanceDeTokensTests`.

Tests:

- `Confirmar_DevuelveUnaSesionQueVale`: con el token devuelto, `GET /cuentas/yo` da 200 con ese correo.
- `Confirmar_ConDiseno_DevuelveSuId`: `GET /disenos/{DisenoId}` da ese diseño; sin diseño, `DisenoId` es null.
- `ElMismoEnlace_NoDaOtraSesion`: el segundo intento da 400 y el cuerpo no lleva `token`.
- En el caso de uso: enlace caducado, nombre o contraseña no válidos, correo que ya tiene cuenta y otra alta que se adelanta dejan `Acceso` a null y no llaman al emisor.
- El token queda invalidado al cambiar la contraseña, como cualquier otro.
- Pasar el límite da 429 con mensaje, y `Cache-Control` es `no-store`.

## Tarea 3: entrar al confirmar (web, M-55)

**Ficheros:** crear `web/src/cuenta/paginas/GuardarAnonimo.tsx`; modificar `sesion.ts`, `ConfirmarRegistro.tsx`, `Entrar.tsx`, `textos.ts`; tests en `sesion.test.ts`, `ConfirmarRegistro.test.tsx`, `Entrar.test.tsx` y `e2e/cuentas/cuentas.spec.ts`.

**Interfaz:**

```ts
// sesion.ts: lo común con iniciarSesion, que pasa a usarla
adoptarAcceso(acceso: { token: string; caducidad: string }): Promise<void>
// GuardarAnonimo.tsx: la pregunta, la subida y el aviso de fallo que hoy están dentro de Entrar
function useGuardarAnonimo(): { seguir(destino: string): Promise<void>; vista: ReactNode }
```

`adoptarAcceso` hace lo de hoy: carga el usuario, y solo entonces guarda `decorazon.sesion` y fija el dueño de las copias. Si falla, no deja sesión a medias.

Qué pasa tras un 200:

| Situación | Destino |
|---|---|
| Viajó un diseño y el del navegador es el mismo, o no hay ninguno | El editor, con ese diseño abierto (`/disenos/{disenoId}`) |
| El diseño del navegador se cambió después de pedir el alta | La pregunta de siempre, «¿Guardar este diseño en tu cuenta?»; con «No», el que viajó |
| No viajó ninguno y no hay nada en el navegador | Mis diseños |
| La cuenta se creó pero no se pudo cargar el usuario (red) | «Entrar», con el mensaje de hoy |
| Respuesta sin `token` (API anterior, tras un `srv volver`) | «Entrar», con el mensaje de hoy |

- Al llegar se dice con qué cuenta se ha entrado: «Cuenta creada. Has entrado como ana@ejemplo.com». En el editor, con su aviso, puesto cuando el diseño ya está abierto (`abrirDiseno` lo vacía); en Mis diseños, con un `role="status"`. No es adorno: ver «Seguridad».
- Con un 400, junto a «Volver a registrarte» sale también «Entrar»: si la primera respuesta se perdió por el camino, la cuenta existe y el enlace ya no vale.
- `decorazon.registroEnviado` se borra al confirmar que el diseño está en la cuenta, como ahora (`yaEstaEnLaCuenta`).
- Tests: las cinco filas; que `Entrar` se comporta igual que antes, con sus tests sin cambiar; que el enlace no queda en el historial.
- En `e2e:cuentas`, el recorrido del alta acaba en el editor con el armario puesto y «Guardado», sin pasar por «Entrar»; otro contexto sin nada guardado (otro dispositivo) también abre el diseño.

## Tarea 4: formulario de tienda corto (web, M-54)

**Ficheros:** `ProductoDeTienda.tsx`, `textos.ts`, `editor.css`, `ProductoDeTienda.test.tsx`; e2e en `propiedades.spec.ts`.

Orden nuevo: **Enlace · Nombre · Tienda · texto de medidas · Ancho, Fondo, Alto y medidas extra · «Referencia, precio y fecha» (plegado) · Guardar.**

- El plegado es un botón con `aria-expanded` y el bloque con `hidden`. Empieza abierto si el producto ya tiene referencia o precio.
- Si al guardar hay un error dentro, se abre antes de llevar el foco a ese campo. `CAMPOS` sigue el orden nuevo.
- Una referencia que rellena el enlace no lo abre: se guarda igual.
- Tienda sin reconocer: el dominio sin `www.`, recortado a 60 caracteres, tratado como los demás campos rellenados por el enlace (otro enlace lo sustituye; lo tecleado, nunca). Va en el formulario y no en `leerEnlace`, que es del núcleo.
- La nota «Rellenado a partir del enlace» sale también si solo se rellenó la tienda.
- Tests: con el formulario recién abierto se ven enlace, nombre, tienda y medidas y no el resto; un enlace de `www.mueblesgarcia.es` pone `mueblesgarcia.es`; uno de IKEA sigue poniendo «IKEA»; un precio mal escrito abre el bloque y recibe el foco; editar un producto con precio lo enseña abierto; guardar sin abrirlo no pierde referencia, precio ni fecha.
- En el e2e, a 390 y 1024 px: pegar un enlace y guardar sin abrir el plegado, y nada se sale del panel.

## Tarea 5: revisión y cierre

1. **Revisión de seguridad propia** de las tareas 2 y 3, por un revisor que no las haya escrito, con la lista de abajo. Aparte, la revisión normal de la rama.
2. Todo en verde: `dotnet build -warnaserror`, `dotnet test`, Vitest, tsc, lint, build y presupuesto, Playwright y `e2e:cuentas`.
3. Repaso a mano a 390 y 1280 px, claro y oscuro.
4. `CLAUDE.md` (confirmar da sesión, `adoptarAcceso`, tienda por dominio, nombre del fragmento), `docs/mejoras.md` y el resultado en este plan.
5. Publicar solo desde la raíz: web y API van en la misma release.

## Seguridad

| Riesgo | Qué se hace |
|---|---|
| Alguien pide el alta con **su** correo y pasa el enlace a otra persona, que acaba guardando sus diseños en una cuenta ajena | Hoy lo frena tener que escribir el correo al entrar; con este cambio, no. Por eso se dice con qué correo se ha entrado. Queda un riesgo bajo: exige convencer a alguien de abrir un enlace ajeno, y lo que se expone es un plano |
| El enlace se usa dos veces, o dos a la vez | Sigue siendo de un solo uso, con la fecha de consumo como token de concurrencia; solo quien crea la cuenta recibe sesión. Test con dos peticiones a la vez en `CarrerasTests.cs` |
| Se averigua qué correos tienen cuenta | Un enlace de un correo que ya tiene cuenta da el mismo 400 que uno caducado, sin sesión |
| Había otra sesión abierta en el navegador | Pasa a la cuenta nueva y se borran las copias de la anterior, igual que hoy al entrar con otra cuenta. **Si tiene cambios sin subir, se pide confirmación antes de enviar** (`hayCambiosSinSubir`), porque aquí nadie espera cambiar de cuenta |
| El JWT queda en una caché o en un log | `no-store`; viaja en el cuerpo, como en `/sesiones` |
| Un correo de `Administracion:Correos` recibe el claim de administración al confirmar | Es lo mismo que obtendría al entrar: hace falta leer ese buzón |

## Lo que más puede fallar

1. Diseño del navegador cambiado entre pedir el alta y confirmarla: no se puede perder ni duplicar.
2. Enlace abierto en otro dispositivo, sin nada en `localStorage`.
3. Respuesta perdida tras crear la cuenta: el segundo intento da 400 y tiene que haber una salida clara.
4. Otra pestaña abierta con el editor anónimo: al entrar en esta, no debe pisar ni vaciar aquella.
5. Editar un producto antiguo: lo plegado no se puede perder al guardar.

## Sin comprobar

- El recorrido con un correo real y su cliente en un teléfono.
- Cuánta gente abandona hoy en «Entrar» tras confirmar: no hay ningún evento que lo mida.

## Resultado (24 dic 2026)

PR #112, publicado el 24 dic 2026 (`20261224-181108-bf2b4e7`, web y API). En verde: `dotnet test` (753), Vitest (2340), presupuesto (25), Playwright (109) y `e2e:cuentas` (14). CSS de arranque: 43,43 kB.

Las dos revisiones no encontraron nada grave. Corregido, con tests:

- Un diseño editado en otra pestaña después de abrir el enlace se borraba al confirmar.
- La pregunta de guardar el diseño salía sin decir en qué cuenta.
- `adoptarAcceso` podía mezclar dos cuentas si otra pestaña renovaba la sesión anterior en ese momento.
- Formulario de tienda: Intro en el enlace, errores que no se quitaban al rellenar, dominios que no son tiendas (correos, IP, `xn--`) y la nota cuando no se había rellenado nada.

Tres pendientes que ya pasaban antes, arreglados después en la rama `fix/pendientes-fase-3`:

- El token del enlace de alta y el de restablecer la contraseña llegaban al log de nginx. Ahora esas dos páginas no se registran y su dirección no viaja en `Referer` (`deploy/nginx.conf`). Se descartó llevarlo en el fragmento (`#token=`): si Brevo reescribe el enlace y lo pierde, o un service worker viejo sirve la web anterior, el alta se rompe.
- `POST /sesiones` responde con `Cache-Control: no-store`.
- El campo para pegar medidas ya no sale gris en modo oscuro.
