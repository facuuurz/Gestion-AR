"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-hot-toast";
import { buscarClienteVenta, buscarProductosVenta, procesarVenta } from "@/actions/ventas";
import CampoCantidad from "@/components/ventas/CampoCantidad";
import FilterModal, { type FilterState } from "@/components/ventas/FilterModal";
import ModalPeso from "@/components/ventas/ModalPeso";
import ModalPromociones from "@/components/ventas/ModalPromociones";
import { useDebounce } from "@/hooks/useDebounce";
import { formatearSoloFecha, hoyComoFecha } from "@/lib/fechas";
import { cantidadConUnidad, importe, pesos, tieneStockBajo } from "@/lib/unidades";

export type ProductoVenta = {
  id: number;
  nombre: string;
  codigoBarra: string | null;
  stock: number;
  precio: number;
  fechaVencimiento?: Date | string | null;
  esPorPeso: boolean;
};

export type PromocionVenta = {
  id: number;
  nombre: string;
  descripcion: string | null;
  precio: number;
  items: { cantidad: number; producto: ProductoVenta }[];
};

type Cliente = { id: number; nombre: string; saldo: number };

type ItemCarrito = {
  clave: string; // "p12" = producto 12, "o3" = promoción 3
  id: number;
  tipo: "PRODUCTO" | "PROMOCION";
  nombre: string;
  precio: number;
  cantidad: number; // gramos si es por peso
  stockMaximo: number;
  esPorPeso: boolean;
};

const SIN_FILTROS: FilterState = { category: "Todas", stockStatus: "all", priceRange: { min: "", max: "" } };

const importeDe = (item: ItemCarrito) => importe(item.precio, item.cantidad, item.esPorPeso);

interface Props {
  productosIniciales: ProductoVenta[];
  categorias: string[];
  promociones: PromocionVenta[];
}

