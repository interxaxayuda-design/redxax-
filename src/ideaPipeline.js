// ============================================================================
// ideaPipeline.js  (v8 — materia prima + lentes en paralelo + editor anti-genérico)
//
// Por qué cambió (v7 daba ideas genéricas):
//   - El modelo casi nunca sabía QUÉ es el negocio: con una sola línea de input
//     cualquier idea es intercambiable. Ahora hay una etapa 0 que junta materia
//     prima concreta o hace como máximo 2 preguntas con opciones tocables.
//   - Dos llamadas idénticas de 12 ideas caen en la misma zona del modelo y cada
//     idea arrastra a la siguiente. Ahora son 3 llamadas de 6 ideas, cada una con
//     una "lente" distinta sorteada en código (mirada + mecanismos + restricción).
//   - El selector premiaba lo familiar y ponía "88% de probabilidad". Ahora es un
//     editor con pruebas binarias (cambio de marca, mensaje al amigo, primer frame
//     mudo…) que elige y escribe el plan en la misma llamada. Sin porcentajes.
//   - Gemini 3: temperatura 1.0 en todas las etapas (Google advierte que valores
//     menores degradan el razonamiento). La diversidad sale de la arquitectura.
//
// Etapas:
//   0. ENTENDER  (thinking low)    → intención, materia prima, preguntas, obvio
//   1. GENERAR   (×3 en paralelo)  → 18 conceptos desde 3 lentes distintas
//   2. ELEGIR    (una llamada)     → filtro + elección + plan completo + 2 alternativas
//   Atajos: "cambio" refina el plan anterior; "desarrollar" planifica una alternativa;
//   "consulta" responde una pregunta general sin generar ideas.
// ============================================================================

// ── Config ──────────────────────────────────────────────────
const CFG = { maxOutputTokens: 16384 };

// Gemini 3: dejar 1.0. Bajarla puede causar loops y peor razonamiento.
const TEMPERATURA = 1.0;

const THINKING = {
  entender: "low",
  generar: "medium",
  elegir: "medium",
  plan: "medium",
};

const GEN_PARALLEL = 3;
const CONCEPTOS_POR_LLAMADA = 6;
const MECANISMOS_POR_LENTE = 3;
const MAX_CONCEPTOS_AL_EDITOR = 12; // se descartan los más "típicos" antes de elegir
const MAX_RONDAS_DE_PREGUNTAS = 1;
// Cuando terminan GEN_MINIMO lentes, la que falta tiene GEN_GRACIA_MS más y se corta.
const GEN_MINIMO = 2;
const GEN_GRACIA_MS = 3000;

// true = arma y publica el diagnóstico de cada corrida (window.__ultimoDiagnostico).
const DIAG = true;

// false = el system prompt se antepone al texto (funciona con cualquier proxy).
const SYSTEM_SEPARATE = false;

// true = pide al proxy responseMimeType "application/json".
const JSON_MODE = true;

const MAX_INTENTOS = 2;
const MIN_CHARS_RESPUESTA = 30;
const MAX_PASOS = 8;

const PLATFORM_LABELS = {
  tiktok: "TikTok",
  reels: "Instagram Reels",
  shorts: "YouTube Shorts",
};

const PLATFORM_FOCO = {
  tiktok:
    "TikTok premia la conversación: comentarios con opinión, responder comentarios con video, stitch y búsqueda. Tolera lo crudo.",
  reels:
    "En Reels la señal más fuerte para llegar a gente nueva es que alguien se lo mande a otra persona por mensaje. Tiene que ser original (nada reciclado con marca de agua).",
  shorts:
    "En Shorts lo que se mide es si la gente desliza o se queda: el primer segundo lo es todo, y los finales que empalman con el principio ayudan.",
};

// ── Conocimiento de la propia app ───────────────────────────
// Solo hechos del producto. Lo humano (quién la hizo, números, historia) lo tiene
// que contar el usuario: no se inventa.
const CONOCIMIENTO_VIRAX = `VIRAX es la app donde el usuario está escribiendo ahora. Hechos:
- App (Android y web) para creadores, marcas y negocios que publican videos cortos en TikTok, Instagram Reels y YouTube Shorts.
- Subís tu video antes de publicarlo y la IA lo mira completo: analiza por separado el hook (los primeros segundos) y el desarrollo.
- Devuelve una devolución escrita: qué funciona, qué hace que la gente deslice, la causa de cada problema y qué cambiar en la próxima grabación o edición. Es texto: no muestra puntajes, notas, porcentajes ni gráficos.
- Después podés chatear con la IA sobre ese análisis.
- Tiene un chat de ideas que arma ideas de video con su plan de grabación (este chat).
- Funciona con gemas: 100 por análisis de video, 25 por mensaje en el chat de ideas. Paquetes desde 2 USD.`;

// ── Mazos para las lentes (se sortean en código) ────────────
const MECANISMOS = [
  "El producto como un paso más: se mira una vida o rutina concreta con algo raro, y el producto aparece una sola vez como gesto natural, nunca en el gancho.",
  "Momento mágico en tres golpes: entrada → proceso → resultado visible en pantalla en menos de 3 segundos, que se entiende sin audio.",
  "Fundador con algo en juego: una historia en curso con un riesgo real y concreto (plata, tiempo, una apuesta), contada por quien la vive.",
  "Confesión con un número incómodo: alguien admite un dato que lo deja mal parado (ventas, vistas, plata perdida) y muestra qué hace con eso, sin pedir lástima.",
  "Opinión que divide, con argumento: una afirmación sobre el rubro con la que muchos no van a estar de acuerdo, respaldada por algo que se ve en el video.",
  "Antianuncio: la marca se baja del pedestal (sus peores reseñas, sus errores, se burla de sí misma) sin tocar lo que de verdad le importa al cliente.",
  "Personaje: alguien del negocio, o el propio producto, se vuelve un personaje con una personalidad exagerada que puede volver en otros videos.",
  "Escalada absurda: algo cotidiano que sube de nivel en cada paso hasta un final imposible pero coherente.",
  "Del comentario al video: el video nace de un comentario, reseña o mensaje real (crítico o insólito) que se muestra en pantalla y se responde con hechos.",
  "Serie con objetivo: 'Parte 1' o 'Día X' de un desafío con una meta concreta y posibilidad real de fallar; la gente vuelve para ver si se logra.",
  "Franquicia de una pregunta: un formato repetible donde siempre se hace la misma pregunta o prueba y cambia el caso; todos tienen su respuesta.",
  "Participación en el mundo real: una regla, premio o juego en la calle o el local que convierte a la gente en protagonista.",
  "Prueba con algo en juego: se prueba algo de verdad y el resultado puede salir mal para quien prueba.",
  "Reacción real: la cara de una persona real enfrentada a algo por primera vez, sin actuación.",
  "Resultado que se comparte: el producto genera algo (una nota, un veredicto, un objeto) que dice algo de quien lo usa y dan ganas de mostrar.",
  "Identidad de grupo: detalles hiperespecíficos que solo reconoce un grupo concreto (oficio, ciudad, edad, rubro), para mandárselo a alguien de ese grupo.",
  "Proceso hipnótico: un proceso físico de principio a fin, satisfactorio de mirar, con un final que no se adivina.",
  "Juego para el que mira: el video propone adivinar o elegir (cuál, cuánto, quién) y la revelación llega al final.",
  "Predicción pública: una apuesta verificable con fecha, cuyo resultado se muestra en un video siguiente.",
  "Comparación inesperada: lado a lado dos cosas que nadie compararía y que revelan algo verdadero.",
  "Micro crónica: una historia real de 30 segundos con persona, problema y giro, contada como chisme o crónica.",
  "Situación social: una situación levemente incómoda en un lugar público para ver qué hace la gente, con respeto y consentimiento.",
];

