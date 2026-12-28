// Fechas de toda la app, siempre en hora argentina.
// En Vercel el servidor corre en UTC: si usáramos `new Date().getDate()`, a partir
// de las 21 hs "hoy" pasaría a ser mañana. Argentina no tiene horario de verano,
// así que alcanza con un corrimiento fijo de -3 horas.

export const ZONA_HORARIA = "America/Argentina/Buenos_Aires";

const DESFASE_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

export const PERIODOS = [
  "hoy",
  "ayer",
  "esta_semana",
  "semana_pasada",
  "ultimos_7_dias",
  "este_mes",
  "mes_pasado",
  "ultimos_30_dias",
  "este_anio",
  "anio_pasado",
  "todo",
] as const;

export type Periodo = (typeof PERIODOS)[number];

/** Rango [desde, hasta): `desde` se incluye y `hasta` no. */
export type Rango = { desde?: Date; hasta?: Date };

/** Instante en que empieza ese día en Argentina. Acepta días o meses fuera de rango, igual que Date. */
function inicioDelDia(anio: number, mes: number, dia: number): Date {
  return new Date(Date.UTC(anio, mes, dia) + DESFASE_MS);
}

function partesLocales(fecha: Date) {
  const local = new Date(fecha.getTime() - DESFASE_MS);
  return {
    anio: local.getUTCFullYear(),
    mes: local.getUTCMonth(),
    dia: local.getUTCDate(),
    diaSemana: local.getUTCDay(),
  };
}

export function rangoDePeriodo(periodo: Periodo, ahora = new Date()): Rango {
  const { anio, mes, dia, diaSemana } = partesLocales(ahora);
  const manana = inicioDelDia(anio, mes, dia + 1);

  switch (periodo) {
    case "hoy":
      return { desde: inicioDelDia(anio, mes, dia), hasta: manana };
    case "ayer":
      return { desde: inicioDelDia(anio, mes, dia - 1), hasta: inicioDelDia(anio, mes, dia) };
    case "esta_semana": // empieza el domingo, igual que la página de Estadísticas
      return { desde: inicioDelDia(anio, mes, dia - diaSemana), hasta: manana };
    case "semana_pasada":
      return {
        desde: inicioDelDia(anio, mes, dia - diaSemana - 7),
        hasta: inicioDelDia(anio, mes, dia - diaSemana),
      };
    case "ultimos_7_dias":
      return { desde: inicioDelDia(anio, mes, dia - 6), hasta: manana };
    case "este_mes":
      return { desde: inicioDelDia(anio, mes, 1), hasta: manana };
    case "mes_pasado":
      return { desde: inicioDelDia(anio, mes - 1, 1), hasta: inicioDelDia(anio, mes, 1) };
    case "ultimos_30_dias":
      return { desde: inicioDelDia(anio, mes, dia - 29), hasta: manana };
    case "este_anio":
      return { desde: inicioDelDia(anio, 0, 1), hasta: manana };
    case "anio_pasado":
      return { desde: inicioDelDia(anio - 1, 0, 1), hasta: inicioDelDia(anio, 0, 1) };
    case "todo":
      return {};
  }
}

/** Convierte "AAAA-MM-DD" en el inicio de ese día en Argentina. Devuelve null si la fecha no existe. */
export function parsearDia(texto: string): Date | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto.trim());
  if (!partes) return null;
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])];
  const fecha = inicioDelDia(anio, mes, dia);
  const vuelta = partesLocales(fecha);
  return vuelta.anio === anio && vuelta.mes === mes && vuelta.dia === dia ? fecha : null;
}

/** Combina el período con fechas puntuales. Si hay fechas puntuales, mandan ellas. */
export function resolverRango(
  filtros: { periodo?: Periodo; desde?: string; hasta?: string },
  porDefecto: Periodo,
  ahora = new Date(),
): Rango | { error: string } {
  if (!filtros.desde && !filtros.hasta) {
    return rangoDePeriodo(filtros.periodo ?? porDefecto, ahora);
  }

  const rango: Rango = {};
  if (filtros.desde) {
    const desde = parsearDia(filtros.desde);
    if (!desde) return { error: `La fecha "${filtros.desde}" no es válida. Usá AAAA-MM-DD.` };
    rango.desde = desde;
  }
  if (filtros.hasta) {
    const hasta = parsearDia(filtros.hasta);
    if (!hasta) return { error: `La fecha "${filtros.hasta}" no es válida. Usá AAAA-MM-DD.` };
    rango.hasta = new Date(hasta.getTime() + DIA_MS); // ese día se incluye completo
  }
  if (rango.desde && rango.hasta && rango.desde >= rango.hasta) {
    return { error: 'La fecha "desde" es posterior a la fecha "hasta".' };
  }
  return rango;
}

const formatoFecha = new Intl.DateTimeFormat("es-AR", {
  timeZone: ZONA_HORARIA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const formatoFechaHora = new Intl.DateTimeFormat("es-AR", {
  timeZone: ZONA_HORARIA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const formatoDiaLargo = new Intl.DateTimeFormat("es-AR", {
  timeZone: ZONA_HORARIA,
  dateStyle: "full",
});

export const formatearFecha = (fecha: Date) => formatoFecha.format(fecha);
export const formatearFechaHora = (fecha: Date) => formatoFechaHora.format(fecha);
export const formatearDiaLargo = (fecha: Date) => formatoDiaLargo.format(fecha);

/** Para columnas DATE (sin hora), que Prisma entrega como medianoche UTC. */
export const formatearSoloFecha = (fecha: Date) =>
  fecha.toISOString().slice(0, 10).split("-").reverse().join("/");

/** Fecha de hoy en Argentina como medianoche UTC, comparable con una columna DATE. */
export function hoyComoFecha(ahora = new Date(), masDias = 0): Date {
  const { anio, mes, dia } = partesLocales(ahora);
  return new Date(Date.UTC(anio, mes, dia + masDias));
}

export function describirRango({ desde, hasta }: Rango): string {
  if (!desde && !hasta) return "todo el historial";
  const ultimoDia = hasta ? new Date(hasta.getTime() - 1) : undefined;
  if (desde && ultimoDia) {
    const [a, b] = [formatearFecha(desde), formatearFecha(ultimoDia)];
    return a === b ? a : `${a} al ${b}`;
  }
  return desde ? `desde el ${formatearFecha(desde)}` : `hasta el ${formatearFecha(ultimoDia!)}`;
}
