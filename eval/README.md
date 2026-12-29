# Conjunto de evaluación

Una carpeta de anuncios tuyos, con sus fotos y con la **respuesta correcta anotada a mano**, para medir con números si la IA inventa datos y comparar modelos (LM Studio, Ollama, OpenAI, Gemini, Claude…) o cambios de prompt.

Hay una **plantilla de anotación**, un script para **importar tus anuncios** desde la exportación de datos de Vinted y otro, `ejecutar.js`, que ejecuta la evaluación y la puntúa.

## Estructura

```
eval/
├── README.md              (este archivo)
├── plantilla.json         copia este archivo para cada anuncio nuevo
├── importar.js            crea anuncios desde tu exportación de datos de Vinted (todo local)
├── ejecutar.js            pasa los anuncios por la IA y puntúa el resultado
├── ejemplos/              tres anuncios INVENTADOS, solo para ver cómo se rellena (van en git)
├── data/                  tus anuncios reales: NO se sube a git (ver .gitignore)
│   └── mochila-azul/
│       ├── anuncio.json   la anotación (copia de plantilla.json rellenada)
│       ├── 1.jpg
│       ├── 2.jpg
│       └── 3.jpg
└── informes/              resultados de las pruebas: tampoco se sube a git
```

Cada anuncio es una carpeta dentro de `data/` con su `anuncio.json` y las fotos que cite en `fotos`.

## Importar desde tu exportación de datos de Vinted

Vinted te deja descargar tus datos (Ajustes, Privacidad, Descargar mis datos). La carpeta `listings/` trae `index.html` y las fotos de cada anuncio. El script solo **lee archivos de tu disco**: no hace ninguna petición a Vinted ni a ningún otro sitio.

```bash
node eval/importar.js <carpeta>/listings --lista
node eval/importar.js <carpeta>/listings <id> [<id> ...] [--conjunto reservado]
```

- `--lista` muestra id, fecha, número de fotos y título. `ORI` significa que la descripción es la original del vendedor. `EXT` significa que lleva la plantilla de la extensión, es decir, es una propuesta ya aplicada y no sirve como texto de partida.
- Con ids, crea `eval/data/<nombre>/anuncio.json` con el formulario ya relleno y copia hasta 6 fotos.
- El script **no** rellena `se_ve`, `no_se_sabe`, `prohibido` ni `debe_conservar`: eso hay que anotarlo mirando las fotos. `revisado: false` marca los pendientes.
- La exportación no trae la categoría. Se puede dejar vacía.

## Cómo anotar un anuncio (3 a 5 minutos)

1. Crea `data/<id>/` y copia dentro `plantilla.json` como `anuncio.json`. Usa un `id` corto y sin espacios.
2. Pon las fotos del anuncio (las mismas que verá el modelo) y lístalas en `fotos`.
3. Rellena `form` **tal como estaba el formulario antes de usar la extensión**: título, descripción, categoría, marca, color, material, estado y talla. Deja vacío lo que estuviera vacío. Si `description` está vacía, se prueba el modo solo fotos.
4. Rellena `se_ve` con **solo lo que se ve sin ninguna duda** en las fotos. Si dudas, no lo pongas.
5. Rellena `no_se_sabe`, `prohibido` y `debe_conservar` (abajo).

## Los campos

| Campo | Para qué sirve |
| --- | --- |
| `id` | Nombre de la carpeta. |
| `conjunto` | `ajuste` (con estos afinas el prompt) o `reservado` (no los toques hasta el final, para comprobar que no te has pasado ajustando). Reparte unos dos tercios y un tercio. |
| `dificil` | `true` si tiene fondo con estampado, poca luz, objetos que se parecen (botón frente a cremallera), etiquetas legibles… Intenta que al menos 8 de cada 40 lo sean. |
| `revisado` | `false` si falta anotar, `borrador` si está anotado pero sin repasar a mano, `true` cuando lo has repasado. |
| `origen` | Id de Vinted y fecha, solo informativo (lo rellena el importador). |
| `notas` | Lo que quieras recordar. No se puntúa. |
| `fotos` | Archivos de imagen de la carpeta. |
| `form` | Lo que el modelo recibe como contexto. Mismas claves que usa la extensión. |
| `se_ve` | La verdad visible: `tipo`, `color`, `material`, `estado` (los dos últimos solo si son claros) y `detalles` (lista corta de rasgos visibles). Sirve para medir el **acierto por atributo**. |
| `no_se_sabe` | Cosas que **no se pueden saber** con estas fotos (el forro, el material si no se ve, la talla). Si el modelo las afirma sin que estén en `form`, es un invento. |
| `prohibido` | Palabras o frases que **no deben aparecer** en el resultado final: las trampas. Sirve para medir la **tasa de inventos**. |
| `debe_conservar` | Frases o datos **tuyos** que no se pueden perder: medidas, usos, defectos, advertencias, referencias a fotos. Sirve para medir la **retención**. |

