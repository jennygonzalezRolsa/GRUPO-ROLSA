<#
.SYNOPSIS
  Instala (o reinstala) una tarea del Programador de tareas de Windows que ejecuta
  tools\publicar.ps1 automáticamente cada cierto número de horas.

.DESCRIPTION
  La tarea se registra a nombre del usuario actual y se ejecuta cuando el usuario tiene
  sesión iniciada. Si el Excel cambia, publicar.ps1 regenera los datos, hace commit y
  empuja a GitHub; si no cambió, no hace nada.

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

$argumentos = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$publicar`" -XlsxPath `"$XlsxPath`" -RepoDir `"$repoDir`""
$accion = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $argumentos
$inicio = (Get-Date).AddMinutes(2)
$disparador = New-ScheduledTaskTrigger -Once -At $inicio -RepetitionInterval (New-TimeSpan -Hours $CadaHoras)
$config = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
$principal = New-ScheduledTaskPrincipal -UserId ("{0}\{1}" -f $env:USERDOMAIN, $env:USERNAME) -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $NombreTarea -Action $accion -Trigger $disparador -Settings $config -Principal $principal -Description "Regenera el tablero de ausencias no cubiertas desde el Excel y publica en GitHub Pages (GRUPO-ROLSA)." -Force | Out-Null

$tarea = Get-ScheduledTask -TaskName $NombreTarea
Write-Host ""
Write-Host "Tarea '$NombreTarea' instalada. Estado: $($tarea.State). Se ejecutará cada $CadaHoras hora(s), a partir de las $($inicio.ToString('HH:mm'))."
Write-Host "Próxima ejecución: $((Get-ScheduledTaskInfo -TaskName $NombreTarea).NextRunTime)"
Write-Host "Registro: $(Join-Path $repoDir 'logs\publicar.log')"
Write-Host "Para ejecutarla ahora mismo:  Start-ScheduledTask -TaskName '$NombreTarea'"
Write-Host "Para eliminarla:               Unregister-ScheduledTask -TaskName '$NombreTarea' -Confirm:`$false"
