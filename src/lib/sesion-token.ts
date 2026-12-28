import { SignJWT, jwtVerify } from "jose";

// Firma y lectura de la cookie de sesión. No toca la base, así lo puede usar el middleware.
// Para saber si el usuario sigue existiendo y qué rol tiene hoy, usar getSession() de session.ts.

export type SessionPayload = {
  userId: number;
  role: "ADMIN" | "EMPLEADO" | "SUPERADMIN";
  username: string;
  name: string | null;
  expiresAt: Date;
  /** Huella de la contraseña vigente al iniciar sesión: si cambia, la sesión deja de valer. */
  huella?: string;
};

function clave(): Uint8Array {
  const secreto = process.env.JWT_SECRET_KEY;
  if (secreto) return new TextEncoder().encode(secreto);
  // Sin una clave propia, cualquiera que lea el código podría fabricarse una sesión de administrador.
  if (process.env.NODE_ENV === "production") {
    throw new Error("Falta JWT_SECRET_KEY en las variables de entorno. Sin esa clave no se puede iniciar sesión.");
  }
  return new TextEncoder().encode("solo-para-desarrollo-local");
}

export async function encrypt(payload: SessionPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(clave());
}

export async function decrypt(session: string | undefined = "") {
  if (!session) return null;
  const secreto = clave();
  try {
    const { payload } = await jwtVerify(session, secreto, { algorithms: ["HS256"] });
    return payload as SessionPayload;
  } catch {
    return null;
  }
}
