# paper/

Fuente LaTeX del artículo final y su PDF compilado.

| Archivo | Contenido |
|---|---|
| `robocoffee_paper.tex` | Fuente del artículo |
| `bibliography.bib` | Referencias |
| `IEEEtran.cls`, `IEEEtran.bst` | Clase (versión LabDST, con numeración de líneas) y estilo de bibliografía |
| `figures/` | Las siete figuras que usa el artículo |
| `robocoffee_paper.pdf` | PDF compilado de la versión final |
| `historial/` | PDF de los cortes anteriores y cartas de respuesta a los revisores |

## Compilar

```bash
cd paper
latexmk -pdf robocoffee_paper.tex     # o: pdflatex, bibtex, pdflatex, pdflatex
latexmk -c                            # borra los auxiliares
```

En Overleaf: sube el contenido de esta carpeta y marca `robocoffee_paper.tex` como documento principal.

**Responsables de la redacción:** Clara A. Flores Sierra y Ana Sofía Mandujano Rodríguez.
