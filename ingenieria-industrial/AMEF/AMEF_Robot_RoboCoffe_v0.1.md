# AMEF del robot RoboCoffe (AMEF-RC-01, v0.1)

Equipo 4 · Laboratorio de Desarrollo de Soluciones Tecnológicas (LabDST) · ITESO · Otoño 2026

| | |
|---|---|
| **Fecha** | 04/11/2026 |
| **Elaboró** | Juan Álvaro Hernández Fernández (eje de Ingeniería Industrial) |
| **Estado** | Borrador: las calificaciones S, O y D son una propuesta para validar en sesión de equipo. |
| **Tipo** | AMEF de diseño (sistema) con los efectos evaluados en la operación del servicio. |

> **Nota de esta versión.** Este documento y el Excel `AMEF_Robot_RoboCoffe_v0.1.xlsx` de esta carpeta se reconstruyeron el 01/12/2026 a partir del resumen del AMEF guardado en el proyecto del equipo, porque el Excel original no estaba a la mano. Incluyen los 39 modos con S, O, D, NPR y prioridad, el método, los hallazgos, las contradicciones y los pendientes urgentes. No incluyen los efectos, las causas, los controles actuales, las acciones recomendadas ni los criterios detallados de cada escala, porque el resumen no los guarda. Las calificaciones son las de la v0.1 y no se actualizaron con los resultados del corte final.

## Alcance

- **Dentro del alcance:** Base OAK9 con su firmware de fábrica (locomoción, odometría y MPU6050, energía, HC-SR04P, TCRT5000); control en la PC (Python con oak9lib) y enlace TCP/Wi-Fi con el ESP32-S3; adaptador (portavasos, celda de 1 kg con HX711, Arduino Nano, Bluetooth a la PC, pilas propias); interfaces con la plataforma (despacho desde A, confirmación de llegada por cámara, estados del pedido, ventana de 180 s).
- **Fuera del alcance:** App web, pago, preparación en barra, modelo de flotilla, doble canal de pedido y pedidos para llevar.
- **Ciclo analizado:** Flujo del pedido del 2.º corte, pasos 0 a 17.
- **Subsistemas e IDs:** A = base OAK9 (A-01 a A-17); B = adaptador (B-01 a B-15); C = integración con la plataforma (C-01 a C-07). Total: 39 modos de falla.

## Método

- Formato y escalas de referencia del manual FMEA de la AIAG (4.ª ed., 2008), con criterios redactados para RoboCoffe.
- **NPR = S × O × D** (de 1 a 1000). En detección, 10 significa que la falla casi no se detecta antes de causar daño.
- **Clase:** CC si S ≥ 9; SC si S está entre 5 y 8 y O ≥ 4.
- **Prioridad:** Alta si S ≥ 9 o NPR ≥ 250; Media si NPR ≥ 150; Baja en otro caso. Los umbrales (9, 250 y 150) son una propuesta que el equipo debe confirmar.
- La ocurrencia combina una frecuencia de referencia por entrega con la evidencia disponible, porque no hay historial de producción.
- La edición AIAG-VDA (2019) usa Prioridad de Acción (AP) en lugar del NPR; si el curso pide AP, hay que rehacer la columna de prioridad.

## Resumen

39 modos de falla: 18 en prioridad alta (6 por severidad crítica), 15 en media y 6 en baja. En 25 de los 39 modos la detección es 8 o más: el prototipo casi no tiene controles de detección en operación.

## Lista priorizada

Subsistemas: A = base OAK9 · B = adaptador · C = integración con la plataforma.

