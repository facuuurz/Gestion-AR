import { logger } from "@/lib/logger";
import { avisarVencimientos } from "@/lib/vencimientos";

/** Lo llama Vercel todos los días a las 8 de la mañana de Argentina (ver vercel.json). */
export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) {
    return Response.json({ error: "No autorizado." }, { status: 401 });
  }
  try {
    return Response.json({ avisos: await avisarVencimientos() });
  } catch (error) {
    logger.error({ err: error }, "Falló el aviso de vencimientos");
    return Response.json({ error: "Falló el aviso de vencimientos." }, { status: 500 });
  }
}
