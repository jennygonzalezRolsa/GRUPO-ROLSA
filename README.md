# Reporte regional de ausencias no cubiertas · Grupo Rolsa · CANAM

Sitio estático del **Reporte de ausencias no cubiertas – Región 2026 (marzo – octubre)**, publicado con GitHub Pages a partir del archivo `reporte de ausencias no cubiertas REGION.xlsx`.

- **Sitio publicado:** https://jennygonzalezrolsa.github.io/GRUPO-ROLSA/
- **Repositorio:** https://github.com/jennygonzalezRolsa/GRUPO-ROLSA
- **Elaborado por:** Jenny González — Asistente de Dirección Regional de Operaciones, Grupo Rolsa · CANAM Centroamérica.

## Qué incluye el tablero

- **Resumen regional** con filtros por mes (marzo – octubre 2026) y por país (Nicaragua, Honduras, El Salvador, Guatemala y Costa Rica).
- **KPIs** de ausencias no cubiertas, % de no cobertura, % de cobertura, total de ausencias, colaboradores activos, promedio por colaborador, comodines fijos y supervisores, con variación frente al mes anterior.
- **Evolución mensual** en gráfica SVG interactiva (% no cubiertas o número de ausencias no cubiertas), con leyenda para ocultar/mostrar países y clic en un mes para filtrarlo.
- **Volumen y cobertura** por país para el mes seleccionado.
- **Tarjetas por país** con estado, contexto reportado y acceso al detalle al hacer clic.
- **Comparativos bimestrales** (mar–abr, may–jun, jul–ago) con las observaciones del resumen ejecutivo del Excel y notas de contexto.
- **Tabla de datos mensual** por indicador, con mapa de calor, descarga en CSV y enlace a los datos JSON.
- **Notas y calidad de datos** con los descuadres, celdas sin dato y etiquetas normalizadas detectadas automáticamente.
- **Descarga del Excel original** y botón de impresión / PDF.

Todo el sitio es HTML, CSS y JavaScript sin dependencias externas ni CDN: funciona en GitHub Pages y también abriendo `index.html` localmente.

## Estructura

```
GRUPO-ROLSA/
├─ index.html                         Página única del tablero
├─ assets/
│  ├─ css/styles.css                  Estilos Cleancore (hielo, aqua, menta y teal; responsive e impresión)
│  ├─ js/app.js                       Lógica del tablero y gráficos SVG
│  └─ favicon.svg
├─ data/
│  ├─ datos.js                        Datos embebidos para el navegador (generado)
│  └─ datos.json                      Mismos datos en JSON (generado)
├─ descargas/
│  └─ reporte-ausencias-no-cubiertas-region.xlsx   Copia del Excel fuente
├─ tools/
│  ├─ extract-data.ps1                Extrae el Excel y regenera data/ y descargas/
│  ├─ publicar.ps1                    Regenera, hace commit y empuja a GitHub
│  ├─ instalar-tarea.ps1              Programa la publicación automática en Windows
│  └─ nuevo-sitio.ps1                 Crea otro repo + activa Pages automáticamente
├─ logs/                              Registro de publicaciones (ignorado por git)
├─ .nojekyll                          Evita el procesamiento de Jekyll en Pages
└─ README.md
```

## Actualización de datos

### Automática

La tarea programada de Windows **`GrupoRolsa-PublicarCoberturas`** ejecuta `tools\publicar.ps1` cada hora (cuando el usuario tiene sesión iniciada):

1. Lee el Excel desde:
   `C:\Users\Usuario\Documents\SEAFILE\Seafile\INDICADORES REGION\2026\REPORTE COBERTURAS REGION\reporte de ausencias no cubiertas REGION.xlsx`
   (tolera que el archivo esté abierto en Excel).
2. Regenera `data/datos.json`, `data/datos.js` y la copia en `descargas/`.
3. Si algo cambió, crea un commit y hace `git push` por SSH a `origin/main`.
4. GitHub Pages se reconstruye solo tras el push (suele tardar 1–2 minutos).

Si el Excel no cambió, la ejecución no crea commits ni ruido. El registro queda en `logs\publicar.log`.

Comandos útiles:

```powershell
# Ejecutar la publicación ahora
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\Usuario\Documents\GRUPO-ROLSA\tools\publicar.ps1"

# Ver / ejecutar la tarea programada
schtasks /Query /TN "GrupoRolsa-PublicarCoberturas" /V /FO LIST
schtasks /Run   /TN "GrupoRolsa-PublicarCoberturas"

# Cambiar frecuencia (p. ej. cada 4 horas) o reinstalarla
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\Usuario\Documents\GRUPO-ROLSA\tools\instalar-tarea.ps1" -CadaHoras 4

# Eliminar la tarea
schtasks /Delete /TN "GrupoRolsa-PublicarCoberturas" /F
```

### Manual

```powershell
cd C:\Users\Usuario\Documents\GRUPO-ROLSA
powershell -NoProfile -ExecutionPolicy Bypass -File tools\publicar.ps1
```

