import { sesionDePagina } from "@/lib/permisos";
import Link from "next/link";
import { obtenerMetricasDashboard } from "@/actions/dashboard";
import { formatearDiaLargo, formatearFecha, formatearFechaHora } from "@/lib/fechas";
import { pesos } from "@/lib/unidades";

const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString("es-AR")} ${n === 1 ? uno : varios}`;

const TARJETA = "rounded-xl bg-white border border-[#ededed]";

export default async function Panel() {
  await sesionDePagina();
  const m = await obtenerMetricasDashboard();
  const ahora = new Date();
  const dia = formatearDiaLargo(ahora);

  if (!m) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <span className="material-symbols-outlined text-5xl text-neutral-400">cloud_off</span>
        <h1 className="text-xl font-bold mt-3">No se pudo cargar el Panel</h1>
        <p className="text-neutral-500 mt-1">Hubo un problema con la base de datos. Recargá la página en un momento.</p>
        <Link href="/ventas" className="inline-flex h-11 items-center mt-6 px-5 rounded-lg bg-black text-white font-bold">Ir a Ventas</Link>
      </div>
    );
  }

  const modulos = [
    { href: "/inventario", icono: "inventory_2", nombre: "Inventario", dato: plural(m.totalProductos, "producto", "productos") },
    { href: "/cuentas-corrientes", icono: "account_balance_wallet", nombre: "Cuentas corrientes", dato: plural(m.totalClientes, "cliente", "clientes") },
    { href: "/promociones", icono: "local_offer", nombre: "Promociones", dato: plural(m.promocionesActivas, "activa", "activas") },
    { href: "/proveedores", icono: "local_shipping", nombre: "Proveedores", dato: plural(m.totalProveedores, "activo", "activos") },
    { href: "/historial-ventas", icono: "receipt_long", nombre: "Historial", dato: "Todas las ventas" },
    m.esAdmin
      ? { href: "/estadisticas", icono: "monitoring", nombre: "Estadísticas", dato: "Cómo viene el negocio" }
      : { href: "/manual", icono: "menu_book", nombre: "Manual", dato: "Cómo se usa" },
  ];

  const avisos = [
    { cantidad: m.sinStock, href: "/inventario?stock=none", icono: "block", color: "text-red-700 bg-red-50", texto: plural(m.sinStock, "producto sin stock", "productos sin stock") },
    { cantidad: m.vencidos, href: "/inventario?sort=vencimiento-asc", icono: "event_busy", color: "text-red-700 bg-red-50", texto: plural(m.vencidos, "producto vencido", "productos vencidos") },
    { cantidad: m.porVencer, href: "/inventario?stock=expiring&sort=vencimiento-asc", icono: "event", color: "text-orange-700 bg-orange-50", texto: `${plural(m.porVencer, "producto vence", "productos vencen")} esta semana` },
    { cantidad: m.stockBajo, href: "/inventario?stock=low&sort=stock-asc", icono: "warning", color: "text-orange-700 bg-orange-50", texto: `${plural(m.stockBajo, "producto", "productos")} con poco stock` },
    { cantidad: m.deudores, href: "/cuentas-corrientes?estado=Deudor&sort=saldo-asc", icono: "account_balance_wallet", color: "text-blue-700 bg-blue-50", texto: `${plural(m.deudores, "cliente debe", "clientes deben")} ${pesos(m.deudaTotal)}` },
  ].filter((a) => a.cantidad > 0);

  const hoyTexto = formatearFecha(ahora);

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 py-6 lg:py-8 flex flex-col gap-5 lg:gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Hola, {m.nombre}</h1>
          <p className="text-neutral-500 mt-1">{dia.charAt(0).toUpperCase() + dia.slice(1)}</p>
        </div>
        <Link
          href="/ventas"
          className="flex items-center justify-center gap-2 h-14 px-8 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-lg font-bold transition-colors"
        >
          <span className="material-symbols-outlined">shopping_cart</span>
          Nueva venta
        </Link>
      </div>

      <nav aria-label="Módulos" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {modulos.map(({ href, icono, nombre, dato }) => (
          <Link key={href} href={href} className={`${TARJETA} p-4 flex flex-col gap-3 hover:border-neutral-400 active:bg-neutral-50 transition-colors`}>
            <span className="material-symbols-outlined text-[26px] text-neutral-700">{icono}</span>
            <span>
              <span className="block font-bold leading-tight">{nombre}</span>
              <span className="block text-sm text-neutral-500 mt-0.5">{dato}</span>
            </span>
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 lg:gap-6 items-start">
        <section className={`${TARJETA} lg:col-span-2 overflow-hidden`} aria-label="Ventas">
          <div className="p-5 border-b border-[#ededed]">
            <h2 className="text-sm font-medium text-neutral-500">{m.esAdmin ? "Vendido hoy" : "Tus ventas de hoy"}</h2>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight mt-1 tabular-nums">{pesos(m.hoy.total)}</p>
            <p className="text-sm text-neutral-500 mt-1">
              {m.hoy.cantidad === 0 ? "Todavía no hay ventas" : plural(m.hoy.cantidad, "venta", "ventas")}
              {m.ayer.cantidad > 0 && `. Ayer: ${pesos(m.ayer.total)} en ${plural(m.ayer.cantidad, "venta", "ventas")}`}
            </p>
          </div>

          <div className="flex items-center justify-between px-5 pt-4 pb-1">
            <h3 className="font-bold">Últimas ventas</h3>
            <Link href="/historial-ventas" className="text-sm font-medium text-blue-700 hover:underline py-2">Ver todas</Link>
          </div>
          {m.ultimasVentas.length === 0 ? (
            <p className="px-5 pb-6 pt-2 text-neutral-500">Cuando registres una venta, va a aparecer acá.</p>
          ) : (
            <ul className="divide-y divide-[#ededed]">
              {m.ultimasVentas.map((v) => {
                const [fecha, hora] = formatearFechaHora(v.fecha).split(", ");
                return (
                  <li key={v.id}>
                    <Link prefetch={false} href={`/historial-ventas/${v.id}`} className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-neutral-50 transition-colors">
                      <span className="min-w-0">
                        <span className="block font-medium truncate">{v.cliente}</span>
                        <span className="block text-sm text-neutral-500">#V-{v.id}, {fecha === hoyTexto ? `hoy ${hora}` : `${fecha} ${hora}`}</span>
                      </span>
                      <span className="font-bold shrink-0 tabular-nums">{pesos(v.total)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={`${TARJETA} overflow-hidden`} aria-label="Para revisar">
          <h2 className="font-bold px-5 pt-5 pb-3">Para revisar</h2>
          {avisos.length === 0 ? (
            <p className="flex items-center gap-2 px-5 pb-5 text-neutral-600">
              <span className="material-symbols-outlined text-green-700">check_circle</span>
              Está todo en orden.
            </p>
          ) : (
            <ul className="divide-y divide-[#ededed] border-t border-[#ededed]">
              {avisos.map((a) => (
                <li key={a.href}>
                  <Link href={a.href} className="flex items-center gap-3 px-5 py-3 min-h-14 hover:bg-neutral-50 transition-colors">
                    <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${a.color}`}>
                      <span className="material-symbols-outlined text-[20px]">{a.icono}</span>
                    </span>
                    <span className="grow text-sm font-medium">{a.texto}</span>
                    <span className="material-symbols-outlined text-neutral-400 text-[20px]">chevron_right</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
