<#
.SYNOPSIS
  Instala (o reinstala) una tarea del Programador de tareas de Windows que ejecuta
  tools\publicar.ps1 automáticamente cada cierto número de horas.

.DESCRIPTION
  La tarea se registra a nombre del usuario actual, sin pedir contraseña, y se ejecuta
  cuando el usuario tiene sesión iniciada. Si el Excel cambia, publicar.ps1 regenera los
  datos, hace commit y empuja a GitHub; si no cambió, no hace nada.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\instalar-tarea.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\instalar-tarea.ps1 -CadaHoras 4
#>
[CmdletBinding()]
param(
  [ValidateRange(1, 23)][int]$CadaHoras = 1,
  [string]$XlsxPath = "C:\Users\Usuario\Documents\SEAFILE\Seafile\INDICADORES REGION\2026\REPORTE COBERTURAS REGION\reporte de ausencias no cubiertas REGION.xlsx",
  [string]$NombreTarea = "GrupoRolsa-PublicarCoberturas"
)

$ErrorActionPreference = 'Stop'
$repoDir = Split-Path -Parent $PSScriptRoot
$publicar = Join-Path $PSScriptRoot 'publicar.ps1'
if (-not (Test-Path -LiteralPath $publicar)) { throw "No se encontró $publicar" }

# Eliminar tarea previa si existe
& schtasks.exe /Query /TN $NombreTarea 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) {
  & schtasks.exe /Delete /TN $NombreTarea /F 2>&1 | Out-Null
}

$inicio = (Get-Date).AddMinutes(2).ToString('HH:mm')
$tr = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$publicar`" -XlsxPath `"$XlsxPath`" -RepoDir `"$repoDir`""
$out = & schtasks.exe /Create /TN $NombreTarea /SC HOURLY /MO $CadaHoras /ST $inicio /TR $tr /F 2>&1
$out | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -ne 0) { throw "No se pudo crear la tarea programada (código $LASTEXITCODE)." }

Write-Host ""
Write-Host "Tarea '$NombreTarea' instalada. Se ejecutará cada $CadaHoras hora(s), a partir de las $inicio."
Write-Host "Registro: $(Join-Path $repoDir 'logs\publicar.log')"
Write-Host "Para ejecutarla ahora mismo:  schtasks /Run /TN `"$NombreTarea`""
Write-Host "Para eliminarla:               schtasks /Delete /TN `"$NombreTarea`" /F"
