<#
.SYNOPSIS
  Crea un repositorio en GitHub, sube un sitio estático y activa GitHub Pages automáticamente.

.DESCRIPTION
  Reutiliza la sesión de GitHub CLI (gh) y la llave SSH ya configuradas en este equipo.
  Modos:
   1) Sitio existente: indica -Carpeta con los archivos del sitio (index.html, etc.).
   2) Copia de este tablero: usa -DesdeEsteSitio para clonar/copiar GRUPO-ROLSA en la
      carpeta nueva y publicarlo como un repositorio independiente.

  Si el repositorio no existe, lo crea con gh repo create; si ya existe, agrega el remoto
  origin por SSH y empuja. Luego activa GitHub Pages desde la rama indicada (raíz).

  Nota: GitHub Pages público requiere repositorio público. En repositorios privados,
  Pages solo está disponible según el plan de GitHub de la cuenta.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\nuevo-sitio.ps1 -NombreRepo "REPORTE-WALMART" -Carpeta "C:\Users\Usuario\Documents\REPORTE-WALMART"

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\nuevo-sitio.ps1 -NombreRepo "coberturas-2027" -DesdeEsteSitio
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$NombreRepo,
  [string]$Carpeta = "",
  [string]$Descripcion = "Sitio estático publicado con GitHub Pages",
  [ValidateSet('public', 'private')][string]$Visibilidad = 'public',
  [string]$Rama = 'main',
  [switch]$DesdeEsteSitio
)

# 'Continue' evita que la salida de error normal de gh/git (p. ej. repo inexistente) detenga el script.
$ErrorActionPreference = 'Continue'

# PATH: git, gh y ssh de Git for Windows
foreach ($d in @("$env:ProgramFiles\Git\cmd", "$env:ProgramFiles\Git\usr\bin", "$env:LOCALAPPDATA\Microsoft\WinGet\Links", "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\GitHub.cli_Microsoft.Winget.Source_8wekyb3d8bbwe\bin")) {
  if ((Test-Path -LiteralPath $d) -and (($env:Path -split ';') -notcontains $d)) { $env:Path = "$d;$env:Path" }
}

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw "No se encontró GitHub CLI (gh). Instálalo con: winget install --id GitHub.cli -e" }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "No se encontró Git. Instálalo con: winget install --id Git.Git -e" }

& gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "GitHub CLI no tiene sesión iniciada. Ejecuta: gh auth login --web --git-protocol ssh --skip-ssh-key" }

$usuario = (& gh api user | ConvertFrom-Json).login
if (-not $Carpeta) { $Carpeta = Join-Path ([Environment]::GetFolderPath('MyDocuments')) $NombreRepo }

if ($DesdeEsteSitio) {
  $origen = Split-Path -Parent $PSScriptRoot
  if ($origen -eq $Carpeta) { throw "La carpeta de destino debe ser distinta de este repositorio." }
  if (Test-Path -LiteralPath $Carpeta) {
    if ((Get-ChildItem -LiteralPath $Carpeta -Force | Measure-Object).Count -gt 0) { throw "La carpeta '$Carpeta' ya existe y no está vacía." }
  } else {
    New-Item -ItemType Directory -Path $Carpeta -Force | Out-Null
  }
  $excluir = @('.git', 'logs', 'tools\logs')
  Get-ChildItem -LiteralPath $origen -Force | Where-Object { $excluir -notcontains $_.Name } | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $Carpeta $_.Name) -Recurse -Force
  }
  # Renombrar la carpeta de datos si existiera un logs dentro de tools
  $logsTools = Join-Path $Carpeta 'tools\logs'
  if (Test-Path -LiteralPath $logsTools) { Remove-Item -LiteralPath $logsTools -Recurse -Force }
  Write-Host "Copia del tablero creada en: $Carpeta"
}

if (-not (Test-Path -LiteralPath $Carpeta)) { throw "No existe la carpeta del sitio: $Carpeta" }
$Carpeta = (Resolve-Path -LiteralPath $Carpeta).Path

# Inicializar git si hace falta
if (-not (Test-Path -LiteralPath (Join-Path $Carpeta '.git'))) {
  & git -C $Carpeta init -b $Rama 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { & git -C $Carpeta init 2>&1 | Out-Null; & git -C $Carpeta checkout -b $Rama 2>&1 | Out-Null }
}

$archivos = Get-ChildItem -LiteralPath $Carpeta -Force | Where-Object { $_.Name -ne '.git' }
if (-not $archivos) { throw "La carpeta '$Carpeta' está vacía: agrega al menos un index.html antes de publicar." }

$tieneHead = $true
& git -C $Carpeta rev-parse --verify HEAD 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { $tieneHead = $false }
if (-not $tieneHead) {
  & git -C $Carpeta add -A 2>&1 | Out-Null
  & git -C $Carpeta commit -m "Publicar sitio inicial" 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "No se pudo crear el commit inicial en '$Carpeta'." }
}

$repoFull = "$usuario/$NombreRepo"
& gh repo view $repoFull --json name 2>$null | Out-Null
$existe = ($LASTEXITCODE -eq 0)
$remoto = "git@github.com:$repoFull.git"

if (-not $existe) {
  Write-Host "Creando repositorio $repoFull ($Visibilidad)..."
  $visFlag = "--$Visibilidad"
  & gh repo create $repoFull $visFlag --description $Descripcion --source $Carpeta --remote origin --push 2>&1 | ForEach-Object { Write-Host $_ }
  if ($LASTEXITCODE -ne 0) { throw "gh repo create falló." }
} else {
  Write-Host "El repositorio $repoFull ya existe; configurando remoto y empujando..."
  & git -C $Carpeta remote remove origin 2>$null | Out-Null
  & git -C $Carpeta remote add origin $remoto 2>&1 | Out-Null
  & git -C $Carpeta push -u origin $Rama 2>&1 | ForEach-Object { Write-Host $_ }
  if ($LASTEXITCODE -ne 0) { throw "git push falló." }
}

# Activar GitHub Pages (rama raíz). Si ya está activo, actualizarlo; si no, crearlo.
$pagesBody = @{ source = @{ branch = $Rama; path = '/' } } | ConvertTo-Json -Compress
$pagesBody | & gh api --method POST "repos/$repoFull/pages" --input - 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  $pagesBody | & gh api --method PUT "repos/$repoFull/pages" --input - 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-Warning "No se pudo activar GitHub Pages automáticamente. Actívalo en: https://github.com/$repoFull/settings/pages (rama $Rama, carpeta raíz)."
  }
}

$pagina = $null
for ($i = 0; $i -lt 5 -and -not $pagina; $i++) {
  Start-Sleep -Seconds 2
  try { $pagina = (& gh api "repos/$repoFull/pages" 2>$null | ConvertFrom-Json).html_url } catch { $pagina = $null }
}

Write-Host ""
Write-Host "Repositorio: https://github.com/$repoFull"
if ($pagina) { Write-Host "GitHub Pages: $pagina" } else { Write-Host "GitHub Pages: se activará en unos minutos (revisa Settings > Pages)." }
Write-Host "La primera publicación puede tardar 1-2 minutos en aparecer."
