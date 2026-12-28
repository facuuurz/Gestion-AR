import { armarBackup } from "@/lib/backup";
import { formatearFechaHora } from "@/lib/fechas";
import { logger } from "@/lib/logger";
import { esAdministrador } from "@/lib/permisos";
import { getSession } from "@/lib/session";

/** Descarga el backup al dispositivo. En Vercel no hay disco donde guardarlo. */
export async function GET() {
  if (!esAdministrador(await getSession())) return Response.json({ error: "No autorizado" }, { status: 403 });

  try {
    const nombre = `GestionAR_Backup_${formatearFechaHora(new Date()).replace(", ", "_").replace(/[/:]/g, "-")}.json`;
    return new Response(await armarBackup(), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${nombre}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logger.error({ err: error }, "No se pudo armar el backup");
    return Response.json({ error: "No se pudo armar el backup." }, { status: 500 });
  }
}
