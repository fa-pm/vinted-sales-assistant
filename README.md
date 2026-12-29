# Asistente Vinted — Sidebar para crear y editar anuncios

Extensión de navegador (Chrome/Edge/Brave, Manifest V3) que muestra una **sidebar dentro del formulario de Vinted al crear un artículo nuevo (`/items/new`) o al editar uno existente (`/items/<id>/edit`)**. Lee los datos que ya están en el formulario (título, descripción, precio, categoría, marca, estado, color, material, talla y fotos), los analiza localmente y propone un **título, una descripción concisa con hashtags y un precio** que se pueden editar y **escribir directamente en el formulario** (in-place) con un clic. En un artículo nuevo basta con subir las fotos y, cuando aparezcan los campos de título y descripción, usar la sidebar; también funciona si rellenas antes algunos campos.

Sin scraping, sin cookies y sin credenciales: la propuesta se calcula en tu navegador mientras editas tu propio anuncio. Opcionalmente puede analizar las fotos con **la IA que tú elijas**: en tu ordenador (**LM Studio, Ollama, vLLM**, sin que nada salga de tu red) o en la nube con tu propia clave (**OpenAI, Gemini, Claude, OpenRouter** u otro servicio compatible con OpenAI). Sin servidores intermedios ni cuentas de esta extensión.

