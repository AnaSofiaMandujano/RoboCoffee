# vision/

Sistema de visión cenital (Python + OpenCV + ArUco) que mide dónde llega el robot sin depender de su odometría.
Respalda la Sección III-F, la Fig. 7, la Tabla XII y la Fig. 9 del artículo.

**Responsable:** Clara Alejandra Flores Sierra.

| Archivo o carpeta | Contenido |
|---|---|
| `LEEME.md`, `LEEME_scripts_3_4.md` | Guía paso a paso (impresión, calibración, medición) |
| `config.yaml` | Cámara, área de prueba, marcadores, puntos A = (210, 600) mm y B = (1210, 600) mm, criterio de llegada |
| `generar_marcadores.py`, `hacer_marcador_vaso.py` | Generan los PDF de `imprimir/` |
| `calibrar_camara.py` | Calibración intrínseca con el tablero ChArUco → `datos/camara.yaml` (RMS 0.456 px) |
| `calibrar_plano.py` | Registro del piso con los marcadores 30–35 → `datos/plano.yaml` (3.52 mm RMS) |
| `medir_robot.py` | Localización en vivo y registro de llegadas |
| `common.py`, `geometria.py` | Funciones compartidas (rayo–plano, pose del marcador) |
| `imprimir/` | Marcadores ArUco y tablero ChArUco listos para imprimir |
| `datos/resultados_consolidados.csv` | Las llegadas de las tres sesiones (filas `tipo = auto` son las 39 del artículo) |
| `datos/graficas_ieee.py` | Genera la Fig. 9 (`physical_runs_results.pdf`) |
| `datos/overhead_arena_capture.pdf` | Fig. 7 del artículo |

## Uso rápido

```bash
cd vision
pip install -r requirements.txt
python calibrar_camara.py capturar && python calibrar_camara.py calibrar
python calibrar_plano.py
python medir_robot.py --grabar
```

Para regenerar la Fig. 9:

```bash
cd vision/datos
python graficas_ieee.py
```
