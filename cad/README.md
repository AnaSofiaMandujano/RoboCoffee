# cad/

Diseño del adaptador de entrega en SolidWorks. Respalda la Fig. 3 y la Tabla V del artículo.

**Responsable:** Clara Alejandra Flores Sierra.

| Carpeta | Contenido |
|---|---|
| `solidworks/` | Ensamble principal `Modulo.SLDASM`, versión ligera `Modulo_simplificado.SLDASM`, piezas impresas (`Base`, `Box`, `Middle`, `Top`, `cup`, `separador_galga`) y modelos de la electrónica (Arduino Nano, HX711, HC-05, celda de carga, DC-DC, portapilas 18650, insertos M3) |
| `stl/` | STL de manufactura de las seis piezas impresas |
| `planos/modulo_plano_explosionado.pdf` | Plano con vista explosionada y lista de materiales |

## Abrir y fabricar

1. Abrir `solidworks/Modulo.SLDASM` en SolidWorks con todos los archivos de la carpeta juntos.
   Los nombres de las piezas no se cambiaron (algunos llevan espacios) porque el ensamble las busca por nombre.
2. Para imprimir, usar los archivos de `stl/`.
3. La lista de materiales completa está en `../datos/bom/BOM_robocoffee.xlsx`.
