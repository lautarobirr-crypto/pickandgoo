# PickandGo · Publicación GRATIS y PERMANENTE en Netlify

Resultado final: un link fijo tipo `https://pickandgosantafe.netlify.app` (y opcionalmente tu dominio propio),
con todos los datos guardados en una base PostgreSQL gratuita en la nube.

> Importante: el plan gratuito de Netlify NO incluye su base de datos propia (requiere plan con créditos).
> Por eso usamos **Netlify (hosting gratis) + Neon (PostgreSQL gratis)**. Ambos son gratuitos y no vencen.

---

## PASO 1 · Crear la base de datos gratis (Neon) — 3 minutos

1. Entrá a **https://neon.tech** → "Sign up" (podés usar tu Gmail).
2. "Create project": nombre `pickandgo`, región **AWS South America (São Paulo)** si aparece, o la más cercana.
3. En el panel del proyecto, en **Connection string**, elegí "Pooled connection" y copiá la URL.
   Se ve así: `postgresql://neondb_owner:XXXX@ep-xxxx-pooler.sa-east-1.aws.neon.tech/neondb?sslmode=require`
4. Guardala, la vas a pegar en Netlify en el Paso 3.

---

## PASO 2 · Subir el proyecto a GitHub — 5 minutos

1. Descargá esta carpeta del proyecto (o el ZIP) a tu computadora.
2. Entrá a **https://github.com** → "New repository" → nombre `pickandgo` → "Create repository".
3. Subí los archivos: botón **"uploading an existing file"** → arrastrá TODO el contenido de la carpeta
   (NO subas `node_modules` ni `.env`; ya están excluidos por `.gitignore`).
4. "Commit changes".

   Alternativa por terminal:
   ```bash
   git init
   git add .
   git commit -m "PickandGo"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/pickandgo.git
   git push -u origin main
   ```

---

## PASO 3 · Publicar en Netlify — 5 minutos

1. Entrá a **https://app.netlify.com** → "Sign up" con tu cuenta de GitHub.
2. "Add new project" → **"Import an existing project"** → "GitHub" → elegí el repo `pickandgo`.
3. Netlify detecta Next.js automáticamente. Verificá:
   - Build command: `npm run build`
   - Publish directory: `.next`
   (ya vienen configurados en `netlify.toml`).
4. Antes de dar "Deploy", abrí **"Add environment variables"** (o después en
   *Site configuration → Environment variables*) y cargá:

   | Variable | Valor |
   |---|---|
   | `DATABASE_URL` | la URL de Neon del Paso 1 |
   | `ADMIN_PASSWORD` | una clave nueva y fuerte (reemplaza a `pickandgo`) |
   | `SESSION_SECRET` | un texto largo aleatorio (ej. 40 letras y números) |
   | `ADMIN_ALLOWED_EMAIL` | tu Gmail autorizado |
   | `NEXT_PUBLIC_SITE_URL` | `https://TU-SITIO.netlify.app` (lo completás después del primer deploy) |

5. "Deploy pickandgo". En 2–3 minutos tenés el link. La app **crea sola todas las tablas** en la
   primera visita, no hay que ejecutar nada más.

6. (Opcional) Cambiar el nombre del link: *Site configuration → Site details → Change site name*
   → `pickandgosantafe` → queda `https://pickandgosantafe.netlify.app`.

7. (Opcional) Dominio propio: *Domain management → Add a domain* y seguí las instrucciones de DNS.
   El certificado HTTPS es automático y gratis.

---

## PASO 4 · Traer tus datos actuales

- En la versión vieja: `Administración → Respaldo → Exportar respaldo JSON`.
- En la versión nueva publicada: `Administración → Respaldo → Importar respaldo JSON`.

---

## Límites del plan gratuito (más que suficiente para PickandGo)

- Netlify Free: 300 créditos/mes, 100 GB de ancho de banda, funciones serverless, dominio propio con HTTPS.
- Neon Free: 0,5 GB de almacenamiento, siempre activo (se "duerme" tras inactividad y despierta solo en ~1 s).

## Si algo falla

- **"Falta la variable DATABASE_URL"** → cargala en Environment variables y hacé "Trigger deploy".
- **Error de conexión a la base** → la URL de Neon debe terminar en `?sslmode=require`.
- **Página en blanco** → revisá *Deploys → el último deploy → Deploy log* y buscá la línea en rojo.
