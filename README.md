# 🪄 MiaSlicer — Taller 3D Mágico para Niños

Interfaz bilingüe (**EN / ES**), divertida y segura para imprimir juguetes 3D en **Polaroid PlaySmart** (Wi-Fi) y **Snapmaker U1** (4 colores automáticos por Wi-Fi o USB), impulsada por **OrcaSlicer CLI** en segundo plano.

---

## ✨ Qué incluye

- **🪄 Taller Mágico 3D (12 creadores integrados, sin soportes y multicolor):**
  1. 🏷️ **Llaveros Pro** — 10 formas (Etiqueta, Corazón, Estrella, Nube, Mariposa, Gatito, Corona, Huella, Arcoíris, Rayo), íconos opcionales y hasta 4 colores.
  2. 🎨 **Dibuja en 3D** — Pizarrón libre de 4 colores con plantillas rápidas → convierte dibujos en llavero, imán, plaquita o figura con base.
  3. 👾 **Pixel Art 3D** — Cuadrícula interactiva `12×12` / `16×16` con 6 plantillas kawaii y relieve escalonado por color.
  4. 🍪 **Cortadores de Galletas y Play-Doh** — 8 formas o silueta dibujada + sellito interior opcional.
  5. 📚 **Separadores de Libros** — Impresión rápida (~12 min) con adorno superior y clip interior para sujetar hojas.
  6. 🚪 **Letreros para Puerta y Escritorio** — Con hoyitos para listón o base encajable para escritorio.
  7. ✏️ **Adornos para Lápices** — Una sola pieza con clip flexible integrado (cero soportes).
  8. 📐 **Regla Escolar + Plantilla para Calcar** — 10 cm (Polaroid) o 15 cm (U1) con nombre y figuritas caladas.
  9. 🖼️ **Sellos 3D** — Texto o imagen PNG/JPG con espejo automático + mango ergonómico encajable.
  10. 📿 **Cuentas con Letras para Pulseras** — Túnel horizontal de 3.4 mm para hilo elástico.
  11. 🏅 **Medallas y Portavasos 4 Colores** — Medallas con ranura para listón y portavasos temáticos.
  12. 👟 **Dijes para Crocs** — Dije multicolor + botón encajable sin soportes.
- **🎨 Estudio de Pintura 3D** en vivo para colorear modelos `.stl` / `.3mf` en 4 colores para la Snapmaker U1.
- **📺 Monitor en Vivo** con temperaturas, capas, velocidad (70% / 100% / 120%), pausa, cancelación segura y reimpresión en 1 clic.
- **🏆 Mi Caja de Juguetes (Toy Box)** con historial y 9 medallas desbloqueables.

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
