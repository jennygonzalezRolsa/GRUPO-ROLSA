<#
.SYNOPSIS
  Extrae los indicadores del reporte de ausencias no cubiertas (Excel) y genera
  data/datos.json y data/datos.js para el sitio de GitHub Pages.

.DESCRIPTION
  Lee el libro .xlsx sin necesidad de tener Excel instalado (interpreta el XML
  interno del libro). Es determinista: si el Excel no cambia, la salida no cambia.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\extract-data.ps1
#>
[CmdletBinding()]
param(
  [string]$XlsxPath = "C:\Users\Usuario\Documents\SEAFILE\Seafile\INDICADORES REGION\2026\REPORTE COBERTURAS REGION\reporte de ausencias no cubiertas REGION.xlsx",
  [string]$RepoDir = "",
  [switch]$NoCopy
)

if (-not $RepoDir) { $RepoDir = Split-Path -Parent $PSScriptRoot }
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$inv = [System.Globalization.CultureInfo]::InvariantCulture
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if (-not (Test-Path -LiteralPath $XlsxPath)) {
  throw "No se encontró el archivo Excel: $XlsxPath"
}
$XlsxPath = (Resolve-Path -LiteralPath $XlsxPath).Path

# ---------------------------------------------------------------------------
# Catálogos
# ---------------------------------------------------------------------------
$MESES = @(
  [ordered]@{ id = 'marzo';      nombre = 'Marzo';      abrev = 'Mar'; token = 'MARZO';      numero = 3  },
  [ordered]@{ id = 'abril';      nombre = 'Abril';      abrev = 'Abr'; token = 'ABRIL';      numero = 4  },
  [ordered]@{ id = 'mayo';       nombre = 'Mayo';       abrev = 'May'; token = 'MAYO';       numero = 5  },
  [ordered]@{ id = 'junio';      nombre = 'Junio';      abrev = 'Jun'; token = 'JUNIO';      numero = 6  },
  [ordered]@{ id = 'julio';      nombre = 'Julio';      abrev = 'Jul'; token = 'JULIO';      numero = 7  },
  [ordered]@{ id = 'agosto';     nombre = 'Agosto';     abrev = 'Ago'; token = 'AGOSTO';     numero = 8  },
  [ordered]@{ id = 'septiembre'; nombre = 'Septiembre'; abrev = 'Sep'; token = 'SEPTIEMBRE'; numero = 9  },
  [ordered]@{ id = 'octubre';    nombre = 'Octubre';    abrev = 'Oct'; token = 'OCTUBRE';    numero = 10 }
)
$MES_TOKENS = @('MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE',
                'ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','SEPT','OCT','NOV','DIC')
$MES_ALIAS = @{
  'ENE'='enero'; 'FEB'='febrero'; 'MAR'='marzo'; 'ABR'='abril'; 'MAY'='mayo'; 'JUN'='junio';
  'JUL'='julio'; 'AGO'='agosto'; 'SEP'='septiembre'; 'SEPT'='septiembre'; 'OCT'='octubre'
}

$PAISES = @(
  [ordered]@{ id = 'NI'; nombre = 'Nicaragua'   },
  [ordered]@{ id = 'HN'; nombre = 'Honduras'    },
  [ordered]@{ id = 'SV'; nombre = 'El Salvador' },
  [ordered]@{ id = 'GT'; nombre = 'Guatemala'   },
  [ordered]@{ id = 'CR'; nombre = 'Costa Rica'  }
)

function Get-PaisId([object]$texto) {
  $t = (Norm $texto).ToUpperInvariant()
  if ($t -eq '') { return $null }
  if ($t -match '^NICARAGUA$' -or $t -eq 'NI') { return 'NI' }
  if ($t -match '^HONDURAS$' -or $t -eq 'HN') { return 'HN' }
  if ($t -match '^EL\s*SALVADOR$' -or $t -eq 'SV') { return 'SV' }
  if ($t -match '^GUATEMALA$' -or $t -eq 'GT') { return 'GT' }
  if ($t -match '^COSTA\s*RICA$' -or $t -eq 'CR') { return 'CR' }
  return $null
}
function Get-PaisNombre([string]$id) {
  foreach ($p in $PAISES) { if ($p.id -eq $id) { return $p.nombre } }
  return $id
}
function Get-MesById([string]$id) {
  foreach ($m in $MESES) { if ($m.id -eq $id) { return $m } }
  return $null
}

