import { obtenerHistorialVentas } from "@/actions/ventas";
import HistorialVentas from "@/components/Historial/HistorialVentas";
import { esAdministrador, sesionDePagina } from "@/lib/permisos";
import { prisma } from "@/lib/prisma";

type Parametros = Partial<Record<"empleado" | "q" | "anio" | "mes" | "dia" | "pagina", string>>;

const entero = (texto?: string) => (texto && /^\d{1,9}$/.test(texto) ? Number(texto) : undefined);

export default async function HistorialPage({ searchParams }: { searchParams: Promise<Parametros> }) {
  const params = await searchParams;
  const empleadoId = entero(params.empleado);

  const [session, historial, empleado] = await Promise.all([
    sesionDePagina(),
    obtenerHistorialVentas({
      empleadoId,
      busqueda: typeof params.q === "string" ? params.q : undefined,
      anio: entero(params.anio),
      mes: entero(params.mes),
      dia: entero(params.dia),
      pagina: entero(params.pagina),
    }),
    empleadoId ? prisma.user.findUnique({ where: { id: empleadoId }, select: { name: true, username: true } }) : null,
  ]);

  return (
    <HistorialVentas
      {...historial}
      isAdmin={esAdministrador(session)}
      empleadoNombre={empleado && (empleado.name || empleado.username)}
    />
  );
}
