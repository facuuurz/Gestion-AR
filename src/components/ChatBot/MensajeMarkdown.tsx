import Link from "next/link";
import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const componentes: Components = {
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  h1: ({ children }) => <p className="mb-1 mt-3 font-bold first:mt-0">{children}</p>,
  h2: ({ children }) => <p className="mb-1 mt-3 font-bold first:mt-0">{children}</p>,
  h3: ({ children }) => <p className="mb-1 mt-3 font-semibold first:mt-0">{children}</p>,
  code: ({ children }) => <code className="rounded bg-slate-100 px-1 py-0.5 text-[0.9em] dark:bg-slate-700">{children}</code>,
  pre: ({ children }) => <pre className="my-2 overflow-x-auto rounded-lg bg-slate-100 p-2 dark:bg-slate-700">{children}</pre>,
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
      <table className="w-full border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="bg-slate-100 px-2 py-1.5 font-semibold dark:bg-slate-700">{children}</th>,
  td: ({ children }) => <td className="border-t border-slate-200 px-2 py-1.5 align-top dark:border-slate-700">{children}</td>,
  // Solo se enlaza a páginas del sistema. Un link externo se muestra como texto.
  a: ({ href, children }) =>
    href && /^\/(?![/\\])/.test(href) ? (
      <Link href={href} className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-800 dark:text-indigo-400">
        {children}
      </Link>
    ) : (
      <>{children}</>
    ),
};

// Sin imágenes: una URL de imagen inventada haría que el navegador mande datos afuera sin un clic.
const ELEMENTOS_PROHIBIDOS = ["img"];

/** Con memo, mientras llega una respuesta solo se vuelve a procesar el mensaje que está cambiando. */
export default memo(function MensajeMarkdown({ texto }: { texto: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={componentes} disallowedElements={ELEMENTOS_PROHIBIDOS}>
      {texto}
    </ReactMarkdown>
  );
});