> Proyecto independiente y **no oficial**: no está afiliado ni respaldado por Vinted. Antes de usarlo, lee la sección [Privacidad, cumplimiento y verificación de las normas de Vinted](#privacidad-cumplimiento-y-verificación-de-las-normas-de-vinted).

---

## Instalación (modo desarrollador)

1. Abre `chrome://extensions` (o `edge://extensions`, `brave://extensions`).
2. Activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y selecciona la carpeta `vinted-sales-assistant/` (la que contiene `manifest.json`).
4. Entra en Vinted, pulsa **Vender** (artículo nuevo) o abre **Editar** en uno de tus artículos. En cuanto el formulario muestre los campos de título y descripción aparecerá un botón flotante **✦** abajo a la derecha.

> Firefox: `about:debugging` → «Este Firefox» → «Cargar complemento temporal…» → `manifest.json`. La extensión está pensada y probada para Chromium.

## Uso

1. En la página de artículo nuevo o de edición, pulsa el botón **✦**.
2. **Pestaña «Propuesta»** (pensada para quien no sabe de informática: solo lo necesario)
   - **Título** editable (contador 64) y **Descripción** editable (contador 2000), con la plantilla fija en español (ver abajo) y un botón «↺ Volver a generar». Los **hashtags** son chips: pulsa uno para añadirlo o quitarlo.
   - **Precio** editable, con los chips de precio que recomienda Vinted (Ganga / Óptimo / Prémium) y una frase si tu precio queda fuera del rango óptimo.
   - **Revisa antes de aplicar**: como máximo **3 avisos**, solo los importantes (datos de tu texto que la propuesta pierde, título o descripción vacíos, pocas fotos). Si no hay nada importante, no aparece.
   - **Mejorar con IA**: un único botón. Si LM Studio no está listo, muestra 4 pasos sencillos. Los ajustes técnicos (dirección y modelo) quedan plegados en «Ajustes de IA», y lo que ha detectado la IA en «Ver lo que ha detectado».
3. Pulsa **«Aplicar N cambios»**: se escribe en los campos reales del formulario (título, descripción y precio) con eventos `input`/`change`, como si tecleases, y se comprueba su lectura posterior.
4. Revisa el resultado en el formulario y pulsa **Guardar** en Vinted.

Otros botones:

- **↻ Actualizar**: vuelve a leer el formulario (útil si has cambiado marca, color, talla… en Vinted) y regenera la propuesta desde cero (descarta el borrador guardado de ese anuncio).
- **Cerrar (✕)** / **Esc**: cierra la sidebar.

### Rendimiento de tu armario (pestaña «Armario»)

En tu armario (`/member/<tu id>`, filtro «Activos») el botón ✦ abre una sola pestaña, **«Armario»**, con un resumen de los anuncios cargados: total, visitas (y media), favoritos, los anuncios **sin movimiento** (0 visitas y 0 favoritos) y **los que más se mueven**, con un enlace «Abrir anuncio».

- Usa solo las visitas y favoritos que Vinted ya muestra en cada tarjeta. **No estima fechas.**
- Vinted carga el armario de 20 en 20: **baja hasta el final** para que entren los demás en el resumen. La extensión no hace scroll, no abre anuncios, no hace peticiones y **no borra, edita ni republica nada**.
- Código: [`content/closet.js`](content/closet.js); demo local: `demo/closet.html`.

### Guardar un anuncio para borrarlo y republicarlo (pestaña «Guardados»)

Pensado para anuncios antiguos que quieres borrar y volver a subir sin descargar las fotos una a una:

1. Abre la **edición** del anuncio, entra en la pestaña **«Guardados»** y pulsa **«Guardar este anuncio (datos + fotos)»**. Se guardan título, descripción, precio, categoría, marca, talla, estado, color, material, extras y hasta 20 fotos.
2. Borra el anuncio en Vinted.
3. Pulsa **Vender**, abre la sidebar (✦) en la página de artículo nuevo, pestaña «Guardados», y pulsa **«Cargar en este artículo nuevo»**: las fotos se adjuntan al selector de fotos del formulario y se escriben título, descripción y precio. **La marca y el estado se seleccionan solos** en cuanto eliges la categoría (Vinted no muestra esos campos antes): la extensión abre cada desplegable, elige la opción que coincide con lo guardado y pulsa «Guardar», con los mismos clics que harías tú, solo si el campo está vacío y no estás usando otro desplegable ni escribiendo. Si la marca no aparece con ese nombre exacto, te avisa y la eliges tú. Categoría, talla, color y material los eliges tú; la sidebar te muestra los valores guardados como referencia.

**Copiar desde la página pública del anuncio.** Sin abrir la edición: en la página de uno de **tus** anuncios (`/items/<id>`) la sidebar (✦) muestra solo la pestaña «Guardados» con el botón **«Copiar anuncio (datos + fotos)»**. Lee título, descripción, precio, marca, estado, talla, color, categoría y las fotos de la galería que ya están en pantalla, y las guarda igual que desde la edición. Solo aparece si la página tiene el botón «Editar anuncio» (es decir, es tuyo): nunca en anuncios de otros vendedores. En pantallas estrechas Vinted puede cargar solo la primera foto de la galería; comprueba el número de fotos que indica el aviso al guardar.

Todo se guarda en **IndexedDB del navegador** (origen de Vinted), no se envía a ningún servidor, y se elimina con «Borrar» o al limpiar los datos del sitio. Las fotos se leen del propio anuncio (o del CDN `*.vinted.net` mediante el service worker, sin cookies). La extensión no publica ni borra nada por ti. **Aviso legal:** los Términos de Vinted (ap. 6) prohíben eliminar y volver a publicar el mismo artículo varias veces o varios artículos en bloque; úsalo de forma puntual. La sidebar te pedirá confirmación si repites un anuncio o cargas varios en pocos días.

### Varios anuncios a la vez (pestaña «Anuncios»)

Puedes tener varios artículos abiertos a la vez en pestañas distintas: tanto páginas de **Editar** como varios **artículos nuevos** sin publicar.

- Cada pestaña con formulario se registra sola y aparece en la pestaña **Anuncios** de las demás, con su miniatura, su título, si tiene **cambios pendientes** y su estado («Aplicado en el formulario · falta guardar en Vinted», «Sin cambios pendientes»…). Un artículo nuevo sin título aparece como «Artículo nuevo».
- Pulsa **«Abrir →»** en cualquier anuncio de la lista para saltar a esa pestaña (se activa la pestaña y su ventana) y abrir su panel automáticamente.
- El botón flotante **✦** lleva una insignia con el número de **otros anuncios abiertos**, y la pestaña «Anuncios» muestra ese mismo contador.
- **Cada anuncio guarda su propia propuesta** (título, descripción, precio, tono e idioma) en el `localStorage` de tu navegador, asociada al id del anuncio. En los artículos nuevos todavía no hay id: el borrador se asocia a la pestaña (clave `new-…` guardada en `sessionStorage`, que sobrevive a recargas y a los pasos del formulario), así que dos pestañas de artículo nuevo no se mezclan; al publicar y pasar a la página del anuncio creado se empieza con la clave de su id. Si cambias de pestaña, recargas (F5) o cierras y vuelves a abrir la edición, la propuesta vuelve tal como la dejaste, siempre que el formulario no haya cambiado por tu parte (si lo has editado a mano en Vinted, se descarta el borrador antiguo y se genera una propuesta nueva). Los borradores de más de 30 días se limpian solos.
- «Aplicar» y «↻ Actualizar» actúan **solo sobre el anuncio de la pestaña en la que estás**; nunca tocan los demás.
- La lista de pestañas abiertas vive solo en memoria local (`chrome.storage.session` del service worker, se borra al cerrar el navegador) y se sincroniza entre pestañas con mensajes internos de la extensión. No sale nada a la red.

### Mejorar la descripción con IA (tu ordenador o la nube, a tu elección)

La pestaña **«Propuesta»** incluye la sección **«Mejorar con IA»**: un modelo con visión describe lo que se ve en las fotos del anuncio y la propuesta se completa con ello. La extensión **no incluye ninguna IA ni ningún servicio propio**: tú eliges cuál usar en **Ajustes de IA → Servicio de IA**.

| Servicio | Dónde corre | Clave de API | Notas |
| --- | --- | --- | --- |
| **LM Studio** | Tu ordenador | No | Pestaña *Developer* → *Start Server* (`http://127.0.0.1:1234/v1`). Se marcan los modelos de visión. |
| **Ollama** | Tu ordenador o red | No | `ollama pull qwen2.5vl` (o `llava`, `gemma3`…). Arranca con `OLLAMA_ORIGINS=chrome-extension://*`: si no, Ollama rechaza a la extensión con un 403. |
| **vLLM** | Tu ordenador o red | Opcional | `http://127.0.0.1:8000/v1`, con un modelo de visión. |
| **OpenAI** | Nube | Sí | Modelo por defecto `gpt-4o-mini`. |
| **Google Gemini** | Nube | Sí | Usa su endpoint compatible con OpenAI. Modelo por defecto `gemini-2.5-flash`. |
| **Claude (Anthropic)** | Nube | Sí | API de mensajes de Anthropic. Modelo por defecto `claude-haiku-5-5`. |
| **OpenRouter** | Nube | Sí | Escribe el modelo que quieras (p. ej. uno con visión). |
| **Otro (compatible con OpenAI)** | Donde tú digas | Opcional | Cualquier servicio con endpoint `/v1/chat/completions` y modelos con visión (Groq, Together, DeepSeek, OpenCode…): pon su dirección `https://…/v1` y su clave. Comprueba en su documentación que el modelo admite imágenes. |

Cómo se usa:

1. En **Ajustes de IA** elige el servicio. Los locales no piden nada más; los de la nube piden tu **clave de API** (la consigues en la web de cada servicio).
2. Con un servicio en la nube, lee el aviso de **privacidad** y marca *«Lo entiendo y quiero usar este servicio»* (una vez por servicio). Chrome pedirá además **permiso para ese servidor concreto** la primera vez (se abre una pestaña de la extensión con un botón).
3. Pulsa **«↻ Detectar»** para ver los modelos disponibles (o escribe el nombre del modelo). Cada servicio recuerda su modelo y su dirección.
4. Pulsa **«✦ Mejorar con IA»**: si no hay modelo elegido, lo detecta solo y sigue con el análisis.

**Privacidad y seguridad con servicios en la nube:**

- Al analizar, se envían a ese servicio **hasta 6 fotos del anuncio y el texto del formulario** (título, categoría, marca, descripción actual…). Con LM Studio, Ollama o vLLM en tu ordenador no sale nada de tu red. Con la nube, rige la política de datos del proveedor y **puede costarte dinero** (tu clave, tu factura).
- La **clave de API** se guarda solo en este navegador (`chrome.storage.local`, **sin cifrar**, como cualquier extensión) y **solo la lee el service worker**: nunca llega a la página de Vinted ni a los content scripts, no se incluye en borradores ni en la sincronización, y no se muestra de nuevo (solo «✓ Clave guardada»). Está **atada al servidor** para el que la guardaste: si cambias la dirección, hay que volver a pegarla. En los servicios con dirección fija (OpenAI, Gemini, Claude, OpenRouter) la dirección no se puede cambiar, así que la clave no puede enviarse a otro sitio. Usa claves con **límite de gasto** y bórralas con «Borrar» cuando no las uses.
- **Permisos mínimos**: el manifiesto declara como opcionales `https://*/*` y `http://*/*`, pero Chrome **solo concede el servidor que elijas** (uno por servicio, tras un clic tuyo) y puedes revocarlo en `chrome://extensions` → Detalles → Acceso a sitios. Las direcciones deben ser `https://`; `http://` solo se admite en tu ordenador o tu red local (`localhost`, `127.x`, `10.x`, `192.168.x`, `172.16–31.x`, `*.local`). Los servicios «locales» rechazan cualquier dirección de internet.
- **Vinted**: la extensión no envía a Vinted nada de esto. Las fotos se leen de la propia página (o del CDN `*.vinted.net`, sin cookies) y salen únicamente hacia el servicio de IA que elijas.

Qué ocurre:

- **Dos modos según tu descripción.** Si ya has escrito algo (medidas, defectos, detalles…), ese texto es la fuente principal y se **mezcla con lo que se ve en las fotos**. Si la descripción está vacía (o solo tiene la plantilla de la extensión), las fotos son la única fuente y **pesan más**: se le pide más detalle de lo visible, sin inventar marca, talla, medidas, material ni estado que no se distingan.
- Se envían al modelo hasta **6 fotos** del anuncio, reducidas a **768 px** en JPEG. La extensión intenta leerlas de la página (incluidas las fotos recién subidas en un artículo nuevo, que el navegador muestra como `blob:`); si el CDN no deja por CORS, el service worker las descarga de `*.vinted.net` (solo imágenes de ese CDN, sin cookies) para pasarlas al modelo.
- El prompt obliga al modelo a describir **solo lo visible** y a dejar vacío lo que no distinga, con la misma política de «no inventar» (nada de marcas, tallas, medidas ni elogios que no se vean). Además se le envía el **título** y el **texto anterior de la descripción** como **fuente principal** (limpio de la plantilla, los hashtags y, si es de una versión anterior, el bloque inglés que generaba la propia extensión, y con sus saltos de línea). El prompt le exige **conservar todos sus datos concretos** (medidas, usos, modelo, accesorios, condiciones de lote o envío) y **nunca omitir ni suavizar los defectos** que mencione, y su `resumen` (hasta 420 caracteres) es una descripción nueva que **mezcla** lo que se ve en las fotos con todo lo ya escrito (sin repetir marca, color, talla ni estado, que van en su ficha, y sin hashtags). Se le pide un JSON estricto (`tipo`, `color`, `material`, `estado`, `detalles`, `palabras_clave`, `resumen`, `confianza`); si el modelo o el servidor no admiten `json_schema`, se reintenta sin modo estructurado y se extrae el JSON de la respuesta (aunque venga en un bloque markdown o con texto de razonamiento alrededor).
- **Revisión opcional de lo que ve la IA** (en «Ajustes de IA», activada por defecto). Es una segunda pasada: el mismo modelo recibe las fotos y una lista numerada de lo que ha dicho (detalles, frases del resumen, palabras clave y el material o estado si el formulario no los trae) y contesta para cada una «sí», «no» o «dudoso». Se quitan todas las que no confirma. **No se revisa lo que ya dice tu formulario o tu texto** (se compara por raíces de palabras), para no perder tus datos. Tarda unos segundos más por análisis. Si la segunda llamada falla, se usa el resultado de la primera. Las capturas de pantalla de otras webs que haya entre las fotos se ignoran.
- **Garantías en código, además del prompt** (`content/common.js`, `content/analyze.js`): (1) se **eliminan del texto de la IA las valoraciones positivas** que tú no escribiste («buen estado», «como nuevo»…), quitando solo esa parte de la frase; (2) las **frases tuyas con medidas, defectos, advertencias al comprador («mejor preguntar antes de comprar») o referencias a fotos («tercera foto»)** que la IA no recoja se **añaden tal cual** a «Detalles»; (3) se **quitan las frases en tercera persona sobre quien vende** («el vendedor estima que…») y se afirma el dato directamente; (4) se **quita cualquier mención al fondo o a la superficie de la foto** («doblado sobre una superficie con estampado floral»), que no es información del artículo. Además, el prompt pide un tono cuidado y de moda (corte, caída, silueta, cintura, tejido, estampado…), solo con lo que se ve y sin florituras, y neutro si la categoría es de hombre o de niños.
- Como red de seguridad, la pestaña de análisis **avisa** si tu descripción actual menciona medidas, usos o defectos (p. ej. «40 cm», «2 veces», «mancha») que la propuesta no recoge, con o sin IA. Un hashtag no cuenta como mención.
- Al terminar, la **propuesta se actualiza automáticamente**: el **título** se genera desde la plantilla si el campo está vacío o, si ya hay título escrito, se conserva y se completa con el tipo/color que vea la IA (si el formulario no los trae), la marca y la talla, sin duplicar ni pasar de 64 caracteres. La **descripción** mantiene la plantilla (**Color, Material y Estado**) y mete **dentro de «Detalles»** la descripción nueva que devuelve la IA (ya mezclada con lo visible y lo existente), en una sola línea, y su versión en inglés en el bloque inglés; el texto antiguo no se pega aparte, solo sirve de contexto al modelo, y si los campos de texto están vacíos se genera desde la plantilla. El precio se mantiene. El botón **«Añadir resumen a la descripción»** sigue disponible para reinsertar el resumen si lo quitas a mano, y **«Quitar resultado»** elimina la IA y regenera la propuesta solo con los datos del formulario. La IA nunca escribe en el formulario de Vinted por su cuenta: sigues teniendo que pulsar «Aplicar».
- El resultado se guarda con el borrador de ese anuncio y se restaura al volver a él (la elección de servicio, dirección y modelo se recuerda aparte, en todo Vinted). «↻ Actualizar» descarta el resultado.
- Si el servicio no es accesible o la clave falla, la sección muestra un error claro (clave no válida, límite o saldo, permiso pendiente…) y, en los locales, qué hay que arrancar.

### Qué se puede modificar in-place y qué no

| Campos | Comportamiento |
| --- | --- |
| Título, descripción, precio | Se **leen y se escriben** directamente en el formulario. |
| Categoría, marca, estado, color, material, talla | Son desplegables de Vinted: se **leen** y se usan en el análisis, los hashtags y la descripción, pero no se fuerzan desde la extensión al editar (cámbialos en Vinted y pulsa «Releer»). La única excepción es cargar un anuncio guardado en un artículo nuevo, donde marca y estado sí se seleccionan (ver «Guardar un anuncio…»). |

## Cómo se genera el contenido

La propuesta (título, descripción, hashtags y precio) es lógica local determinista en JavaScript puro (`content/analyze.js`), sin APIs externas. El análisis opcional con IA local (`content/ai.js`) solo completa huecos y añade el resumen y los detalles visibles cuando lo pides, y la propuesta se actualiza automáticamente:

- **Título**: mantiene el tuyo y añade marca/talla si faltan, respetando el máximo de 64 caracteres.
- **Descripción**: plantilla fija en español y los hashtags al final (Vinted ya ofrece traducir los anuncios, por eso no se genera versión en inglés):

  ```
  Mochila negra de Primark.            ← descripción corta (título + marca)

  • Color: Negro
  • Material: Cuerina
  • Estado: Nuevo sin etiquetas
  • Detalles: …                        ← resumen de la IA local, si se ha analizado

  Si tienes alguna duda o necesitas más fotos, escríbeme.

  #mochila #mochilanegra #primark …
  ```

  Las líneas sin dato se omiten. Marca y talla no van en viñetas (ya están en su campo de Vinted). Solo usa datos reales del formulario o del texto del anuncio: no añade frases de marketing ni características inventadas. Material y color se detectan también en el texto si el campo está vacío.
- **Talla**: solo se acepta un valor con forma de talla real (Única, XS–XXXL, 38, 38/40, 6-7 años, 12 meses, M (38)…). Cualquier otro valor (por ejemplo el `"on"` de un checkbox) se descarta y no aparece ni en título, ni en descripción, ni en hashtags.
- **Hashtags**: categoría (singular/plural), combinación categoría+color tal como aparece en el título (`#mochilanegra`), marca, color, materiales, estado, talla y hasta 4 palabras clave del título/descripción, sin duplicados y filtrando palabras vacías; máximo 12.
- **Precio**: compara el precio actual con las estrategias que Vinted ya muestra en el formulario.
- **Imágenes**: cuenta las fotos, avisa si hay pocas y estima el color dominante del centro de la primera foto (aprox.). Si el CDN de imágenes no permite leer píxeles (CORS), simplemente se omite esa estimación. En un artículo nuevo las miniaturas pueden añadirse o terminar de cargar **después** de que aparezcan los campos de título y descripción: la extensión vuelve a leerlas cada segundo (también si Vinted las pinta como `background-image`) y actualiza las fotos, la miniatura, el color dominante y los avisos sin tocar lo que estés escribiendo en la propuesta ni el borrador.

La propuesta es determinista e **idempotente**: si aplicas la propuesta y vuelves a leer, la propuesta regenerada coincide con lo aplicado («Sin cambios»).

## Tamaño y posición de la barra lateral

- **Anclada (por defecto):** al abrir la sidebar, la página de Vinted se estrecha y se hace a un lado en lugar de quedar tapada. La extensión reserva el ancho de la barra en el margen derecho de `<html>` (cabecera incluida, sin scroll horizontal) y restaura el margen original al cerrarla. El botón **⇥** de la cabecera alterna entre *anclada* y *superpuesta* (tapa la página como un panel flotante). Los modales de Vinted a pantalla completa pueden seguir quedando bajo la barra.
- **Tamaño:** arrastra el borde izquierdo (aparece una barra al pasar el ratón) para hacerla más ancha o estrecha, de 320 px hasta casi toda la pantalla. **Doble clic** o la tecla **Inicio** con el borde enfocado la devuelven a 404 px; **← →** cambian 24 px.
- Ancho y modo se guardan con `chrome.storage.local` y se comparten entre todos los dominios de Vinted (.es, .fr, .de…).
- No usa `chrome.sidePanel`: ese panel es una página aparte sin acceso directo al formulario, y habría que reescribir la extensión para comunicarse con el contenido por mensajes.

## Privacidad, cumplimiento y verificación de las normas de Vinted

> **Resumen**: por cómo está construida, la extensión no hace scraping, no llama a la API de Vinted, no usa cookies ni automatiza acciones (publicar, guardar, comprar, vender, mensajes o favoritos). Aun así, **no es posible garantizar al 100 % que Vinted no la considere una «herramienta de software externa»** de su apartado 6: sus Términos no mencionan extensiones ni dan una autorización expresa. La interpretación final es de Vinted. Esta sección documenta el análisis técnico y qué puedes comprobar tú mismo; **no es asesoramiento jurídico**.

### Qué dicen los Términos de Vinted (consultados el 23-12-2026)

Los [Términos y condiciones de uso de Vinted](https://www.vinted.es/terms_and_conditions), en la versión vigente desde el **5-10-2026**, establecen en el apartado 6 («Qué no debes hacer») que el usuario se compromete a:

- «no utilizar herramientas de software externas (incluidos, entre otros, bots, programas de extracción, programas de rastreo, arañas) al registrarte en el Sitio y/o al utilizar el Sitio y/o los Servicios (incluidos, entre otros, con el fin de promocionar Artículos, añadir Artículos a favoritos), salvo que dicho uso sea autorizado, ofrecido o permitido de cualquier otro modo por nosotros»;
- «no utilizar herramientas de software externas que puedan perturbar el funcionamiento normal del Sitio o de los Servicios, ni infectar o dañar el ordenador de otro Usuario»;
- «no realizar minería de datos, extraer datos, rastrear, desensamblar, descompilar ni aplicar ingeniería inversa a ninguna parte del Sitio»;
- «no eliminar y volver a publicar el mismo Artículo varias veces o varios Artículos en bloque».

Además: el apartado 14 exige que las fotos y la descripción sean propias y reflejen con exactitud el artículo (no copiadas de internet); el apartado 12 prohíbe el spam y los mensajes masivos; y el apartado 7 permite a Vinted tomar medidas proporcionales (aviso, ocultar o retirar un anuncio, bloquear funciones o la cuenta). Enlaza también con las [Normas del Catálogo](https://www.vinted.es/catalog-rules) y la normativa de la comunidad ([ayuda 349](https://www.vinted.es/help/349)).

En los términos consultados **no hay una autorización expresa** para usar extensiones de navegador ni herramientas de autocompletado. La cláusula es amplia («cualquier herramienta de software externa»), así que una extensión que lee y escribe en el formulario podría encajar en su literalidad. El diseño de esta extensión reduce el riesgo al mínimo (uso manual, solo tu propio anuncio, sin red hacia Vinted), pero **el riesgo residual no es cero**.

### Cómo encaja la extensión en cada norma

| Norma de Vinted | Qué hace la extensión | Riesgo |
| --- | --- | --- |
| Herramientas externas: bots, scraping, spiders (ap. 6) | Solo se activa cuando abres el formulario de **artículo nuevo o de edición** de tu propio anuncio y pulsas ✦ o «Aplicar». Lee el formulario de esa pestaña y no recorre el catálogo ni otras páginas. No automatiza publicar, guardar, comprar, vender, mensajes, favoritos ni promoción. | **Residual**: la cláusula puede interpretarse de forma amplia; no hay autorización expresa de Vinted. |
| No perturbar el funcionamiento del Sitio (ap. 6) | Sin peticiones a Vinted (ni API, ni endpoints internos, ni cookies). Un content script comprueba cada 1 s si existe el formulario (campos de título y descripción visibles, en `/items/new` o en `/items/<id>/edit`) y lee los campos solo al abrir o pulsar «↻ Actualizar». La UI vive en un Shadow DOM aislado. | Bajo |
| Minería de datos, scraping, ingeniería inversa (ap. 6) | No extrae datos de otros usuarios ni del catálogo; no descarga HTML ni tokens. Las únicas imágenes que se leen son las fotos del propio anuncio, y solo si activas la IA, desde `*.vinted.net`. Código legible, sin ofuscar, sin `eval` ni código remoto. | Bajo |
| Borrar y republicar en bloque (ap. 6) | No publica, guarda, borra ni duplica anuncios en Vinted; no hace clic en botones de Vinted. La pestaña «Guardados» **facilita** borrar y volver a publicar a mano un anuncio, así que añade salvaguardas: aviso destacado, confirmación si ese anuncio ya se cargó antes o si has cargado 3 o más en 7 días, contador «cargado N veces» (solo local) y nada de cargas masivas ni automáticas. | **Bajo-medio**: depende de que la uses puntualmente, un anuncio cada vez. Borrar y republicar repetidamente el mismo artículo, o varios en bloque, incumple los Términos. |
| Contenido veraz y propio (ap. 14) | Usa solo los datos del formulario y el texto existente; con IA, solo lo visible en las fotos del anuncio más esos datos, con instrucciones explícitas de no inventar. Aun así el modelo puede equivocarse: la propuesta es un borrador editable que debes revisar antes de guardar. | Bajo (depende de tu revisión) |
| Mensajes, reseñas y spam (ap. 12) | No participa en mensajes privados, valoraciones ni promoción. | Nulo |
| Datos personales y privacidad | No usa cookies, credenciales, cuentas ni telemetría. Solo guarda en tu navegador: `chrome.storage.session` (`va:openItems`, en memoria), `chrome.storage.local` (ajustes: ancho de la barra, servicio de IA elegido y, **solo dentro del service worker**, las claves de API que pegues), `localStorage` de la página (`va:draft:<id>` o `va:draft:new-…`) y `sessionStorage` (`va:new-item-key`). Con IA local, las fotos y el texto no salen de tu red; con un servicio en la nube que tú elijas y aceptes, viajan **solo** a ese servicio. | Bajo |

### Cómo corroborarlo tú mismo

1. **Permisos declarados**: en `chrome://extensions` → *Detalles* de la extensión, o abriendo [`manifest.json`](manifest.json). Solo pide `permissions: ["storage"]`, tres `host_permissions` fijos (`http://localhost/*`, `http://127.0.0.1/*`, `https://*.vinted.net/*`) y `optional_host_permissions` (`https://*/*`, `http://*/*`) que **solo se concretan, de uno en uno, cuando eliges un servicio de IA** y aceptas el aviso de Chrome. No pide `cookies`, `tabs`, `webRequest`, `scripting`, `history`, `identity`, `management` ni `downloads`.
2. **Red**: todas las peticiones pasan por `fetchWithTimeout` en `background.js` (el `fetch` de `demo/` es solo de la demo y la extensión no lo carga). Los destinos posibles son `baseUrl + /models`, `/api/v0/models` (solo LM Studio), `/chat/completions` o, en Claude, `/messages`, siempre en el servidor del servicio que hayas elegido (validado por `providerBase`: https, o http solo en tu red; sin credenciales en la URL) y URLs `https://*.vinted.net` validadas por `isAllowedImageUrl`, siempre con `credentials: 'omit'`. Puedes comprobarlo con:

   ```bash
   grep -rnE "fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts" --include='*.js' --exclude-dir=tests --exclude-dir=demo .
   grep -rnE "document\.cookie|chrome\.cookies|chrome\.webRequest|chrome\.scripting|Authorization|eval\(|new Function" --include='*.js' --exclude-dir=tests --exclude-dir=demo .
   ```

   El primer comando solo debe encontrar `importScripts('content/common.js')`, el `fetch(url, o)` interno de `fetchWithTimeout` y el `fetch(src)` de `content/ai.js`, que únicamente se usa para leer una URL `blob:` de la propia página (fotos recién subidas en un artículo nuevo) y convertirla a data-URI antes de enviarla al modelo local; el segundo no debe devolver nada.
3. **Prueba en vivo sin IA**: abre la edición de un anuncio (o un artículo nuevo hasta el paso de título y descripción), abre DevTools → **Network**, pulsa «Vaciar», usa la sidebar (abrir, regenerar, aplicar). No debe aparecer ninguna petición a `vinted.es`, `vinted.com` ni a otros dominios. Con la IA, las peticiones al modelo se ven en el *service worker* (`chrome://extensions` → «Service worker» → pestaña Network) o en los logs de LM Studio: solo `localhost`/`127.0.0.1` y, como mucho, alguna foto de `images*.vinted.net`.
4. **Escritura solo manual**: el botón «Aplicar» es el único que llama a `VA.apply.applyChanges` (`content/apply.js`), y solo escribe título, descripción y precio con eventos `input`/`change`. La única excepción son los clics sintéticos de «Cargar en este artículo nuevo» (`selectBrand` y `selectCondition`, que abren los desplegables de marca y estado, eligen la opción guardada y pulsan «Guardar» de ese modal), que solo se ejecutan tras esa acción tuya, sobre un campo vacío y sin ninguna llamada a la API. La extensión nunca pulsa «Subir» ni publica. La IA nunca escribe en el formulario.
5. **Almacenamiento**: en DevTools → Application → Local Storage de Vinted solo aparecen claves con prefijo `va:` (`va:draft:<id>`, `va:draft:new-…`, `va:ai:config`); en Session Storage, `va:new-item-key`. La lista de pestañas abiertas vive en `chrome.storage.session` y se borra al cerrar el navegador. Los borradores de más de 30 días se eliminan solos.
6. **Prueba negativa**: cierra tu servidor de IA, usa una clave falsa o deniega el permiso de host y pulsa «Mejorar con IA»: debe mostrar un error claro sin hacer ninguna petición a Vinted ni a otros servidores.
7. **Tests**: `npm test` ejecuta 101 pruebas con `node:test` sin tocar Vinted (usan datos de ejemplo y un `chrome.*` falso).

### Cómo reducir el riesgo o tener certeza

- Úsala en tu propia cuenta, de forma manual y con poco volumen. No la emplees para lo que los Términos prohíben expresamente (promocionar artículos, añadir a favoritos, republicar en bloque, mensajes masivos) ni en cuentas ajenas.
- No automatices el guardado ni el envío del formulario: revisa siempre el texto generado (sobre todo el de la IA) y pulsa tú «Guardar» en Vinted.
- No modifiques la extensión para llamar a la API de Vinted, leer cookies o hacer peticiones en bucle.
- Si quieres una respuesta oficial, escribe al soporte de Vinted pidiendo confirmación por escrito con este caso concreto: «Uso una extensión de navegador propia y local que, solo cuando pulso un botón en la página de crear o editar mi propio anuncio, lee los campos de ese formulario y rellena título, descripción y precio; no hace scraping ni peticiones a la API, no usa cookies y no automatiza guardar, publicar, mensajes ni favoritos. ¿Está permitido?». Guarda la respuesta.
- Revisa los Términos cada cierto tiempo (versión y fecha indicadas arriba). Si Vinted los cambia, actualiza esta sección.
- Si la publicas en la Chrome Web Store, cumple además sus políticas (finalidad única, política de privacidad, sin código remoto) y deja claro que es un proyecto **no oficial** no afiliado a Vinted.

### Otras notas de privacidad

- La extensión solo lee el DOM de la página abierta (los campos del formulario de artículo nuevo o de edición). No hace crawling ni scraping, ni envía datos a terceros.
- Si usas IA local (LM Studio, Ollama, vLLM), las fotos del anuncio y los datos del formulario viajan únicamente a tu propio ordenador o red. Si eliges un servicio en la nube, viajan a ese servicio con tu clave y bajo su política de datos; la extensión nunca envía nada a un servicio que no hayas elegido tú.
- La UI vive en un Shadow DOM aislado para no alterar los estilos ni el comportamiento de Vinted.

## Estructura

```
vinted-sales-assistant/
├── manifest.json            # MV3, permiso storage, host_permissions solo localhost + vinted.net (IA local), service worker y content scripts
├── background.js            # Service worker: lista de pestañas con anuncios abiertos (nuevos o en edición) y salto entre ellas; puente con el servicio de IA elegido (local o nube) y claves de API, y fotos del CDN
├── grant.html / grant.js    # Página de la extensión para conceder permisos de host: los retenidos al actualizar y el del servidor de IA que elijas
├── content/
│   ├── common.js            # Utilidades compartidas: texto, validación de tallas, detección de /items/new, URL de LM Studio local y mensajería con la extensión
│   ├── extract.js           # Lee el formulario nuevo o de edición (selectores con alternativas y por etiqueta, talla heurística, fotos, estrategias de precio) y analiza color de fotos
│   ├── analyze.js           # Genera título, descripción, hashtags, precio sugerido y avisos (lógica pura, testeable)
│   ├── itempage.js          # Lectura de la página pública de tu anuncio (para «Copiar anuncio»)
│   ├── apply.js             # Escritura in-place compatible con inputs/textarea controlados (setter nativo + input/change + _valueTracker) y con contenteditable
│   ├── ai.js                # IA opcional: prompt, preparación de fotos (JPEG reducido), petición al servicio elegido vía service worker, parseo e inserción en la descripción
│   ├── sidebar.js           # Sidebar y FAB en Shadow DOM, estado, render, eventos (incluye configuración y resultado de la IA)
│   └── content.js           # Bootstrap: detecta el formulario (también en navegación SPA) y avisa a la sidebar
├── demo/
│   ├── edit-form.html       # Formulario de edición de ejemplo para probar sin abrir Vinted
│   └── mock-chrome.js       # Solo demo: emula chrome.runtime/service worker entre pestañas y el puente con LM Studio (la extensión real no lo carga)
├── content/closet.js        # Rendimiento del armario (visitas y favoritos de las tarjetas cargadas)
├── content/exports.js       # Guardado local de anuncios (datos + fotos) en IndexedDB
├── tests/
│   ├── analyze.test.js      # Tests con node:test (generación, precio, parseo, idempotencia…)
│   ├── ai.test.js           # Tests de la IA local (URLs locales, prompt multimodal, parseo de JSON, inserción en descripción, rechazos)
│   ├── background.test.js   # Tests del service worker con un chrome.* falso (registro, salida, foco, IA local y descarga de imágenes)
│   └── common.test.js       # Tests de utilidades compartidas (detección de la URL /items/new)
├── package.json
├── LICENSE
└── README.md
```

## Desarrollo y pruebas

**Evaluar la IA con tus propios anuncios.** La carpeta `eval/` tiene un conjunto de evaluación (fotos y respuestas anotadas a mano, que **no se suben a git**) y un script que pasa cada anuncio por el mismo prompt y la misma limpieza que la extensión, contra el servicio que elijas (por ejemplo tu LM Studio), y puntúa inventos, datos del vendedor conservados y tiempo. Mira `eval/README.md`.

```bash
node eval/ejecutar.js --modelo <modelo-con-visión> --repeticiones 2                # prompt actual
node eval/ejecutar.js --modelo <modelo-con-visión> --repeticiones 2 --verificar    # con la revisión
```

```bash
# Tests de la lógica (Node 18+)
npm test

# Demo local: ejecuta el servidor dentro de esta carpeta (la demo carga ../content)
# y abre http://127.0.0.1:8765/demo/edit-form.html
python3 -m http.server 8765
```

La demo incluye un formulario de edición de ejemplo (precio con recomendaciones, categoría, marca, estado, color, material, título y descripción) más una talla y tres fotos de ejemplo; el bloque «Eventos recibidos por el formulario» registra los `input`/`change` para comprobar la escritura in-place. `demo/mock-chrome.js` emula el service worker entre pestañas de la demo: abre dos pestañas con `?item=1` y `?item=2` para ver la pestaña «Anuncios» y el salto entre anuncios sin instalar la extensión (en la demo el salto abre el panel de la otra pestaña, pero no cambia de pestaña activa; eso lo hace el service worker real con `chrome.tabs.update`).

**IA en la demo**: solo se puede probar la interfaz de los servicios en la nube (la demo no llama a ellos; instala la extensión para usarlos). **IA local en la demo**: `mock-chrome.js` también emula el puente con LM Studio, pero como la petición la hace la propia página de la demo (no el service worker), LM Studio debe tener activado **«Enable CORS»** en *Developer → Server Settings* (en la extensión real no hace falta: el service worker tiene permiso de host y salta CORS). Si prefieres no tocar LM Studio, puedes probar el flujo con cualquier servidor local compatible con OpenAI que envíe `Access-Control-Allow-Origin`. La demo lleva tres fotos SVG de ejemplo que se convierten a JPEG recortado a 768 px antes de enviarse, igual que en Vinted.

Tests (`npm test`): 101 pruebas con `node:test` (lógica de propuesta, combinación del título y la descripción nueva sin duplicar el texto antiguo y generación desde plantilla, service worker de pestañas con registros simultáneos, IA local: validación de URLs locales, prompt multimodal, parseo de JSON con markdown/razonamiento, inserción en descripción, listado de modelos con detección de VLM, errores de servidor/red, descarga de imágenes solo del CDN de Vinted, detección de la página de artículo nuevo).

## Limitaciones y mantenimiento

- Los selectores se basan en el HTML real de edición (`#title`, `#description`, `#price`, `#category`, `#brand`, `#condition`, `#color`, `#material`, y `data-testid` como `title--input`, `price-input--input`, `pricing-strategy-item-*`). Para el formulario de **artículo nuevo** (`/items/new`), donde los campos pueden no tener `id`/`name`/`data-testid` estables y el formulario va por pasos, `getField` prueba primero esos selectores, luego `data-testid`/`id`/`name`/`aria-label`/`placeholder` parciales (en español e inglés) y, como último recurso, busca el campo asociado a una `<label>` que diga «Título», «Descripción» o «Precio». Si Vinted cambia el DOM, basta ajustar `FIELD_SELECTORS`, `LABEL_TEXT_RE` y los `data-testid` de `readPriceStrategies` en `content/extract.js`.
- **Talla**: no siempre es un `input` con `id="size"`; hay varias heurísticas (input directo, grupos accesibles con título «Talla», etiquetas de texto y, como último recurso, búsqueda en el título/descripción marcándola como «en el texto»). Si no aparece, la sidebar lo indica.
- El título, la descripción y los hashtags base son una plantilla editable determinista, no IA generativa; el resumen opcional de la IA es orientativo y depende del modelo de visión que elijas (revísalo siempre antes de aplicarlo). El análisis de color es aproximado y depende de CORS/canvas.
- La IA solo se comunica con el servicio que elijas en «Ajustes de IA» y con el CDN de imágenes de Vinted. Los servicios en tu ordenador usan `http://` sin autenticación (cambia la URL en «Ajustes de IA» si usas otro puerto); los de la nube, `https://` con tu clave. Los modelos sin visión pueden devolver texto poco fiable o rechazar las imágenes: usa uno de tipo VLM.
- Descripción, título y hashtags solo en español (plantilla fija); no se genera versión en inglés.

## Licencia

MIT. Consulta el archivo [`LICENSE`](LICENSE).
