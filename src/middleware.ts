import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { decrypt } from "./lib/sesion-token";

// Rutas que se pueden abrir sin iniciar sesión. Todo lo demás la pide: así una página nueva
// queda protegida aunque nadie se acuerde de anotarla acá.
const publicRoutes = ["/login", "/reset-password"];

const coincide = (path: string, rutas: string[]) =>
  rutas.some((route) => path === route || path.startsWith(route + "/"));

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // La página detectó que la sesión ya no vale (usuario borrado, contraseña cambiada):
  // se limpia la cookie y se muestra el login, en vez de rebotar entre las dos.
  // En la recuperación de contraseña la sesión anterior tampoco cuenta.
  if ((path === "/login" && request.nextUrl.searchParams.has("vencida")) || path === "/reset-password") {
    request.cookies.delete("session");
    const res = NextResponse.next({ request: { headers: request.headers } });
    res.cookies.delete("session");
    return res;
  }

  const session = await decrypt(request.cookies.get("session")?.value);

  if (!session) {
    return coincide(path, publicRoutes)
      ? NextResponse.next()
      : NextResponse.redirect(new URL("/login", request.nextUrl));
  }

  // El rol no se mira acá: el de la cookie puede estar viejo. Cada página lo controla contra la base.

  // Si tiene sesión activa e intenta ir al login, redirige al inicio
  if (coincide(path, ["/login"])) {
    return NextResponse.redirect(new URL("/", request.nextUrl));
  }

  return NextResponse.next();
}

export const config = {
  // Se excluyen la API (se protege sola) y los archivos de /public, que están todos
  // en la raíz. Las direcciones con carpetas pasan siempre por acá, tengan la extensión que tengan.
  matcher: ["/((?!api/|_next/static|_next/image|[^/]+\\.(?:png|jpg|jpeg|svg|webp|avif|ico|txt|webmanifest|woff2)$).*)"],
};
