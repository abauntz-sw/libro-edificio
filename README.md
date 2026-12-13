# Libro del Edificio

Aplicación para llevar en digital el Libro del Edificio: documentos, instalaciones, revisiones obligatorias y partes de trabajo. Se usa en el ordenador y en el móvil, también sin cobertura.

El piloto es el Refugio de Belagua, de la FNDME. Ver [`docs/PLAN-BELAGUA.md`](docs/PLAN-BELAGUA.md). Prototipo: https://claude.ai/artifact/LwqrqTDTS3DDUBRMBEQQBT

> **Este repositorio es público.** Aquí solo hay datos ficticios. Ningún dato real de un edificio (nombres, teléfonos, documentos, fotos) ni ninguna clave va en el código, en los issues ni en un proyecto de Supabase de pruebas.

## Qué hace

- **Archivo de documentos:** buscar, organizar, descargar, subir y mandar a la papelera.
- **Instalaciones y revisiones obligatorias**, con avisos de lo que vence.
- **Partes de trabajo desde el móvil**, con fotos y certificado, también sin cobertura.
- **Configuración** del edificio, las empresas y las personas, sin entrar en Supabase.
- **Carga por lotes** de la documentación que ya existe.
- **Un índice cada noche y una copia en la oficina**, para leer el archivo sin la aplicación.

## Cómo está montado

```text
  Navegador o móvil (la web, que se instala como una app)
        │  clave pública + sesión de la persona
        ▼
  Supabase ── base de datos, con los permisos de cada perfil
           ── entrada con un código por correo
           ── funciones: archivos · usuarios · exportar
                           │  GitHub App, solo con ese repositorio
                           ▼
  Repositorio privado del edificio: PDF, fotos e índice
                           │  se descarga cada mañana
                           ▼
  Copia en el ordenador de la oficina
```

| Pieza | Dónde está | Qué hace |
|---|---|---|
| La web | [`app/`](app/README.md), publicada en Cloudflare Pages | Lo que usan la administración, la guarda, las empresas y la consulta |
| La base de datos | [`supabase/`](supabase/README.md), en un proyecto de Supabase | Guarda las fichas, los partes y los usuarios, y decide qué ve cada uno |
| Las funciones | [`supabase/functions/`](supabase/functions/README.md), en el mismo proyecto | Son lo único que escribe en el repositorio del edificio |
| El repositorio del edificio | Un repositorio **privado** de GitHub, hecho con [`plantilla-edificio/`](plantilla-edificio/README.md) | Guarda los PDF, las fotos y el índice |
| Las herramientas de carga | [`herramientas/`](herramientas/README.md), en el ordenador de la oficina | Cargan de una vez la documentación que ya existe |

## Qué hace falta

### Programas

