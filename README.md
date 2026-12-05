# Tu carrera

En producción: https://tu-carrera-alpha.vercel.app (Vercel, se despliega solo en cada push a `main`). El Client ID de Google va en la variable `PUBLIC_GOOGLE_CLIENT_ID` del proyecto en Vercel.

# Plataforma de gestión de carrera para artistas

Web en Astro que se conecta directamente con Google Drive al entrar con Google. No hay servidor: los datos viven en la hoja de cálculo «Gestión de carrera» (pestañas Contratos, Viajes, Gastos y Ajustes) y los PDF en la carpeta del mismo nombre (una subcarpeta por año y otra «Gastos <año>» para facturas). La web las crea sola la primera vez.

Permiso que pide: `drive.file`. La web solo puede ver y tocar los archivos que ella misma ha creado, no el resto del Drive.

## Configurar Google (una vez, ~10 min)
1. Entra en https://console.cloud.google.com y crea un proyecto («Mar Morán plataforma»).
2. APIs y servicios > Biblioteca: activa **Google Drive API** y **Google Sheets API**.
3. APIs y servicios > Pantalla de consentimiento de OAuth (Google Auth Platform): tipo **Externo**, nombre de la app, tu correo. En «Público», deja la app **en pruebas** y añade como usuarios de prueba tu cuenta y la de Mar. En «Acceso a datos» añade el permiso `.../auth/drive.file`.
4. Clientes > Crear cliente > **Aplicación web**. En «Orígenes de JavaScript autorizados» añade `http://localhost:4321`. Copia el **ID de cliente**.

## Arrancar en local
1. Descomprime `mar-moran-plataforma.zip`.
2. Crea `.env` con `PUBLIC_GOOGLE_CLIENT_ID=<tu ID de cliente>`.
3. `npm install` y `npm run dev`. Abre http://localhost:4321 y pulsa «Entrar con Google».

Sin `.env` arranca en modo ejemplo.

## Publicarla en internet (cuando quieras)
1. Sube la carpeta a un repositorio de GitHub (el `.env` no se sube).
2. En Vercel: Add New > Project > importa el repositorio (Astro se detecta solo).
3. En Settings > Environment Variables añade `PUBLIC_GOOGLE_CLIENT_ID` y despliega.
4. En Google Cloud > Clientes > tu cliente, añade la URL de Vercel (p. ej. `https://tu-app.vercel.app`) a «Orígenes de JavaScript autorizados».
5. Para que entren otros artistas sin estar en la lista de prueba, publica la app en la pantalla de consentimiento (con `drive.file` no suele pedir verificación larga).

Notas: en modo pruebas, Google puede pedir de nuevo el permiso cada cierto tiempo; la sesión dura una hora y se renueva sola mientras haya sesión de Google abierta. Borrar un contrato quita la fila, pero el PDF se queda en Drive.

## Cálculos (estimaciones, no asesoría fiscal)
- Comisión de agencia = caché sin IVA × % agencia (la agencia factura además un 21 % de IVA, que se recupera en el 303).
- Limpio para Mar = caché − comisión − reserva para la renta (15 % por defecto sobre caché − comisión).
- Modelo 303 por trimestre = IVA cobrado − IVA de las facturas de la agencia.
- Modelo 130 = 20 % del rendimiento acumulado del año − retenciones − pagos anteriores. En automático no se calcula si el 70 % o más de los ingresos llevan retención.
- Plazos: 1-20 abr, 1-20 jul, 1-20 oct y 1-30 ene (si cae en fin de semana, pasa al lunes; no cuenta festivos).
- Todos los porcentajes se cambian en Ajustes (pestaña «Ajustes» de la hoja).
