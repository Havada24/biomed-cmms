# 📘 Guía de uso de Biomed CMMS

Guía práctica de la aplicación, desde la instalación de la **app de escritorio** hasta el día a día del
servicio de electromedicina. Las capturas se han tomado con los **datos de demostración** del proyecto
(Hospital General / Hospital Satélite), por lo que los nombres, equipos y cifras son ficticios.

> 🖥️ La app de escritorio puede funcionar como **servidor** (este PC guarda la base de datos y comparte
> la aplicación en la red local) o como **cliente** (solo abre la aplicación de un servidor existente).
> La web/PWA usa la misma interfaz y los mismos permisos.

## Índice

1. [Qué incluye](#1-qué-incluye)
2. [Formas de uso](#2-formas-de-uso)
3. [Instalar la app de escritorio](#3-instalar-la-app-de-escritorio)
4. [Acceso y roles](#4-acceso-y-roles)
5. [Dashboard](#5-dashboard)
6. [Inventario de equipos](#6-inventario-de-equipos)
7. [Órdenes de trabajo](#7-órdenes-de-trabajo)
8. [Mantenimiento preventivo y calendario](#8-mantenimiento-preventivo-y-calendario)
9. [Avisos de avería](#9-avisos-de-avería)
10. [Verificaciones IEC 62353](#10-verificaciones-iec-62353)
11. [Calibración ISO/IEC 17025](#11-calibración-isoiec-17025)
12. [Repuestos y contratos](#12-repuestos-y-contratos)
13. [Informes y certificados](#13-informes-y-certificados)
14. [Administración](#14-administración)
15. [PWA, modo offline y notificaciones](#15-pwa-modo-offline-y-notificaciones)
16. [Copias de seguridad y seguridad](#16-copias-de-seguridad-y-seguridad)
17. [Problemas frecuentes](#17-problemas-frecuentes)
18. [Entorno de demostración](#18-entorno-de-demostración)

---

## 1. Qué incluye

Biomed CMMS es un sistema de gestión del mantenimiento asistido por ordenador (**CMMS/GMAO**) para
equipos electromédicos. Está orientado a la normativa española y cubre:

- **Inventario** de equipos con riesgo, ubicación, número de serie, garantía y documentación.
- **Órdenes de trabajo** correctivas y preventivas, con checklist, firma de cierre, repuestos y coste.
- **Mantenimiento preventivo** por periodicidad y riesgo (RD 1616/2009), con calendario y generación de OTs.
- **Avisos de avería** del personal sanitario, también mediante **QR público** desde el propio equipo.
- **Verificaciones de seguridad eléctrica IEC 62353** y **calibración ISO/IEC 17025**.
- **Repuestos**, contratos, garantías, proveedores y órdenes de compra.
- **Calidad ISO 9001**: no conformidades y auditoría inmutable de acciones.
- **Informes PDF**, libro de certificados, API pública de solo lectura y webhooks firmados.
- **Multi-centro**: cada hospital o centro tiene sus datos y ajustes aislados.
- **PWA instalable** con lectura offline y notificaciones push opcionales.

---

## 2. Formas de uso

| Forma | Cuándo usarla | Qué hace |
|---|---|---|
| **App de escritorio · servidor** | Un PC del servicio de electromedicina actúa como servidor. | Arranca el API y SQLite en segundo plano, sirve la aplicación y comparte la URL de la red local. |
| **App de escritorio · cliente** | El servidor ya existe en otro PC de la red. | Abre la aplicación del servidor en una ventana de escritorio, sin instalar nada más. |
| **Navegador / PWA** | Se quiere acceder desde otro PC, tablet o móvil. | Abre `http://IP-del-servidor:4000` y se puede instalar como aplicación. |
| **Docker / self-hosted** | Despliegue centralizado en un servidor Linux. | SPA servida por nginx + API Fastify + volumen persistente. Ver el README. |

En una instalación pequeña basta con **un PC como servidor** y el resto como clientes o desde el
navegador. No hace falta instalar Node ni Docker en los clientes.

---

## 3. Instalar la app de escritorio

### 3.1 Requisitos

- Windows 10 u 11 de 64 bits.
- El instalador es **NSIS por usuario** (no requiere permisos de administrador para instalar).
- El runtime de Node 22 y las dependencias nativas (`better-sqlite3`) van **incluidos** en la app.
- El instalador no está firmado digitalmente: Windows SmartScreen puede mostrar un aviso la primera vez
  (“Más información → Ejecutar de todas formas”).

El instalador se genera con:

```bash
npm run desktop:dist
```

y queda en `apps/desktop/release/BiomedCMMS-Setup-<versión>.exe`.

### 3.2 Primer arranque: el asistente

Al abrir la aplicación por primera vez aparece el **Asistente de instalación**:

![Asistente de instalación de la app de escritorio](img/20-asistente-escritorio.png)

Hay dos caminos:

#### Este equipo es el servidor

1. Elige un **puerto de escucha** (por defecto `4000`).
2. Si es la primera puesta en marcha, indica:
   - **Hospital o centro de salud** (por ejemplo, “Hospital General”).
   - **Nombre del administrador** (dato visible en la app).
   - **Usuario** para iniciar sesión (sin espacios; por ejemplo, `admin`).
   - **Correo electrónico** (opcional, solo dato de contacto).
   - **Contraseña** (mínimo 8 caracteres).
3. Pulsa **Iniciar servidor en este equipo**.

La app crea la base de datos, arranca el API como proceso interno (*sidecar*) y muestra:

- la **URL local** (`http://localhost:4000`);
- la **URL de red** (`http://192.168.x.x:4000`);
- un **QR de conexión** para abrir la app desde otro equipo o móvil;
- el botón **Permitir en el firewall** (pide UAC solo al pulsarlo).

A partir de ahí, la app queda en la **bandeja del sistema**. Cerrar la ventana **no detiene el servidor**:
sigue disponible para el resto de la red.

#### Conectarse a un servidor

1. Escribe la **dirección del servidor** (por ejemplo, `http://192.168.1.50:4000`).
2. Pon un **nombre** al perfil (opcional).
3. Pulsa **Probar conexión** y después **Guardar y abrir**.

Se pueden guardar varios perfiles (varios hospitales o entornos) y elegir cuál está activo. Si se añade
un servidor nuevo, la app se reinicia una vez para tratar ese origen como seguro (cámara/QR, PWA y
notificaciones en la LAN).

### 3.3 Bandeja del sistema

El icono de la bandeja permite:

- **Abrir Biomed CMMS**.
- **Reiniciar servidor** (modo servidor).
- **Copiar la URL** local o de red.
- Activar **inicio automático con Windows**.
- Abrir la **carpeta de datos** o la de **logs**.
- **Salir** (cierra también el sidecar de forma ordenada).

### 3.4 Dónde se guardan los datos

| Dato | Ruta |
|---|---|
| Base de datos, adjuntos y copias | `%APPDATA%\Biomed CMMS\data` |
| Logs | `%APPDATA%\Biomed CMMS\logs` |
| Configuración de la app | `%APPDATA%\Biomed CMMS\config.json` |

Si existe un perfil antiguo en `%APPDATA%\@biomed\desktop`, en el primer arranque se copian
`config.json`, `data` y `logs` al perfil nuevo. El perfil antiguo **no se borra**.

### 3.5 Conectar otros equipos

En el resto de PCs se puede:

- instalar la app de escritorio y elegir **Conectarse a un servidor**; o
- abrir directamente en el navegador la URL de red o escanear el QR.

Si el cliente no conecta, revisa que esté en la **misma red**, que el servidor esté arrancado y que la
regla de **firewall** esté permitida.

---

## 4. Acceso y roles

El acceso es por **usuario y contraseña**. El email es un dato de contacto, no el identificador de
acceso.

![Pantalla de acceso por usuario y contraseña](img/01-login.png)

Roles disponibles:

| Rol | Para quién | Permisos principales |
|---|---|---|
| **Admin** | Jefatura del servicio / superadministrador | Todo: usuarios, centros, configuración, auditoría, certificados, borrado. |
| **Técnico** | Electromedicina | Inventario, OTs, PM, avisos, verificaciones, calibración, repuestos, contratos, informes. |
| **Enfermería** | Personal sanitario | Consulta de equipos y avisos de avería; puede crear y cerrar avisos. |

Recomendaciones:

- Crea una cuenta por persona (no compartas la de administrador).
- El **superadministrador** puede ver todos los centros o acotar la vista a uno con el selector
  **Centro** de la barra lateral.
- Cada usuario puede **cambiar su contraseña** desde la barra lateral.
- Al desactivar un usuario o resetear su contraseña se **revocan sus sesiones**.
- El sistema impide quedarse sin ningún administrador activo.

---

## 5. Dashboard

El Dashboard resume el estado del servicio y lleva directamente a lo urgente.

![Dashboard con indicadores y alertas](img/02-dashboard.png)

Incluye:

- **KPIs** de equipos, OTs abiertas, cumplimiento del plan y coste.
- **Alertas**: calibraciones vencidas, avisos abiertos, garantías vencidas, repuestos bajo mínimo y
  contratos próximos a vencer.
- **Actividad reciente** y evolución de OTs completadas.
- Accesos rápidos filtrados por rol.
- Botón de **escaneo QR** para localizar un equipo con la cámara.
- Campana de **notificaciones**.

---

## 6. Inventario de equipos

### 6.1 Listado

![Inventario de equipos con filtros y estados](img/03-inventario.png)

- Busca por nombre, marca, modelo, serie o número de inventario.
- Filtra por **servicio**, **estado** y **nivel de riesgo**.
- Incluye o excluye equipos dados de baja (expediente archivado).
- Exporta el resultado a **CSV**.
- Crea un equipo nuevo o **importa un CSV** de inventario.
- Cada fila muestra marca/modelo, servicio, riesgo, estado y serie.

### 6.2 Ficha del equipo

![Detalle de equipo con ficha, historial y pestañas](img/04-equipo-detalle.png)

La ficha reúne:

- Datos técnicos y administrativos (categoría, servicio, ubicación, inventario, GMDN/UMDNS, proveedor,
  adquisición, garantía).
- **Estado** y **riesgo**.
- **Historial**, **órdenes**, **verificaciones**, **avisos** y adjuntos.
- Acciones para **editar**, **dar de baja**, generar el **informe del equipo** y ver su **QR**.

Consejo: imprime el QR del equipo y pégalo en el propio aparato. Cualquier persona puede escanearlo y
registrar un aviso sin tener que buscar el equipo en la aplicación.

---

## 7. Órdenes de trabajo

![Listado de órdenes de trabajo con estados y checklist](img/05-ordenes.png)

- Crea OTs **correctivas**, **preventivas** o **inspecciones**.
- Estados: `Pendiente`, `Asignada`, `En curso`, `En espera de pieza`, `Completada`, `Cancelada`.
- Filtra por estado y exporta a CSV.
- Abre una OT para:
  - asignar técnico y fecha prevista;
  - completar el **checklist**;
  - registrar **repuestos consumidos**, horas y coste;
  - **firmar y cerrar** (queda registrado el usuario y la fecha);
  - **imprimir** la OT o generar el PDF.
- El cierre firma el parte y actualiza indicadores, historial del equipo y auditoría.

---

## 8. Mantenimiento preventivo y calendario

### 8.1 Planes

![Planes de mantenimiento preventivo por equipo](img/06-preventivo.png)

- Planes periódicos según el **riesgo** del equipo (RD 1616/2009).
- Estados visuales: vencido, próximo y al día.
- Cada plan muestra su próxima fecha, la última ejecución y las tareas del checklist.
- **Ejecutar y generar OT** crea la orden preventiva con las tareas del plan.
- Se pueden crear planes nuevos o abrir el calendario.

### 8.2 Calendario

![Calendario mensual y agenda de los próximos 60 días](img/07-calendario.png)

- Vista mensual de vencimientos.
- Agenda de los próximos 60 días con equipo, plan, servicio y estado.
- Leyenda de vencidos, próximos y al día.
- Enlace directo a los planes para ejecutar o reprogramar.

---

## 9. Avisos de avería

![Avisos de avería: abiertos y convertidos en OT](img/08-avisos.png)

- Cualquier usuario autenticado puede **crear un aviso** indicando equipo y descripción.
- También se pueden crear desde el **QR público** del equipo, sin cuenta (con protección antispam y
  respuesta uniforme para no revelar el inventario).
- Los avisos llegan al Dashboard y generan notificaciones para técnicos y administradores.
- Un técnico o administrador puede **convertir el aviso en OT** o **cerrarlo**.

Flujo recomendado:

1. Enfermería detecta la avería y escanea el QR del equipo.
2. Registra la incidencia.
3. Electromedicina recibe el aviso, lo convierte en OT y lo resuelve.
4. La OT se cierra con firma, repuestos y coste.

---

## 10. Verificaciones IEC 62353

![Registro de una verificación de seguridad eléctrica](img/09-verificaciones.png)

- Registra pruebas de **tierra, fuga directa, fuga diferencial, fuga paciente, aislamiento, funcional,
  visual y otras**, con valor medido, unidad y límite.
- Usa **plantillas de prueba** por tipo de equipo o registra una verificación manual.
- **Importa CSV** del analizador de seguridad eléctrica.
- Si una prueba queda fuera de límite, el sistema puede generar una **no conformidad** y marcar el
  equipo como averiado (flujo IEC 62353 → ISO 9001).
- Genera el **certificado PDF** de la verificación y lo añade al libro de certificados.

---

## 11. Calibración ISO/IEC 17025

![Instrumentos de calibración y avisos de vencimiento](img/10-calibracion.png)

- Inventario de **analizadores, patrones y multímetros** del taller.
- Periodicidad, última calibración y próxima fecha.
- Estado visual: vencido, próximo o vigente.
- Laboratorio y **número de certificado** (por ejemplo, ENAC).
- Historial de calibraciones y generación del certificado PDF.
- Las calibraciones vencidas aparecen en el Dashboard y en las alertas.

---

## 12. Repuestos y contratos

### 12.1 Repuestos

![Stock de repuestos con mínimos y alertas](img/11-repuestos.png)

- Stock actual, mínimo y estado (`En stock`, `Bajo mínimo`, `Agotado`).
- Coste unitario y ubicación física.
- Consumo desde una OT y reposición de stock.
- Alertas de bajo mínimo en el Dashboard.
- Proveedores y órdenes de compra con recepción parcial/total.

### 12.2 Contratos y garantías

![Contratos, garantías y agenda de vencimientos](img/12-contratos.png)

- Contratos de mantenimiento externo, garantías ampliadas y servicios técnicos.
- Fechas de inicio/fin, coste anual y proveedor.
- Agenda de vencimientos a 30, 60 y 90 días.
- Aviso en el Dashboard cuando un contrato está próximo a vencer.

---

## 13. Informes y certificados

![Informe de mantenimiento con indicadores, costes y actividad](img/14-informes.png)

- Indicadores de OTs, coste acumulado, horas, cumplimiento del plan y planes PM.
- Órdenes completadas y coste por mes.
- Actividad por servicio.
- Botón **Imprimir / PDF** para guardar o archivar el informe.
- **Informe de visita / cierre de servicio** con firmas, repuestos y coste del día.
- **Informe por equipo** con su historial completo.

El **Libro de certificados** reúne los PDF firmados de verificaciones IEC 62353 y calibraciones
ISO/IEC 17025, con filtros y exportación CSV. Se puede compartir un enlace de solo lectura con auditoría
externa.

![Libro de certificados, vacío hasta generar el primer certificado](img/13-certificados.png)

---

## 14. Administración

### 14.1 Usuarios

![Gestión de usuarios, roles y estado de acceso](img/16-usuarios.png)

- Alta de usuarios con nombre, usuario, email, rol y centro.
- Cambio de rol, activación/desactivación y **reset de contraseña**.
- El usuario `admin` global puede ver y administrar todos los centros.
- Cada centro tiene sus propios usuarios y datos.

### 14.2 Configuración

![Configuración del centro, respaldos e integraciones](img/15-configuracion.png)

- **Centros**: crear, editar y borrar centros (solo si están vacíos); elegir el centro activo.
- **Ficha del centro**: nombre, subnombre, registro sanitario, responsable técnico y logo (aparece en la
  barra lateral y en los PDF).
- **Checklist obligatorio** al cerrar OTs.
- **SMTP** para el envío de avisos y certificados.
- **Copia de seguridad** automática y manual.
- **Notificaciones** push (si hay claves VAPID).
- **Integraciones**: claves de API pública y webhooks firmados.

### 14.3 Auditoría

![Registro de auditoría con filtros por entidad](img/17-auditoria.png)

- Registro **inmutable** de acciones: accesos, altas, cambios, firmas, cierres, certificados y backups.
- Filtros por entidad y fecha.
- Trazabilidad orientada a ISO 9001 y RD 1616/2009.

### 14.4 Agenda del técnico

![Agenda semanal con OTs y mantenimientos previstos](img/18-agenda.png)

- Planificación semanal de OTs con fecha prevista.
- Mantenimientos preventivos que tocan esa semana.
- OTs abiertas sin planificar, para asignarlas.

---

## 15. PWA, modo offline y notificaciones

- La web se puede **instalar** desde el navegador (manifest + iconos).
- **Modo offline de lectura**: la app shell queda precacheada y las lecturas de `/api` usan red primero
  y caché como respaldo (24 h, 120 entradas).
- Las **acciones de escritura** (crear/editar/eliminar) requieren conexión; si no hay red se muestra el
  aviso “Sin conexión”.
- Al recuperar la conexión, la app vuelve a cargar los datos.
- Si se configuran las claves **VAPID**, la app instalada puede recibir **notificaciones push** de avisos
  nuevos y OTs asignadas.
- En la app de escritorio, los orígenes de la LAN se marcan como seguros para que funcionen cámara, PWA y
  notificaciones.

---

## 16. Copias de seguridad y seguridad

- **Copia automática diaria** con verificación de integridad y retención configurable.
- Copia manual y restauración:

  ```bash
  npm run db:backup
  npm run db:restore
  npm run db:restore -- --file biomed-2026-09-24-20-43-00.db
  ```

- En la app de escritorio los datos viven en `%APPDATA%\Biomed CMMS\data`; copia esa carpeta o usa la
  copia integrada.
- Autenticación **JWT + bcrypt**, sesiones revocables al cambiar contraseña o desactivar el usuario.
- **Rate limit** global y específico de login, CORS por allowlist, CSP en producción y auditoría.
- La API pública usa claves `bcm_...` (solo se guarda su hash) y los webhooks se firman con HMAC-SHA256.

---

## 17. Problemas frecuentes

| Problema | Solución |
|---|---|
| SmartScreen bloquea el instalador | Es normal al no estar firmado: **Más información → Ejecutar de todas formas**. |
| El cliente no conecta | Comprueba misma red, servidor arrancado, URL correcta y regla de firewall permitida. |
| El puerto 4000 está ocupado | Cambia el puerto en el asistente o en la configuración del servidor. |
| La app muestra “Sin conexión” | El servidor se ha detenido o se ha perdido la red; la app reintenta y conserva lecturas en caché. |
| No funciona la cámara/QR | El origen debe ser seguro: usa `localhost` o la IP del servidor marcada por la app (reinicia tras añadir un servidor). |
| He olvidado la contraseña | Otro administrador puede resetearla desde **Usuarios**. |
| Quiero mover la instalación a otro PC | Copia la carpeta de datos y restaura la copia de seguridad en el nuevo equipo. |
| El modo oscuro se ve pálido | Usa el tema claro/oscuro de la barra lateral; la paleta actual es slate azul con acentos esmeralda. |

---

## 18. Entorno de demostración

Para probar sin datos reales:

```bash
npm install
npm run db:push
npm run db:seed
npm run dev
```

Credenciales de demostración (solo en desarrollo):

| Usuario | Contraseña | Rol |
|---|---|---|
| `admin` | `admin123` | Administrador global |
| `tecnico` | `tecnico123` | Técnico |
| `enfermeria` | `enfermeria123` | Enfermería |

El seed crea dos centros (**Hospital General** y **Hospital Satélite**) con equipos, OTs, repuestos,
contratos, calibraciones y avisos de ejemplo.

> ⚠️ Estas credenciales **no se usan en producción**. En una instalación real, crea el centro y el
> administrador desde el asistente de escritorio o define `SEED_ADMIN_PASSWORD` al sembrar el API.

---

## Más documentación

- [`README.md`](../README.md) — instalación, desarrollo, Docker, API y despliegue.
- [`docs/ESPECIFICACION.md`](ESPECIFICACION.md) — alcance funcional y estado por módulo.
- [`docs/RENDIMIENTO.md`](RENDIMIENTO.md) — pruebas de carga y recomendaciones.
- [`docs/GUIA-USUARIO-BIOMED-CMMS.pdf`](GUIA-USUARIO-BIOMED-CMMS.pdf) — la misma guía en PDF (42 páginas, con capturas).
