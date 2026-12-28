/** Se ve al instante al tocar un enlace, mientras el servidor arma la página. */
export default function Loading() {
  return (
    <div role="status" className="w-full max-w-7xl mx-auto px-4 sm:px-8 py-8 animate-pulse">
      <span className="sr-only">Cargando...</span>
      <div className="h-8 w-52 rounded-lg bg-neutral-200" />
      <div className="h-4 w-72 max-w-full rounded bg-neutral-200 mt-3" />
      <div className="h-12 rounded-xl bg-neutral-200 mt-8" />
      <div className="h-80 rounded-xl bg-neutral-200 mt-4" />
    </div>
  );
}
