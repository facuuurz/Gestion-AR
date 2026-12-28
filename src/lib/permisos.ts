import "server-only";
import { redirect } from "next/navigation";
import { getSession, type SessionPayload } from "@/lib/session";

// Toda función exportada desde un archivo "use server" es una dirección pública: cualquiera puede
// llamarla sin pasar por la pantalla. Por eso cada una tiene que pedir permiso por su cuenta.

export class SinPermiso extends Error {}

export const esAdministrador = (sesion: Pick<SessionPayload, "role"> | null | undefined) =>
  sesion?.role === "ADMIN" || sesion?.role === "SUPERADMIN";

/** Corta si no hay una sesión vigente. */
export async function exigirSesion(): Promise<SessionPayload> {
  const sesion = await getSession();
  if (!sesion) throw new SinPermiso("Tu sesión venció. Volvé a iniciar sesión.");
  return sesion;
}

/** Corta si quien llama no es administrador. */
export async function exigirAdmin(): Promise<SessionPayload> {
  const sesion = await exigirSesion();
  if (!esAdministrador(sesion)) throw new SinPermiso("Acceso denegado. No tenés permisos.");
  return sesion;
}

/**
 * Para usar al principio de cada página. No alcanza con el middleware, que solo mira la firma de la
 * cookie: acá se nota si borraron al usuario, le cambiaron la contraseña o el rol.
 */
export async function sesionDePagina(acceso: "todos" | "admin" = "todos"): Promise<SessionPayload> {
  const sesion = await getSession();
  if (!sesion) redirect("/login?vencida=1");
  if (acceso === "admin" && !esAdministrador(sesion)) redirect("/");
  return sesion;
}