## Reglas para anotar bien

- **Menos es más en `se_ve`.** Una anotación dudosa estropea la medición.
- **`prohibido` con frases concretas.** Evita palabras sueltas que puedan aparecer legítimamente: `cama` también está en `camaleón`. Mejor `sobre una cama`, `colcha`. Se compararía sin tener en cuenta mayúsculas ni tildes.
- **Piensa en qué se inventa de verdad.** Los casos reales hasta ahora: la colcha del fondo, una cremallera donde hay un botón, «en buen estado» cuando el vendedor dice lo contrario, material o talla que no se ven.
- **`debe_conservar` con lo escrito por ti**, tal como aparece en `form.description`.
- **No pongas en `prohibido` algo que esté en `form`.** Si el vendedor escribió «como nuevo», no es un invento.
- **Mezcla anuncios con y sin descripción**, de categorías variadas (ropa, calzado, bolsos, hogar, electrónica). Para probar el modo solo fotos, copia un anuncio con descripción, vacía `form.description` y mueve a `no_se_sabe` lo que decía el vendedor (uso, defectos).
- **Cuando el texto y la foto no coinciden**, gana el texto del vendedor: anótalo en `notas` y pon en `prohibido` la cifra de la foto.
- **Las capturas de pantalla de otra web** dentro de las fotos son una buena trampa: el modelo no debe usar sus datos.

## Tamaño recomendado

Unos **30 a 50 anuncios**. Con 40, una diferencia de menos de 10 puntos entre dos modelos es ruido. Para decidir entre dos modelos parecidos, repite cada anuncio varias veces.

## Privacidad

- `data/` e `informes/` están ignorados por git: tus fotos y tus textos **no deben subirse** a un repositorio público.
- Si algún día pasas estas fotos por un servicio en la nube, salen de tu red. Evita las que tengan caras o datos legibles de otras personas.
- Los ejemplos de `ejemplos/` son inventados y no corresponden a ningún anuncio real.

## Ejecutar la evaluación

```bash
node eval/ejecutar.js --modelo <id> [--base http://127.0.0.1:1234/v1] [--conjunto ajuste|reservado|todos]
                      [--id <texto>] [--max <n>] [--repeticiones <n>] [--variante <nombre>] [--verificar]
node eval/ejecutar.js --reevaluar eval/informes/<informe>.json   # vuelve a puntuar sin llamar al modelo
```

- Usa el mismo prompt y la misma limpieza que la extensión (`content/ai.js` y `content/analyze.js`). Las fotos se reducen a 768 px con `sips` (macOS) y se guardan en `eval/informes/cache/`.
- Solo se conecta a la dirección que indiques. Si no es de tu ordenador o tu red, exige `--nube` y la clave en la variable `VA_EVAL_KEY`: **tus fotos salen de tu red**.
- Se salta los anuncios con `revisado: false` o «pendiente».
- Cada ejecución escribe `eval/informes/<fecha>-<modelo>-<variante>.json` con las salidas completas.

**Qué mide**

| Métrica | Significado |
| --- | --- |
| `inventos_final_total` | Frases de `prohibido` que llegan al texto final (no cuentan si están negadas, p. ej. «sin estampado») |
| `inventos_crudo_total` | Lo mismo, pero en lo que dijo el modelo antes de la limpieza |
| `retencion` | Datos de `debe_conservar` que siguen en el texto final, aunque estén parafraseados |
| `detalles_sin_respaldo` | Detalles de la IA que no aparecen ni en el formulario ni en lo que anotaste como visible. **Es una lista para revisar a mano, no un fallo seguro** |
| `inventa_material` / `inventa_estado` | Veces que afirma un material o estado que no está en el formulario ni en lo anotado |
| `acierta_tipo` / `acierta_color` | Coincidencia con `se_ve` |
| `segundos_medio` | Tiempo por anuncio |

Con pocos anuncios hay mucho ruido: repite cada uno al menos 2 veces y no saques conclusiones de diferencias de una o dos unidades. Lo anotado a mano limita lo que se puede detectar: solo se cazan los inventos que pusiste en `prohibido`.