Para usar otro Excel fuente o no empujar todavía:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\publicar.ps1 -XlsxPath "C:\ruta\otro.xlsx"
powershell -NoProfile -ExecutionPolicy Bypass -File tools\publicar.ps1 -SinPush
```

## Entorno ya configurado en este equipo

- **Git** (`C:\Program Files\Git\cmd\git.exe`) y **GitHub CLI** (`gh`, instalado con winget) disponibles en el PATH del usuario.
- **Sesión de `gh`** iniciada como `jennygonzalezRolsa` (token en el almacén de credenciales de Windows) con permisos `repo`, `workflow`, `admin:public_key`, `read:org`, `gist`.
- **Llave SSH** `ed25519` sin passphrase en `~/.ssh/id_ed25519` (pública registrada en GitHub como “OpenCode Windows - GRUPO-ROLSA”).
- `~/.ssh/config` con `Host github.com` → `IdentityFile ~/.ssh/id_ed25519`; `~/.ssh/known_hosts` con las llaves de GitHub.
- Identidad de Git global: `jennygonzalezRolsa <369115955+jennygonzalezRolsa@users.noreply.github.com>`.
- **GitHub Pages** del repositorio publicado desde la rama `main`, carpeta raíz (`/`).

> Nota: el cliente SSH que usa Git (`C:\Program Files\Git\usr\bin\ssh.exe`, OpenSSH 10) es el que negocia correctamente con GitHub; Git lo usa por defecto.

## Crear futuros sitios con Pages automáticamente

`tools\nuevo-sitio.ps1` reutiliza la sesión de `gh` y la llave SSH para crear el repositorio, subir el contenido y activar Pages:

```powershell
# Publicar una carpeta que ya contiene un sitio (index.html, etc.)
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\Usuario\Documents\GRUPO-ROLSA\tools\nuevo-sitio.ps1" `
  -NombreRepo "REPORTE-EJEMPLO" -Carpeta "C:\Users\Usuario\Documents\REPORTE-EJEMPLO" `
  -Descripcion "Tablero de ejemplo"

# Crear un repositorio nuevo copiando este mismo tablero
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\Usuario\Documents\GRUPO-ROLSA\tools\nuevo-sitio.ps1" `
  -NombreRepo "coberturas-2027" -DesdeEsteSitio
```

Si el repositorio no existe lo crea; si ya existe, configura `origin` por SSH y empuja. Luego activa Pages en la rama `main` (raíz) y muestra la URL `https://<usuario>.github.io/<repositorio>/`. Para repositorios privados, Pages depende del plan de GitHub de la cuenta.

## Decisiones sobre los datos

El tablero conserva las cifras tal como están en el Excel fuente y hace visibles sus incidencias (sección **Notas**):

- **Abril · El Salvador:** total 1,364; cubiertas 1,298 + no cubiertas 129 = 1,427 (diferencia +63). Porcentajes fuente: 95.16% y 9.46% (suman 104.62%).
- **Abril · Guatemala:** total 754; cubiertas 617 + no cubiertas 140 = 757 (diferencia +3). Porcentajes fuente: 81.83% y 18.57% (suman 100.40%).
- **Octubre · Guatemala:** celdas de ausencias vacías en la hoja (total calculado 0 y porcentajes `#¡DIV/0!`). Se muestra «Sin dato», se excluye de los totales de ausencias del mes y de los comparativos de ausencias; sus colaboradores activos (2,639), comodines y supervisores sí se contabilizan.
- **Etiquetas de mes desactualizadas:** las hojas de julio, agosto, septiembre y octubre usan la etiqueta `TOTAL AUSENCIAS JUNIO` en la fila del total, y octubre titula el encabezado `COLABORADORES ACTIVOS SEPTIEMBRE 2026`. El tablero usa el mes de la hoja.
- **Marzo y abril** no traen la apertura de colaboradores (administrativos, operativos, administración de nómina), solo el total.
- En octubre, los porcentajes y totales regionales de ausencias cubren a los 4 países con dato; el KPI de colaboradores activos sí suma los cinco. Las variaciones mensuales solo comparan países con dato en ambos meses.
- La clasificación visual por % de ausencias no cubiertas (Atención ≥ 20%, Seguimiento 10–20%, Bajo < 10%, Cobertura total = 0%) es una ayuda de lectura del tablero, no un criterio del archivo.

El script de extracción (`tools\extract-data.ps1`) detecta automáticamente estas incidencias al leer el `.xlsx`; si el archivo fuente se corrige o cambia, las notas se actualizan solas en la siguiente publicación.

## Desarrollo local

No requiere compilación. Basta con abrir `index.html` en el navegador o servir la carpeta:

```powershell
# Desde la carpeta del repo, con cualquier servidor estático (ejemplo con Python)
python -m http.server 8000
# Luego abrir http://localhost:8000/
```

Los filtros se reflejan en la URL (`?mes=octubre&pais=CR&ver=count&ind=noCubiertas`), por lo que se puede compartir un enlace con la vista seleccionada.
