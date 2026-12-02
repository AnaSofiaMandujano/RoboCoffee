<h1 align="center">RoboCoffee</h1>

<p align="center">
  <strong>Adaptador inteligente de entrega para un robot móvil que lleva café a las mesas de una cafetería universitaria.</strong><br>
  Equipo 4 · Laboratorio de Desarrollo de Soluciones Tecnológicas (LabDST) · ITESO · Otoño 2026
</p>

<p align="center">
  <img alt="Estado: prototipo de laboratorio" src="https://img.shields.io/badge/estado-prototipo%20de%20laboratorio-orange">
  <img alt="Python" src="https://img.shields.io/badge/Python-3-3776AB?logo=python&logoColor=white">
  <img alt="OpenCV" src="https://img.shields.io/badge/OpenCV-ArUco-5C3EE8?logo=opencv&logoColor=white">
  <img alt="Webots R2025a" src="https://img.shields.io/badge/Webots-R2025a-B30000">
  <img alt="Arduino Nano" src="https://img.shields.io/badge/Arduino-Nano-00979D?logo=arduino&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-backend-009688?logo=fastapi&logoColor=white">
</p>

<p align="center">
  <img src="media/prototipo.jpg" alt="Prototipo físico: el adaptador impreso en 3D, con un vaso, montado sobre el robot OAK9" height="320">
  &nbsp;
  <img src="media/captura_cenital.jpg" alt="Cuadro de la cámara cenital durante las corridas físicas, con el robot detenido en A" height="320">
</p>
<p align="center"><sub>Izquierda: el prototipo físico sobre el OAK9. Derecha: la cámara cenital durante las corridas físicas (17 nov 2026).</sub></p>

> [!IMPORTANT]
> **RoboCoffee es un prototipo en etapa temprana y no está listo para usarse en una cafetería real.** Funciona solo en las condiciones de laboratorio descritas en el artículo: un robot, rutas fijas en un área de 1.8 m × 1.2 m sin obstáculos ni personas, el Wi-Fi del laboratorio, un vaso de masa conocida y una cámara cenital que mide las llegadas, pero que todavía no corrige la posición del robot.

## Descripción

En las cafeterías universitarias las bebidas se recogen en la barra, que se satura en las horas pico. RoboCoffee busca que un robot móvil lleve el vaso del mostrador a la mesa sin cambiar el trabajo del barista. Sobre la plataforma diferencial **OAK9** del LabDST, el equipo diseñó desde cero un **adaptador de entrega** que sostiene el vaso, lo pesa con una celda de carga y manda la masa a una computadora central, donde una máquina de estados coordina la entrega con el robot y con la plataforma de pedidos.

**Pregunta de investigación:** ¿cómo integrar un módulo adaptador mecánico y electrónico inteligente en una plataforma móvil diferencial para entregar vasos de café de forma autónoma, confiable y con verificación de peso, sin alterar el flujo de trabajo de los baristas?

### Flujo de una entrega

1. El barista coloca el vaso en el adaptador, en el punto de carga **A**.
2. La celda de carga detecta el vaso y mide su masa. La comparación con la porción nominal ya está diseñada, pero aún no se valida.
3. La máquina de estados de la computadora central manda al robot al punto de entrega **B** de la mesa.
4. La plataforma web avisa al cliente, y el retiro del vaso termina la espera en la mesa.
5. El robot regresa a la base y queda listo para el siguiente pedido.

## Arquitectura

```mermaid
flowchart LR
    subgraph AD [Adaptador de entrega con batería propia]
        direction TB
        CELDA["Celda de carga<br/>de barra, 1 kg"] -->|"2 hilos"| HX["HX711<br/>24 bits, 10 muestras/s"]
        HX --> NANO["Arduino Nano<br/>tara y envía la masa"]
        NANO -->|"UART"| BT["Bluetooth<br/>HC-05"]
    end
    BT -->|"masa del vaso"| PC["Computadora central<br/>backend y máquina de estados"]
    PC <-->|"Wi-Fi, oak9lib"| OAK["Robot OAK9 (ESP32-S3)<br/>lazos de velocidad de rueda<br/>MPU6050 y ultrasónico"]
    PC <-->|"HTTP y WebSocket"| WEB["Plataforma web<br/>cliente, administrador<br/>y unidad robot"]
    CAM["Cámara cenital<br/>y marcadores ArUco"] -.->|"mide las llegadas"| VIS["Sistema de visión<br/>(Python y OpenCV)"]
```