const MIRADAS = [
  "un comediante de stand-up que encuentra el chiste en lo que todos hacen sin darse cuenta",
  "un cronista que busca la historia humana y el dato que nadie publicó",
  "un pibe de 19 que hace memes y sabe qué se manda por el grupo de WhatsApp",
  "una vendedora de feria que sabe qué frase hace frenar a la gente que pasa",
  "alguien que convierte cualquier cosa en un experimento con resultado incierto",
  "un productor de reality que busca conflicto, apuesta y tensión",
  "una tiktoker de storytime que cuenta todo como si fuera chisme",
  "un ex publicista que odia los anuncios y sabe exactamente cómo se nota uno",
  "un fanático obsesivo del rubro que conoce cada detalle que los de afuera no ven",
  "alguien totalmente ajeno al rubro que lo ve por primera vez y todo le parece raro",
  "un diseñador de juegos que convierte todo en un desafío con reglas",
  "un documentalista de naturaleza que narra lo cotidiano como si fuera salvaje",
];

const RESTRICCIONES = [
  "un solo plano, sin cortes",
  "el producto no se nombra hasta el último tercio del video",
  "la persona que filma aparece a cámara",
  "sin voz: solo imagen, texto en pantalla y sonido",
  "dura menos de 15 segundos",
  "aparece al menos una persona real además de quien filma",
  "un número concreto es el protagonista",
  "transcurre fuera del lugar habitual (calle, transporte, casa de alguien)",
  "usa un objeto cotidiano de forma inesperada",
  "termina abriendo una segunda parte que ya se puede grabar",
];

const CLICHES_PROHIBIDOS = [
  '"Nadie habla de esto"',
  '"Esto te va a volar la cabeza"',
  '"Si tenés un negocio, mirá esto"',
  '"Quedate hasta el final"',
  '"No vas a creer lo que pasó"',
  '"Hola, hoy les voy a mostrar…"',
  '"Esto cambió mi vida" / "La app que todos necesitan"',
  '"El secreto que X no quiere que sepas" / "encontré un glitch"',
  '"Comentá SÍ…", "Etiquetá a alguien…", "Like para la parte 2" (las plataformas lo penalizan como cebo)',
  'problema → "la app/el producto lo resuelve" (es la estructura de un comercial)',
  "reviews o tutoriales de funciones",
  '"POV:", "3 tips", "¿Sabías que…?" y "Dejá de hacer X", salvo que lo que sigue sea hiperespecífico',
];

// ── Utilidades ──────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isAbort = (e) =>
  e?.name === "AbortError" || e?.code === 20 || /aborted/i.test(e?.message ?? "");

const str = (v) => String(v ?? "").trim();
const arr = (v) => (Array.isArray(v) ? v : []);

const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const formatBusinessContext = (raw) => {
  if (!raw) return null;
  if (typeof raw === "string") return raw.trim() || null;
  if (typeof raw === "object") {
    const lines = Object.entries(raw)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "")
      .map(([k, v]) => {
        const val = Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v);
        return `${k.replace(/_/g, " ")}: ${val}`;
      });
    return lines.length ? lines.join("\n") : null;
  }
  return String(raw);
};

const historyBlock = (history = []) =>
  history.length
    ? history.map((m) => `${m.role === "user" ? "USUARIO" : "VIRAX"}: ${m.text}`).join("\n")
    : "(primera interacción)";

const lista = (items) => items.map((x) => `- ${x}`).join("\n");

// ═════════════════════════════════════════════════════════════
// PROMPTS
// ═════════════════════════════════════════════════════════════

// ── 0. ENTENDER ─────────────────────────────────────────────
const buildEntenderPrompt = ({ puedePreguntar }) => `
Sos el productor que habla primero con el cliente en una agencia de videos cortos (TikTok, Reels, Shorts) para Argentina y Latinoamérica. No das ideas: entendés qué pide y juntás la materia prima concreta con la que el equipo va a idear. Una idea solo deja de ser genérica si se apoya en algo que es verdad de ESTE negocio y no de cualquier otro.

1. "intencion" del último mensaje del usuario:
- "nueva": quiere una idea de video (por primera vez o sobre algo distinto). También cuando responde preguntas que le hicimos.
- "otra": ya recibió una idea y quiere una distinta para lo mismo.
- "cambio": quiere modificar la idea que ya recibió (más corta, otro tono, sin mostrar la cara, otro final…).
- "consulta": pregunta algo sobre contenido, publicación o plataformas sin pedir una idea. Respondela vos en "respuesta": 2 a 6 oraciones, concretas y aplicables, en español rioplatense, sin relleno. Si algo es costumbre de creadores y no un dato comprobado, decilo así.

2. "materia_prima": SOLO lo que el usuario dijo, lo que está en <materia_prima_previa> o lo que está en <conocimiento_virax>. No inventes nada.
- "verdades": SOLO lo que el usuario contó en este chat sobre sí mismo o su negocio y que es de nadie más: números, anécdotas, errores, clientes, cómo arrancó, qué está en juego, algo raro o incómodo. Nunca pongas acá algo de <conocimiento_virax> ni una descripción del producto. Si el usuario no contó nada de eso, dejalo vacío. Es lo más valioso.
- "producto": cómo funciona y qué se ve cuando funciona (incluido lo de <conocimiento_virax> si habla de VIRAX). Sirve para saber qué se puede mostrar, no para inventar.
Si el usuario habla de VIRAX o de "esta app", usá <conocimiento_virax>. Si dice "la app" o "mi app" sin decir cuál, no sabés de qué app habla.

3. "preguntas": ${
  puedePreguntar
    ? `preguntá solo si con lo que hay cualquier idea le serviría igual a cualquier otro negocio del rubro: no se sabe qué es concretamente, o no hay ninguna verdad específica. Si ya contó al menos una verdad concreta, NO preguntes: el equipo sigue y marca lo que suponga. Como máximo 2 preguntas, de mayor a menor impacto. Las que más destraban: qué es exactamente (si no se sabe); qué es lo más raro, específico o incómodo que es verdad sobre el negocio (un número, un error, cómo arrancó, un cliente); si la persona aparece en cámara y qué puede filmar esta semana. Cada pregunta: corta, con una "etiqueta" de 1 o 2 palabras y 3 o 4 "opciones" concretas de pocas palabras para tocar (si no hay opciones razonables, dejalas vacías). Si no sabés de qué app habla, una de las opciones de esa pregunta es "VIRAX, esta app". Si quiere promocionar VIRAX y no sabés quién es, la primera pregunta averigua su historia con la app, con opciones como "La creé yo", "Trabajo en VIRAX", "La uso para mis videos", y apunta a algo concreto (cuántos usuarios tiene, cómo arrancó, qué le pasó). En "mensaje" explicá en una oración por qué preguntás.`
    : `ya le hiciste preguntas antes: no preguntes de nuevo. Dejá "preguntas" vacío y seguí con lo que hay.`
}

4. "categorias_obvias": 6 tipos de video que cualquier marca o cualquier IA propondría primero para este pedido, de 3 a 6 palabras cada uno. Sirven para descartarlos después.

Respondé SOLO con este JSON:
{
  "intencion": "nueva | otra | cambio | consulta",
  "respuesta": "",
  "materia_prima": {
    "que_es": "",
    "para_quien": "",
    "quien_esta_detras": "",
    "verdades": [""],
    "producto": [""],
    "puede_filmar": ""
  },
  "faltantes": [""],
  "mensaje": "",
  "preguntas": [{ "etiqueta": "", "pregunta": "", "opciones": [""] }],
  "categorias_obvias": [""]
}
`.trim();

