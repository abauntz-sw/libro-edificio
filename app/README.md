# Aplicación web

La web del Libro del Edificio. Es una PWA: se abre en el navegador y también se puede instalar en el móvil como una app.

De momento es un esqueleto. Deja entrar con el correo, muestra el nombre del edificio y el informe de huecos, deja subir documentos y registrar partes.

## El menú

Todas las pantallas se eligen en el menú. Es una propuesta sobre la del #124: en lugar de una barra arriba, un menú a la izquierda, como el de Claude.

| Perfil | Opciones |
|---|---|
| Administración | Inicio · Archivo · Partes · Subir · Faltan · Registrar parte, y abajo Configuración |
| Guarda | Inicio · Archivo · Partes · Faltan · Registrar parte |
| Empresa | Inicio · Tus documentos · Partes · Subir · Registrar parte |
| Consulta | Inicio · Archivo · Partes · Faltan |

- **En el ordenador** está siempre a la izquierda. El botón de arriba lo pliega y deja solo los iconos. El navegador lo recuerda.
- **En el móvil** está escondido. ☰ lo abre por encima de la pantalla. Se cierra con ✕, con Escape, tocando fuera o al elegir una opción. Arriba se ve dónde se está. Lo que se puede hacer va abajo, en la [barra de abajo](#la-barra-de-abajo-en-el-móvil).
- **Al pie**, la persona conectada. Al pulsarla se abre «Cerrar sesión», que pregunta antes y avisa de los partes sin enviar.
- **La Papelera** es un apartado del Archivo, «Documentos | Papelera», solo para la administración. En el móvil, se pasa de uno a otro desde la barra de abajo.
- **«Atrás»** vuelve a la pantalla anterior, como antes (#93). «Inicio» del menú vuelve hasta Inicio, como hacía «← Inicio»: desde ahí, «atrás» sale de la aplicación.
- **Con algo a medias**, como un parte empezado, elegir otra opción pregunta antes, igual que «atrás».

Qué opciones ve cada perfil está en `src/menu.ts`. La base de datos comprueba los permisos igualmente.

## La barra de abajo, en el móvil

En el móvil, cada pantalla enseña su contenido, y lo que se puede hacer con él va en una barra abajo, al alcance del pulgar (#131). Lo que pasa a la barra no se repite en la pantalla. En el ordenador no hay barra: todo sigue como antes.

| Pantalla | Barra (en **negrita**, la principal) |
|---|---|
| Inicio | Buscar · **Registrar parte** |
| Archivo | Buscar · Organizar · Caducados · Papelera |
| Archivo, con una ficha abierta | Cerrar · Eliminar · **Descargar** |
| Papelera | Documentos |
| Partes | Instalación · **Registrar parte** |
| Partes, con una ficha abierta | Cerrar · **Certificado** |
| Subir | Elegir PDF · **Guardar** |
| Faltan | Descargar CSV · **Subir documento** |
| Registrar parte | Foto · Certificado · **Enviar parte** |
| Configuración | Sección · **Añadir…** (cambia con la sección) |

- **Como mucho 4 botones**, con icono y texto. La principal va a la derecha, en verde y más ancha.
- **Cada perfil ve lo suyo:** «Registrar parte», todos menos la consulta; la Papelera, Eliminar y «Subir documento», solo la administración; «Certificado» en Registrar parte, la administración y las empresas. En Faltan, sin «Subir documento», la principal es «Descargar CSV».
- **«Caducados»** se queda marcado mientras filtra, y arriba se dice qué se está viendo, con «Quitar». También **«Certificado»** en Registrar parte, mientras el parte lleva uno: al pulsarlo otra vez se elige otro, y se quita solo con «Quitar», junto a su nombre.
- **Eliminar** sigue preguntando: la barra pasa a «No · Sí, a la papelera», y el foco va a «No».
- **Lo secundario va en una hoja que sube desde abajo:** cómo organizar el Archivo, la instalación de Partes y la sección de Configuración. Es un diálogo: el foco se queda dentro, y se cierra con Escape, con «Listo», tocando fuera o al elegir.
- **No tapa nada:** la barra va después del contenido y se queda pegada abajo al bajar. Al final de la página, lo último se ve entero. Respeta la zona de abajo del móvil.
- **«Buscar»**, en Inicio, abre el Archivo con el buscador listo para escribir.

**Cómo está hecho.** La barra es un hueco en el marco (`Inicio.tsx`), pero sus botones los pone cada pantalla con `<Acciones>`, que los lleva al hueco con `createPortal`. Así cada botón se queda junto a su lógica: si hay una ficha abierta, si se está enviando… En el ordenador no hay hueco, y `<Acciones>` no pinta nada. Está en `src/Acciones.tsx`. «Foto», «Certificado» y «Elegir PDF» siguen siendo un `<input type="file">` dentro de su etiqueta, para que cualquier móvil abra su selector.

## Inicio

Al entrar, cada persona ve lo que le toca, de arriba abajo:

- **Las cifras (#125):** unas pocas, según el perfil. Cada una lleva a la lista que cuenta y cuenta lo mismo que ella, con sus mismos días. Ver [Las cifras de Inicio](#las-cifras-de-inicio).
- **Avisos:** documentos y revisiones vencidos, en rojo y primero, y los que vencen en los próximos 30 días. Los 30 días son la constante `DIAS_AVISO_INICIO` de `resumen.ts`. Sale de la vista `avisos`, que trae cada aviso con su instalación. Las revisiones de una instalación que «no aplica» o está «Fuera de servicio» no avisan.
- **Próximas revisiones:** las 5 siguientes desde hoy, aunque falten más de 30 días. Las que no tienen fecha (periodicidad por definir) no salen.
- **Últimos partes:** los 5 más recientes que ya han llegado al Libro, con quién los hizo. A la guarda se le marcan los suyos, y a una empresa, los de su empresa. Los que siguen en el móvil salen aparte, en «Pendientes». Al tocar uno se abre su ficha en [Partes](#partes), y «Ver todos los partes» lleva a la lista entera.
- **Documentación que falta:** cuántos documentos faltan, con un botón al informe de huecos.

Un documento lleva a su ficha del Archivo, y una revisión, a registrar su parte con la instalación ya elegida, como un QR. La consulta solo mira: las revisiones no la llevan a ningún sitio. En el ordenador, la guarda y las empresas tienen «Registrar parte» arriba y grande. En el móvil está abajo, en la barra.

No se filtra por perfil en la pantalla: la base de datos devuelve a cada persona lo suyo. Una empresa solo recibe lo de sus instalaciones, y ve sus nombres debajo de los botones.

Sin red se ve lo de la última vez, con el aviso «Sin conexión». Si hay red pero la lectura falla, también, con el aviso «No se ha podido leer lo de ahora». Qué está vencido se calcula con la fecha de hoy, así que lo guardado ayer se lee bien hoy.

### Las cifras de Inicio

| Perfil | Cifras | Adónde llevan |
|---|---|---|
| Administración | Documentos caducados · Caducan en 90 días · Revisiones vencidas · Partes rechazados en este móvil · Documentación completa | Archivo con «Caducados» · Archivo con «Caducados» · Avisos · el aviso del móvil · Faltan |
| Guarda | Revisiones esta semana · Partes sin enviar en este móvil · Avisos | Próximas revisiones · el aviso del móvil · Avisos |
| Empresa | Revisiones en 30 días · Documentos tuyos que caducan · Partes enviados este año | Próximas revisiones · Tus documentos con «Caducados» · Partes |
| Consulta | Documentos en vigor · Revisiones al día · Documentación completa | Archivo con «Caducados» · Avisos · Faltan |

- **Los días son los de su lista.** Los documentos que caducan pronto, a 90 días, como «Caducados» del Archivo (`DIAS_AVISO`). Las revisiones, a 30, como los avisos (`DIAS_AVISO_INICIO`).
- **Documentación completa** es la parte de lo que pide la plantilla que ya está: los documentos que pide cada tipo de instalación (`plantilla_documentos`) en las instalaciones activas o por confirmar, menos los que faltan. Se redondea hacia abajo: con algo pendiente, nunca dice «100 %».
- **Revisiones al día** son las que tienen fecha y no están vencidas. Una sin fecha, porque aún no se ha registrado su primer parte o su periodicidad está por definir, no cuenta como al día, y la marca lo dice: «3 sin fecha». Si hay alguna vencida, la marca dice cuántas vencidas.
- **Los partes de este móvil** solo los sabe el móvil: la cola guarda los que esperan la red y los rechazados. Si no hay ninguno, la cifra no se toca, porque no hay nada que ver.
- **Documentos tuyos** son los que subió la cuenta de la empresa (`subido_por`). Una empresa no puede leer las otras cuentas de su empresa, así que no cuenta lo que subieron ellas.
- Cada cifra lleva una marca escrita, «Urgente», «Pronto» o «Ninguno», para que no dependa solo del color.

Las cuentas están en `src/panel.ts`, sin pantalla, y se prueban en `tests/panel.test.ts`.

## Partes

Los partes que ya han llegado al Libro (#80), de más nuevo a más viejo. Todos los perfiles los consultan; nadie los cambia ni los borra.

- **Instalación:** «Todas» o una. Con una, las filas no repiten su nombre. En el móvil se elige en una hoja, y «Registrar parte», en la barra, abre el formulario con esa instalación.
- **Cada fila** dice la frase, la fecha, quién lo hizo y el tipo. Si la administración lo registró en nombre de una empresa, dice las dos cosas: «Calor Ficticio SL · Lo registró la administración». La ficha, también. Debajo, si cierra una revisión, si lleva certificado y cuántas fotos.
- **De 20 en 20:** llegan los 20 más nuevos, y «Ver más partes» trae los siguientes. Así se abre rápido aunque haya cientos.
- **Al tocar uno**, su ficha se abre debajo de su fila: horas, materiales, la revisión que cierra, la próxima fecha si se apuntó, cuándo llegó, el certificado y las fotos. «Cerrar», o tocar otra vez la fila, la cierra y deja el foco en su fila. Es la forma de todas las listas: ver [Listas con ficha](#listas-con-ficha).
- **El certificado** se descarga como en el Archivo.
- **Las fotos** se ven en miniatura. Al tocar una se ve en grande, en un diálogo que se cierra con «Cerrar», Escape, «atrás» o tocando fuera. Sin cobertura, la foto que no baja se dice y se puede reintentar.

No se filtra por perfil en la pantalla: la base de datos devuelve a cada persona lo que ve. Una empresa solo recibe los partes de sus instalaciones.

Las fotos se piden a la función `archivos` con `fetch`, no con `supabase.functions.invoke` como los documentos: la librería solo entrega como archivo un PDF o un `application/octet-stream`, y una foto (`image/jpeg`) la leería como texto y la estropearía. Ver `bajarFoto` en `src/partes.ts`.

## Subir documentos

La administración y las empresas pueden subir PDF desde la web, sin herramientas ni Git. La guarda y la consulta no tienen la opción en el menú.

1. Se eligen o se arrastran los PDF. Cada uno, como mucho, 25 MB.
2. La web comprueba cada archivo antes de subir nada:
   - Si pasa del límite o no es un PDF, lo dice y no lo sube.
   - Calcula su huella (`sha256`) en el navegador. Si ese mismo archivo ya está en el Libro, o se repite en la tanda, avisa. Se puede quitar o guardar igualmente.
3. Se rellena la ficha de cada uno: título, tipo, fecha, caducidad e instalaciones. Una empresa tiene que marcar al menos una instalación suya. Al marcar una instalación, en la lista de tipos sale primero lo que le falta, según la plantilla.
4. **Guardar** manda los archivos uno a uno a la función `archivos`, que los guarda en el repositorio del edificio y crea su ficha.

Cada archivo lleva un identificador desde que se elige. Si una subida falla, por ejemplo por la cobertura, se pulsa Guardar otra vez y no se duplica nada.

El aviso de duplicados solo encuentra lo que la persona puede ver: una empresa no sabe si otra ya subió ese archivo.

**Por tipo (#137).** Con varios archivos, arriba se ve cuántos van de cada tipo y cuántos no lo tienen: «Certificado 3 · Memoria técnica 2 · Sin tipo 1». Los archivos no cambian de sitio al elegir su tipo. Al acabar, el mensaje dice cuántos se han guardado de cada uno, y «Ver en el Archivo, por tipo» lo abre ya organizado así. En el móvil, los grupos están en la hoja «Organizar», que llega abierta.

**Un tipo que no está en la lista.** Solo la administración: una empresa usa «Otro». Pasarlo después a su tipo, desde el Archivo, es el #86, aún sin hacer.

- Al final de la lista, «Nuevo tipo…» abre un campo para su nombre. Se escribe una vez, y los demás archivos de la tanda ya lo pueden elegir.
- Se crea al guardar, justo antes de subir su primer documento. Si se deja la tanda o se elige otro antes de guardar, no queda un tipo vacío. Si el tipo se crea pero su documento no llega a subirse, sí queda: al repetir se usa ese, y si no, se borra en Configuración › Tipos.
- Si ya hay uno con ese nombre, lo dice y usa ese. No cuentan las mayúsculas, las tildes, los espacios ni los signos.
- Si no se puede crear, su archivo dice por qué, los demás se guardan, y se puede repetir.
- Lo crea `tipo_documento_para`, en la base de datos, con un identificador legible como `memoria-tecnica`. Es el que va en el nombre del archivo en el repositorio.

## Informe de huecos

Dice qué documentos faltan en cada instalación y deja descargarlo en CSV. Sale de la vista `huecos` de la base de datos: lo que la plantilla pide para cada tipo de instalación y la instalación no tiene. Un documento en la papelera no cuenta.

La vista respeta los permisos: una empresa solo ve los huecos de su instalación. El CSV tiene el mismo formato que el índice del repositorio del edificio, para que Excel lo abra bien. Se crea en el navegador, sin pasar por ningún servidor.

## Registrar parte

Para anotar una intervención desde el móvil en menos de un minuto. Lo ven la administración, la guarda y las empresas. La consulta no.

1. **La fecha**, arriba. Empieza siendo hoy, en la hora del aparato, y se puede cambiar a un día anterior, no a uno futuro. La base de datos tampoco admite una fecha futura.
2. **¿Dónde?** Una lista desplegable con las instalaciones que la persona ve, menos las que no aplican. Una empresa solo ve la suya. Es una lista y no un botón por instalación porque un edificio puede tener muchas.
   - **Empresa que ha hecho el trabajo** (#151), solo para la administración: para lo que hace el mantenedor que entra con ese perfil, o lo que llega en un informe en papel. Sale al elegir la instalación, ya con la empresa que la mantiene, y se puede cambiar o dejar en «Ninguna». Va aquí y no más abajo para que se vea antes de enviar. Al cambiar de instalación pasa a ser la de la nueva, salvo que se haya elegido otra. Con una comprobación o una incidencia empieza en «Ninguna»: si no, constarían como trabajo de una empresa que no ha hecho nada. También ahí se puede elegir una. En la lista están las empresas, y también quien mantiene una instalación sin serlo, como un autónomo.
3. **¿Corresponde a una revisión prevista?** Solo salen las revisiones que esa persona tiene a su cargo; la administración ve todas.
   - Si la revisión tiene periodicidad, la pantalla dice a qué fecha pasará la próxima, contando desde la fecha del parte. La calcula la base de datos al guardar el parte.
   - Si no la tiene, pide la próxima fecha, que tiene que ser posterior a hoy, aunque el parte sea de otro día.
   - Si la revisión ya consta hecha después de la fecha del parte, la pantalla lo dice: un parte de antes no la mueve, porque una revisión no va hacia atrás.
4. **¿Qué has hecho?** Solo los tipos de ese perfil: la guarda, comprobación o incidencia; las empresas, preventivo, reparación, inspección, urgencia o elemento nuevo; la administración, todos. A la administración, debajo, le dice de quién constará el trabajo: la empresa puede cambiar con el tipo, y su campo está más arriba.
5. **Una frase**. Con «Elemento nuevo», para lo que se instala (#150), pide la marca, el modelo, el número de serie y una foto de la placa de características. No es obligatorio. El parte queda como registro: no da de alta una instalación.
6. **Técnico, horas y materiales**, plegados para que el formulario siga siendo corto: se abren al tocarlos. Las horas admiten coma («1,5»), y los materiales van uno por línea.
   - **Las empresas tienen el técnico a la vista, y es obligatorio.** Comparten código de acceso, y sin el nombre no se sabe quién hizo el parte. La base de datos tampoco lo admite sin técnico, pero solo a quien entra como empresa: los partes históricos, que se cargan sin usuario, no lo necesitan.
   - **Si la administración dice que es de una empresa**, el técnico también sale a la vista, pero no es obligatorio: de un informe en papel puede no saberse.
7. **Añadir foto**, si se quiere. Todos los que registran partes, también la guarda. Hasta 5 fotos, que se pueden quitar antes de enviar.
8. **Añadir certificado**, si se quiere. Solo para la administración y las empresas: la guarda no archiva documentos. Un PDF de hasta 25 MB.
9. **Enviar parte**.

Si falta algo o algo está mal (la fecha, el técnico o las horas), la pantalla lo dice y lleva a ese campo. Si estaba plegado, lo despliega.

El parte se guarda en la tabla `partes`, con la fecha elegida. El certificado, si lo lleva, se archiva con esa misma fecha. La base de datos pone el edificio, el autor y, a quien entra como empresa, la suya. Y vuelve a comprobar que ese perfil pueda registrarlo: solo la administración puede decir de qué empresa es.

El identificador del parte se crea en el móvil al empezarlo. Si el envío falla y se repite, la base de datos ve que ya lo tiene y no lo duplica.

Un parte no se cambia ni se borra. Una corrección es un parte nuevo.

El certificado se archiva como documento de tipo «Certificado», de la instalación del parte, con la función `archivos`. Va antes que el parte, porque el parte lo apunta en `certificado_id` y la base de datos no deja apuntar un documento que no existe. Su identificador se crea al elegir el archivo, así que reenviarlo tampoco duplica nada. Si el certificado no se puede archivar (por ejemplo, porque no es un PDF), el parte tampoco se envía, y la pantalla dice por qué.

Las fotos se comprimen en el móvil al elegirlas: se reducen a 1600 píxeles por el lado largo y se pasan a JPEG. Así una foto de varios MB se queda en unos cientos de KB, y de paso pierde los datos que llevaba dentro, como el lugar donde se hizo. Se envían con la función `archivos` **después del parte**, una a una, porque cada foto apunta a su parte. Cada una tiene su identificador, creado al elegirla, así que reenviarla no la duplica.

Si el parte llega pero una foto no se acepta (por ejemplo, porque el parte se recibió hace más de 7 días), el parte se queda como está y la pantalla lo dice. En Inicio queda el aviso, hasta que la persona lo descarta.

## Listas con ficha

En todas las listas que abren algo, la ficha se abre **justo debajo de su fila**, dentro de la lista (#122, #123): el Archivo, Partes y las listas de Configuración. Así, con muchas filas, no hay que volver arriba para ver la ficha ni bajar otra vez para seguir.

- **La fila es un botón**, con `aria-expanded`. La abierta se ve marcada con algo más que el color: negrita y la flecha hacia arriba.
- **Solo una abierta a la vez.** Al abrir otra, la anterior se cierra. Tocar la fila abierta la cierra.
- **Al abrirla**, la pantalla la trae a la vista con `scrollIntoView({ block: 'nearest' })`: si ya se ve, no se mueve. En el móvil deja sitio a la barra de arriba y a la de abajo.
- **Al cerrarla o guardar**, la lista sigue donde estaba, con el foco en la fila. El aviso de «Guardado» sale debajo de ella, no arriba del todo. Si se ha borrado, el aviso sale en su sitio.
- **Con cambios sin guardar**, abrir otra ficha pregunta antes de perderlos.
- **Si falla el guardado**, el error sale en su ficha. Si mientras tanto se ha cerrado o se ha abierto otra, sale debajo de su fila.
  - **En el Archivo**, lo mismo si falla el envío a la papelera o la descarga (#152). Si la búsqueda o un filtro han quitado esa fila de la vista, el error sale arriba de la lista y dice de qué documento es. Mientras se envía uno a la papelera no se puede eliminar otro.
- **Lo nuevo**, que aún no tiene fila, se abre arriba de la lista.
- **Si falla porque otra persona ha cambiado algo** después de abrir la lista, la lista se vuelve a leer sola, sin cerrar la ficha ni perder lo escrito (#153). Pasa, por ejemplo, al borrar un tipo al que acaban de subir un documento: la fila ya dice cuántos tiene. Si lo elegido en un desplegable ya no existe, se quita. Si no se puede volver a leer, se queda la lista de antes. Son los errores de la clase `HaCambiado`, en `src/fichas.ts`.

Está hecho una sola vez, en `src/Fila.tsx`: el componente `Fila` pinta la fila y su ficha, y `useFicha` lleva cuál está abierta, el foco, los avisos y los cambios sin guardar.

## Configuración

Lo que la administración cambia del edificio sin entrar en Supabase. Solo la ve la administración, abajo en el menú. Tiene cinco pestañas: Instalaciones, Empresas y personas, Tipos de documento, Usuarios y Edificio. Las cuatro primeras son las del prototipo; la del edificio la pide el #20.

Cada fila abre su ficha debajo, como en todas las listas: ver [Listas con ficha](#listas-con-ficha). Las revisiones previstas, que van dentro de la ficha de su instalación, también. Las pestañas no se mueven al abrir una ficha. Al pasar a otra pestaña, lo que no se haya guardado se pierde, como en el prototipo: solo se pregunta al abrir otra ficha.

### Instalaciones

Lo que hay en el edificio. Solo lo ve la administración. La lista va agrupada por tipo, con su estado, su empresa responsable y cuántos documentos, partes y revisiones tiene.

- **Añadir y editar:** nombre, tipo, estado, empresa responsable, dónde está, marca, modelo, número de serie, año y notas. Si la empresa no está, se crea desde el mismo formulario.
- **La empresa responsable** ve esa instalación, sus documentos y sus partes, y puede registrar partes en ella.
- **Estado:** las que «no aplican» no salen en el formulario de parte. Las demás, sí. Las que «no aplican» o están «Fuera de servicio» no avisan de sus revisiones, ni cuentan en las próximas revisiones ni en las cifras de Inicio. Al volver a «Activa», avisan otra vez: la revisión y su fecha no se tocan.
- **Borrar:** solo una instalación sin documentos ni partes. Sus revisiones previstas se borran con ella. Si tiene algo, se marca «Fuera de servicio» o «No aplica». Lo comprueba también la base de datos.
- **Su QR:** la ficha muestra el enlace que abre el parte con esa instalación elegida. Una instalación nueva lo tiene desde que se crea.
- **Revisiones previstas:** en la ficha de cada instalación, una vez creada. Son las que avisan en Inicio cuando se acerca su fecha.
  - Cada una dice qué se revisa, cada cuántos meses, quién se encarga, la última vez, la próxima, y de qué norma o documento sale.
  - Si la próxima se deja vacía, se calcula con la última vez y los meses. Sin próxima fecha no se guarda, porque no avisaría nunca.
  - «Confirmada por un técnico competente» pide antes la fuente. Mientras no se marca, sale «Sin confirmar».
  - Al registrar el parte de una revisión, la base de datos mueve sola su próxima fecha.
  - Al borrar una revisión, sus partes se quedan, pero sin el enlace a ella.

### Empresas y personas

Quién trabaja en el edificio: empresas mantenedoras, guardas, técnicos y otros. Solo lo ve la administración. La lista va por orden alfabético, con el papel de cada uno, su teléfono y las instalaciones que mantiene.

- **Añadir y editar:** nombre, si es una empresa o una persona, su papel en el edificio, teléfono y correo.
- **El papel no se cambia** si mantiene instalaciones o tiene una cuenta para entrar. Instalaciones solo ofrece las empresas mantenedoras, y la cuenta de una guarda o de una empresa va con un contacto de ese papel.
- **Borrar:** solo un contacto que no se usa en ningún sitio. Si mantiene una instalación, se encarga de una revisión, tiene partes o una cuenta para entrar, la ficha dice dónde se usa. Lo comprueba también la base de datos.

### Tipos de documento

Los que se eligen al subir un archivo. La lista va por orden alfabético, con cuántos documentos tiene cada tipo, también los de la Papelera.

- **De serie:** valen para cualquier edificio y no se cambian. En la base de datos no tienen edificio.
- **Propios del edificio:** se añaden y se renombran. El nombre no repite el de otro tipo, tampoco el de uno de serie, aunque cambien las tildes, las mayúsculas, los espacios o los signos: al subir un documento no se distinguirían.
- **Su identificador es legible**, como `memoria-tecnica`, porque va en el nombre de sus archivos. Lo pone `tipo_documento_para`, igual que al subir (#137). Al renombrar un tipo no cambia. Los que se crearon antes tienen un UUID y se quedan con él.
- **Borrar:** solo un tipo propio sin documentos. Lo comprueba también la base de datos.

### Usuarios

Quién puede entrar en el Libro y con qué perfil. Solo lo ve la administración.

- **Invitar:** nombre, correo y perfil. Le llega un correo con un enlace y un código para entrar. Una guarda o una empresa necesita su ficha de contacto: se elige, o se crea al invitar.
- **Editar:** el nombre, el perfil, el contacto y el último día de acceso. El correo no se cambia: es el de su cuenta.
- **Reenviar invitación:** solo a quien no ha entrado nunca.
- **Dar de baja y reactivar:** quien está de baja no ve nada, aunque tenga la sesión abierta. Sus partes y documentos se conservan. La base de datos no deja el edificio sin administración.

Invitar usa la función `usuarios`. Cada vez que alguien abre la aplicación se apunta su último acceso, con `anotar_acceso`.

### Edificio

La ficha del edificio: nombre, tipo, capacidad, dirección, años de construcción y de la última reforma, propiedad, gestión, temporada y notas.

- **Lo que no vale** se dice junto a su campo: un código postal sin sus 5 cifras, un año que no tiene 4 cifras o es del futuro, una reforma anterior a la construcción o una capacidad con decimales.
- **Al guardar,** el menú enseña el nombre nuevo.
- **El repositorio** del edificio no sale: la base de datos no deja cambiarlo desde la aplicación.

## Sin cobertura

En el refugio a menudo no hay red. Ningún parte se pierde por eso:

1. **El parte se guarda primero en el móvil**, en IndexedDB, con una copia de su certificado y de sus fotos si las lleva, y luego se envía. Solo se borra del móvil cuando ha llegado todo.
   Cada cosa que llega se quita de lo guardado: si la red se corta a mitad, el siguiente intento solo envía lo que falta.
2. **Si no hay red**, la pantalla lo dice y el parte queda pendiente. En Inicio se ve cuántos quedan, con un botón «Enviar ahora».
3. **Se reintenta solo** al abrir la aplicación, al volver la conexión y al volver a la pestaña. No se depende de que el navegador envíe en segundo plano, porque Safari, en iPhone, no lo hace.
4. **Nunca se duplica.** El identificador del parte lo crea el móvil, y la base de datos ignora uno que ya tiene. Da igual si la respuesta se perdió por el camino.
5. **Si la base de datos lo rechaza** (por ejemplo, porque la revisión ya no está a cargo de esa persona), no se reintenta: se conserva con el motivo. La persona lo ve en Inicio y decide si lo corrige o lo descarta.
   **«Corregir»** lo abre en el formulario con todo lo que llevaba: instalación, revisión, textos, certificado y fotos. Se envía con el mismo identificador, así que no se duplica. El rechazado se quita del móvil solo cuando el corregido llega o queda guardado en su lugar. Si el parte ya llegó y solo faltan fotos, no se corrige: los partes no se cambian. Si su certificado ya estaba en el Archivo, se queda con la fecha y la instalación con que llegó (#90).
   Un parte que guardó en el móvil una versión anterior de la app no lleva técnico, horas ni materiales. Se envía igual, y si es de una empresa, la base de datos lo rechaza por falta de técnico: se conserva con ese motivo.
6. **El formulario se abre sin red**, con las instalaciones y revisiones de la última vez que hubo conexión. No da ningún permiso: al enviar, la base de datos lo comprueba todo otra vez.
7. **Se pide almacenamiento persistente**, para que el navegador no borre los partes guardados si falta espacio o la app no se usa en días.

En un móvil compartido, cada persona solo envía los suyos. Al cerrar la sesión con partes pendientes, la aplicación avisa: se quedan en el móvil y se envían cuando esa persona vuelva a entrar.

Un envío que tarda más de 20 segundos se da por no llegado. Si en realidad llegó, el siguiente intento no lo duplica.

## Cómo se arranca

Hace falta Node.js. Desde esta carpeta:

```bash
npm install
```

Copia `.env.ejemplo` como `.env` y rellénalo con la dirección del proyecto de Supabase y su **clave pública**. Git ignora `.env`.

```bash
npm run dev
```

Abre la dirección que aparece, normalmente `http://localhost:5173`.

## Órdenes

| Orden | Qué hace |
|---|---|
| `npm run dev` | Arranca la web en tu ordenador. Se recarga sola al guardar |
| `npm test` | Ejecuta los tests |
| `npm run tipos` | Comprueba los tipos de TypeScript |
| `npm run build` | Construye la web en `dist/`, lista para publicar |
| `npm run preview` | Sirve `dist/`, para probarla como quedará publicada |
| `npm run iconos` | Vuelve a crear los iconos a partir de `public/icono.svg` |
| `npm run e2e` | Tests de extremo a extremo con Playwright: la web construida, en un navegador de verdad |

### Tests de extremo a extremo

Están en `e2e/`. Comprueban, cortando y devolviendo la red, que un parte llega al reconectar y no se duplica, también con su certificado, y que llega con su fecha, su técnico, sus horas y sus materiales. No usan ningún proyecto de Supabase: `e2e/supabase-falso.ts` contesta por él con datos ficticios.

La primera vez hay que descargar el navegador: `npx playwright install chromium`. En Windows también sirve Edge, sin descargar nada: `PLAYWRIGHT_CANAL=msedge npm run e2e` (en PowerShell, `$env:PLAYWRIGHT_CANAL='msedge'; npm run e2e`).

## Cómo se entra

1. La persona escribe su correo.
2. Supabase le envía un mensaje con un enlace y un código.
3. Pulsa el enlace o escribe el código.

Solo entra quien ya tiene cuenta en Supabase y ficha en la tabla `usuarios`. No hay contraseñas. El acceso con código para guarda y empresas llegará con la tarea 1.8.

Para que el enlace del correo vuelva a la web, su dirección tiene que estar en Supabase, en **Authentication → URL Configuration → Redirect URLs**. Añade `http://localhost:5173` y la dirección pública.

El plan gratuito de Supabase envía muy pocos correos por hora. La sesión se guarda en el navegador, así que no hay que entrar cada vez.

## Claves

- La aplicación usa solo la **clave pública**. Sin una persona conectada no da acceso a nada.
- Lo que empieza por `VITE_` acaba dentro de la web y lo puede leer cualquiera. Por eso la **clave de servicio** no va aquí nunca. Si alguien la pone por error, `npm run build` se para y lo dice.

## Publicación

El sitio va en Cloudflare Pages, conectado a este repositorio:

| Ajuste | Valor |
|---|---|
| Carpeta raíz | `app` |
| Orden de construcción | `npm run build` |
| Carpeta de salida | `dist` |
| Variables | `VITE_SUPABASE_URL` y `VITE_SUPABASE_CLAVE_PUBLICA` |

Después, añade la dirección pública a las Redirect URLs de Supabase.

## Código

| Archivo | Qué hace |
|---|---|
| `index.html` | La página. Carga `src/main.tsx` |
| `vite.config.ts` | Configura Vite y la PWA: nombre, colores e iconos. Deja que `npm run dev` lea las reglas de los nombres, que están en `supabase/functions/_compartido` |
| `src/main.tsx` | Arranca la aplicación y conecta con Supabase |
| `src/configuracion.ts` | Lee la dirección y la clave pública, y rechaza la clave de servicio |
| `src/App.tsx` | Decide qué pantalla toca según haya sesión o no |
| `src/Entrada.tsx` | Pantalla para entrar con el correo |
| `src/Inicio.tsx` | Lo que se ve al entrar: el menú y la pantalla elegida, y el historial para «atrás» |
| `src/Menu.tsx` | El menú lateral, y el de la persona con «Cerrar sesión» |
| `src/menu.ts` | Qué opciones del menú ve cada perfil, y en qué orden |
| `src/Partes.tsx` y `src/partes.ts` | La pantalla Partes: la lista por páginas, la ficha y las fotos |
| `src/UltimosPartes.tsx` | Una lista de partes, la de Inicio y la de Partes |
| `src/panel.ts` | Las cifras de arriba de Inicio: qué cuenta cada una y adónde lleva |
| `src/Fila.tsx` y `src/fichas.ts` | Las listas que abren la ficha debajo de cada fila: `Fila`, `useFicha` y dónde va el aviso |
| `src/PantallaConfiguracion.tsx` | La pantalla Configuración y sus pestañas. No tiene que ver con `configuracion.ts` |
| `src/acceso.ts` | Lee quién es la persona conectada y cuál es su edificio |
| `src/Mensaje.tsx` | Pantalla con un solo mensaje |
| `src/estilos.css` | Colores, letras y formas. Las letras son las del prototipo; los colores y las esquinas de 8 px, los del #127 |
| `src/cola.ts` | Los partes guardados en el móvil hasta que llegan |
| `src/recuerdo.ts` | Lo último que se leyó bien, para trabajar sin red |
| `src/Pendientes.tsx` | El aviso de partes sin enviar y de los rechazados, con «Corregir» y «Descartar» |
| `public/` | Iconos de la app |
| `tests/` | Tests |
| `e2e/` y `playwright.config.ts` | Tests de extremo a extremo |