| Subsistema | Qué es | Estado actual |
|---|---|---|
| Adaptador de entrega | Piezas impresas en 3D, celda de carga de barra de 1 kg, HX711, Arduino Nano y HC-05, con dos celdas 18650 y un regulador LM2596 a 5 V | Construido; la cadena de pesaje está probada en banco |
| Robot base OAK9 | Plataforma diferencial del LabDST con ESP32-S3, encoders, MPU6050 y sensores ultrasónicos; se controla por Wi-Fi con [oak9lib](https://github.com/DrLizarraga/oak9lib) | Odometría calibrada; 39 llegadas medidas con la cámara |
| Máquina de estados | Corre en la computadora central (`main_real.py`) y manda los tramos al OAK9 | Probada contra el robot simulado y con 7 órdenes en el robot físico |
| Plataforma web | Backend con FastAPI, PostgreSQL y WebSocket; front end en React | El backend guarda los pedidos, los manda a la máquina de estados y recibe las lecturas del adaptador; el front end de diseño usa datos simulados |
| Visión cenital | Cámara USB de 1920 × 1080 px a 1.94 m del piso y marcadores ArUco | Calibrada; mide las llegadas, pero aún no cierra el lazo de posición |
| Simulación | Modelo del robot con el adaptador en Webots | Corridas sin café y con café |

<p align="center">
  <img src="media/vista_explosionada.png" alt="Vista explosionada del adaptador de entrega" height="420">
</p>
<p align="center"><sub>Vista explosionada del adaptador; los números de pieza coinciden con la lista de materiales del artículo.</sub></p>

### Máquina de estados de entrega

```mermaid
stateDiagram-v2
    [*] --> INIT
    INIT --> WAIT_ORDER: enlace, encoders y pose verificados
    INIT --> ERROR: falla la revisión de arranque
    WAIT_ORDER --> TO_TABLE: pedido para la mesa n
    TO_TABLE --> AT_TABLE: último segmento completado
    TO_TABLE --> RETURN: cancelación
    AT_TABLE --> RETURN: el cliente retira el vaso o vence el tiempo
    RETURN --> WAIT_ORDER: llega a la base
    TO_TABLE --> STOPPED: pausa, obstáculo, enlace perdido o atasco
    RETURN --> STOPPED: pausa, obstáculo, enlace perdido o atasco
    STOPPED --> TO_TABLE: causa resuelta
    STOPPED --> RETURN: causa resuelta
    STOPPED --> ERROR: detenido más de 30 s
    ERROR --> INIT: reinicio con el robot en la base
```

Durante el movimiento, el robot también pasa a `ERROR` si queda fuera de tolerancia después de dos reintentos, si se agota el tiempo de un segmento, si se atasca por segunda vez o si su pose salta. En el código, los estados tienen sus nombres en español (`ESPERANDO_ORDEN`, `RECORRIDO_MESA_n`, `EN_MESA`, `REGRESO_BASE`, `DETENIDO`).

## Resultados principales

Todas las pruebas físicas se hicieron con un vaso de papel lleno de agua (349 g en el registro del banco), en lugar de café.

| Prueba | Resultado |
|---|---|
| Cadena de pesaje en banco (celda, HX711, Nano y HC-05) | Ruido de 0.07 g en 100 lecturas a masa constante; detectó 30 de 30 colocaciones y 30 de 30 retiros del vaso; una lectura cada 0.46 s (mediana del registro) |
| Calibración de la odometría del OAK9 | 905 cuentas/rev medidas; con las 1336 que traía la librería, el robot se pasaba 48 % de cada objetivo |
| Calibración de la cámara cenital | Error RMS de reproyección de 0.456 px con 72 vistas; registro del piso con 3.52 mm RMS |
| 39 llegadas del robot físico, en ciclos A→B→A en lazo abierto (estaciones a 1.0 m) | 82 % dentro de 150 mm; error medio de 108 ± 69 mm con todas las llegadas y de 86 ± 40 mm sin las 5 que siguieron a una pérdida de rumbo en un giro; 28.6 ± 16.1 s por tramo |
| Intervalos de muestreo del lazo por Wi-Fi (7115 muestras de esas corridas) | Mediana de 0.084 s, pero el 2.4 % de los intervalos pasó de 0.5 s (hasta 2.07 s) y ocupó el 23 % del tiempo de movimiento |
| Máquina de estados con el robot físico (7 órdenes, 17 nov 2026) | Llegó a la mesa en 4; ningún regreso terminó: 3 por el tiempo límite del tramo, a menos de 66 mm de la base, y 4 por un segundo atasco |
| Máquina de estados contra el robot simulado | Recorrido completo WAIT_ORDER → TO_TABLE → AT_TABLE → RETURN → WAIT_ORDER en 31.5 s |
| Simulación en Webots | Aceleración pico de 0.34 m/s² en el vaso (el requisito es ≤ 0.5 m/s²), con un margen de unas 6.8 veces contra el derrame |

El requisito de llegar a 50 mm o menos del punto de entrega (FR-04) **todavía no se cumple**: el error de la odometría en lazo abierto crece después de unos cuatro ciclos. El tiempo límite de regreso de la máquina de estados, 23.8 s, supone la velocidad nominal de 0.10 m/s, mientras que los regresos medidos tardaron 29.6 ± 7.9 s. Siguen pendientes la entrega integrada, con el adaptador pesando el vaso sobre el robot en movimiento, la verificación de la porción y el estudio de tiempos del servicio manual.

<p align="center">
  <img src="media/corridas_fisicas.png" alt="Llegadas del robot físico medidas por la cámara cenital: error por ciclo, dispersión en A y B y trayectorias filtradas" width="100%">
</p>

## Estructura del repositorio

```text
RoboCoffee/
├── README.md
├── paper/                    fuente LaTeX del artículo (.tex, .bib, clase, figuras) y PDF final
│   └── historial/            PDF de los cortes anteriores y respuestas a los revisores
├── firmware/                 sketch del Arduino Nano (celda de carga, HX711 y HC-05)
├── cad/                      SolidWorks, STL de manufactura y planos en PDF del adaptador
├── plataforma-web/           backend (FastAPI, PostgreSQL, WebSocket), front end (React + Vite),
│                             puente Bluetooth de la báscula y registros de la báscula
├── robot/                    máquina de estados, main_real.py, control de movimiento,
│                             calibración de odometría y registros del 17 nov 2026
├── webots/                   mundos, controladores y PROTOs con sus mallas
├── vision/                   sistema de visión cenital, calibraciones y datos de las 39 llegadas
├── ingenieria-industrial/    productos de ingeniería industrial (tiempos, capacidad, KPI, riesgos)
│   └── flexsim/              modelos de FlexSim y resultados del Experimenter
├── datos/                    lista de materiales (BOM)
├── documentos/               bitácora D-Lab (con el estado del arte y la BOM) y diferenciador tecnológico
└── media/                    fotografías del prototipo e imágenes de este README
```

Cada carpeta tiene su propio `README.md` con el detalle de su contenido.

### Qué respalda cada parte del artículo

| Sección o elemento del artículo | Carpeta |
|---|---|
| Fig. 3, Tabla V (adaptador, BOM) | `cad/`, `datos/bom/` |
| Fig. 4, Sección III-C (electrónica y firmware) | `cad/planos/`, `firmware/` |
| Fig. 5, Tablas VIII y IX (máquina de estados y contratos) | `robot/`, `plataforma-web/` |
| Fig. 6 (plataforma web) | `plataforma-web/` |
| Algoritmo 1, Tabla XI (control y odometría) | `robot/` |
| Fig. 8, Sección IV-A (simulación) | `webots/` |
| Fig. 7, Fig. 9, Tabla XII (visión y 39 llegadas) | `vision/` |
| Micro-Test 1 (cadena de pesaje) | `plataforma-web/scale_logs/` |
| Tabla II (estado del arte) | `documentos/` (hoja *Estado del arte* de la bitácora) |
| Fig. 1 y análisis de sistemas, FlexSim | `ingenieria-industrial/` |

## Compilar el artículo

```bash
cd paper
latexmk -pdf robocoffee_paper.tex
```

Se necesita una distribución de LaTeX (TeX Live o MiKTeX) o Overleaf. La clase `IEEEtran.cls` es la versión del LabDST y el estilo `IEEEtran.bst` va incluido, así que no hace falta instalar nada más. El resultado debe coincidir con `paper/robocoffee_paper.pdf` (12 páginas).

## Videos

- [Plataforma web](https://drive.google.com/file/d/1efXd62g8qUSljC_Rzywsy2AfsvR1OSfu/view?usp=sharing)
- [Movimiento del robot a los puntos A y B](https://drive.google.com/file/d/1RSkdrEJeh3upJZV147QmRbH6qdxoClaJ/view?usp=sharing)
- [Simulación en Webots](https://drive.google.com/file/d/1nZ4Yejdq-1htnxDpjzJ6KBlMyDlWH27-/view?usp=sharing)

## Cómo usar cada parte

### Sistema de visión cenital

Mide dónde llega el robot sin depender de su odometría. La cámara ve un área de 1800 × 1200 mm (3 × 2 losetas de 600 mm) con seis marcadores ArUco en el piso (IDs 30 a 35, de 150 mm). El robot lleva el marcador ID 40 sobre el vaso, de 45 mm y a 360 mm del piso. Para corregir el paralaje, la posición se calcula intersectando los rayos de las cuatro esquinas del marcador con el plano de la etiqueta. Una llegada se registra cuando el marcador se mueve menos de 2 mm y gira menos de 1° durante 1 s, y su pose se promedia en 30 cuadros.

1. Imprime los PDF de `vision/imprimir/` en papel mate y a tamaño real (100 %), y revisa con una regla la barra de 100 mm.
2. Instala las dependencias y corre los scripts desde `vision/`:

```bash
cd vision
pip install -r requirements.txt

# 1. Calibrar el lente con el tablero ChArUco
python calibrar_camara.py capturar     # 25 a 40 fotos, moviendo el tablero por toda la imagen
python calibrar_camara.py calibrar     # genera datos/camara.yaml (meta: RMS ≤ 0.5 px)
python calibrar_camara.py verificar    # las líneas del piso deben verse rectas

# 2. Registrar el piso con el área despejada
python calibrar_plano.py               # genera datos/plano.yaml (meta: RMS del plano ≤ 5 mm)

# 3. Medir las llegadas, con el robot en A y el marcador ID 40 puesto
python medir_robot.py --grabar         # guarda cada llegada en un CSV dentro de datos/
```

| Tecla en `medir_robot.py` | Acción |
|---|---|
| `ESPACIO` | Medición manual: promedia 30 cuadros y la asigna al punto más cercano, A o B |
| `R` | Nueva sesión: reinicia los ciclos |
| `E` | Calibra la excentricidad del marcador (girar el robot una vuelta sobre su eje) |
| `Q` | Salir |

Los datos de las 39 llegadas del artículo están en `vision/datos/resultados_consolidados.csv` (filas con `tipo = auto`), con el error radial y sus componentes a lo largo (`e_long_mm`) y a lo ancho (`e_lat_mm`) de la trayectoria.

### Robot y máquina de estados

La máquina de estados corre en la computadora y le habla a la plataforma por TCP en el puerto 9000, con mensajes de texto de una línea. Para probarla sin el robot, desde `robot/`:

```bash
cd robot
python servidor_simulado.py        # terminal 1: robot simulado, con la misma máquina de estados
python consola_ordenes.py          # terminal 2: mandar órdenes a mano, por ejemplo MESA2
```

Con el robot real se usa `python main_real.py --host <IP del robot>`, que guarda un registro `transiciones_<fecha>.csv` por sesión. Los registros de movimiento y de transiciones de las corridas (17 nov 2026, y los de preparación de la demostración del 29 y 30 nov) están en `robot/registros/`. La guía completa del software del robot está en `robot/README.md`.

### Simulación en Webots

El modelo del OAK9 con el adaptador se construyó con el flujo SolidWorks → STL → URDF → `urdf2webots` → PROTO → Webots, con controladores en Python. El mundo de entregas es `webots/worlds/oak9_entregas.wbt`, y hay un PROTO del robot sin café y otro con café (un vaso de 355 g). Webots no simula líquidos, así que el café se modela como una masa rígida. Se corre en Webots R2025a.

<p align="center">
  <img src="media/webots_modelo.jpg" alt="Modelo del OAK9 con el adaptador en Webots" height="300">
</p>

### Firmware del Arduino Nano

El sketch está en `firmware/`. Se abre con Arduino IDE (placa *Arduino Nano*, procesador ATmega328P); necesita la librería HX711 que incluye el sketch en sus `#include`. El sketch tara el portavasos vacío al arrancar (promedio de 15 lecturas), promedia tres lecturas del HX711, las convierte a gramos con el factor de calibración (−1007.83 cuentas/g) y envía la masa por Bluetooth como `PESO:<g>`, con un decimal, cada 0.46 s aproximadamente.

| Conexión | Pines del Nano |
|---|---|
| HX711 (DOUT y PD_SCK) | D3 y D2 |
| HC-05 por `SoftwareSerial` | D10 recibe de TXD; D11 va a RXD con un divisor de 1 kΩ y 2 kΩ, para bajar a 3.3 V |

### Plataforma web

La plataforma corre con Docker Compose (backend FastAPI con PostgreSQL y front end React + Vite). El backend guarda los pedidos, los manda a la máquina de estados y recibe las lecturas del adaptador a través de `scale_bridge/`. Los pasos para levantarla están en `plataforma-web/README.md`:

```bash
cd plataforma-web
copy .env.example .env        # en Mac/Linux: cp .env.example .env
docker compose up --build     # http://localhost:5173
```

El backend se conecta a la máquina de estados de `robot/` por TCP (puerto 9000): no hay una copia aparte del código del robot dentro de `plataforma-web/`, la plataforma usa la misma carpeta `robot/` de la raíz.

El diseño del front end tiene tres roles: el cliente elige su bebida y su mesa, paga y sigue el pedido; el administrador ve la ocupación de las mesas, el peso y la calidad del café, el estado del robot y las estadísticas; y la unidad robot muestra la telemetría. Las pantallas de diseño usan datos simulados.

<p align="center">
  <img src="media/web_roles.jpg" alt="Selección de rol: cliente, administrador y unidad robot" height="220">
  &nbsp;
  <img src="media/web_admin.jpg" alt="Centro de control del administrador" height="220">
</p>

## Próximos pasos

- Cerrar el lazo de posición con la cámara cenital, para quitar la deriva que hoy limita el lazo abierto a unos cuatro ciclos, y corregir la escala de la odometría.
- Ajustar los tiempos límite de la máquina de estados a los tiempos de tramo medidos y aislar la causa de los atascos.
- Agregar rampas en S al arrancar y frenar, la regla de histéresis en el firmware, el divisor para medir el voltaje de la batería y el sensor ultrasónico como causa de paro.
- Usar un vaso más alto, porque hoy el cliente tiene que agacharse para tomarlo.
- Conectar el adaptador a la computadora central con el robot en movimiento y repetir los ciclos en lazo cerrado, pesando el vaso antes y después.
- Hacer el estudio de tiempos, el modelo de capacidad de la flotilla y las pruebas con varios robots; solo después, las pruebas piloto en una cafetería.

## Artículo

**RoboCoffee: Design and Integration of an Intelligent Delivery Adapter Module for Autonomous Cafeteria Service.** Artículo en formato IEEE del curso LabDST (ITESO, 2026). Las fuentes en LaTeX y el PDF final están en `paper/`.

```bibtex
@misc{robocoffee2026,
  title        = {RoboCoffee: Design and Integration of an Intelligent Delivery Adapter Module for Autonomous Cafeteria Service},
  author       = {Flores-Sierra, Clara A. and G{\'o}mez-Manr{\'i}quez, Samantha and Hern{\'a}ndez-Fern{\'a}ndez, Juan A. and Mandujano-Rodr{\'i}guez, Ana S. and Ram{\'i}rez-Alcal{\'a}, Tania D. and Lizarraga, Jorge A. and Baca, Graciela},
  year         = {2026},
  note         = {Laboratory of Technological Solutions Development (LabDST), ITESO},
  howpublished = {\url{https://github.com/AnaSofiaMandujano/RoboCoffee}}
}
```

## Equipo

| Integrante | Responsabilidad |
|---|---|
| Clara Alejandra Flores Sierra (líder) | Electrónica, diseño del adaptador (CAD), firmware, sistema de medición por visión y redacción del artículo |
| Ana Sofía Mandujano Rodríguez | Electrónica, diseño del adaptador y redacción del artículo |
| Samantha Gómez Manríquez | Plataforma web |
| Tania Danae Ramírez Alcalá | Simulación en Webots y controlador de movimiento |
| Juan Álvaro Hernández Fernández | Ingeniería industrial y simulación en FlexSim |

Supervisión: Dr. Jorge A. Lizarraga y Mtra. Luz Graciela Baca.

## Agradecimientos

Al LabDST del ITESO, por la plataforma OAK9, y a la librería [oak9lib](https://github.com/DrLizarraga/oak9lib), con la que se controla el robot.