| # | ID | Modo de falla | S | O | D | NPR | Prioridad |
|---:|---|---|---:|---:|---:|---:|---|
| 1 | A-12 | No detecta obstáculos | 10 | 6 | 9 | 540 | Alta |
| 2 | A-10 | Sin paro si cae el enlace | 10 | 5 | 9 | 450 | Alta |
| 3 | C-01 | Arranca con la mano en el vaso | 9 | 5 | 9 | 405 | Alta |
| 4 | A-06 | Error acumulado entre pedidos | 8 | 6 | 8 | 384 | Alta |
| 5 | A-13 | Tropiezo con el robot | 10 | 4 | 9 | 360 | Alta |
| 6 | B-05 | El cliente se agacha | 7 | 6 | 8 | 336 | Alta |
| 7 | C-03 | La cámara no ve la llegada | 8 | 5 | 8 | 320 | Alta |
| 8 | C-06 | Ventana de 180 s | 8 | 5 | 8 | 320 | Alta |
| 9 | A-01 | Arranque o paro brusco | 7 | 6 | 7 | 294 | Alta |
| 10 | B-01 | El vaso se vuelca | 9 | 4 | 8 | 288 | Alta |
| 11 | A-03 | Deslizamiento de rueda | 8 | 6 | 6 | 288 | Alta |
| 12 | A-17 | Derrame sobre la electrónica | 8 | 4 | 9 | 288 | Alta |
| 13 | B-09 | Falso «retirado» | 8 | 4 | 9 | 288 | Alta |
| 14 | B-15 | Adaptador sin energía | 7 | 5 | 8 | 280 | Alta |
| 15 | B-07 | Deriva térmica de la celda | 6 | 5 | 9 | 270 | Alta |
| 16 | B-03 | Adaptador flojo | 8 | 4 | 8 | 256 | Alta |
| 17 | B-13 | Mensaje corrupto | 8 | 4 | 8 | 256 | Alta |
| 18 | B-04 | Volcadura del robot | 9 | 3 | 7 | 189 | Alta |
| 19 | B-12 | Bluetooth perdido en B | 6 | 5 | 8 | 240 | Media |
| 20 | B-14 | Hora de retiro desfasada | 5 | 5 | 9 | 225 | Media |
| 21 | A-15 | Batería agotada en ruta | 8 | 4 | 7 | 224 | Media |
| 22 | B-02 | Oleaje y derrame parcial | 7 | 4 | 8 | 224 | Media |
| 23 | A-14 | Caída por desnivel | 8 | 3 | 9 | 216 | Media |
| 24 | C-04 | Llegada confirmada en falso | 8 | 3 | 9 | 216 | Media |
| 25 | C-05 | Otra persona toma el vaso | 8 | 3 | 9 | 216 | Media |
| 26 | B-08 | Calibración o lectura inestable | 6 | 5 | 7 | 210 | Media |
| 27 | A-02 | Paro o giro por conexión | 8 | 3 | 8 | 192 | Media |
| 28 | A-16 | Reinicio del ESP32-S3 | 8 | 3 | 8 | 192 | Media |
| 29 | B-11 | Celda dañada | 8 | 4 | 6 | 192 | Media |
| 30 | B-10 | No detecta el retiro | 6 | 4 | 8 | 192 | Media |
| 31 | C-07 | Pedido estancado | 6 | 4 | 8 | 192 | Media |
| 32 | C-02 | Vaso o mesa equivocados | 8 | 3 | 7 | 168 | Media |
| 33 | A-04 | Se pasa o no llega a B | 8 | 5 | 4 | 160 | Media |
| 34 | A-08 | Giroscopio congelado | 8 | 3 | 6 | 144 | Baja |
| 35 | A-07 | Deriva de rumbo | 7 | 4 | 5 | 140 | Baja |
| 36 | A-09 | Latencia del Wi-Fi | 7 | 5 | 4 | 140 | Baja |
| 37 | A-11 | La PC no conecta | 7 | 6 | 3 | 126 | Baja |
| 38 | A-05 | Pose inicial incorrecta | 8 | 3 | 2 | 48 | Baja |
| 39 | B-06 | Falso «sin vaso» | 4 | 3 | 3 | 36 | Baja |

## Hallazgos clave

Escritos el 04/11/2026. Algunos datos cambiaron después con las pruebas del corte final (por ejemplo, el tramo de 1 m tardó 28.6 s en el robot físico); el artículo final tiene los valores medidos.

