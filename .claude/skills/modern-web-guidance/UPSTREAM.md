# Origen de esta skill

- Fuente: https://github.com/GoogleChrome/modern-web-guidance (commit 2b4aa13, 23 nov 2026), licencia Apache-2.0 (ver `LICENSE`).
- CLI fijado a `modern-web-guidance@1.0.2` (npm) en vez de `@latest`.
- Cambios locales en `SKILL.md`: `@latest` → `@1.0.2` y `DISABLE_TELEMETRY=1` delante de cada comando
  (el CLI manda por defecto estadísticas de uso anónimas, incluidas las búsquedas, a Google).
- Revisado: el paquete no tiene scripts `postinstall`; la única llamada de red del CLI es esa telemetría.
- Para actualizar: copiar de nuevo `skills/modern-web-guidance` del repo, subir la versión fijada y repetir los cambios.
