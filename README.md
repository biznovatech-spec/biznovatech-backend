# Biznovatech Workspace · Backend

API de M3 Workspace, la plataforma interna de M3 Biznovatech. Gestiona las cuentas, los permisos, la gestión empresarial y los proyectos innovadores.

La interfaz está en [biznovatech-frontend](https://github.com/biznovatech-spec/biznovatech-frontend).

## Tecnologías

NestJS 11, TypeScript, Prisma 6, PostgreSQL 16, Zod, Swagger y Docker.

## Requisitos

- Node.js 22.12 o superior
- Docker con Compose

## Inicio rápido con Docker

1. Clona el repositorio:

   ```bash
   git clone https://github.com/biznovatech-spec/biznovatech-backend.git
   cd biznovatech-backend
   ```

2. Crea `.env` con dos secretos aleatorios. El comando falla si el archivo ya existe, para no sobrescribirlo:

   ```bash
   node -e "const fs=require('node:fs'),crypto=require('node:crypto'); let env=fs.readFileSync('.env.example','utf8'); for (const key of ['JWT_ACCESS_SECRET','JWT_REFRESH_SECRET']) env=env.replace(key+'=',key+'='+crypto.randomBytes(36).toString('hex')); fs.writeFileSync('.env',env.replace('SEED_DEMO=false','SEED_DEMO=true'),{flag:'wx'})"
   ```

3. Levanta la API y la base de datos. Las migraciones se aplican al arrancar:

   ```bash
   docker compose up --build -d --wait
   ```

| Servicio | Dirección |
| --- | --- |
| API | http://127.0.0.1:3001/api |
| Estado | http://127.0.0.1:3001/api/health |
| Swagger | http://127.0.0.1:3001/api/docs |
| PostgreSQL | `127.0.0.1:5434` |

`docker compose down` detiene los servicios y conserva los datos.

## Desarrollo con npm

Con el `.env` ya creado:

```bash
docker compose up -d --wait db
npm ci
npm run migrate
npm run seed
npm run dev
```

## Variables de entorno

| Variable | Uso |
| --- | --- |
| `NODE_ENV` | `production` activa las cookies Secure, exige orígenes HTTPS y deshabilita Swagger y los datos de demostración |
| `HOST`, `PORT` | Dirección y puerto de la API. Por defecto, `127.0.0.1` y `3001` |
| `DATABASE_URL` | Conexión a PostgreSQL |
| `APP_ORIGINS` | Orígenes exactos del frontend, separados por comas |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Secretos distintos, de 32 caracteres o más |
| `UPLOAD_DIR` | Carpeta privada de documentos |
| `SEED_DEMO` | `true` crea cuentas y registros ficticios. Solo para uso local |

Docker Compose fija `NODE_ENV`, `HOST`, `PORT`, `DATABASE_URL` y `UPLOAD_DIR` para el entorno local.

## Cuentas de demostración

Se crean solo con `SEED_DEMO=true`. Son ficticias y no deben usarse fuera del entorno local.

| Correo | Contraseña |
| --- | --- |
| `alvaro@biznovatech.com` | `M3Demo-Alvaro` |
| `camila@biznovatech.com` | `M3Demo-Camila` |
| `diego@biznovatech.com` | `M3Demo-Diego` |

## Primer usuario en producción

Una base nueva no tiene cuentas. Después de desplegar, abre una terminal interactiva en el contenedor de la API y ejecuta:

```bash
npm run user:first
```

Pide nombre, correo y contraseña, y crea la organización, los roles y una cuenta de socio. No funciona si ya existe algún usuario; los demás se crean desde Equipo en la aplicación.

## Comandos

| Comando | Acción |
| --- | --- |
| `npm run dev` | Compila y ejecuta la API |
| `npm run build` | Compila TypeScript en `dist/` |
| `npm start` | Ejecuta la versión compilada |
| `npm run migrate` | Aplica las migraciones |
| `npm run seed` | Carga los datos de demostración |
| `npm run user:first` | Crea la primera cuenta de socio en una base sin usuarios |
| `npm test` | Ejecuta las pruebas unitarias |
| `npm run test:integration` | Ejecuta las pruebas de integración |

Las pruebas de integración necesitan la base migrada y la API en ejecución. Usan organizaciones temporales y eliminan sus datos al terminar. `API_TEST_URL` permite apuntar a otra dirección.

## Estructura

```text
prisma/                       Esquema, migraciones y datos de demostración
src/
  auth/                       Acceso, contraseñas y sesiones
  users/ roles/ organizations/  Equipo, permisos y organización
  clients/ projects/ missions/ calendar/  Operación diaria
  finances/ quotations/ reports/ dashboard/  Finanzas e indicadores
  documents/                  Archivos privados
  innovation/                 Ideas, desarrollo, portafolio y apps internas
  external-applications/      Vínculo con la plataforma de practicantes
  notifications/ audit/       Avisos e historial de actividad
  common/ config/             Base de datos, validación y configuración
test/                         Pruebas unitarias y de integración
```

## Seguridad

- Las sesiones usan JWT en cookies HttpOnly, con renovación rotativa y revocación.
- Cada operación valida los permisos y la organización del usuario.
- Las solicitudes que escriben requieren la cabecera `X-M3-Request: 1`.
- CORS se limita a los orígenes de `APP_ORIGINS`.
- El archivo `.env` nunca se sube al repositorio.