// ── 1. GENERAR (una lente por llamada) ──────────────────────
const buildGenerarPrompt = ({ lente, plataformaId }) => `
Sos guionista de videos cortos verticales. Escribís ideas que la gente mira hasta el final, comenta sin que se lo pidan y le manda a alguien. No escribís publicidades.

Hoy ideás con esta lente, sorteada para vos:
<lente>
Mirada: pensá como ${lente.mirada}.
Mecanismos (cada concepto usa uno; repartilos entre los ${CONCEPTOS_POR_LLAMADA}):
${lista(lente.mecanismos)}
Restricción: ${lente.restriccion}. Podés romperla en un concepto si eso lo mejora.
</lente>

Reglas:
- Cada concepto se apoya en un hecho de <materia_prima> ("hecho_usado"): si sacás ese hecho, el video deja de existir. Las "verdades" del usuario valen mucho más que el "producto": un concepto que solo se apoya en cómo funciona el producto es una demo, y las demos no se comparten. Al menos la mitad de los conceptos usa una verdad.
- Si la materia prima no alcanza, suponé UN dato concreto y verosímil sobre la situación o las personas y escribilo como "SUPUESTO: …". Nunca rellenes con generalidades.
- No inventes funciones, pantallas, puntajes ni resultados del producto: lo que se muestre del producto tiene que estar en "producto".
- Si usás un número que el usuario no dio, escribilo entre corchetes como dato a completar: [tus vistas reales].
- Prueba de cambio de marca: si la competencia puede hacer el mismo video cambiando el nombre, el concepto está mal.
- El primer segundo ya está en plena acción y abre una pregunta que se entiende sin audio: algo que se rompe, se tira o se revela, un objeto fuera de lugar, una cara con una emoción real, un número real en pantalla, alguien a punto de recibir un veredicto. Nada de logo, intro ni saludo.
- El producto aparece como consecuencia, como paso o como veredicto, nunca antes que la pregunta del espectador.
- Tiene que haber un motivo para mandárselo a alguien: "sos vos", "¿esto es verdad?", "esto es lo que te decía".
- Lo filma una persona con un celular en un día, con lo que tiene.
- ${PLATFORM_FOCO[plataformaId] ?? ""}
- Nada de lo que está en <obvio>, en <ya_propuestas> ni de esto:
${lista(CLICHES_PROHIBIDOS)}

Antes de responder: esbozá 12 primeros segundos de una línea, descartá los que caen en lo prohibido o se parecen entre sí, y reescribí los ${CONCEPTOS_POR_LLAMADA} mejores más concretos y más distintos entre sí.

Respondé SOLO con este JSON:
{
  "conceptos": [
    {
      "hecho_usado": "el dato concreto del que depende el video",
      "mecanismo": "cuál de la lente",
      "primer_segundo": "qué se ve, qué se escucha y qué texto aparece en el primer segundo",
      "pregunta_del_espectador": "qué se pregunta quien lo ve",
      "resolucion": "cómo y cuándo la responde el video",
      "mensaje_al_compartir": "lo que alguien escribiría al mandárselo a un amigo",
      "tipicidad": 0.05
    }
  ]
}
"tipicidad": de 0 a 1, la probabilidad de que otro creador proponga algo equivalente para este pedido. Apuntá a menos de 0.1.
`.trim();

// ── Reglas del plan (compartidas por elegir, desarrollar y cambio) ──
const PLAN_REGLAS = `
Cómo se escribe el plan:
- No inventes funciones, pantallas, puntajes ni resultados del producto: mostrá solo lo que está en <materia_prima>.
- Conservá la premisa y el hecho que la sostiene. No la suavices ni la generalices: intensificala con detalles concretos (qué objeto, qué lugar, qué frase exacta, qué número) y cortá todo lo que no sume.
- "hook": el primer segundo en tres canales que apuntan a la misma pregunta. "visual": qué se ve en el frame 0, ya en acción. "frase": lo primero que se dice, literal, en rioplatense, de 2 segundos o menos (vacío si no se habla). "texto_en_pantalla": 7 palabras o menos, visible desde el frame 0, que no repite la frase sino que agrega lo que está en juego.
- "ejecucion": de 3 a ${MAX_PASOS} momentos. Cada uno con segundos, qué se ve ("descripcion"), qué se dice literal ("dice") y el texto en pantalla ("texto"); dejá vacío lo que no corresponda. El primero es el hook; el último es el payoff que cierra la pregunta. El video dura lo que necesita la premisa, sin relleno.
- "publicacion": "caption" cuya primera línea funciona como segundo gancho o da el contexto que el video no dice, con las palabras con las que alguien buscaría este video metidas naturalmente en las oraciones (sin etiquetas como "Buscador:" ni "Palabras clave:");"comentario_fijado" que premia al que abre los comentarios (el dato completo, la fecha de la parte 2 o la respuesta a la objeción más obvia); "comentarios": cómo usar la sección de comentarios para empujar el video sin pedir interacción (qué comentarios va a generar solo, a cuáles responder con video); "parte_2": de qué trata la continuación si funciona.
- Nunca pidas likes, comentarios, etiquetas ni shares: las plataformas lo penalizan. Que el formato haga comentar solo.
- Los clichés prohibidos tampoco van en la frase, el texto en pantalla ni el caption (nada de "POV:", "Nadie habla de esto", etc.).
- "analisis": por qué detiene el scroll, por qué alguien podría deslizar igual, el momento más fuerte y el más débil. Honesto.
- "veredicto": "alto" solo si pasa la prueba de cambio de marca, el primer segundo se entiende sin audio y hay un motivo claro para mandárselo a alguien; si no, "medio" o "bajo". Nunca prometas viralidad ni des porcentajes.
- "riesgo": lo que puede salir mal al publicarlo (que parezca anuncio, burlarse de alguien, permisos, logística).
- "supuestos": cada dato que asumiste y el usuario tiene que confirmar o reemplazar. Los números que no te dio van entre corchetes.
- "pregunta_seguimiento": una sola pregunta concreta que haría la versión 2 más específica, o vacío si no hace falta.
`.trim();

