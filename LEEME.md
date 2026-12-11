# Mi Recetario

App de recetas para el móvil (web app instalable). Funciona sin conexión y se actualiza sola desde GitHub.

## Publicarla gratis con GitHub Pages (una sola vez)

1. Entra en <https://github.com> (crea una cuenta si no tienes).
2. Pulsa **New repository**. Nombre: `recetario`. Márcalo como **Public**. Pulsa **Create repository**.
3. En el repositorio nuevo, pulsa **uploading an existing file**. Arrastra **todo el contenido** de esta carpeta: los archivos (incluido `config.js`) y las carpetas `data`, `fonts`, `icons`, `img` y `vendor`. No arrastres la carpeta `recetario` entera. Pulsa **Commit changes**.
4. Ve a **Settings → Pages**. En *Branch* elige `main` y la carpeta `/ (root)`, y pulsa **Save**.
5. En 1-2 minutos la app estará en `https://TU-USUARIO.github.io/recetario/`.

## Instalarla en el móvil

- **Android (Chrome):** abre la dirección → menú ⋮ → **Instalar aplicación** (o «Añadir a pantalla de inicio»).
- **iPhone (Safari):** abre la dirección → botón Compartir → **Añadir a pantalla de inicio**.

## Publicar una versión nueva

1. Cambia lo que quieras en GitHub (por ejemplo, recetas en `data/recetas.json`).
2. Abre `version.json` y sube el número (`1.0.0` → `1.0.1`). Cambia también la fecha y las notas.
3. Guarda los cambios (**Commit changes**).

La próxima vez que abras la app con internet, verás «Nueva versión… Actualizando» y se recargará sola. El número de versión aparece arriba a la derecha y en la pestaña **Más**.

> Si cambias una foto, súbela con **otro nombre de archivo**. Las fotos se guardan en el móvil y una con el mismo nombre no se volvería a descargar.

## Conectar con Google Drive (una sola vez)

La app guarda tus cambios en una carpeta de tu Drive (por defecto **«Datos app Recetas»**). Puede ser cualquier cuenta de Google: la eliges al conectar. Para que Google deje a la app entrar en tu Drive, hay que crear un «ID de cliente». Se tarda unos 10 minutos y es gratis.

1. Entra en <https://console.cloud.google.com> con la cuenta de Google donde está tu Drive.
2. Arriba, en el selector de proyectos, pulsa **Proyecto nuevo**. Ponle de nombre `Recetario` y pulsa **Crear**.
3. Busca **Google Drive API** en el buscador de arriba, ábrela y pulsa **Habilitar**.
4. Ve a **Google Auth Platform** (o **APIs y servicios → Pantalla de consentimiento de OAuth**) y pulsa **Comenzar**:
   - Nombre de la app: `Mi Recetario`. Correo de asistencia: el tuyo.
   - Público: **Externo**.
   - Datos de contacto: tu correo. Acepta y pulsa **Crear**.
5. En **Público** (Audience), dentro de *Usuarios de prueba*, pulsa **Add users** y añade tu Gmail (y el de quien vaya a usar la app).
6. En **Clientes** (o **Credenciales**), pulsa **Crear cliente**:
   - Tipo de aplicación: **Aplicación web**.
   - *Orígenes de JavaScript autorizados*: añade `https://TU-USUARIO.github.io` (solo eso, sin `/recetario`).
   - Pulsa **Crear** y copia el **ID de cliente** (termina en `.apps.googleusercontent.com`).
7. Pon ese ID en la app de una de estas dos formas:
   - **Recomendado:** en GitHub, abre `config.js`, pulsa el lápiz ✏️, pega el ID entre las comillas de `googleClientId: ''` y guarda. Así funcionará en todos tus móviles.
   - O en la app: **Más → Google Drive**, pega el ID y pulsa **Guardar** (hay que hacerlo en cada móvil).
8. En la app, pulsa **Más → Conectar con Google Drive** y elige tu cuenta.
   - Google mostrará «Google no ha verificado esta aplicación». Es normal porque la app es tuya: pulsa **Continuar**.
   - Marca el permiso de Drive y acepta.

A partir de ahí:

- La app sincroniza sola: al abrirla, al volver a ella y unos segundos después de cada cambio.
- Arriba verás ☁️✓ cuando esté todo guardado. Si aparece ☁️!, tócalo para volver a entrar (Google pide entrar de nuevo cada cierto tiempo).
- En la carpeta de Drive se guarda `recetario-datos.json` con tus cambios. No hace falta tocarlo.
- Las fotos que subas se copian en la subcarpeta **«Fotos de recetas»** con el nombre de la receta, por ejemplo `Tortilla de patatas - hoja 1.jpg` o `Tortilla de patatas.jpg` para la foto del plato. Si borras una foto o una receta en la app, también se borra de Drive.
- **Cambiar la carpeta:** en **Más → Google Drive**, escribe otro nombre y pulsa **Cambiar carpeta**.
  - Si ya existe una carpeta con ese nombre, se usa esa.
  - Si no existe, la app pregunta si quieres **renombrar** la carpeta actual o **crear una nueva**.
- Con varios móviles conectados a la misma carpeta, los cambios se juntan. Si se cambia lo mismo en dos sitios, gana el cambio más reciente.

## Dónde se guardan tus cosas

- Las recetas de las fotos están en `data/recetas.json` y las imágenes en `img/`.
- Lo que añadas desde el móvil (recetas nuevas, fotos, favoritas, vídeos, webs y enlaces) se guarda en el teléfono. Si conectas Google Drive, se guarda también en tu carpeta de Drive.
- En **Más → Exportar copia** puedes descargar además una copia en un archivo.

## Formato de una receta en `data/recetas.json`

```json
{
  "id": "tortilla",
  "title": "Tortilla de patatas",
  "cat": "Huevos",
  "serves": "4 personas",
  "time": "40 min",
  "ingredients": ["6 huevos", "4 patatas", "1 cebolla", "Aceite y sal"],
  "steps": ["Pela y corta las patatas.", "Fríelas a fuego medio.", "Mezcla con el huevo y cuaja."],
  "tips": "Mejor con patata de freír.",
  "emoji": "🍳",
  "fav": true,
  "photo": "img/fotos/tortilla.jpg",
  "pages": ["img/paginas/tortilla-1.jpg"]
}
```

## Recetas con foto

En **Recetas → Nueva receta**, toca **Hacer foto o elegir de la galería** y haz una foto a la hoja, la libreta o el libro. Puedes poner varias fotos.

- Si solo quieres guardar la foto, escribe el nombre y pulsa **Guardar receta**. La foto saldrá en la receta y en la lista.
- Si quieres el texto, pulsa **Leer el texto de las fotos**. La app rellena el nombre, los ingredientes y los pasos para que los repases. Funciona en el propio móvil, sin IA y sin enviar la foto a ningún sitio. Va bien con letra impresa; con letra a mano casi no acierta. La primera vez descarga unos 6 MB; después funciona sin internet.

La carpeta `vendor/tesseract` contiene el lector de texto (Tesseract.js, licencia Apache 2.0).
