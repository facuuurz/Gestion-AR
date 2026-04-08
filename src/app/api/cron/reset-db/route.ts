import { NextRequest, NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";

// ─────────────────────────────────────────────────────────────────────────────
// DATOS FIJOS DEL SUPERADMIN (MODO DEMO)
// Reemplazá estos valores con los del SuperAdmin real de producción.
// El passwordHash DEBE ser el bcrypt hash de la contraseña real.
// Para generarlo: https://bcrypt-generator.com  (cost factor 12 recomendado)
// ─────────────────────────────────────────────────────────────────────────────
const SUPERADMIN_EMAIL    = "gestionar@gmail.com";
const SUPERADMIN_USERNAME = "admin";
const SUPERADMIN_NAME     = "Administrador de GestionAR";
const SUPERADMIN_DNI      = "38765432";
const SUPERADMIN_CUIT     = "20-38765432-1";
const SUPERADMIN_PHONE    = "11-4567-8901";
const SUPERADMIN_ADDRESS  = "Av. Corrientes 1234, CABA";
const SUPERADMIN_LOCAL    = "GestionAR Central";
const SUPERADMIN_HASH     = "$2b$10$qOU5m.LhBzMUhFrKyRR//.GTe2Rii/HOGt9.7GIK8BPtqlMo3117e";

export async function GET(req: NextRequest) {
  // ── 1. Verificar autorización ────────────────────────────────────────────
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    console.error("[reset-db] CRON_SECRET no está configurado en las variables de entorno.");
    return NextResponse.json({ error: "Configuración del servidor incompleta." }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    console.warn("[reset-db] Intento de acceso no autorizado.");
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  // ── 2. Conectar a Neon ───────────────────────────────────────────────────
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return NextResponse.json({ error: "DATABASE_URL no configurado." }, { status: 500 });
  }

  const sql = neon(connectionString);

  try {
    const startTime = Date.now();
    console.log("[reset-db] Iniciando reset de la base de datos demo...");

    // ── 3. Limpiar todas las tablas (excepto users, que se repone luego) ──
    // El CASCADE se encarga de eliminar registros relacionados automáticamente.
    // RESTART IDENTITY reinicia los contadores de autoincremento a 1.
    // Nombres de tablas según @@map del schema Prisma.
    // "Cuentas_corrientes" y "Categoria" van entre comillas por ser case-sensitive en PG.
    await sql`
      TRUNCATE TABLE
        detalle_ventas,
        ventas,
        movimientos,
        "Cuentas_corrientes",
        promocion_productos,
        promociones,
        productos,
        proveedores,
        "Categoria",
        notifications,
        password_history,
        users
      RESTART IDENTITY CASCADE;
    `;

    // ── 4. Restaurar el SuperAdmin con datos originales ───────────────────
    // Usamos INSERT ... ON CONFLICT para ser idempotente, aunque TRUNCATE ya
    // limpió la tabla. Si en el futuro se cambia la lógica, esto igual funciona.
    await sql`
      INSERT INTO users (
        email,
        name,
        username,
        "passwordHash",
        "profilePicture",
        role,
        phone,
        address,
        "localName",
        dni,
        cuit,
        "createdById",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${SUPERADMIN_EMAIL},
        ${SUPERADMIN_NAME},
        ${SUPERADMIN_USERNAME},
        ${SUPERADMIN_HASH},
        NULL,
        'SUPERADMIN'::"Role",
        ${SUPERADMIN_PHONE},
        ${SUPERADMIN_ADDRESS},
        ${SUPERADMIN_LOCAL},
        ${SUPERADMIN_DNI},
        ${SUPERADMIN_CUIT},
        NULL,
        NOW(),
        NOW()
      )
      ON CONFLICT (email) DO UPDATE SET
        name            = EXCLUDED.name,
        username        = EXCLUDED.username,
        "passwordHash"  = EXCLUDED."passwordHash",
        "profilePicture"= NULL,
        role            = 'SUPERADMIN'::"Role",
        phone           = EXCLUDED.phone,
        address         = EXCLUDED.address,
        "localName"     = EXCLUDED."localName",
        dni             = EXCLUDED.dni,
        cuit            = EXCLUDED.cuit,
        "updatedAt"     = NOW();
    `;

    const elapsed = Date.now() - startTime;
    console.log(`[reset-db] Reset completado exitosamente en ${elapsed}ms.`);

    return NextResponse.json({
      success: true,
      message: "Base de datos restaurada correctamente.",
      durationMs: elapsed,
      timestamp: new Date().toISOString(),
    });

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[reset-db] Error durante el reset:", message);
    return NextResponse.json(
      { success: false, error: "Error al restaurar la base de datos.", detail: message },
      { status: 500 }
    );
  }
}