const PLAN_JSON_CAMPOS = `
  "titulo": "nombre corto con gancho",
  "idea_principal": "la premisa en una o dos oraciones",
  "mecanismo": "",
  "hook": { "visual": "", "frase": "", "texto_en_pantalla": "" },
  "ejecucion": [{ "momento": "0-1s", "descripcion": "", "dice": "", "texto": "" }],
  "publicacion": { "caption": "", "comentario_fijado": "", "comentarios": "", "parte_2": "" },
  "mensaje_al_compartir": "",
  "analisis": {
    "por_que_detiene_scroll": "",
    "por_que_alguien_haria_scroll": "",
    "momento_mas_fuerte": "",
    "momento_mas_debil": ""
  },
  "veredicto": { "nivel": "alto | medio | bajo", "razon": "" },
  "riesgo": "",
  "supuestos": [""],
  "pregunta_seguimiento": ""`;

// ── 2. ELEGIR + PLANIFICAR ──────────────────────────────────
const buildElegirPrompt = ({ plataformaId }) => `
Sos el editor de una cuenta que vive de videos cortos que la gente comparte. Te llegan conceptos de guionistas distintos. Elegís uno y lo convertís en un plan listo para grabar y publicar.

Primero filtrá cada concepto con estas preguntas de sí o no:
1. Cambio de marca: si reemplazo el negocio por un competidor, ¿el video funciona igual? Sí = descartar.
2. ¿El hecho usado es central y no decorativo? ¿Es una verdad de esta persona o negocio, o solo una función del producto (una demo)? Si <materia_prima> tiene verdades del usuario, el ganador se apoya en una de ellas y el producto entra como un paso más de la historia, no como el centro ("mi propia app me criticó" lo puede hacer cualquier marca; "lo hice de noche y somos 40" no). Una demo solo gana si ningún concepto con verdad pasa 1, 3 y 6.
3. ¿El primer segundo abre una pregunta que se entiende sin audio y en menos de un segundo?
4. ¿Cae en <obvio>, en <ya_propuestas> o huele a publicidad (el producto aparece antes que la pregunta)? Sí = descartar.
5. ¿Lo graba una persona con un celular en un día?
6. ¿Qué escribiría alguien al mandárselo a un amigo? Si la respuesta es "mirá esta app" o "mirá este lugar", no alcanza.
7. ¿La gente que lo ve en ese momento quiere lo que el producto ofrece?
8. ¿Muestra algo del producto que no está en <materia_prima>? Sí = descartar.
Entre los que pasan 1, 2, 4 y 8, compará los mejores de a pares y elegí el ganador. Elegí además 2 alternativas con un mecanismo distinto al del ganador y entre sí. No te dejes llevar por el orden en que aparecen.
${PLATFORM_FOCO[plataformaId] ?? ""}

${PLAN_REGLAS}

Respondé SOLO con este JSON:
{
  "elegido": "id del ganador",
  "por_que_este": "una oración, citando el hecho usado",
${PLAN_JSON_CAMPOS},
  "alternativas": [{ "id": "", "titulo": "nombre corto con gancho" }]
}
`.trim();

// ── Plan directo (desarrollar una alternativa o aplicar un cambio) ──
const buildPlanPrompt = ({ plataformaId }) => `
Sos el editor de una cuenta que vive de videos cortos que la gente comparte. Convertís una premisa en un plan listo para grabar y publicar.

Recibís uno de estos dos casos:
- <concepto>: una premisa elegida por el usuario. Armá el plan completo a partir de ella.
- <plan_anterior> y <cambio_pedido>: aplicá exactamente ese cambio y conservá todo lo demás, incluida la premisa, salvo que el cambio pida modificarla. Si el cambio la vuelve genérica, cumplilo igual pero buscá la versión más específica posible.
${PLATFORM_FOCO[plataformaId] ?? ""}

${PLAN_REGLAS}

Respondé SOLO con este JSON:
{
${PLAN_JSON_CAMPOS}
}
`.trim();

// ── Mensajes de usuario (solo datos) ────────────────────────
const contextoBlock = ({ platform, duracionS, businessContext, history }) => {
  const negocio = businessContext ? `<negocio>\n${businessContext}\n</negocio>\n` : "";
  return `<contexto>
<plataforma>${platform}</plataforma>
<duracion_maxima_s>${duracionS}</duracion_maxima_s>
${negocio}<historial>
${historyBlock(history)}
</historial>
</contexto>`;
};

const materiaBlock = (materia) => {
  if (!materia) return "<materia_prima>(sin datos)</materia_prima>";
  const m = materia;
  const L = [];
  if (m.que_es) L.push(`Qué es: ${m.que_es}`);
  if (m.para_quien) L.push(`Para quién: ${m.para_quien}`);
  if (m.quien_esta_detras) L.push(`Quién está detrás: ${m.quien_esta_detras}`);
  if (m.verdades?.length) L.push(`Verdades del usuario (lo más valioso):\n${lista(m.verdades)}`);
  if (m.producto?.length) L.push(`Cómo funciona el producto (solo esto se puede mostrar):\n${lista(m.producto)}`);
  if (m.puede_filmar) L.push(`Puede filmar: ${m.puede_filmar}`);
  return `<materia_prima>\n${L.join("\n") || "(sin datos)"}\n</materia_prima>`;
};

const obvioBlock = (obvio = [], previas = []) =>
  `<obvio>\n${obvio.length ? lista(obvio) : "(nada)"}\n</obvio>\n<ya_propuestas>\n${
    previas.length ? lista(previas) : "(nada)"
  }\n</ya_propuestas>`;

const buildEntenderMessage = (ctx, idea, materiaPrevia, lastPlan) =>
  `<conocimiento_virax>
${CONOCIMIENTO_VIRAX}
</conocimiento_virax>
${contextoBlock(ctx)}
${materiaPrevia ? materiaBlock(materiaPrevia).replace("materia_prima>", "materia_prima_previa>").replace("</materia_prima>", "</materia_prima_previa>") : "<materia_prima_previa>(nada)</materia_prima_previa>"}
<ultima_idea_entregada>${lastPlan ? `${lastPlan.titulo ?? ""} — ${lastPlan.idea_principal ?? ""}` : "(ninguna)"}</ultima_idea_entregada>
<mensaje_del_usuario>
${idea}
</mensaje_del_usuario>`;

const buildGenerarMessage = (ctx, idea, materia, obvio, previas) =>
  `${contextoBlock(ctx)}
${materiaBlock(materia)}
${obvioBlock(obvio, previas)}
<pedido_del_usuario>
${idea}
</pedido_del_usuario>`;