1. Los tres NPR más altos son de seguridad y tienen la misma raíz: el robot no reacciona a su entorno. El controlador no lee los ultrasónicos (A-12), no está probado qué hace el firmware si se cae el enlace o el programa de la PC (A-10) y el despacho sale en cuanto la masa pasa de 150 g, aunque haya una mano en el vaso (C-01).

2. Lo ya probado tiene buena prevención (calibración del encoder a 905 cuentas/rev, verificación de la pose inicial, regla K_eff de latencia). Agregar monitoreo automático (watchdog de comandos, latido del Bluetooth, comparación giroscopio-encoders, llegada confirmada por dos fuentes) baja el NPR más rápido que rediseñar.

3. La ventana de 180 s cuenta desde la carga en A (NFR-01). A ≈ 0.10 m/s (ω_max = 3.0 rad/s; la simulación tardó 11.27 s en 1 m), cada 10 m de ruta consumen ≈ 100 s de la ventana (C-06).

4. Los datos del diferenciador dependen de tres riesgos de medición: deriva de la celda con el vaso caliente (B-07), falso «retirado» si el Nano se reinicia y tara con el vaso puesto (B-09) y hora de retiro asignada al recibir el mensaje Bluetooth (B-14). Para verificar la tolerancia de ±10 g, la medición debería tener un error de alrededor de ±2.5 g o menos (regla 4:1), objetivo por confirmar en equipo.

5. Márgenes cuasiestáticos de la simulación v2: ≈ 4.6 m/s² para derramar y ≈ 6.4 m/s² para volcar, contra 0.5 m/s² de NFR-02. En el robot físico la aceleración real no está medida (A-01).

6. El vaso queda entre ≈ 0.15 m (fondo) y ≈ 0.27 m (borde) del piso: el cliente tiene que agacharse para tomarlo (B-05). Referencia sugerida: Ávila Chaurand, Prado León y González Muñoz (2007), tablas antropométricas de población latinoamericana, Universidad de Guadalajara (verificar la edición antes de citarla).

## Contradicciones registradas

- La descripción del proyecto dice que el módulo «comunica ese estado al robot»; en la arquitectura actual el adaptador manda su estado por Bluetooth a la PC y la PC manda al OAK9 por Wi-Fi. El AMEF usa la arquitectura actual.
- Ventana de retiro: el flujo del 2.º corte cuenta 180 s desde la carga en A; el flujograma de 47 pasos modela la espera en la mesa (paso 26) y su vencimiento (paso 29) sin decir desde cuándo cuenta.
- Separación entre ruedas L: 166.3 mm (ficha; la usa la simulación), 165.9 mm (ejemplo de oak9lib), 173.0 mm (CAD), 163.4 mm (prueba de rotación).
- Data.txt: altura de asiento del módulo 92.62 mm contra 89.0 mm del CAD; masa con café 522 g en SolidWorks contra 555 g de báscula. La simulación v2 ya usa 89.0 mm y 555 g.
- La batería quedó fuera del flujo del 2.º corte, pero el DOP la revisa en I-1 y el flujograma tiene el caso de batería baja (pasos 34 y 35).

## Pendientes

La hoja Pendientes del Excel original lista 23 datos por medir (alimentan el protocolo experimental, sección V.A) y 25 decisiones por confirmar. El resumen guardó solo las más urgentes:

- Prueba de pérdida de enlace con las ruedas en el aire: ¿el firmware se detiene y en cuánto tiempo? (A-10)
- Aceleración real del vaso en arranque y paro en el robot físico (A-01).
- Distancias de los tramos T4 y T5 y tiempo de traslado por mesa (C-06).
- ¿El código del Nano tara al arrancar? (B-09)
- Desde cuándo cuentan los 180 s (NFR-01) y si el despacho espera confirmación del barista (C-01).

## Fuentes del AMEF

Ficha técnica OAK9 (Lizárraga, 19/08/2026); borrador del artículo (metodología de control y calibración); flujo del pedido del 2.º corte; flujograma y diagramas de servicio de la semana 3; simulación v2 en Webots (README, controlador oak9_linea_recta.py, URDF y Data.txt del repositorio); requerimientos de la semana 2; bitácora del equipo D-Lab.
