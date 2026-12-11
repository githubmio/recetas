# Mi Recetario

App de recetas para el móvil (web app instalable). Funciona sin conexión y se actualiza sola desde GitHub.

## Publicarla gratis con GitHub Pages (una sola vez)

1. Entra en <https://github.com> (crea una cuenta si no tienes).
2. Pulsa **New repository**. Nombre: `recetario`. Márcalo como **Public**. Pulsa **Create repository**.
3. En el repositorio nuevo, pulsa **uploading an existing file**. Arrastra **todo el contenido** de esta carpeta: los archivos y las carpetas `data`, `icons` e `img`. No arrastres la carpeta `recetario` entera. Pulsa **Commit changes**.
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

## Dónde se guardan tus cosas

- Las recetas de las fotos están en `data/recetas.json` y las imágenes en `img/`.
- Lo que añadas desde el móvil (recetas nuevas, fotos, favoritas, vídeos, webs y enlaces) se guarda **solo en ese teléfono**. En **Más → Exportar copia** puedes sacar una copia de seguridad o pasarla a otro móvil.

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