// El editor recibe la premisa de cada concepto, sin la "defensa" ni la tipicidad.
const buildElegirMessage = (ctx, idea, materia, obvio, previas, conceptos) =>
  `${contextoBlock(ctx)}
${materiaBlock(materia)}
${obvioBlock(obvio, previas)}
<pedido_del_usuario>
${idea}
</pedido_del_usuario>
<conceptos>
${JSON.stringify(
    conceptos.map((c) => ({
      id: c.id,
      hecho_usado: c.hecho_usado,
      mecanismo: c.mecanismo,
      primer_segundo: c.primer_segundo,
      pregunta_del_espectador: c.pregunta_del_espectador,
      resolucion: c.resolucion,
    }))
  )}
</conceptos>`;

const buildPlanConceptoMessage = (ctx, materia, concepto) =>
  `${contextoBlock(ctx)}
${materiaBlock(materia)}
<concepto>
${JSON.stringify(concepto)}
</concepto>`;

const compactPlan = (p) =>
  JSON.stringify({
    titulo: p.titulo,
    idea_principal: p.idea_principal,
    mecanismo: p.mecanismo,
    hook: p.hook,
    ejecucion: p.ejecucion,
    publicacion: p.publicacion,
  });

const buildPlanCambioMessage = (ctx, materia, lastPlan, cambio) =>
  `${contextoBlock(ctx)}
${materiaBlock(materia)}
<plan_anterior>
${compactPlan(lastPlan)}
</plan_anterior>
<cambio_pedido>
${cambio}
</cambio_pedido>`;