export default function PantallaVenta({ productosIniciales, categorias, promociones }: Props) {
  const router = useRouter();

  const [busqueda, setBusqueda] = useState("");
  const busquedaLista = useDebounce(busqueda, 300);
  const [filtros, setFiltros] = useState<FilterState>(SIN_FILTROS);
  const [productos, setProductos] = useState(productosIniciales);
  const [recarga, setRecarga] = useState(0);
  const primeraCarga = useRef(true);

  const [carrito, setCarrito] = useState<ItemCarrito[]>([]);
  const [carritoAbierto, setCarritoAbierto] = useState(false); // solo en celular

  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [textoCliente, setTextoCliente] = useState("");
  const textoClienteListo = useDebounce(textoCliente, 300);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [verClientes, setVerClientes] = useState(false);

  const [verFiltros, setVerFiltros] = useState(false);
  const [verPromos, setVerPromos] = useState(false);
  const [aPesar, setAPesar] = useState<ProductoVenta | null>(null);
  const [procesando, setProcesando] = useState(false);

  useEffect(() => {
    if (primeraCarga.current) {
      primeraCarga.current = false; // la primera lista ya vino del servidor
      return;
    }
    let vigente = true; // una respuesta vieja no puede pisar a la última
    buscarProductosVenta(busquedaLista, filtros)
      .then((lista) => vigente && setProductos(lista))
      .catch(() => vigente && toast.error("No se pudo buscar. Revisá tu conexión."));
    return () => {
      vigente = false;
    };
  }, [busquedaLista, filtros, recarga]);

  const buscandoCliente = !cliente && textoClienteListo.trim() !== "";
  useEffect(() => {
    if (!buscandoCliente) return;
    let vigente = true;
    buscarClienteVenta(textoClienteListo.trim())
      .then((lista) => vigente && setClientes(lista))
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [textoClienteListo, buscandoCliente]);

  useEffect(() => {
    if (!carritoAbierto) return;
    const alSoltar = (e: KeyboardEvent) => e.key === "Escape" && setCarritoAbierto(false);
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", alSoltar);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", alSoltar);
    };
  }, [carritoAbierto]);

  // --- Carrito ---

  const agregar = (nuevo: Omit<ItemCarrito, "clave">) => {
    const clave = `${nuevo.tipo === "PRODUCTO" ? "p" : "o"}${nuevo.id}`;
    const yaHay = carrito.find((i) => i.clave === clave)?.cantidad ?? 0;
    const cantidad = yaHay + nuevo.cantidad;
    if (cantidad > nuevo.stockMaximo) {
      toast.error(
        nuevo.tipo === "PROMOCION"
          ? `No alcanzan los productos para armar ${yaHay ? "otra" : "la"} "${nuevo.nombre}".`
          : `No alcanza el stock de ${nuevo.nombre}: quedan ${cantidadConUnidad(nuevo.stockMaximo, nuevo.esPorPeso)}`,
      );
      return false;
    }
    setCarrito((prev) =>
      prev.some((i) => i.clave === clave)
        ? prev.map((i) => (i.clave === clave ? { ...i, ...nuevo, cantidad } : i))
        : [...prev, { ...nuevo, clave }],
    );
    return true;
  };

  const agregarProducto = (p: ProductoVenta, cantidad = 1) =>
    agregar({
      id: p.id, tipo: "PRODUCTO", nombre: p.nombre, precio: p.precio, cantidad, stockMaximo: p.stock, esPorPeso: p.esPorPeso,
    });

  const elegirProducto = (p: ProductoVenta) => (p.esPorPeso ? setAPesar(p) : agregarProducto(p));

  const agregarPromo = (promo: PromocionVenta) => {
    const alcanzaPara = Math.min(...promo.items.map((i) => Math.floor(i.producto.stock / i.cantidad)));
    const agregada = agregar({
      id: promo.id, tipo: "PROMOCION", nombre: promo.nombre, precio: promo.precio, cantidad: 1, stockMaximo: alcanzaPara, esPorPeso: false,
    });
    if (agregada) setVerPromos(false);
  };

  const ponerCantidad = (clave: string, cantidad: number) =>
    setCarrito((prev) => prev.map((i) => (i.clave === clave ? { ...i, cantidad } : i)));

  const cambiarCantidad = (item: ItemCarrito, direccion: 1 | -1) => {
    const paso = item.esPorPeso ? 50 : 1;
    const cantidad = Math.min(item.cantidad + direccion * paso, item.stockMaximo);
    if (cantidad > 0) ponerCantidad(item.clave, cantidad);
  };

  const quitar = (clave: string) => setCarrito((prev) => prev.filter((i) => i.clave !== clave));

  const total = importe(carrito.reduce((suma, item) => suma + importeDe(item), 0), 1);

  const limpiarCliente = () => {
    setCliente(null);
    setTextoCliente("");
    setClientes([]);
  };

  const finalizar = async () => {
    if (carrito.length === 0 || procesando) return;
    if (!cliente && textoCliente.trim()) {
      toast.error("Elegí el cliente de la lista, o borrá el texto para vender a Consumidor Final.");
      return;
    }

    setProcesando(true);
    try {
      const lineas = (tipo: ItemCarrito["tipo"]) =>
        carrito.filter((i) => i.tipo === tipo).map(({ id, cantidad }) => ({ id, cantidad }));
      const resultado = await procesarVenta(
        { productos: lineas("PRODUCTO"), promociones: lineas("PROMOCION") },
        total,
        cliente?.id,
      );

      if (resultado.success) {
        toast.success(`Venta #V-${resultado.ventaId} registrada por ${pesos(total)}.`);
        setCarrito([]);
        limpiarCliente();
        setCarritoAbierto(false);
      } else {
        toast.error(resultado.message, { duration: 7000 });
      }
      // Con la venta hecha, o si algo cambió, hay que ver el stock y los precios nuevos.
      setRecarga((n) => n + 1);
      router.refresh();
    } catch {
      toast.error("Se cortó la conexión. Antes de reintentar, fijate en Historial si la venta quedó registrada.", { duration: 10_000 });
    } finally {
      setProcesando(false);
    }
  };

  // Si el precio de un producto cambió, el carrito toma el nuevo apenas vuelve a aparecer en la lista.
  useEffect(() => {
    const precios = new Map<string, { precio: number; stock: number }>();
    for (const p of productos) precios.set(`p${p.id}`, { precio: p.precio, stock: p.stock });
    for (const p of promociones) {
      precios.set(`o${p.id}`, { precio: p.precio, stock: Math.min(...p.items.map((i) => Math.floor(i.producto.stock / i.cantidad))) });
    }
    setCarrito((prev) =>
      prev.map((i) => {
        const actual = precios.get(i.clave);
        return actual && (actual.precio !== i.precio || actual.stock !== i.stockMaximo)
          ? { ...i, precio: actual.precio, stockMaximo: actual.stock }
          : i;
      }),
    );
  }, [productos, promociones]);

  const hoy = hoyComoFecha();
  const hayFiltros =
    filtros.category !== "Todas" || filtros.stockStatus !== "all" || filtros.priceRange.min !== "" || filtros.priceRange.max !== "";
  const cantidadItems = `${carrito.length} ${carrito.length === 1 ? "ítem" : "ítems"}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:h-[calc(100dvh-4rem)] bg-[#f6f6f8] dark:bg-[#101622] p-3 sm:p-4 pb-28 lg:pb-4">
      <FilterModal
        isOpen={verFiltros}
        onClose={() => setVerFiltros(false)}
        currentFilters={filtros}
        onApply={setFiltros}
        categoriasDisponibles={categorias}
      />
      <ModalPromociones isOpen={verPromos} onClose={() => setVerPromos(false)} promociones={promociones} onSelect={agregarPromo} />
      {aPesar && (
        <ModalPeso
          producto={aPesar}
          onClose={() => setAPesar(null)}
          onConfirmar={(gramos) => {
            if (agregarProducto(aPesar, gramos)) setAPesar(null);
          }}
        />
      )}

      {/* --- PRODUCTOS --- */}
      <section aria-label="Productos" className="flex flex-col gap-4 min-h-0 min-w-0">
        <div className="sticky top-16 lg:static z-20 flex gap-2 sm:gap-3 bg-white dark:bg-[#1e2736] p-3 sm:p-4 rounded-xl border border-[#ededed] dark:border-[#333] shadow-sm">
          <div className="relative grow min-w-0">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400">search</span>
            <input
              className="w-full h-11 pl-10 pr-3 bg-[#f9f9f9] dark:bg-[#151a25] border border-[#ededed] dark:border-[#333] rounded-lg text-sm text-gray-900 dark:text-white focus:ring-1 focus:ring-primary focus:border-primary outline-none transition-all placeholder-neutral-500"
              placeholder="Nombre o código..."
              aria-label="Buscar producto por nombre o código de barra"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              autoComplete="off"
            />
          </div>
          <button
            type="button"
            onClick={() => setVerFiltros(true)}
            aria-label={hayFiltros ? "Filtrar (hay filtros puestos)" : "Filtrar"}
            className="relative flex items-center justify-center gap-2 h-11 min-w-11 sm:px-4 rounded-lg border border-[#ededed] dark:border-[#333] bg-white dark:bg-[#151a25] text-neutral-700 dark:text-neutral-200 text-sm font-medium transition-colors shadow-sm hover:bg-[#222] hover:text-white"
          >
            <span className="material-symbols-outlined text-[20px]">filter_list</span>
            <span className="hidden sm:inline">Filtrar</span>
            {hayFiltros && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-blue-600" />}
          </button>
          <button
            type="button"
            onClick={() => setVerPromos(true)}
            aria-label="Promociones"
            className="flex items-center justify-center gap-2 h-11 min-w-11 sm:px-4 rounded-lg text-sm font-bold transition-colors shadow-sm text-white bg-emerald-600 hover:bg-emerald-700"
          >
            <span className="material-symbols-outlined text-[20px]">local_offer</span>
            <span className="hidden sm:inline">Promociones</span>
          </button>
        </div>

        <ul className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto custom-scrollbar bg-white dark:bg-[#1e2736] rounded-xl border border-[#ededed] dark:border-[#333] shadow-sm divide-y divide-[#ededed] dark:divide-[#333]">
          {productos.map((prod) => {
            const agotado = prod.stock <= 0;
            return (
              <li key={prod.id}>
                <button
                  type="button"
                  disabled={agotado}
                  onClick={() => elegirProducto(prod)}
                  className="w-full flex items-center gap-3 px-4 sm:px-6 py-3 text-left transition-colors hover:bg-[#f9f9f9] active:bg-neutral-100 dark:hover:bg-[#151a25]/50 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <span className="grow min-w-0">
                    <span className="block font-medium text-gray-900 dark:text-white break-words">{prod.nombre}</span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-neutral-500">
                      <span className={`px-2 py-0.5 rounded-md font-bold ${tieneStockBajo(prod.stock, prod.esPorPeso) ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}>
                        {agotado ? "Sin stock" : cantidadConUnidad(prod.stock, prod.esPorPeso)}
                      </span>
                      <span>{prod.codigoBarra || "S/C"}</span>
                      {prod.fechaVencimiento && (
                        <span className={`font-bold ${new Date(prod.fechaVencimiento) < hoy ? "text-red-700" : "text-orange-700"}`}>
                          {new Date(prod.fechaVencimiento) < hoy ? "Vencido el" : "Vence"} {formatearSoloFecha(new Date(prod.fechaVencimiento))}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-right font-bold text-gray-900 dark:text-white">
                    {pesos(prod.precio)}
                    {prod.esPorPeso && <span className="block text-xs font-medium text-neutral-500">por kg</span>}
                  </span>
                  <span className="shrink-0 w-10 h-10 rounded-lg bg-neutral-800 text-white flex items-center justify-center" aria-hidden>
                    <span className="material-symbols-outlined text-[20px]">{prod.esPorPeso ? "scale" : "add"}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {productos.length === 0 && <li className="text-center py-10 text-neutral-500">No se encontraron productos</li>}
        </ul>
      </section>

      {/* --- CARRITO: columna en compu, panel a pantalla completa en celular --- */}
      <section
        aria-label="Carrito"
        className={`${carritoAbierto ? "fixed inset-0 z-[60] flex overflow-y-auto" : "hidden"} lg:static lg:overflow-visible lg:z-auto lg:flex flex-col gap-3 lg:gap-4 min-h-0 min-w-0 bg-[#f6f6f8] dark:bg-[#101622] p-3 lg:p-0`}
      >
        <div className="lg:hidden flex items-center justify-between">
          <h2 className="text-lg font-bold">Carrito</h2>
          <button type="button" onClick={() => setCarritoAbierto(false)} className="flex items-center gap-1 h-11 px-3 text-sm font-bold">
            <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            Seguir agregando
          </button>
        </div>

        <div className="flex-none bg-white dark:bg-[#1e2736] p-4 lg:p-5 rounded-xl border border-[#ededed] dark:border-[#333] shadow-sm z-20">
          <div className="flex justify-between items-center mb-2 lg:mb-3 gap-3">
            <h3 className="text-xs font-bold text-neutral-500 uppercase tracking-wide">Cliente</h3>
            <span className="text-xs text-blue-600 font-medium">{cliente ? `Saldo: ${pesos(cliente.saldo)}` : "Consumidor Final"}</span>
          </div>
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 text-lg">person_search</span>
            <input
              className="w-full h-11 pl-9 pr-12 bg-[#f9f9f9] dark:bg-[#151a25] border border-[#ededed] dark:border-[#333] rounded-lg text-sm text-gray-900 dark:text-white focus:ring-1 focus:ring-primary focus:border-primary outline-none transition-all"
              placeholder="Buscar por nombre o CUIT..."
              aria-label="Buscar cliente"
              type="text"
              value={textoCliente}
              onChange={(e) => {
                setTextoCliente(e.target.value);
                setCliente(null); // si cambia el texto, ya no es el cliente elegido
                setVerClientes(true);
              }}
              onFocus={() => setVerClientes(true)}
              onBlur={() => setVerClientes(false)}
              autoComplete="off"
            />
            {textoCliente && (
              <button type="button" onClick={limpiarCliente} aria-label="Quitar cliente" className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-neutral-500 hover:text-red-500">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            )}
            {verClientes && buscandoCliente && textoCliente.trim() && (
              <div className="absolute top-full left-0 w-full mt-2 bg-white dark:bg-[#1e2736] border border-[#ededed] dark:border-[#333] rounded-lg shadow-xl max-h-56 overflow-y-auto z-50">
                {clientes.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()} // que el foco no cierre la lista antes del clic
                    onClick={() => {
                      setCliente(c);
                      setTextoCliente(c.nombre);
                      setVerClientes(false);
                    }}
                    className="w-full text-left p-3 min-h-11 hover:bg-[#f9f9f9] dark:hover:bg-[#151a25] text-sm font-bold text-gray-800 dark:text-white border-b border-[#ededed] dark:border-[#333] last:border-0"
                  >
                    {c.nombre}
                  </button>
                ))}
                {clientes.length === 0 && <p className="p-3 text-sm text-neutral-500">No hay clientes con ese nombre o CUIT.</p>}
              </div>
            )}
          </div>
        </div>

        {/* En celular acostado, o con el teclado abierto, la lista conserva un alto usable y se desliza todo. */}
        <div className="flex-1 min-h-44 lg:min-h-0 bg-white dark:bg-[#1e2736] rounded-xl border border-[#ededed] dark:border-[#333] shadow-sm flex flex-col overflow-hidden">
          <div className="hidden lg:flex flex-none p-4 border-b border-[#ededed] dark:border-[#333] justify-between items-center bg-[#f9f9f9] dark:bg-[#151a25]">
            <h3 className="font-bold text-sm text-gray-800 dark:text-neutral-200">Carrito de Compra</h3>
            <span className="text-xs bg-white dark:bg-[#1e2736] text-neutral-600 px-2 py-1 rounded border border-[#ededed] dark:border-[#333] font-medium">{cantidadItems}</span>
          </div>

          {carrito.length === 0 ? (
            <div className="grow py-8 flex flex-col items-center justify-center text-neutral-500">
              <span className="material-symbols-outlined text-5xl mb-3 opacity-50">shopping_cart</span>
              <p className="text-sm font-medium">El carrito está vacío</p>
            </div>
          ) : (
            <ul className="overflow-y-auto overscroll-contain p-3 lg:p-4 space-y-3 custom-scrollbar">
              {carrito.map((item) => (
                <li
                  key={item.clave}
                  className={`p-3 rounded-xl border ${item.tipo === "PROMOCION" ? "bg-indigo-50 dark:bg-indigo-900/10 border-indigo-100" : "bg-[#f9f9f9] dark:bg-[#151a25] border-transparent"}`}
                >
                  <div className="flex justify-between gap-3">
                    <p className="font-bold text-gray-900 dark:text-white break-words min-w-0">
                      {item.tipo === "PROMOCION" && <span className="text-indigo-700">Promo: </span>}
                      {item.nombre}
                    </p>
                    <p className="font-bold text-gray-900 dark:text-white shrink-0">{pesos(importeDe(item))}</p>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-2">
                    <p className="text-xs text-neutral-500">{pesos(item.precio)} {item.esPorPeso ? "por kg" : "c/u"}</p>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => quitar(item.clave)} aria-label={`Quitar ${item.nombre}`} title="Quitar" className="w-10 h-10 flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50">
                        <span className="material-symbols-outlined text-[20px]">delete</span>
                      </button>
                      <div className="flex items-center bg-white dark:bg-[#1e2736] rounded-lg border border-[#ededed] dark:border-[#333]">
                        <button type="button" onClick={() => cambiarCantidad(item, -1)} disabled={item.cantidad <= (item.esPorPeso ? 50 : 1)} aria-label="Restar" className="w-10 h-10 flex items-center justify-center text-neutral-600 disabled:opacity-30">
                          <span className="material-symbols-outlined text-lg">remove</span>
                        </button>
                        <CampoCantidad
                          nombre={item.nombre}
                          cantidad={item.cantidad}
                          maximo={item.stockMaximo}
                          esPorPeso={item.esPorPeso}
                          onCambiar={(cantidad) => ponerCantidad(item.clave, cantidad)}
                          onSinStock={() =>
                            toast.error(`Hay hasta ${cantidadConUnidad(item.stockMaximo, item.esPorPeso)} de ${item.nombre}`, { id: "sin-stock" })
                          }
                        />
                        <button type="button" onClick={() => cambiarCantidad(item, 1)} disabled={item.cantidad >= item.stockMaximo} aria-label="Sumar" className="w-10 h-10 flex items-center justify-center text-neutral-600 disabled:opacity-30">
                          <span className="material-symbols-outlined text-lg">add</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex-none bg-white dark:bg-[#1e2736] p-4 lg:p-5 rounded-xl border border-[#ededed] dark:border-[#333] shadow-sm">
          <div className="flex justify-between items-end mb-3 lg:mb-5">
            <span className="text-lg font-bold text-gray-900 dark:text-white">Total</span>
            <span className="text-3xl lg:text-4xl font-black text-gray-900 dark:text-white tracking-tight">{pesos(total)}</span>
          </div>
          <button
            type="button"
            onClick={finalizar}
            disabled={procesando || carrito.length === 0}
            className="w-full lg:w-[calc(100%-4.5rem)] h-14 rounded-xl text-lg font-bold flex justify-center items-center gap-2 transition-colors text-white bg-blue-600 hover:bg-blue-500 disabled:bg-neutral-300 disabled:text-neutral-500 disabled:cursor-not-allowed"
          >
            <span className={`material-symbols-outlined text-2xl ${procesando ? "animate-spin" : ""}`}>{procesando ? "progress_activity" : "check"}</span>
            {procesando ? "Registrando..." : "Confirmar venta"}
          </button>
        </div>
      </section>

      {/* Barra fija en celular: el total siempre a la vista. Deja lugar al botón del asistente. */}
      {!carritoAbierto && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 p-3 pr-22 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white/95 dark:bg-[#1e2736]/95 border-t border-[#ededed] dark:border-[#333]">
          <button
            type="button"
            onClick={() => setCarritoAbierto(true)}
            className="w-full h-14 px-4 rounded-xl bg-blue-600 text-white flex items-center justify-between gap-3 font-bold"
          >
            <span className="flex items-center gap-2">
              <span className="material-symbols-outlined">shopping_cart</span>
              {cantidadItems}
            </span>
            <span>{pesos(total)}</span>
          </button>
        </div>
      )}
    </div>
  );
}
