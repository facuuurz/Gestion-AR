"""Arma src/app/iconos.woff2 con los íconos que usa la app.

La fuente completa de Material Symbols pesa 4 MB. Al agregar un ícono nuevo, correr de nuevo:

    npm pack material-symbols && tar xzf material-symbols-*.tgz
    pip install fonttools brotli
    python3 scripts/iconos.py package/material-symbols-outlined.woff2
"""
import io
import pathlib
import re
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

raiz = pathlib.Path(__file__).resolve().parent.parent
fuente = TTFont(sys.argv[1])

ligaduras = {}
cmap = {glifo: chr(codigo) for codigo, glifo in fuente.getBestCmap().items()}
for lookup in fuente["GSUB"].table.LookupList.Lookup:
    for sub in lookup.SubTable:
        sub = getattr(sub, "ExtSubTable", sub)
        for primero, lista in getattr(sub, "ligatures", {}).items():
            for lig in lista:
                nombre = "".join(cmap.get(g, "?") for g in [primero, *lig.Component])
                ligaduras[nombre] = lig.LigGlyph

# Cualquier palabra del código que coincida con un ícono: sobra alguno, pero nunca falta.
codigo = "\n".join(p.read_text() for p in (raiz / "src").rglob("*.ts*"))
usados = sorted(set(re.findall(r"[a-z0-9_]{3,}", codigo)) & ligaduras.keys())

fuente = instancer.instantiateVariableFont(
    fuente, {eje.axisTag: (400, 400, 700) if eje.axisTag == "wght" else {"opsz": 24}.get(eje.axisTag, 0) for eje in fuente["fvar"].axes}
)
memoria = io.BytesIO()
fuente.flavor = None
fuente.save(memoria)
fuente = TTFont(memoria)
for glifo in fuente.getGlyphOrder():
    fuente["gvar"].variations.setdefault(glifo, [])

opciones = subset.Options(flavor="woff2", layout_features=["*"], layout_closure=False)
s = subset.Subsetter(opciones)
s.populate(text="abcdefghijklmnopqrstuvwxyz0123456789_", glyphs=[ligaduras[n] for n in usados])
s.subset(fuente)
salida = raiz / "src/app/iconos.woff2"
fuente.flavor = "woff2"
fuente.save(salida)
print(f"{len(usados)} íconos, {salida.stat().st_size // 1024} KB")