// ═════════════════════════════════════════════════════════════
// PARSING Y VALIDACIÓN
// ═════════════════════════════════════════════════════════════
const parseJson = (raw) => {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.replace(/```(?:json)?/gi, "").trim();
  try { return JSON.parse(s); } catch { /* sigue */ }
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a !== -1 && b > a) {
    try { return JSON.parse(s.slice(a, b + 1)); } catch { /* sigue */ }
  }
  return null;
};

const formatError = (rawText = "") => {
  const err = new Error("La IA devolvió un formato inesperado. Probá de nuevo.");
  err.retryable = true;
  err.raw = rawText;
  return err;
};

const asObject = (rawText, label) => {
  const json = parseJson(rawText);
  const o = Array.isArray(json) ? json[0] : json;
  if (!o || typeof o !== "object") {
    console.warn(`[idea:${label}] sin JSON en la respuesta:`, String(rawText).slice(0, 600));
    throw formatError(rawText);
  }
  return o;
};

const INTENCIONES = new Set(["nueva", "otra", "cambio", "consulta"]);

const parseEntender = (rawText) => {
  const o = asObject(rawText, "entender");
  const m = o.materia_prima ?? {};
  const intencion = INTENCIONES.has(str(o.intencion)) ? str(o.intencion) : "nueva";
  return {
    intencion,
    respuesta: str(o.respuesta),
    materia_prima: {
      que_es: str(m.que_es),
      para_quien: str(m.para_quien),
      quien_esta_detras: str(m.quien_esta_detras),
      verdades: arr(m.verdades ?? m.hechos).map(str).filter(Boolean),
      producto: arr(m.producto).map(str).filter(Boolean),
      puede_filmar: str(m.puede_filmar),
    },
    faltantes: arr(o.faltantes).map(str).filter(Boolean),
    mensaje: str(o.mensaje),
    preguntas: arr(o.preguntas)
      .map((p) => ({
        etiqueta: str(p?.etiqueta),
        pregunta: str(p?.pregunta),
        opciones: arr(p?.opciones).map(str).filter(Boolean).slice(0, 4),
      }))
      .filter((p) => p.pregunta)
      .slice(0, 2),
    categorias_obvias: arr(o.categorias_obvias).map(str).filter(Boolean).slice(0, 8),
  };
};

const parseGeneracion = (rawText) => {
  const o = asObject(rawText, "generar");
  const conceptos = arr(o.conceptos)
    .map((c) => ({
      hecho_usado: str(c?.hecho_usado),
      mecanismo: str(c?.mecanismo),
      primer_segundo: str(c?.primer_segundo),
      pregunta_del_espectador: str(c?.pregunta_del_espectador),
      resolucion: str(c?.resolucion),
      mensaje_al_compartir: str(c?.mensaje_al_compartir),
      tipicidad: Number.isFinite(Number(c?.tipicidad)) ? Number(c.tipicidad) : 0.5,
    }))
    .filter((c) => c.primer_segundo && c.resolucion);

  if (!conceptos.length) {
    console.warn("[idea:generar] sin conceptos:", String(rawText).slice(0, 600));
    throw formatError(rawText);
  }
  return { conceptos };
};

const NIVELES = new Set(["alto", "medio", "bajo"]);

const parsePlanCampos = (o) => {
  const ejecucion = arr(o.ejecucion)
    .map((e) =>
      typeof e === "string"
        ? { momento: "", descripcion: e.trim(), dice: "", texto: "" }
        : {
            momento: str(e?.momento),
            descripcion: str(e?.descripcion),
            dice: str(e?.dice),
            texto: str(e?.texto),
          }
    )
    .filter((e) => e.descripcion || e.dice)
    .slice(0, MAX_PASOS);

  const idea_principal = str(o.idea_principal);
  if (!idea_principal || !ejecucion.length) return null;

  const h = o.hook ?? {};
  const pub = o.publicacion ?? {};
  const an = o.analisis ?? {};
  const ver = o.veredicto ?? {};
  const nivel = str(ver.nivel).toLowerCase();

  return {
    titulo: str(o.titulo),
    idea_principal,
    mecanismo: str(o.mecanismo),
    hook: { visual: str(h.visual), frase: str(h.frase), texto_en_pantalla: str(h.texto_en_pantalla) },
    ejecucion,
    publicacion: {
      caption: str(pub.caption),
      comentario_fijado: str(pub.comentario_fijado),
      comentarios: str(pub.comentarios),
      parte_2: str(pub.parte_2),
    },
    mensaje_al_compartir: str(o.mensaje_al_compartir),
    analisis: {
      por_que_detiene_scroll: str(an.por_que_detiene_scroll),
      por_que_alguien_haria_scroll: str(an.por_que_alguien_haria_scroll),
      momento_mas_fuerte: str(an.momento_mas_fuerte),
      momento_mas_debil: str(an.momento_mas_debil),
    },
    veredicto: str(ver.razon) || NIVELES.has(nivel)
      ? { nivel: NIVELES.has(nivel) ? nivel : "medio", razon: str(ver.razon) }
      : null,
    riesgo: str(o.riesgo),
    supuestos: arr(o.supuestos).map(str).filter(Boolean),
    pregunta_seguimiento: str(o.pregunta_seguimiento),
  };
};

const parsePlan = (rawText) => {
  const o = asObject(rawText, "plan");
  const plan = parsePlanCampos(o);
  if (!plan) {
    console.warn("[idea:plan] JSON incompleto:", String(rawText).slice(0, 600));
    throw formatError(rawText);
  }
  return plan;
};

const parseEleccion = (rawText, idsValidos) => {
  const o = asObject(rawText, "elegir");
  const plan = parsePlanCampos(o);
  if (!plan) {
    console.warn("[idea:elegir] JSON incompleto:", String(rawText).slice(0, 600));
    throw formatError(rawText);
  }
  const elegido = str(o.elegido);
  return {
    plan,
    elegido: idsValidos.has(elegido) ? elegido : null,
    por_que_este: str(o.por_que_este),
    alternativas: arr(o.alternativas)
      .map((a) => ({ id: str(a?.id), titulo: str(a?.titulo) }))
      .filter((a) => idsValidos.has(a.id) && a.id !== elegido)
      .slice(0, 2),
  };
};

// ═════════════════════════════════════════════════════════════
// STREAMING (solo texto)
// ═════════════════════════════════════════════════════════════
const callGeminiStream = async (supabase, body, { onThinking, signal } = {}) => {
  const projectUrl = supabase.supabaseUrl;
  const session = await supabase.auth.getSession();
  const token = session?.data?.session?.access_token ?? "";

  const res = await fetch(`${projectUrl}/functions/v1/gemini-proxy`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: supabase.supabaseKey,
    },
    body: JSON.stringify({ ...body, stream: true }),
    signal,
  });

  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    const err = new Error(`gemini-proxy stream ${res.status}: ${msg.slice(0, 200)}`);
    err.retryable = res.status >= 500 || res.status === 429 || res.status === 408;
    throw err;
  }

  if (!res.body) {
    const err = new Error("La conexión no devolvió datos. Probá de nuevo.");
    err.retryable = true;
    throw err;
  }

  let text = "";
  let tokens = 0;
  let usedSearch = false;

  const handleLine = (line) => {
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let chunk;
    try { chunk = JSON.parse(payload); } catch { return; }

    if (chunk.type === "thinking" && chunk.text) {
      onThinking?.(chunk.text);
    } else if (chunk.type === "text" && chunk.text) {
      text += chunk.text;
    } else if (chunk.type === "done") {
      tokens = chunk.tokens ?? 0;
      usedSearch = chunk.usedSearch === true;
    } else if (chunk.type === "error") {
      throw new Error(chunk.message ?? "Error en el stream de Gemini");
    }
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) handleLine(line.replace(/\r$/, ""));
  }

  buf += decoder.decode();
  if (buf.trim()) handleLine(buf.replace(/\r$/, ""));

  if (text.trim().length < MIN_CHARS_RESPUESTA) {
    const err = new Error("La IA devolvió una respuesta vacía. Probá de nuevo.");
    err.tokens = tokens;
    err.retryable = true;
    throw err;
  }

  return { text, tokens, usedSearch };
};

// Una etapa = una llamada con reintentos + parseo. Cada intento queda registrado
// en `diag` con el prompt exacto, el pensamiento y la salida cruda.
const runStage = async ({
  supabase, model, system, userMessage, thinkingLevel, stage, label, parse,
  trace, diag, signal, onThinking,
}) => {
  let lastErr = null;

  for (let intento = 0; intento < MAX_INTENTOS; intento++) {
    const recordatorio =
      intento > 0 ? "\n\nRECORDATORIO: respondé SOLO con el objeto JSON, sin texto adicional ni bloques de código." : "";
    const userMsg = userMessage + recordatorio;
    let pensamiento = "";
    let r = null;
    const t0 = Date.now();

    const registrar = (err) => {
      if (!diag) return;
      diag.push({
        etapa: label ?? stage,
        intento: intento + 1,
        thinkingLevel: intento > 0 ? "low" : thinkingLevel,
        ms: Date.now() - t0,
        tokens: r?.tokens ?? err?.tokens ?? 0,
        system,
        userMessage: userMsg,
        pensamiento,
        salida_cruda: r?.text ?? err?.raw ?? "",
        error: err ? String(err.message ?? err) : null,
      });
    };

    try {
      r = await callGeminiStream(
        supabase,
        {
          ...CFG,
          thinkingLevel: intento > 0 ? "low" : thinkingLevel,
          useSearch: false,
          ...(JSON_MODE ? { responseMimeType: "application/json" } : {}),
          temperature: TEMPERATURA,
          model,
          ...(SYSTEM_SEPARATE ? { systemInstruction: system } : {}),
          text: (SYSTEM_SEPARATE ? "" : `${system}\n\n`) + userMsg,
        },
        {
          signal,
          onThinking: (t) => {
            pensamiento += t;
            onThinking?.(t);
          },
        }
      );

      trace.push({ stage: intento === 0 ? stage : `${stage}_retry`, tokens: r.tokens, ms: Date.now() - t0 });
      const parsed = parse(r.text);
      registrar(null);
      return parsed;
    } catch (e) {
      trace.push({ stage: `${stage}_fail`, tokens: e.tokens ?? 0, ms: Date.now() - t0 });
      registrar(e);
      lastErr = e;
      console.warn(`[idea:${stage}] intento ${intento + 1} falló:`, e?.message);
      if (isAbort(e) || !e.retryable) break;
      await sleep(700 * (intento + 1));
    }
  }

  throw lastErr ?? new Error("La IA no pudo completar la etapa. Probá de nuevo.");
};

// ═════════════════════════════════════════════════════════════
// DIAGNÓSTICO
// ═════════════════════════════════════════════════════════════
const bloque = (t) => "```\n" + (t || "(vacío)") + "\n```";

const diagnosticoMarkdown = (d) => {
  const L = [];
  L.push("# Diagnóstico de la idea");
  L.push(`- Fecha: ${d.fecha}`);
  L.push(`- Modo: ${d.modo}`);
  L.push(`- Modelo: ${d.model ?? "(no indicado)"}`);
  L.push(`- Pedido: ${d.idea}`);

  if (d.entender) {
    L.push("\n## 0. Entender");
    L.push(`Intención: ${d.entender.intencion}`);
    L.push(`Materia prima: ${JSON.stringify(d.entender.materia_prima)}`);
    if (d.entender.preguntas.length) L.push(`Preguntas: ${JSON.stringify(d.entender.preguntas)}`);
    L.push(`Obvio: ${d.entender.categorias_obvias.join(" | ")}`);
  }

  if (d.lentes.length) {
    L.push("\n## 1. Lentes sorteadas");
    d.lentes.forEach((l, i) => L.push(`${i + 1}. ${l.mirada} | ${l.restriccion}\n${lista(l.mecanismos)}`));
  }

  if (d.conceptos.length) {
    L.push(`\n## 2. Conceptos (${d.conceptos.length})`);
    d.conceptos.forEach((c) =>
      L.push(
        `**${c.id}** [tip ${c.tipicidad}] ${c.mecanismo}\n  Hecho: ${c.hecho_usado}\n  1er segundo: ${c.primer_segundo}\n  Pregunta: ${c.pregunta_del_espectador}\n  Resolución: ${c.resolucion}\n  Al compartir: ${c.mensaje_al_compartir}`
      )
    );
  }

  if (d.eleccion) {
    L.push("\n## 3. Elección");
    L.push(`Elegido: ${d.eleccion.elegido} — ${d.eleccion.por_que_este}`);
    L.push(`Alternativas: ${d.eleccion.alternativas.map((a) => `${a.id} ${a.titulo}`).join(" | ")}`);
  }

  L.push("\n## 4. Llamadas al modelo");
  const vistos = new Set();
  d.llamadas.forEach((l, i) => {
    L.push(`\n### ${i + 1}. ${l.etapa} — intento ${l.intento}, ${l.ms} ms, ${l.tokens} tokens, thinking ${l.thinkingLevel}`);
    if (l.error) L.push(`ERROR: ${l.error}`);
    L.push("Pensamiento del modelo:");
    L.push(l.pensamiento ? bloque(l.pensamiento) : "(vacío)");
    L.push("Salida cruda:");
    L.push(bloque(l.salida_cruda));
    if (vistos.has(l.system)) {
      L.push("Prompt del sistema: igual a uno ya listado arriba.");
    } else {
      vistos.add(l.system);
      L.push("Prompt del sistema:");
      L.push(bloque(l.system));
    }
    L.push("Mensaje de usuario:");
    L.push(bloque(l.userMessage));
  });

  return L.join("\n");
};