| Programa | Versión | Para qué | Cuándo |
|---|---|---|---|
| [Git](https://git-scm.com/downloads) | Reciente | Bajar el código | Siempre |
| [Node.js](https://nodejs.org/) | 24 o posterior | La web, las comprobaciones, la CLI de Supabase y las herramientas | Siempre |
| [GitHub CLI](https://cli.github.com/) (`gh`) | Reciente | Entrar en GitHub desde la terminal | Recomendado |
| [Deno](https://deno.com/) | 2 | Los tests de las funciones | Solo si cambias `supabase/functions/` |
| Python, Tesseract, Ghostscript, LibreOffice y OCRmyPDF | Ver su README | Preparar el papel escaneado y los `.docx` | Solo para la carga por lotes. Ver [cómo se instalan](herramientas/README.md#programas-que-hay-que-instalar) |

La CLI de Supabase no hay que instalarla: se usa con `npx -y supabase@3.1.0`. Docker no hace falta.

### Cuentas

| Cuenta | Para qué | Plan |
|---|---|---|
| GitHub | El código, el repositorio privado del edificio y la GitHub App | Gratuito. Mejor con una organización |
| Supabase | La base de datos, la entrada por correo y las funciones | Free para empezar, con una región de la UE |
| Cloudflare | Publicar la web con Pages | Gratuito |

### Los datos de conexión, y dónde va cada uno

Ninguno va en el código. Git ignora los archivos `.env` y `.pem`: no los saques de ahí ni los pegues en un issue.

| Dato | De dónde sale | Dónde va | ¿Es secreto? |
|---|---|---|---|
| Dirección del proyecto, `https://<referencia>.supabase.co` | Supabase, **Project Settings → Data API** | `app/.env`, Cloudflare y `herramientas/.env` | No |
| Clave pública (`sb_publishable_…`, o la antigua `anon`) | Supabase, **Project Settings → API Keys** | `app/.env`, Cloudflare y `herramientas/.env` | No: sin una persona conectada no da acceso a nada |
| Clave secreta (`sb_secret_…`) | Supabase, **Project Settings → API Keys** | Solo en Vault, para la exportación de cada noche. Las funciones ya la tienen | **Sí.** Se salta todos los permisos |
| `GITHUB_APP_ID` | La GitHub App | Supabase, **Edge Functions → Secrets** | No |
| `GITHUB_APP_PRIVATE_KEY` | La GitHub App, en un archivo `.pem` | Supabase, **Edge Functions → Secrets** | **Sí** |
| Nombre del repositorio del edificio, `<organizacion>/<repositorio>` | GitHub | La base de datos: tabla `edificios`, columna `repositorio` | No, pero tampoco va en el código |

## Parte 1. Probarlo en tu ordenador, sin cuentas

Así compruebas que todo funciona sin Supabase ni GitHub App. Solo hacen falta Git y Node.js. Es lo mismo que ejecuta GitHub en cada Pull Request.

```bash
git clone https://github.com/abauntz-sw/libro-edificio.git
cd libro-edificio
```

1. **La base de datos.** Crea las tablas en un PostgreSQL dentro de Node y comprueba lo que puede hacer cada perfil:

   ```bash
   npm install --no-save @electric-sql/pglite
   node supabase/tests/comprobar.mjs
   ```

2. **La web.** Tests, tipos y recorridos en un navegador de verdad. Los recorridos usan un Supabase de mentira, con datos ficticios:

   ```bash
   cd app
   npm install
   npm test
   npm run tipos
   npx playwright install chromium
   npm run e2e
   cd ..
   ```

   En Windows los recorridos también funcionan con Edge, sin descargar nada. En PowerShell: `$env:PLAYWRIGHT_CANAL='msedge'; npm run e2e`.

3. **Las herramientas de carga.** Sin Tesseract ni LibreOffice, sus tests se saltan las partes que los usan:

   ```bash
   cd herramientas
   npm install
   npm test
   cd ..
   ```

4. **Las funciones**, si tienes Deno. Dentro de cada una (`archivos`, `exportar` y `usuarios`):

   ```bash
   cd supabase/functions/archivos
   deno task tipos
   deno task test
   ```

Para usar la web de verdad hace falta la parte 2.

## Parte 2. Poner en marcha un Libro

Sigue los pasos en orden: cada uno usa lo del anterior. Hazlo primero con un proyecto de pruebas y datos ficticios, y después con el del edificio real.

### Paso 1. El proyecto de Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com/dashboard). Elige una región concreta de la UE, no la opción general «Europe».
2. Apunta su **referencia**: es la parte `<referencia>` de `https://<referencia>.supabase.co`. La usan los pasos siguientes.

### Paso 2. Las tablas y el edificio

Desde la raíz del repositorio, con `main` al día:

```bash
npx -y supabase@3.1.0 login
npx -y supabase@3.1.0 link <referencia>
npx -y supabase@3.1.0 db push --remote --dry-run
npx -y supabase@3.1.0 db push --remote
```

`--dry-run` enseña qué migraciones va a aplicar, sin tocar nada. Sin `--remote`, `db push` no llega al proyecto. En PowerShell, si dice que la ejecución de scripts está deshabilitada, escribe `npx.cmd` en lugar de `npx`.

Después, el edificio:

- **En un proyecto de pruebas**, carga el albergue ficticio: en **SQL Editor**, ejecuta todo [`supabase/seed.sql`](supabase/seed.sql). Solo se puede una vez por proyecto.
- **En el de un edificio real**, no cargues `seed.sql`. Crea solo el edificio en **SQL Editor**. El resto de su ficha se rellena después en la web:

  ```sql
  insert into public.edificios (nombre, tipo, municipio, provincia, repositorio)
  values ('<nombre del edificio>', 'alojamiento-colectivo', '<municipio>', '<provincia>', '<organizacion>/<repositorio>');
  ```

  `tipo` puede ser `residencial`, `alojamiento-colectivo`, `equipamiento` u `otro`. `repositorio` es el del paso 4: si aún no existe, pon el nombre que va a tener.

### Paso 3. La entrada por correo

La web no deja registrarse: solo entra quien da de alta la administración, con un código que le llega por correo, sin contraseña. En el panel de Supabase, **Authentication**:

1. **URL Configuration:**
   - **Site URL:** la dirección pública de la web, del paso 11. Mientras no la tengas, `http://localhost:5173`.
   - **Redirect URLs:** `http://localhost:5173` y, cuando la tengas, la dirección pública.
2. **Emails → Magic Link:**
   - **Subject:** `Tu código para el Libro del Edificio`.
   - **Body:** todo el contenido de [`supabase/templates/acceso.html`](supabase/templates/acceso.html).
3. **El código caduca en una hora** y la plantilla lo dice. Si cambias **Email OTP Expiration**, cambia también el texto.
4. **Los correos:** el plan gratuito envía muy pocos por hora. Para un edificio real, pon un servidor de correo propio en **Emails → SMTP Settings**.

Si la plantilla cambia en el repositorio, hay que copiarla otra vez: no llega sola. Más detalle en [El correo para entrar](supabase/README.md#el-correo-para-entrar).

### Paso 4. El repositorio privado del edificio

1. En GitHub, crea un repositorio **privado**, mejor dentro de una organización. Para pruebas, uno aparte, solo con documentos ficticios.
2. Copia en él el contenido de [`plantilla-edificio/`](plantilla-edificio/README.md): su README y las carpetas `documentos/`, `fotos/`, `firmas/`, `indice/` y `copia/`.
3. Si no lo hiciste en el paso 2, apunta su nombre en el edificio. En **SQL Editor**:

   ```sql
   update public.edificios set repositorio = '<organizacion>/<repositorio>' where nombre = '<nombre del edificio>';
   ```

### Paso 5. La GitHub App

Es un «usuario robot» con el que las funciones leen y escriben en el repositorio del edificio. No usa la contraseña ni el token de nadie.

1. En la organización: **Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Ponle un nombre y una dirección cualquiera en **Homepage URL**.
3. Desmarca **Webhook → Active**.
4. En **Repository permissions**, pon **Contents: Read and write**. Nada más.
5. En **Where can this GitHub App be installed?**, elige **Only on this account**.
6. Créala y apunta su **App ID**.
7. En **Private keys**, pulsa **Generate a private key**. Se descarga un archivo `.pem`: déjalo fuera del repositorio.
8. En **Install App**, instálala con **Only select repositories** y elige solo el repositorio del edificio.

### Paso 6. Los secretos de las funciones

En el panel de Supabase, **Edge Functions → Secrets**:

- `GITHUB_APP_ID`: el App ID.
- `GITHUB_APP_PRIVATE_KEY`: todo el contenido del `.pem`, con sus líneas «BEGIN» y «END».

Después borra el `.pem` del ordenador. Si un día hace falta otra, se genera una clave nueva en la App y se borra la vieja.

Ponlos desde el panel. Con `supabase secrets set`, una clave de varias líneas puede quedarse solo con la primera. Ver [Los secretos](supabase/functions/README.md#3-los-secretos).

### Paso 7. Publicar las funciones

Desde la raíz del repositorio:

```bash
npx -y supabase@3.1.0 functions deploy archivos --remote=<referencia> --use-api
npx -y supabase@3.1.0 functions deploy usuarios --remote=<referencia> --use-api
npx -y supabase@3.1.0 functions deploy exportar --remote=<referencia> --use-api
```

`--use-api` las prepara en Supabase, así que no hace falta Docker. Cada una comprueba por su cuenta quién la llama: por eso llevan `verify_jwt = false` en [`supabase/config.toml`](supabase/config.toml).

| Función | Qué hace |
|---|---|
| `archivos` | Sube y descarga los documentos y las fotos de los partes |
| `usuarios` | Da de alta a una persona y le envía el correo para entrar |
| `exportar` | Deja cada noche el índice en el repositorio del edificio |

### Paso 8. El índice de cada noche

`exportar` se lanza cada noche desde la propia base de datos.

1. En **Database → Extensions**, activa `pg_cron` y `pg_net`.
2. En **SQL Editor**, guarda en Vault, la caja fuerte de Supabase, la dirección del proyecto y la clave secreta:

   ```sql
   select vault.create_secret('https://<referencia>.supabase.co', 'url_proyecto');
   select vault.create_secret('<la clave secreta, sb_secret_…>', 'clave_secreta');
   ```

   Después borra esa consulta del editor, para que la clave no quede escrita en ningún sitio.
3. Crea la tarea de las 2:00, hora universal, y pruébala sin esperar a la noche. El SQL de las dos cosas está en [Qué hace `exportar`](supabase/functions/README.md#qué-hace-exportar), en sus pasos 4 y 5.

### Paso 9. La primera persona administradora

A las demás las invita la administración desde la web. La primera hay que darla de alta a mano, porque todavía no hay nadie que pueda invitarla. Hacen falta su cuenta y su ficha:

1. **La cuenta.** En **Authentication → Users → Add user → Create new user**, escribe su correo y una contraseña larga al azar, que no se usará. Marca **Auto Confirm User**.
2. **La ficha.** En **SQL Editor**:

   ```sql
   insert into public.usuarios (edificio_id, auth_id, nombre, email, perfil)
   select e.id, a.id, '<su nombre>', a.email, 'admin'
   from auth.users a, public.edificios e
   where a.email = '<su correo>' and e.nombre = '<nombre del edificio>'
   returning nombre, email, perfil;
   ```

   Tiene que devolver una fila. Si no devuelve ninguna, el correo o el edificio no están bien escritos.

En un proyecto de pruebas, `seed.sql` ya trae personas ficticias sin cuenta. Para enlazarlas con una cuenta, ver [Dar de alta a una persona a mano](supabase/README.md#dar-de-alta-a-una-persona-a-mano).

### Paso 10. La web en tu ordenador

Copia `app/.env.ejemplo` como `app/.env`:

```bash
cd app
cp .env.ejemplo .env
```

En PowerShell: `Copy-Item .env.ejemplo .env`. Después, rellénalo:

```bash
VITE_SUPABASE_URL=https://<referencia>.supabase.co
VITE_SUPABASE_CLAVE_PUBLICA=<la clave pública>
```

Nunca la clave secreta: lo que empieza por `VITE_` acaba dentro de la web y lo puede leer cualquiera. Si se pone por error, `npm run build` se para y lo dice.

```bash
npm install
npm run dev
```

Abre http://localhost:5173, escribe el correo del paso 9 y entra con el código que te llega.

### Paso 11. Publicar la web

1. En Cloudflare, en **Workers & Pages**, crea un proyecto de Pages conectado a GitHub y elige este repositorio:

   | Ajuste | Valor |
   |---|---|
   | Rama de producción | `main` |
   | Carpeta raíz | `app` |
   | Orden de construcción | `npm run build` |
   | Carpeta de salida | `dist` |
   | Variables | `VITE_SUPABASE_URL` y `VITE_SUPABASE_CLAVE_PUBLICA`, como en el paso 10 |

2. Vuelve a Supabase, **Authentication → URL Configuration**. Pon la dirección pública como **Site URL** y añádela a **Redirect URLs**.

Desde entonces, cada cambio que entra en `main` se publica solo. Cada rama tiene además su propia dirección de prueba. Para entrar también desde esas, añade su patrón a **Redirect URLs**, por ejemplo `https://*.<proyecto>.pages.dev/**`.

### Paso 12. Configurar el edificio

Entra en la web con la persona administradora. En **Configuración**:

1. **Edificio:** completa la ficha.
2. **Empresas y personas:** las empresas mantenedoras y los contactos.
3. **Instalaciones:** cada una, con su empresa y sus revisiones previstas.
4. **Tipos de documento:** solo si hacen falta otros, además de los que vienen de serie.
5. **Usuarios:** invita a la guarda, a las empresas y a la consulta. Les llega el correo con el código.

### Paso 13, si hace falta. Cargar la documentación que ya existe

Se hace en el ordenador donde está la documentación, con [`herramientas/`](herramientas/README.md):

1. Instala los programas de su README. Solo hacen falta para el papel escaneado y los `.docx`.
2. Copia `herramientas/.env.ejemplo` como `herramientas/.env`, y pon la dirección, la clave pública y el correo de una persona administradora.
3. `importar` sube los archivos con tu propia cuenta de GitHub, así que necesitas poder escribir en el repositorio del edificio. Entra con `gh auth login` y `gh auth setup-git`.
4. El orden es `preparar`, `escanear`, rellenar el listado a mano, `importar --simular` y, si todo sale bien, `importar`.

El listado lleva nombres de documentos reales: guárdalo fuera de este repositorio.

### Paso 14, si hace falta. La copia de la oficina

Un ordenador con Windows guarda una copia completa del repositorio del edificio, y se pone al día cada mañana. Necesita Git y una cuenta de GitHub que solo pueda **leer** ese repositorio.

Se clona en una carpeta de nombre corto, como `C:\LibroEdificio`, y se crea la tarea programada. Los pasos están en [`plantilla-edificio/copia/`](plantilla-edificio/copia/README.md).

## Comprobar que todo está conectado

| Prueba | Qué comprueba | Si falla, mira |
|---|---|---|
| Entrar con el código | La entrada por correo, las Redirect URLs y la ficha en `usuarios` | Pasos 3 y 9 |
| Subir un PDF ficticio, en **Subir** | `archivos`, la GitHub App y sus secretos | Pasos 4 a 7 |
| Registrar un parte con una foto | Lo mismo, para las fotos | Pasos 4 a 7 |
| Invitar a alguien, en **Configuración → Usuarios** | `usuarios` y el correo | Pasos 3 y 7 |
| Lanzar la exportación a mano | `exportar`, Vault y `pg_net`. En el repositorio aparece el commit «Actualiza el índice» | Paso 8 |
| `copia\comprobar.ps1`, en la oficina | Que la copia está al día | Paso 14 |

Si una función falla, el detalle está en Supabase, en **Edge Functions**, en los registros (**Logs**) de esa función.

## Mantenerlo al día

- **Migraciones nuevas:** con `main` al día, `db push --remote --dry-run` y después `db push --remote`. Ver [Poner al día un proyecto con la CLI](supabase/README.md#poner-al-día-un-proyecto-con-la-cli).
- **Funciones que cambian:** se publican otra vez, como en el paso 7.
- **La plantilla del correo:** si cambia, se copia otra vez a mano, como en el paso 3.
- **La web:** Cloudflare la publica sola cuando algo entra en `main`.

## Problemas frecuentes

- **PowerShell no deja ejecutar `npx` o `npm`:** escribe `npx.cmd` o `npm.cmd`.
- **El enlace del correo da error o lleva a otra web:** falta esa dirección en **Redirect URLs**.
- **No llega el correo:** el plan gratuito envía muy pocos por hora. Espera un rato, o pon un servidor de correo propio.
- **La persona entra, pero ve «No tienes acceso»:** tiene cuenta pero no ficha en `usuarios`, o su ficha está desactivada. Ver el paso 9.
- **Al subir, «La clave privada de la GitHub App está vacía o no es un PEM»:** el secreto se quedó a medias. Pégalo otra vez desde el panel.
- **`db push` no aplica una migración antigua:** ver `--include-all` en [Poner al día un proyecto con la CLI](supabase/README.md#poner-al-día-un-proyecto-con-la-cli).

## Para colaborar

Empieza por [`docs/GUIA-INICIO.md`](docs/GUIA-INICIO.md): las herramientas, Git y el primer Pull Request. Las reglas del proyecto están en [`CLAUDE.md`](CLAUDE.md), y las tareas, en los [issues](https://github.com/abauntz-sw/libro-edificio/issues), ordenadas por milestones.

En cada Pull Request, GitHub comprueba:

| Qué | Dónde |
|---|---|
| Los permisos de la base de datos, y que las migraciones se aplican | [`base-de-datos.yml`](.github/workflows/base-de-datos.yml) |
| Los tests, los tipos, la construcción y los recorridos de la web | [`app.yml`](.github/workflows/app.yml) |
| Los tests y los tipos de las funciones | [`funciones.yml`](.github/workflows/funciones.yml) |
| Los tests y los tipos de las herramientas de carga | [`herramientas.yml`](.github/workflows/herramientas.yml) |

Si difieren los planes, [`docs/PLAN-BELAGUA.md`](docs/PLAN-BELAGUA.md) manda sobre [`docs/PLAN.md`](docs/PLAN.md).

## Carpetas

| Carpeta | Qué contiene |
|---|---|
| [`app/`](app/README.md) | La web |
| [`supabase/`](supabase/README.md) | Las migraciones, el albergue ficticio, las comprobaciones de permisos y la plantilla del correo |
| [`supabase/functions/`](supabase/functions/README.md) | Las funciones `archivos`, `usuarios` y `exportar` |
| [`herramientas/`](herramientas/README.md) | La carga por lotes |
| [`plantilla-edificio/`](plantilla-edificio/README.md) | El molde del repositorio privado de cada edificio, con la copia de la oficina |
| [`edificio-ejemplo-entrada/`](edificio-ejemplo-entrada/README.md) | Documentos ficticios para probar la carga |
| [`docs/`](docs/) | Los planes y la guía de inicio |

## Licencia

Apache 2.0, ver [`LICENSE`](LICENSE).

## Autores

Ver [`AUTHORS`](AUTHORS).