# ---------------------------------------------------------------------------
# Utilidades generales
# ---------------------------------------------------------------------------
function Norm([object]$v) {
  if ($null -eq $v) { return '' }
  return ((([string]$v) -replace '\s+', ' ').Trim())
}
function AsNum([object]$v) {
  if ($null -eq $v) { return $null }
  if ($v -is [double] -or $v -is [int] -or $v -is [long] -or $v -is [decimal]) { return [double]$v }
  if ($v -is [string]) {
    $s = $v.Trim() -replace ',', ''
    $d = 0.0
    if ([double]::TryParse($s, [System.Globalization.NumberStyles]::Float, $inv, [ref]$d)) { return $d }
  }
  return $null
}
function OutNum([object]$v) {
  if ($null -eq $v) { return $null }
  $d = [double]$v
  if ([Math]::Abs($d - [Math]::Round($d)) -lt 0.00000001) { return [long][Math]::Round($d) }
  return [Math]::Round($d, 8)
}
function Get-ColIndex([string]$ref) {
  $letters = ($ref -replace '[0-9]', '').ToUpperInvariant()
  $n = 0
  foreach ($ch in $letters.ToCharArray()) { $n = $n * 26 + ([int][char]$ch - 64) }
  return $n
}
function Get-RowIndex([string]$ref) {
  return [int](($ref -replace '[^0-9]', ''))
}
function Get-V($grid, [int]$r, [int]$c) {
  $k = "$r,$c"
  if ($grid.ContainsKey($k)) { return $grid[$k] }
  return $null
}

# ---------------------------------------------------------------------------
# Lectura del paquete .xlsx (con acceso compartido: tolera el archivo abierto en Excel)
# ---------------------------------------------------------------------------
function Open-SharedRead([string]$path) {
  return [System.IO.File]::Open($path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read,
    ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete))
}
function Get-Sha256Hex([string]$path) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $fs = Open-SharedRead $path
  try { $bytes = $sha.ComputeHash($fs) } finally { $fs.Dispose(); $sha.Dispose() }
  return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}