const publicarDiagnostico = (d) => {
  try {
    d.markdown = diagnosticoMarkdown(d);
    console.groupCollapsed(`[idea] diagnóstico (${d.llamadas.length} llamadas)`);
    console.log(d.markdown);
    console.groupEnd();
    if (typeof window !== "undefined") window.__ultimoDiagnostico = d;
  } catch {
    /* el diagnóstico nunca debe romper el pipeline */
  }
};

// ═════════════════════════════════════════════════════════════
// PIPELINE
// ═════════════════════════════════════════════════════════════
const sortearLentes = (n) => {
  const mecs = shuffle(MECANISMOS);
  const miradas = shuffle(MIRADAS);
  const restricciones = shuffle(RESTRICCIONES);
  return Array.from({ length: n }, (_, i) => ({
    mirada: miradas[i % miradas.length],
    mecanismos: mecs.slice(i * MECANISMOS_POR_LENTE, (i + 1) * MECANISMOS_POR_LENTE),
    restriccion: restricciones[i % restricciones.length],
  }));
};

// Espera a que terminen todas, o a que terminen `minimo` y pase la gracia.
// Devuelve el estado de cada tarea (null = cortada por tiempo).
const esperarConGracia = (tareas, { minimo, graciaMs, alCortar }) =>
  new Promise((resolve) => {
    const res = new Array(tareas.length).fill(null);
    let terminadas = 0;
    let bien = 0;
    let timer = null;
    let listo = false;
    const fin = () => {
      if (listo) return;
      listo = true;
      clearTimeout(timer);
      alCortar?.(res);
      resolve(res);
    };
    tareas.forEach((t, i) =>
      t
        .then(
          (value) => { res[i] = { status: "fulfilled", value }; bien++; },
          (reason) => { res[i] = { status: "rejected", reason }; }
        )
        .finally(() => {
          terminadas++;
          if (terminadas === tareas.length) fin();
          // Gracia cuando terminaron `minimo` (bien o mal) y hay al menos una que sirve.
          else if (terminadas >= minimo && bien >= 1 && !timer) timer = setTimeout(fin, graciaMs);
        })
    );
  });

// Une la materia prima nueva con la que ya se había juntado en la conversación.
const unirMateria = (previa, nueva) => {
  if (!previa) return nueva;
  if (!nueva) return previa;
  const pick = (k) => nueva[k] || previa[k] || "";
  return {
    que_es: pick("que_es"),
    para_quien: pick("para_quien"),
    quien_esta_detras: pick("quien_esta_detras"),
    verdades: [...new Set([...(previa.verdades ?? []), ...(nueva.verdades ?? [])])].slice(0, 12),
    producto: [...new Set([...(previa.producto ?? []), ...(nueva.producto ?? [])])].slice(0, 10),
    puede_filmar: pick("puede_filmar"),
  };
};

/**
 * @param {object} o
 * @param {object} o.supabase
 * @param {string} o.model
 * @param {string} o.idea           último mensaje del usuario
 * @param {Array}  o.history        [{ role: 'user'|'bot', text }]
 * @param {string} o.platform       "tiktok" | "reels" | "shorts"
 * @param {object} o.lastPlan       último plan entregado (con .contexto)
 * @param {number} o.questionsAsked rondas de preguntas ya hechas en este chat
 * @param {Array}  o.ideasPrevias   títulos de las ideas ya entregadas en este chat
 * @param {object} o.concepto       si viene, se planifica directo (alternativa elegida)
 * @param {object} o.contextoPrevio .contexto del último mensaje que lo tenga (plan o preguntas)
 * @param {Function} o.onStage      (texto) => void, para mostrar en qué etapa está
 */
