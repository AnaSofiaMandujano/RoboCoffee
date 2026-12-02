# firmware/

Sketch del Arduino Nano del adaptador: lee la celda de carga con el HX711, tara el portavasos al arrancar
y manda la masa por Bluetooth (HC-05). Respalda la Sección III-C, la Fig. 4 y la Tabla IX del artículo.

**Responsable:** Clara Alejandra Flores Sierra.

| Conexión | Pines del Nano |
|---|---|
| HX711 DOUT / PD_SCK | D3 / D2 |
| HC-05 TXD → Nano | D10 (SoftwareSerial RX) |
| Nano → HC-05 RXD | D11, con divisor 1 kΩ / 2 kΩ (5 V → 3.3 V) |

- Factor de calibración: −1007.83 cuentas/g.
- Por Bluetooth (9600 baud) manda `ROBOCOFFE_READY` al arrancar y luego una línea `PESO:<g>` con un decimal por lectura;
  `plataforma-web/scale_bridge/` lee esas líneas.
- Por USB (Serial Monitor) imprime la misma lectura para depurar.

## Cargar el sketch

1. Abrir `Robocoffe_Weight_Sensor_BT/Robocoffe_Weight_Sensor_BT.ino` en Arduino IDE.
2. Instalar la librería **HX711** (Administrador de bibliotecas) si no está.
3. Placa *Arduino Nano*, procesador *ATmega328P* (o *Old Bootloader* si no carga), y subir.
4. Con el portavasos vacío, encender y no tocar el robot durante la tara.
