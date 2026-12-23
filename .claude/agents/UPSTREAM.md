# Origen de estos agentes

- `silent-failure-hunter.md` y `pr-test-analyzer.md` vienen de https://github.com/affaan-m/ecc
  (carpeta `agents/`, commit e742e24, 23 dic 2026), licencia MIT (ver `LICENSE-ecc`).
- Copiados tal cual, sin cambios. Son solo instrucciones en texto: no traen código, hooks ni paquetes npm.
- No se instaló el plugin ECC completo (tiene 31 hooks que corren en cada acción y graban el uso en disco).
- Uso: pedir a Claude "usa el agente silent-failure-hunter en src/app/core" o
  "usa pr-test-analyzer en el PR #N".
- Para actualizar: copiar de nuevo los dos archivos desde `agents/` del repo y revisar el diff.
