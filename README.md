# 🪄 MiaSlicer — Taller 3D Mágico para Niños

Interfaz bilingüe (**EN / ES**), divertida y segura para imprimir juguetes 3D en **Polaroid PlaySmart** (Wi-Fi) y **Snapmaker U1** (4 colores automáticos por Wi-Fi o USB), impulsada por **OrcaSlicer CLI** en segundo plano.

---

## ✨ Qué incluye

- **🪄 Taller Mágico 3D (22 creadores integrados, 100% sin soportes y multicolor + botón `🎲 ¡Sorpréndeme!`):**
  1. 🏷️ **Llaveros Pro** — 10 formas, íconos opcionales y hasta 4 colores.
  2. 🎨 **Dibuja en 3D** — Pizarrón libre de 4 colores → llavero, imán, plaquita o figura con base.
  3. 👾 **Pixel Art 3D** — Cuadrícula `12×12` / `16×16` con 6 plantillas kawaii y relieve escalonado.
  4. 🧩 **Rompecabezas 3D** — 4, 6 o 9 piezas encajables con pestañas reales.
  5. 🌀 **Fidget Giratorio *Print-in-Place*** — Anillos concéntricos biselados que salen ya girando en 1 pieza.
  6. 🍪 **Cortadores de Galletas y Play-Doh** — 8 formas o silueta dibujada + sellito interior.
  7. 🎂 **Adornos para Pastel y Cupcakes** — Con 1 o 2 palitos integrados.
  8. 🎮 **Juego de Gato (*Tic-Tac-Toe*)** — Tablero 3×3 + 10 fichas temáticas en una sola cama.
  9. 📚 **Separadores de Libros** — Impresión rápida (~12 min) con clip interior para la página.
  10. 🚪 **Letreros 3D** — Para puerta (hoyitos para listón) o escritorio (con base encajable).
  11. 🏺 **Mini Cajita de Tesoros** — Cajita con rebaje interno + tapa multicolor encajable al ras.
  12. 🖼️ **Marco de Fotos (Instax / Mini)** — Con ranura trasera para deslizar foto + base o imán.
  13. 📸 **Foto Mágica (Litofanía 3D)** — Convierte fotos reales en relieve translúcido a contraluz.
  14. 📱 **Soporte para Celular / Tablet** — 2 piezas planas encajables en X en 1 segundo.
  15. ✏️ **Adornos para Lápices** — 1 pieza con clip flexible integrado.
  16. 📐 **Regla Escolar + Calco** — 10 cm (Polaroid) o 15 cm (U1) con nombre y figuritas caladas.
  17. 🖋️ **Sellos 3D** — Texto o imagen PNG/JPG con espejo automático + mango encajable.
  18. 📿 **Cuentas para Pulseras** — Túnel horizontal de 3.4 mm para hilo elástico.
  19. 🏅 **Medallas y Portavasos 4 Colores** — Medallas con ranura para listón y portavasos temáticos.
  20. 👟 **Dijes para Crocs** — Dije multicolor + botón encajable sin soportes.
  21. 🐾 **Plaquitas para Mascotas** — Huesito, pez, huella o corazón con nombre + teléfono.
  22. 🎀 **Broches para Cabello y Lentes de Fiesta** — Adornos para pasador + lentes con patitas encajables.
- **📱 Modo Tablet / Celular por Código QR** — Escanea el QR desde un iPad, tablet o celular en el mismo Wi-Fi de casa para dibujar con el dedo y mandar a imprimir.
- **🌡️ Presets de Filamento en Ajustes de Papá** — Cambia fácil entre **PLA** (U1 60°C/215°C · Polaroid 55°C/200°C), **PLA Silk**, **PETG** o temperaturas personalizadas.
- **🎨 Estudio de Pintura 3D** en vivo para colorear modelos `.stl` / `.3mf` en 4 colores para la Snapmaker U1.
- **📺 Monitor en Vivo** con temperaturas, capas, velocidad (70% / 100% / 120%), pausa, cancelación segura y reimpresión en 1 clic.
- **🏆 Mi Caja de Juguetes (Toy Box)** con historial, **12 medallas desbloqueables**, confeti y sonidos divertidos (silenciables).

---

## 🚀 Instalación rápida en cualquier laptop Windows 10/11 (¡sin USB!)

Abre **PowerShell** en la laptop nueva y pega este comando:

```powershell
irm https://raw.githubusercontent.com/pituntiDEV/MiaSlicer/main/scripts/web_install.ps1 | iex
```

El instalador automático hace todo por ti:
1. Descarga MiaSlicer en `%USERPROFILE%\MiaSlicer` (no necesitas tener Git instalado).
2. Instala **Python 3.12** (si falta) y crea un entorno `.venv` con `uvicorn`, `httpx`, `numpy` y `pillow`.
3. Instala **OrcaSlicer** (si falta) — los perfiles de Polaroid y Snapmaker U1 ya vienen incluidos.
4. Crea el ícono **MiaSlicer** en el Escritorio.

### Instalación alternativa con Git

```powershell
git clone https://github.com/pituntiDEV/MiaSlicer.git
cd MiaSlicer
.\Instalar_MiaSlicer.bat
```

### 🔄 Actualizar en cualquier máquina

Haz doble clic en **`Actualizar_MiaSlicer.bat`** dentro de la carpeta de MiaSlicer (conserva tus ajustes de impresoras y tus juguetes guardados).
