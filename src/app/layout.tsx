import type { Metadata, Viewport } from "next";
import "./globals.css";
import Header from "@/components/Header/Header";
import ChatBot from "@/components/ChatBot/ChatBot";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { Geist } from "next/font/google";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Toaster } from "react-hot-toast";
import { cn } from "@/lib/utils";
import { prisma } from "@/lib/prisma";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

export const metadata: Metadata = {
  title: "GestionAR - Inicio",
  description: "Sistema de gestión administrativa",
  icons: {
    icon: "/icon.png", // <--- Next.js ya sabe que debe buscar en 'public'
  },
};

// Todo depende de quién inició sesión: ninguna página se puede generar por adelantado.
export const dynamic = "force-dynamic";

export const viewport: Viewport = { themeColor: "#f6f6f8" };

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await getSession();

  // Hay cookie pero ya no vale: borraron al usuario, cambió la contraseña o se reinició la demo.
  if (!session && (await cookies()).get("session")?.value) redirect("/login?vencida=1");

  let userProfile = null;

  if (session) {
    userProfile = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { profilePicture: true }
    });
  }

  const enrichedSession = session ? {
        userId: session.userId,
        username: session.username,
        name: session.name,
        role: session.role,
        profilePicture: userProfile?.profilePicture,
      } : null;

  return (
    <html lang="es" suppressHydrationWarning className={cn("font-sans", geist.variable)}>
      <body className="antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          forcedTheme="light"
          disableTransitionOnChange
        >
          <div className="relative flex h-auto min-h-screen w-full flex-col bg-[#f7f7f7] overflow-x-hidden">

            {enrichedSession && <Header session={enrichedSession} />}

            {/* CAMBIO AQUI: Agregamos 'pt-20' para que el contenido no quede tapado por el header fijo */}
            <main className={`flex-1 ${session ? 'pt-16' : ''}`}>
              {children}
            </main>

            {session && (
              <footer className="flex flex-col gap-6 px-5 pt-10 pb-28 sm:pb-10 text-center border-t border-[#ededed]">
                <p className="text-neutral-400 text-sm font-normal">
                  © {new Date().getFullYear()} GestionAR Inc. Todos los derechos reservados.
                </p>
              </footer>
            )}
            
            {session && (
              // El key descarta la conversación si cambia el usuario en el mismo navegador.
              <ChatBot key={session.userId} esAdmin={session.role === "ADMIN" || session.role === "SUPERADMIN"} />
            )}
            <Toaster position="bottom-left" containerStyle={{ bottom: 96 }} />
          </div>
        </ThemeProvider>
      </body>
    </html>
  );
}