export const runIdeaPipeline = async ({
  supabase,
  model,
  idea,
  history = [],
  platform = "tiktok",
  duracionS = 45,
  lastPlan = null,
  businessContext: businessContextRaw = null,
  questionsAsked = 0,
  ideasPrevias = [],
  concepto = null,
  contextoPrevio = null,
  onThinking = null,
  onStage = null,
  signal = null,
}) => {
  const trace = [];
  const llamadas = DIAG ? [] : null;
  const total = () => trace.reduce((s, t) => s + (t.tokens || 0), 0);
  const etapa = (t) => { try { onStage?.(t); } catch { /* UI opcional */ } };

  const plataformaId = PLATFORM_LABELS[platform] ? platform : "tiktok";
  const ctx = {
    platform: PLATFORM_LABELS[platform] ?? platform,
    duracionS,
    businessContext: formatBusinessContext(businessContextRaw),
    history,
  };
  const common = { supabase, model, trace, diag: llamadas, signal };
  // Materia prima ya juntada en el chat (de un plan o de una ronda de preguntas).
  const prev = contextoPrevio ?? lastPlan?.contexto ?? null;

  const d = {
    fecha: new Date().toISOString(),
    modo: "nueva",
    model,
    idea,
    entender: null,
    lentes: [],
    conceptos: [],
    eleccion: null,
    llamadas,
  };
  const cerrar = () => (DIAG ? (publicarDiagnostico(d), d) : null);

  const contextoDe = (materia, obvio, extraPrevias = []) => ({
    materia_prima: materia,
    categorias_obvias: obvio,
    ideas_previas: [...new Set([...ideasPrevias, ...extraPrevias].filter(Boolean))].slice(-12),
  });

  const planDirecto = async (userMessage, materia, obvio) => {
    etapa("Armando el plan");
    const plan = await runStage({
      ...common,
      onThinking,
      system: buildPlanPrompt({ plataformaId }),
      userMessage,
      thinkingLevel: THINKING.plan,
      stage: "plan",
      parse: parsePlan,
    });
    return {
      tipo: "plan",
      ...plan,
      alternativas: [],
      contexto: contextoDe(materia, obvio, [plan.titulo]),
    };
  };

  try {
    // ── Atajo: el usuario eligió una alternativa ──
    if (concepto) {
      d.modo = "desarrollar";
      const materia = prev?.materia_prima ?? null;
      const plan = await planDirecto(
        buildPlanConceptoMessage(ctx, materia, concepto),
        materia,
        prev?.categorias_obvias ?? []
      );
      return { plan, tokens: total(), trace, diagnostico: cerrar() };
    }

    // ── 0. Entender ──
    etapa("Entendiendo tu idea");
    const ent = await runStage({
      ...common,
      onThinking,
      system: buildEntenderPrompt({ puedePreguntar: questionsAsked < MAX_RONDAS_DE_PREGUNTAS }),
      userMessage: buildEntenderMessage(ctx, idea, prev?.materia_prima, lastPlan),
      thinkingLevel: THINKING.entender,
      stage: "entender",
      parse: parseEntender,
    });
    d.entender = ent;
    d.modo = ent.intencion;

    const materia = unirMateria(prev?.materia_prima, ent.materia_prima);
    const obvio = ent.categorias_obvias.length ? ent.categorias_obvias : prev?.categorias_obvias ?? [];

    if (ent.intencion === "consulta" && ent.respuesta) {
      return {
        plan: {
          tipo: "pregunta",
          consulta: true,
          mensaje: ent.respuesta,
          // Conserva lo juntado (y el pedido que esperaba respuestas, si lo había).
          contexto: { ...contextoDe(materia, obvio), ...(prev?.pedido_pendiente ? { pedido_pendiente: prev.pedido_pendiente } : {}) },
        },
        tokens: total(),
        trace,
        diagnostico: cerrar(),
      };
    }

    // Un cambio sobre el plan anterior se aplica directo: nunca termina en preguntas.
    if (ent.intencion === "cambio" && lastPlan) {
      const plan = await planDirecto(buildPlanCambioMessage(ctx, materia, lastPlan, idea), materia, obvio);
      return { plan, tokens: total(), trace, diagnostico: cerrar() };
    }

    // Se pregunta solo si falta lo indispensable: qué es, o alguna verdad específica.
    const faltaLoIndispensable = !materia?.que_es || !(materia?.verdades?.length > 0);
    if (ent.preguntas.length && faltaLoIndispensable && questionsAsked < MAX_RONDAS_DE_PREGUNTAS) {
      return {
        plan: {
          tipo: "pregunta",
          mensaje: ent.mensaje || "Para que la idea sea tuya y no le sirva a cualquiera, necesito un par de datos:",
          preguntas: ent.preguntas,
          // El pedido queda guardado: la respuesta (chips o "saltar") no lo repite.
          contexto: { ...contextoDe(materia, obvio), pedido_pendiente: idea },
        },
        tokens: total(),
        trace,
        diagnostico: cerrar(),
      };
    }

    // Si se venía de una ronda de preguntas, el pedido real es el original + lo que respondió.
    const pedido = prev?.pedido_pendiente
      ? `${prev.pedido_pendiente}\n\nDespués, el usuario agregó: ${idea}`
      : idea;

    // ── 1. Generar desde 3 lentes ──
    const previas = [
      ...ideasPrevias,
      ...(ent.intencion === "otra" && lastPlan ? [lastPlan.titulo, lastPlan.idea_principal] : []),
    ].filter(Boolean);

    const lentes = sortearLentes(GEN_PARALLEL);
    d.lentes = lentes;
    const genMessage = buildGenerarMessage(ctx, pedido, materia, obvio, previas);

    etapa(`Escribiendo ${GEN_PARALLEL * CONCEPTOS_POR_LLAMADA} ideas desde ${GEN_PARALLEL} ángulos`);
    // Cada lente con su propio AbortController (encadenado al del chat) para poder cortarla.
    const ctrls = lentes.map(() => new AbortController());
    const cortarTodo = () => ctrls.forEach((c) => c.abort());
    signal?.addEventListener?.("abort", cortarTodo, { once: true });

    const runs = (await esperarConGracia(
      lentes.map((lente, i) =>
        runStage({
          ...common,
          signal: ctrls[i].signal,
          // Solo se transmite el pensamiento de una lente: si no, se mezclan los textos.
          onThinking: i === 0 ? onThinking : null,
          system: buildGenerarPrompt({ lente, plataformaId }),
          userMessage: genMessage,
          thinkingLevel: THINKING.generar,
          stage: "generar",
          label: `generar #${i + 1}`,
          parse: parseGeneracion,
        })
      ),
      {
        minimo: GEN_MINIMO,
        graciaMs: GEN_GRACIA_MS,
        alCortar: (res) => res.forEach((r, i) => { if (!r) ctrls[i].abort(); }),
      }
    )).filter(Boolean);
    signal?.removeEventListener?.("abort", cortarTodo);

    const ok = runs.filter((r) => r.status === "fulfilled").map((r) => r.value);
    if (!ok.length) {
      const motivo = runs.find((r) => r.status === "rejected")?.reason;
      throw motivo ?? new Error("La IA no pudo generar conceptos. Probá de nuevo.");
    }

    // Se descartan los más típicos y se mezcla el orden (sesgo de posición del editor).
    const todos = ok.flatMap((r) => r.conceptos);
    const conceptos = shuffle(
      [...todos].sort((a, b) => a.tipicidad - b.tipicidad).slice(0, MAX_CONCEPTOS_AL_EDITOR)
    ).map((c, i) => ({ id: `c${i + 1}`, ...c }));
    d.conceptos = conceptos;
    const porId = new Map(conceptos.map((c) => [c.id, c]));

    // ── 2. Elegir + plan ──
    etapa("Eligiendo la que nadie más podría hacer");
    const eleccion = await runStage({
      ...common,
      onThinking,
      system: buildElegirPrompt({ plataformaId }),
      userMessage: buildElegirMessage(ctx, pedido, materia, obvio, previas, conceptos),
      thinkingLevel: THINKING.elegir,
      stage: "elegir",
      parse: (raw) => parseEleccion(raw, new Set(porId.keys())),
    });
    d.eleccion = eleccion;

    const alternativas = eleccion.alternativas
      .map((a) => {
        const c = porId.get(a.id);
        return c
          ? {
              titulo: a.titulo || c.mecanismo,
              concepto: {
                hecho_usado: c.hecho_usado,
                mecanismo: c.mecanismo,
                primer_segundo: c.primer_segundo,
                pregunta_del_espectador: c.pregunta_del_espectador,
                resolucion: c.resolucion,
              },
            }
          : null;
      })
      .filter(Boolean);

    return {
      plan: {
        tipo: "plan",
        ...eleccion.plan,
        alternativas,
        contexto: contextoDe(materia, obvio, [eleccion.plan.titulo]),
      },
      tokens: total(),
      trace,
      diagnostico: cerrar(),
    };
  } catch (e) {
    e.tokens = total();
    try { e.diagnostico = cerrar(); } catch { /* ignorar */ }
    throw e;
  }
};
