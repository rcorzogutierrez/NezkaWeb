<div align="center">

<img src="public/brand/logo.webp" alt="Elpidio Jr. Produce Co." width="340">

### NezkaWeb

Clientes, productos, proformas, facturas e inventario de **Elpidio Jr. Produce Co.**, desde cualquier dispositivo.

[**nezka-web.web.app**](https://nezka-web.web.app)

![Angular 22](https://img.shields.io/badge/Angular-22-1e3f9e?logo=angular&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20·%20Firestore%20·%20Storage-1e3f9e?logo=firebase&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind%20CSS-4-1e3f9e?logo=tailwindcss&logoColor=white)
![Idiomas](https://img.shields.io/badge/idiomas-ES%20·%20EN-d7191f)

</div>

<br>

<p align="center">
  <img src="docs/inicio.webp" alt="Pantalla de inicio con lo que hay por cobrar y vencido, facturas recientes, lo que hay que pedir de Produce y productos nuevos" width="900">
</p>

NezkaWeb es la app de la empresa para clientes, productos, proformas, facturas e inventario, con los datos compartidos en la nube: la oficina y el almacén ven la misma información, en la computadora o en el teléfono.

---

## Qué hace

|                        |                                                                                                                                                                                                                                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Inicio**             | Saludo, totales del año, estimados recientes, clientes con más cotizado, productos nuevos, inventario de Produce y lo que está pendiente (borradores, estimados sin respuesta, datos que faltan).                                                                                                         |
| **Clientes**           | Lista con búsqueda y filtros, formulario completo, aviso de nombres repetidos e importación desde QuickBooks (Excel, CSV o IIF) con vista previa.                                                                                                                                                         |
| **Productos (Nezka)**  | Foto, Ref., Código de QuickBooks, UPC, categoría, tamaño (valor y unidad), pack, peso bruto por caja, cajas por pallet y precio por caja y por unidad. Búsqueda por Ref. exacta o Código, filtros de categoría y datos faltantes, Anterior/Siguiente en la ficha y exportación a Excel para el proveedor. |
| **Estimados**          | Proformas con la serie `PF-año-número`, estados (borrador, enviado, aceptado, rechazado), líneas de Nezka por caja y de Produce por unidad, peso total en kg y lb, y PDF Completo (color, con fotos) o Simple (blanco y negro), uno o varios a la vez.                                                    |
| **Facturas**           | Se crean desde un estimado aceptado y siguen el número de la empresa (121286 en adelante), con el mismo PDF Completo o Simple.                                                                                                                                                                            |
| **Catálogo**           | Lista con detalle de cada producto y PDF con fotos, con o sin precios, por categoría y eligiendo qué productos entran. Se comparte por WhatsApp, correo o el menú del teléfono.                                                                                                                           |
| **Produce**            | Frutas y vegetales frescos: precios con filtros e historial de cambios, lista de precios en PDF o como imagen y texto para WhatsApp.                                                                                                                                                                      |
| **Inventario**         | Cajas de cada producto de Produce: entradas de mercancía, ventas importadas del informe de QuickBooks, conteos y movimientos.                                                                                                                                                                             |
| **Página web**         | Publica los productos activos de Nezka (y, si quieres, su precio) en la sección Nezka de elpidiojrproduce.us, mostrando antes los cambios sin publicar.                                                                                                                                                   |
| **Usuarios**           | Solo administradores. Alta con contraseña temporal o por correo, roles, activar o desactivar y borrar cuentas.                                                                                                                                                                                            |
| **Español e inglés**   | Se cambia en cualquier momento desde el menú o la pantalla de acceso.                                                                                                                                                                                                                                     |
| **App en el teléfono** | Se instala desde el navegador (Android: «Instalar app»; iPhone: Compartir › «Agregar a inicio») y abre a pantalla completa con su ícono. Avisa cuando hay versión nueva y cuando no hay internet.                                                                                                         |

**Seguridad.** Se entra con correo y contraseña; no hay registro público. La sesión se cierra sola tras 15 minutos sin uso, con un aviso un minuto antes. Las reglas de Firestore y Storage protegen los datos, y Hosting envía una política de seguridad (CSP) que solo deja cargar código propio y hablar con Firebase. También apaga cámara, micrófono y ubicación (`Permissions-Policy`), aísla la ventana (`Cross-Origin-Opener-Policy`) y prueba Trusted Types en modo solo-reporte: hoy solo avisa en la consola, porque el registro del service worker todavía no pasa por una política.

---

## Tecnología

- **Angular 22**: componentes standalone, sin zone.js, signals, Signal Forms y rutas con carga diferida.
- **Firebase** con la librería oficial `firebase` (sin AngularFire): Auth, Firestore, Storage para las fotos y Hosting.
- **Tailwind CSS v4** con los colores de la proforma: azul `#1e3f9e` y rojo `#d7191f`.
- **jsPDF** para la proforma, la factura, el catálogo y la lista de precios, generados en el navegador.
- Iconos de **Lucide**. Pruebas con **Vitest**, **ESLint** y **Prettier**.

---

## Trabajar en local

> Requisitos: Node 22.12 o superior, y Java 21 para los emuladores de Firebase.

```bash
npm install
npm run emulators   # Auth, Firestore y Storage locales (en otra terminal)
npm start           # http://localhost:4200
```

En desarrollo la app usa los **emuladores** con el proyecto `demo-nezka`, así que nada de lo que hagas en local toca los datos reales. La consola de los emuladores está en http://localhost:4000.

| Comando              | Qué hace                                                 |
| -------------------- | -------------------------------------------------------- |
| `npm test`           | Pruebas unitarias (modo observación)                     |
| `npm run test:ci`    | Pruebas una vez, con cobertura en `coverage/`            |
| `npm run test:rules` | Pruebas de las reglas de Firestore y Storage             |
| `npm run lint`       | ESLint con reglas de Angular y accesibilidad             |
| `npm run format`     | Prettier (ordena también las clases de Tailwind)         |
| `npm run check`      | Todo lo anterior y el build, igual que en GitHub Actions |

---

## Publicar

Cada **merge a `main`** publica la app, junto con las reglas de Firestore y Storage, en Firebase Hosting mediante el flujo `Deploy` de GitHub Actions, pero solo después de que el flujo `CI` (formato, lint, pruebas, reglas y build) pase en `main`. Si CI falla, no se publica nada. Cada pull request pasa antes por el mismo `CI`.

<details>
<summary><b>Configuración inicial del proyecto Firebase</b> (una sola vez)</summary>

<br>

En el proyecto `nezka-web` (plan Blaze):

1. **Authentication › Método de acceso**: activa Correo electrónico/contraseña.
2. **Firestore Database**: crea la base de datos.
3. **Storage**: pulsa «Comenzar» para crear el bucket `nezka-web.firebasestorage.app`, donde van las fotos.
4. En Google Cloud (IAM › Cuentas de servicio) crea una cuenta con los roles Firebase Hosting Admin, Firebase Rules Admin, Cloud Storage for Firebase Admin, API Keys Viewer, Service Account User y Service Usage Consumer, y descarga una clave JSON.
5. En GitHub, **Settings › Secrets and variables › Actions**, crea el secreto `FIREBASE_SERVICE_ACCOUNT` con ese JSON. Luego borra el archivo.

Sin el secreto, el deploy se omite. También se puede publicar a mano con `npx firebase login` y `npm run deploy`.

Tras el primer deploy, abre el sitio y usa **Crea la cuenta de administrador** en la pantalla de acceso.

La configuración web de Firebase (`src/environments/environment.ts`) no es secreta: los datos los protegen Auth y las reglas.

**App Check** (opcional, recomendado): en **App Check › Apps** registra la app web con el proveedor reCAPTCHA Enterprise y el dominio `nezka-web.web.app` (y `nezka-web.firebaseapp.com`). Copia la clave del sitio en `appCheckSiteKey` de `src/environments/environment.ts` y publica. Cuando la pestaña **APIs** muestre casi todas las solicitudes como verificadas, pulsa **Aplicar** en Cloud Firestore, Cloud Storage y Authentication. Con la clave vacía, App Check queda apagado.

</details>

---

## Estructura

```
src/app/
├─ core/        Servicios y lógica: auth, sesión, Firebase, clientes, productos,
│               estimados, facturas, produce, inventario, página web, usuarios,
│               inicio, PDF, Excel e idiomas
├─ features/    Pantallas: inicio, clientes, productos, estimados, facturas,
│               catálogo, produce, inventario, página web, usuarios y acceso
├─ layout/      Marco de la app con el menú lateral
└─ shared/ui/   Piezas de interfaz reutilizables
firestore-tests/   Pruebas de las reglas de seguridad
```

Las decisiones visuales están en [`DESIGN.md`](DESIGN.md) y los datos del producto en [`PRODUCT.md`](PRODUCT.md).

<br>

<p align="center"><sub>Elpidio Jr. Produce Co. · 5400 NW 32nd Ct, Miami, FL · Wholesale Fresh Fruits, Vegetables &amp; Groceries</sub></p>
