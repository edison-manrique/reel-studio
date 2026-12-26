# Reel Studio

Editor de video profesional en el navegador construido con **SolidJS 2.0**, **Vite**, **CSS Modules**, **FFmpeg.wasm** y **WebCodecs (`mp4-muxer`)** para exportación en alta resolución con aceleración por hardware.

## Características

- **Edición multipista en línea de tiempo**: Recorta bordes de clips, divide en el cabezal (`S`), reordena, duplica, ajusta velocidad (`0.5×` – `2×`), une múltiples videos y utiliza deshacer/rehacer (`Ctrl+Z` / `Ctrl+Shift+Z`).
- **Transiciones entre clips**: Corte directo, fundido cruzado, fundido a negro, deslizamiento lateral, barrido horizontal y zoom con duración configurable.
- **Pista de música y audio**: Importa archivos de audio (`.mp3`, `.wav`, `.ogg`, `.m4a`) o utiliza la pista ambiental sintetizada con visualización de forma de onda, volumen y fundidos de entrada/salida.
- **Textos con Google Fonts**: Más de 35 fuentes populares precargables y carga dinámica de cualquier fuente de Google Fonts por nombre. Control de tamaño, peso, color, contorno, caja de fondo, sombra, alineación, animaciones y posicionamiento directo en el lienzo.
- **Doble motor de exportación**:
  - **WebCodecs GPU (`mp4-muxer`)**: Solicita codificación H.264 acelerada por hardware (`prefer-hardware`) en 720p, 1080p, 2K y 4K a 24, 30 o 60 FPS.
  - **FFmpeg.wasm (`@ffmpeg/ffmpeg`)**: Motor WebAssembly en el navegador para transcodificación y exportación universal en MP4, WebM, MOV o GIF con registro de progreso en tiempo real.
- **Ajustes de imagen y formatos**: Relaciones de aspecto `16:9`, `9:16`, `1:1`, `4:5` y `21:9`, filtros de brillo, contraste, saturación, viñeta, desenfoque y perfiles rápidos.
- **Interfaz 100vw × 100vh**: Diseño de estudio oscuro sin barras externas con barras de desplazamiento personalizadas.

## Estructura del proyecto

```text
/public           Favicon SVG y recursos estáticos
/src/styles       Todos los estilos (tokens, globales y CSS Modules)
/src/components   Componentes SolidJS 2.0 (.tsx)
/src/mods         Lógica pura, compositor, WebCodecs, FFmpeg y estado (.ts)
/test             Pruebas unitarias con node:test
```

## Scripts

```bash
npm run dev      # Servidor de desarrollo en puerto 3000
npm run lint     # Verificación de tipos TypeScript
npm test         # Pruebas unitarias de lógica pura
npm run build    # Compilación de producción
```

## Licencia

Apache License 2.0 © 2026 Edison Manrique Chocce