function Copy-Shared([string]$src, [string]$dst) {
  $in = Open-SharedRead $src
  $out = [System.IO.File]::Open($dst, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
  try { $in.CopyTo($out) } finally { $out.Dispose(); $in.Dispose() }
}

$fs = Open-SharedRead $XlsxPath
$zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Read)
try {
  $entryMap = @{}
  foreach ($e in $zip.Entries) { $entryMap[($e.FullName -replace '\\', '/')] = $e }

  function Read-EntryText([string]$name) {
    if (-not $entryMap.ContainsKey($name)) { return $null }
    $entry = $entryMap[$name]
    $sr = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
    try { return $sr.ReadToEnd() } finally { $sr.Dispose() }
  }

  $wbXmlText = Read-EntryText 'xl/workbook.xml'
  $relsXmlText = Read-EntryText 'xl/_rels/workbook.xml.rels'
  $ssXmlText = Read-EntryText 'xl/sharedStrings.xml'

  $wbDoc = New-Object System.Xml.XmlDocument; $wbDoc.LoadXml($wbXmlText)
  $relsDoc = New-Object System.Xml.XmlDocument; $relsDoc.LoadXml($relsXmlText)

  $relTargets = @{}
  foreach ($rel in $relsDoc.SelectNodes('//*[local-name()="Relationship"]')) {
    $relTargets[$rel.GetAttribute('Id')] = $rel.GetAttribute('Target')
  }

  # Cadenas compartidas
  $shared = New-Object System.Collections.Generic.List[string]
  if ($ssXmlText) {
    $ssDoc = New-Object System.Xml.XmlDocument; $ssDoc.LoadXml($ssXmlText)
    foreach ($si in $ssDoc.SelectNodes('//*[local-name()="si"]')) {
      $txt = (($si.SelectNodes('.//*[local-name()="t"]') | ForEach-Object { $_.InnerText }) -join '')
      $shared.Add($txt)
    }
  }

  function Parse-SheetGrid([string]$xmlText) {
    $doc = New-Object System.Xml.XmlDocument
    $doc.LoadXml($xmlText)
    $grid = @{}
    $rows = New-Object System.Collections.Generic.List[int]
    foreach ($c in $doc.SelectNodes('//*[local-name()="sheetData"]/*[local-name()="row"]/*[local-name()="c"]')) {
      $ref = $c.GetAttribute('r')
      if (-not $ref) { continue }
      $t = $c.GetAttribute('t')
      $vNode = $c.SelectSingleNode('*[local-name()="v"]')
      $raw = $null
      if ($vNode) { $raw = $vNode.InnerText }
      $val = $null
      switch ($t) {
        's' {
          if ($raw -ne $null -and $raw -ne '') {
            $idx = 0
            if ([int]::TryParse($raw, [ref]$idx) -and $idx -lt $shared.Count) { $val = $shared[$idx] }
          }
        }
        'inlineStr' {
          $val = (($c.SelectNodes('.//*[local-name()="t"]') | ForEach-Object { $_.InnerText }) -join '')
        }
        'str' { $val = $raw }
        'e'  { $val = $null }
        'b'  { $val = ($raw -eq '1') }
        default {
          if ($raw -ne $null -and $raw -ne '') {
            $d = 0.0
            if ([double]::TryParse($raw, [System.Globalization.NumberStyles]::Float, $inv, [ref]$d)) { $val = $d }
          }
        }
      }
      if ($val -is [string]) {
        $val = $val.Trim()
        if ($val -eq '') { $val = $null }
      }
      if ($null -ne $val) {
        $grid["$(Get-RowIndex $ref),$(Get-ColIndex $ref)"] = $val
      }
    }
    return $grid
  }

  # Hojas en el orden del libro
  $sheetNodes = $wbDoc.SelectNodes('//*[local-name()="sheets"]/*[local-name()="sheet"]')
  $sheets = @()
  foreach ($sn in $sheetNodes) {
    $name = $sn.GetAttribute('name')
    $rid = $sn.GetAttribute('id', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
    $target = $relTargets[$rid]
    if (-not $target) { continue }
    $target = $target.TrimStart('/')
    if ($target -notlike 'xl/*') { $target = 'xl/' + $target }
    $target = $target -replace 'xl/\.\./', ''
    $grid = Parse-SheetGrid (Read-EntryText $target)
    $sheets += [pscustomobject]@{ nombre = $name; grid = $grid }
  }
} finally {
  $zip.Dispose()
  $fs.Dispose()
}

# ---------------------------------------------------------------------------
# Extracción de hojas mensuales
# ---------------------------------------------------------------------------
$mensual = [ordered]@{}
$hojasMensuales = @()
$etiquetasCorregidas = @()
$desgloseFaltante = @()

foreach ($m in $MESES) {
  $sheet = $sheets | Where-Object { (Norm $_.nombre).ToUpperInvariant() -like ($m.token + '*') } | Select-Object -First 1
  if (-not $sheet) { continue }
  $grid = $sheet.grid
  $hojasMensuales += $sheet.nombre

  # Todas las filas con algún dato
  $rowSet = @{}
  foreach ($k in $grid.Keys) {
    $parts = $k.Split(',')
    $rowSet[[int]$parts[0]] = $true
  }
  $rowNums = @($rowSet.Keys | Sort-Object)
  $maxRow = ($rowNums | Measure-Object -Maximum).Maximum

  $labelOf = @{}
  foreach ($r in $rowNums) { $labelOf[$r] = Norm (Get-V $grid $r 1) }

  # Fila de encabezado y columnas de país
  $headerRow = $null
  foreach ($r in $rowNums) {
    if ($labelOf[$r].ToUpperInvariant() -match '^COLABORADORES ACTIVOS') { $headerRow = $r; break }
  }
  if ($null -eq $headerRow) {
    Write-Warning "Hoja '$($sheet.nombre)': no se encontró la fila de encabezado; se omite."
    continue
  }
  $colPais = [ordered]@{}
  $maxColScan = 16
  for ($c = 2; $c -le $maxColScan; $c++) {
    $paisId = Get-PaisId (Get-V $grid $headerRow $c)
    if ($paisId -and -not $colPais.Contains($paisId)) { $colPais[$paisId] = $c }
  }
  if ($colPais.Count -lt 5) {
    Write-Warning "Hoja '$($sheet.nombre)': se encontraron $($colPais.Count) países en el encabezado."
  }

  # Etiqueta de encabezado con mes desactualizado
  $headerLabel = $labelOf[$headerRow]
  $hdrUpper = $headerLabel.ToUpperInvariant()
  foreach ($other in $MESES) {
    if ($other.id -ne $m.id -and $hdrUpper -match ('\b' + $other.token + '\b')) {
      $etiquetasCorregidas += [ordered]@{
        hoja = $sheet.nombre; celda = "A$headerRow"; tipo = 'Encabezado de sección'
        etiquetaFuente = $headerLabel
        tratamiento = "Se usa '$($m.nombre) 2026' como mes de la hoja."
      }
    }
  }

  # Filas de indicadores por etiqueta
  $rowsByKey = @{}
  foreach ($r in $rowNums) {
    $t = $labelOf[$r].ToUpperInvariant()
    if ($t -eq '') { continue }
    if (-not $rowsByKey.ContainsKey('activos') -and $t -match '^COLABORADORES ACTIVOS') {
      $next = $null
      foreach ($rr in $rowNums) {
        if ($rr -le $r) { continue }
        if ($labelOf[$rr] -ne '') { continue }
        $numCount = 0
        foreach ($paisId in $colPais.Keys) { if ($null -ne (AsNum (Get-V $grid $rr $colPais[$paisId]))) { $numCount++ } }
        if ($numCount -ge 3) { $next = $rr; break }
        if ($rr -gt $r + 5) { break }
      }
      if ($next) { $rowsByKey['activos'] = $next }
    }
    elseif (-not $rowsByKey.ContainsKey('activosAdmin') -and $t -match '^COLABORADORES ADMINISTRATIVOS') { $rowsByKey['activosAdmin'] = $r }
    elseif (-not $rowsByKey.ContainsKey('activosOperativos') -and $t -match '^COLABORADORES OPERATIVOS') { $rowsByKey['activosOperativos'] = $r }
    elseif (-not $rowsByKey.ContainsKey('activosNomina') -and $t -match '^ADMINISTRACI.N DE N.MINA') { $rowsByKey['activosNomina'] = $r }
    elseif (-not $rowsByKey.ContainsKey('total') -and $t -match '^TOTAL AUSENCIAS\b') {
      $rowsByKey['total'] = $r
      # Detectar mes desactualizado en la etiqueta del total
      foreach ($other in $MESES) {
        if ($other.id -ne $m.id -and $t -match ('\b' + $other.token + '\b')) {
          $etiquetasCorregidas += [ordered]@{
            hoja = $sheet.nombre; celda = "A$r"; tipo = 'Etiqueta de total'
            etiquetaFuente = $labelOf[$r]
            tratamiento = "Se muestra como 'Total ausencias $($m.nombre.ToLowerInvariant())'."
          }
        }
      }
    }
    elseif (-not $rowsByKey.ContainsKey('cubiertas') -and $t -eq 'AUSENCIAS CUBIERTAS') { $rowsByKey['cubiertas'] = $r }
    elseif (-not $rowsByKey.ContainsKey('pctCubiertas') -and $t -match '^%\s*AUSENCIAS CUBIERTAS$') { $rowsByKey['pctCubiertas'] = $r }
    elseif (-not $rowsByKey.ContainsKey('noCubiertas') -and $t -eq 'AUSENCIAS NO CUBIERTAS') { $rowsByKey['noCubiertas'] = $r }
    elseif (-not $rowsByKey.ContainsKey('pctNoCubiertas') -and $t -match '^%\s*AUSENCIAS NO CUBIERTAS$') { $rowsByKey['pctNoCubiertas'] = $r }
    elseif (-not $rowsByKey.ContainsKey('promedio') -and $t -match '^AUSENCIAS ESTIMADAS POR COLABORADOR') { $rowsByKey['promedio'] = $r }
    elseif (-not $rowsByKey.ContainsKey('comodines') -and $t -eq 'COMODINES FIJOS') { $rowsByKey['comodines'] = $r }
    elseif (-not $rowsByKey.ContainsKey('personal') -and $t -eq 'PERSONAL ATENDIENDO COBERTURAS') { $rowsByKey['personal'] = $r }
    elseif (-not $rowsByKey.ContainsKey('supervisores') -and $t -match '^N\w*MERO DE SUPERVISORES$') { $rowsByKey['supervisores'] = $r }
  }

  $valorNum = {
    param($key, $col)
    if (-not $rowsByKey.ContainsKey($key)) { return $null }
    return (AsNum (Get-V $grid $rowsByKey[$key] $col))
  }
  $valorTxt = {
    param($key, $col)
    if (-not $rowsByKey.ContainsKey($key)) { return $null }
    $v = Get-V $grid $rowsByKey[$key] $col
    if ($null -eq $v) { return $null }
    $s = Norm $v
    if ($s -eq '') { return $null }
    return $s
  }

  $mesData = [ordered]@{}
  $esquemaCompleto = $true
  foreach ($paisId in @('NI','HN','SV','GT','CR')) {
    $col = $null
    if ($colPais.Contains($paisId)) { $col = $colPais[$paisId] }
    if ($null -eq $col) {
      $esquemaCompleto = $false
      $mesData[$paisId] = [ordered]@{
        colaboradoresActivos = $null; activosAdministrativos = $null; activosOperativos = $null; activosNomina = $null;
        totalAusencias = $null; cubiertas = $null; noCubiertas = $null; pctCubiertas = $null; pctNoCubiertas = $null;
        ausenciasPorColaborador = $null; comodinesFijos = $null; supervisores = $null; personalCoberturas = $null
      }
      continue
    }

    $activos = & $valorNum 'activos' $col
    $actAdmin = & $valorNum 'activosAdmin' $col
    $actOper = & $valorNum 'activosOperativos' $col
    $actNomina = & $valorNum 'activosNomina' $col

    $totalRaw = & $valorNum 'total' $col
    $cubiertas = & $valorNum 'cubiertas' $col
    $noCubiertas = & $valorNum 'noCubiertas' $col
    $sinAusencias = ($null -eq $cubiertas -and $null -eq $noCubiertas)

    if ($sinAusencias) {
      $total = $null; $pctCub = $null; $pctNoCub = $null; $promedio = $null
    } else {
      if ($null -ne $cubiertas -and $null -ne $noCubiertas) {
        $suma = $cubiertas + $noCubiertas
        # El total en la fuente puede ser una fórmula que da 0 si hay celdas vacías
        if ($null -eq $totalRaw -or ($totalRaw -eq 0 -and $suma -gt 0)) { $total = $suma } else { $total = $totalRaw }
      } else {
        $total = $totalRaw
      }
      $pctCub = & $valorNum 'pctCubiertas' $col
      $pctNoCub = & $valorNum 'pctNoCubiertas' $col
      if ($null -eq $pctCub -and $null -ne $total -and $total -gt 0 -and $null -ne $cubiertas) { $pctCub = $cubiertas / $total }
      if ($null -eq $pctNoCub -and $null -ne $total -and $total -gt 0 -and $null -ne $noCubiertas) { $pctNoCub = $noCubiertas / $total }
      $promedio = & $valorNum 'promedio' $col
      if ($null -eq $promedio -and $null -ne $total -and $null -ne $activos -and $activos -gt 0) { $promedio = $total / $activos }
    }

    if ($null -eq $actAdmin -and $null -eq $actOper -and $null -eq $actNomina) { $esquemaCompleto = $false }

    $mesData[$paisId] = [ordered]@{
      colaboradoresActivos     = OutNum $activos
      activosAdministrativos   = OutNum $actAdmin
      activosOperativos        = OutNum $actOper
      activosNomina            = OutNum $actNomina
      totalAusencias           = OutNum $total
      cubiertas                = OutNum $cubiertas
      noCubiertas              = OutNum $noCubiertas
      pctCubiertas             = OutNum $pctCub
      pctNoCubiertas           = OutNum $pctNoCub
      ausenciasPorColaborador  = OutNum $promedio
      comodinesFijos           = OutNum (& $valorNum 'comodines' $col)
      supervisores             = OutNum (& $valorNum 'supervisores' $col)
      personalCoberturas       = & $valorTxt 'personal' $col
    }
  }
  if (-not $esquemaCompleto) { $desgloseFaltante += $m.id }
  $mensual[$m.id] = $mesData

  # Notas / contexto capturados a la derecha de las columnas de país (G..M).
  # La columna N en adelante puede contener un resumen duplicado (p. ej. abril).
  $notas = @()
  $grupoActual = $null
  for ($r = 1; $r -le $maxRow; $r++) {
    for ($c = 7; $c -le 13; $c++) {
      $v = Get-V $grid $r $c
      if ($v -isnot [string]) { continue }
      $txt = Norm $v
      if ($txt -eq '') { continue }
      $upper = $txt.ToUpperInvariant()
      if ($upper -match '^(SV|CR|NI|HN|GT)$') { $grupoActual = $upper; continue }
      $pidGroup = Get-PaisId $txt
      if ($pidGroup -and $txt.Length -le 15) { $grupoActual = $pidGroup; continue }
      $mBajas = [regex]::Match($upper, '^BAJAS\s+(SV|CR|NI|HN|GT)\b')
      if ($mBajas.Success) { $grupoActual = $mBajas.Groups[1].Value }
      $notas += [ordered]@{ pais = $grupoActual; texto = $txt; celda = ("{0}{1}" -f ([char](64 + $c)), $r) }
    }
  }
  if ($notas.Count -gt 0) {
    foreach ($paisId in @('NI','HN','SV','GT','CR')) {
      $delPais = @($notas | Where-Object { $_.pais -eq $paisId })
      if ($delPais.Count -gt 0) {
        $msg = ($delPais | ForEach-Object { $_.texto }) -join ' · '
        $mensual[$m.id][$paisId]['notas'] = $msg
      }
    }
  }
}

# ---------------------------------------------------------------------------
# Extracción de hojas comparativas (resumen ejecutivo y observaciones)
# ---------------------------------------------------------------------------
$comparativos = @()
foreach ($sheet in $sheets) {
  $sname = Norm $sheet.nombre
  if ($sname.ToUpperInvariant() -notlike 'COMPARATIVO*') { continue }
  $grid = $sheet.grid
  $maxR = 0; $maxC = 0
  foreach ($k in $grid.Keys) {
    $p = $k.Split(','); $rr = [int]$p[0]; $cc = [int]$p[1]
    if ($rr -gt $maxR) { $maxR = $rr }
    if ($cc -gt $maxC) { $maxC = $cc }
  }

  # Título
  $titulo = ''
  foreach ($r in 1..([Math]::Min(4, $maxR))) {
    for ($c = 1; $c -le 3; $c++) {
      $v = Get-V $grid $r $c
      if ($v -is [string] -and (Norm $v) -ne '') { $titulo = Norm $v; break }
    }
    if ($titulo -ne '') { break }
  }
  $tituloUpper = $titulo.ToUpperInvariant()

  # Meses del comparativo a partir del título
  $mesesTitulo = @()
  foreach ($tok in $MES_TOKENS) {
    $matches = [regex]::Matches($tituloUpper, '\b' + $tok + '\b')
    foreach ($mm in $matches) {
      $id = $null
      foreach ($m in $MESES) { if ($m.token -eq $tok) { $id = $m.id } }
      if (-not $id -and $MES_ALIAS.ContainsKey($tok)) { $id = $MES_ALIAS[$tok] }
      if ($id) { $mesesTitulo += [pscustomobject]@{ id = $id; pos = $mm.Index } }
    }
  }
  $mesesTitulo = @($mesesTitulo | Sort-Object pos | Select-Object -ExpandProperty id -Unique)
  $mesA = if ($mesesTitulo.Count -ge 1) { $mesesTitulo[0] } else { $null }
  $mesB = if ($mesesTitulo.Count -ge 2) { $mesesTitulo[1] } else { $null }

  # Tabla de resumen ejecutivo: fila que contiene PAÍS/PAIS en col A y meses en B/C
  $resumen = @()
  $hdrRow = $null
  for ($r = 1; $r -le $maxR; $r++) {
    $a = (Norm (Get-V $grid $r 1)).ToUpperInvariant()
    if ($a -match '^PA.S$') {
      $b = Get-V $grid $r 2; $c = Get-V $grid $r 3
      if ($null -ne $b -and $null -ne $c) { $hdrRow = $r; break }
    }
  }
  if ($hdrRow) {
    for ($r = $hdrRow + 1; $r -le $maxR; $r++) {
      $paisId = Get-PaisId (Get-V $grid $r 1)
      if (-not $paisId) {
        if (Norm (Get-V $grid $r 1) -eq '' -and (Norm (Get-V $grid $r 2)) -eq '') { continue } else { break }
      }
      $vA = AsNum (Get-V $grid $r 2)
      $vB = AsNum (Get-V $grid $r 3)
      $varRaw = Get-V $grid $r 4
      $var = AsNum $varRaw
      if ($null -eq $var -and $null -ne $varRaw) { $var = Norm $varRaw }
      $resumen += [ordered]@{
        pais = $paisId
        antes = OutNum $vA
        despues = OutNum $vB
        variacion = if ($var -is [double] -or $var -is [long] -or $var -is [int]) { OutNum $var } else { $var }
        observacion = Norm (Get-V $grid $r 5)
      }
    }
  }

  $idComp = if ($mesA -and $mesB) { "$mesA-$mesB" } else { ($sname.ToLowerInvariant() -replace '[^a-z0-9]+', '-') }
  $comparativos += [ordered]@{
    id = $idComp
    titulo = $titulo
    mesA = $mesA
    mesB = $mesB
    hoja = $sheet.nombre
    resumen = @($resumen)
  }
}

# ---------------------------------------------------------------------------
# Control de calidad (calculado sobre los datos extraídos)
# ---------------------------------------------------------------------------
$descuadres = @()
$sinDato = @()
foreach ($m in $MESES) {
  if (-not $mensual.Contains($m.id)) { continue }
  foreach ($paisId in @('NI','HN','SV','GT','CR')) {
    $d = $mensual[$m.id][$paisId]
    if ($null -eq $d) { continue }
    if ($null -eq $d.cubiertas -and $null -eq $d.noCubiertas) {
      $sinDato += [ordered]@{
        mes = $m.id; mesNombre = $m.nombre; pais = $paisId; paisNombre = (Get-PaisNombre $paisId)
        detalle = 'Las celdas de ausencias cubiertas y no cubiertas están vacías en la hoja fuente.'
      }
      continue
    }
    if ($null -ne $d.totalAusencias -and $null -ne $d.cubiertas -and $null -ne $d.noCubiertas) {
      $suma = [double]$d.cubiertas + [double]$d.noCubiertas
      $dif = $suma - [double]$d.totalAusencias
      if ([Math]::Abs($dif) -gt 0.5) {
        $descuadres += [ordered]@{
          mes = $m.id; mesNombre = $m.nombre; pais = $paisId; paisNombre = (Get-PaisNombre $paisId)
          total = OutNum $d.totalAusencias
          cubiertas = OutNum $d.cubiertas
          noCubiertas = OutNum $d.noCubiertas
          suma = OutNum $suma
          diferencia = OutNum $dif
          pctCubiertas = OutNum $d.pctCubiertas
          pctNoCubiertas = OutNum $d.pctNoCubiertas
          sumaPct = OutNum ([double]$d.pctCubiertas + [double]$d.pctNoCubiertas)
        }
      }
    }
  }
}

# ---------------------------------------------------------------------------
# Metadatos y salida
# ---------------------------------------------------------------------------
$fileInfo = Get-Item -LiteralPath $XlsxPath
$sha = Get-Sha256Hex $XlsxPath
$meta = [ordered]@{
  titulo             = 'Reporte de ausencias no cubiertas – Región'
  subtitulo          = 'Evolución mensual y comparativos bimestrales de cobertura'
  organizacion       = 'Grupo Rolsa · CANAM Centroamérica'
  elaboradoPor       = 'Jenny González — Asistente de Dirección Regional de Operaciones'
  fuente             = $fileInfo.Name
  fuenteActualizada  = $fileInfo.LastWriteTime.ToString('yyyy-MM-dd')
  fuenteSha256       = $sha.Substring(0, 16)
  descarga           = 'descargas/reporte-ausencias-no-cubiertas-region.xlsx'
  mesesCubiertos     = @($MESES | Where-Object { $mensual.Contains($_.id) } | ForEach-Object { $_.id })
  hojasProcesadas    = @($hojasMensuales + @($comparativos | ForEach-Object { $_.hoja }))
}

$datos = [ordered]@{
  meta = $meta
  paises = @($PAISES)
  meses = @($MESES | Where-Object { $mensual.Contains($_.id) } | ForEach-Object {
    [ordered]@{ id = $_.id; nombre = $_.nombre; abrev = $_.abrev; numero = $_.numero }
  })
  mensual = $mensual
  comparativos = @($comparativos)
  control = [ordered]@{
    descuadres = @($descuadres)
    sinDato = @($sinDato)
    etiquetasCorregidas = @($etiquetasCorregidas)
    desgloseFaltante = @($desgloseFaltante | Select-Object -Unique)
  }
}

$json = $datos | ConvertTo-Json -Depth 12
$dataDir = Join-Path $RepoDir 'data'
if (-not (Test-Path -LiteralPath $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
[System.IO.File]::WriteAllText((Join-Path $dataDir 'datos.json'), $json, $utf8NoBom)
$js = "/* Archivo generado automáticamente por tools/extract-data.ps1. No editar a mano. */`nwindow.DATOS = " + $json + ";`n"
[System.IO.File]::WriteAllText((Join-Path $dataDir 'datos.js'), $js, $utf8NoBom)

if (-not $NoCopy) {
  $dlDir = Join-Path $RepoDir 'descargas'
  if (-not (Test-Path -LiteralPath $dlDir)) { New-Item -ItemType Directory -Path $dlDir -Force | Out-Null }
  $destXlsx = Join-Path $dlDir 'reporte-ausencias-no-cubiertas-region.xlsx'
  Copy-Shared $XlsxPath $destXlsx
}

Write-Host ("Datos extraídos: {0} hojas mensuales, {1} comparativos." -f $hojasMensuales.Count, $comparativos.Count)
Write-Host ("Avisos: {0} descuadres, {1} celdas sin dato, {2} etiquetas corregidas, desglose faltante en: {3}" -f $descuadres.Count, $sinDato.Count, $etiquetasCorregidas.Count, (($desgloseFaltante | Select-Object -Unique) -join ', '))
foreach ($d in $descuadres) { Write-Host ("  Descuadre {0} {1}: total={2}, cubiertas+no={3} (dif {4})" -f $d.mesNombre, $d.pais, $d.total, $d.suma, $d.diferencia) }
foreach ($s in $sinDato) { Write-Host ("  Sin dato {0} {1}" -f $s.mesNombre, $s.pais) }
