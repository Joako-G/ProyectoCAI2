<#
.SYNOPSIS
    Levanta el tunel de Cloudflare del sistema del club y muestra la direccion publica que recibio.

.DESCRIPTION
    Windows PowerShell 5.1. El tunel rapido recibe una direccion nueva, al azar, cada vez que arranca.
    Este script la obtiene, espera a que el DNS la resuelva, la deja escrita en logs\direccion-publica.txt
    y la muestra en pantalla para copiarla.

    La direccion de la red local NO cambia y no necesita este script: las PC del club entran por ella.
    Esto es solo para mostrarle el sistema a alguien de afuera.

    -ShowOnly: lee la direccion del tunel que ya esta en marcha, sin reiniciar nada.
    -Stop: baja el tunel.

    Uso:
        powershell -ExecutionPolicy Bypass -File scripts\club\tunnel-url.ps1
        powershell -ExecutionPolicy Bypass -File scripts\club\tunnel-url.ps1 -ShowOnly
        powershell -ExecutionPolicy Bypass -File scripts\club\tunnel-url.ps1 -Stop
#>
[CmdletBinding()]
param(
    [switch]$ShowOnly,
    [switch]$Stop
)

$ErrorActionPreference = 'Stop'

$containerName = 'cloudflared-quick'
$image = 'cloudflare/cloudflared:latest'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$addressFile = Join-Path $root 'logs\direccion-publica.txt'

# The compose network and the service the tunnel points at. nginx answers HTTPS there with the club
# certificate; the hop never leaves this machine, so the agent does not verify that certificate.
$network = (Split-Path $root -Leaf).ToLower() + '_default'
$origin = 'https://frontend:443'

# Windows PowerShell 5.1 turns a native command's stderr into error records, and cloudflared writes its
# banner and its address there. cmd.exe merges both streams first, so only plain text comes back.
function Invoke-DockerText {
    param([string]$Arguments)
    return (cmd.exe /c "docker $Arguments 2>&1" | Out-String -Width 500)
}

function Test-DockerReady {
    Invoke-DockerText 'info --format "{{.ServerVersion}}"' | Out-Null
    return $LASTEXITCODE -eq 0
}

function Get-TunnelAddress {
    $log = Invoke-DockerText "logs $containerName"
    $found = [regex]::Match($log, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($found.Success) { return $found.Value }
    return $null
}

function Test-AddressResolves {
    param([string]$Address)
    try {
        Resolve-DnsName ($Address -replace '^https://', '') -ErrorAction Stop | Out-Null
        return $true
    }
    catch {
        return $false
    }
}

if (-not (Test-DockerReady)) {
    Write-Host 'Docker no esta en marcha. Abra Docker Desktop y espere a que termine de iniciar.' -ForegroundColor Red
    exit 1
}

if ($Stop) {
    Invoke-DockerText "rm -f $containerName" | Out-Null
    Write-Host 'El tunel se detuvo. El sistema sigue funcionando en la red del club.' -ForegroundColor Yellow
    exit 0
}

if (-not $ShowOnly) {
    $running = (Invoke-DockerText "ps --filter name=$containerName --format {{.Names}}").Trim()
    if ($running) {
        Write-Host 'Ya habia un tunel en marcha. Se reemplaza por uno nuevo.' -ForegroundColor Yellow
    }
    Invoke-DockerText "rm -f $containerName" | Out-Null
    Write-Host 'Levantando el tunel...' -ForegroundColor Gray
    Invoke-DockerText "run -d --name $containerName --network $network $image tunnel --url $origin --no-tls-verify" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'No se pudo levantar el tunel. Revise que el sistema este en marcha (docker compose --profile app ps).' -ForegroundColor Red
        exit 1
    }
}

# Cloudflare prints the address a few seconds after connecting, and the DNS takes a moment more.
# Asking before that gives a hostname that still does not exist, so both are waited for.
$address = $null
$deadline = (Get-Date).AddSeconds(120)
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 4
    $candidate = Get-TunnelAddress
    if ($candidate -and (Test-AddressResolves $candidate)) {
        $address = $candidate
        break
    }
}

if (-not $address) {
    Write-Host ''
    Write-Host 'El tunel no dio una direccion utilizable en 2 minutos.' -ForegroundColor Red
    Write-Host 'Revise la conexion a internet y vuelva a intentar. El sistema sigue andando en la red del club.' -ForegroundColor Red
    exit 1
}

New-Item -ItemType Directory -Path (Split-Path $addressFile) -Force | Out-Null
$stamp = Get-Date -Format 'dd/MM/yyyy HH:mm'
"$address`r`n`r`nGenerada el $stamp. Cambia cada vez que se reinicia el tunel." | Set-Content -Path $addressFile -Encoding UTF8

Write-Host ''
Write-Host 'Direccion publica de hoy' -ForegroundColor Cyan
Write-Host '------------------------' -ForegroundColor Cyan
Write-Host ''
Write-Host "    $address" -ForegroundColor Green
Write-Host ''
Write-Host 'Esta direccion cambia cada vez que se reinicia el tunel.' -ForegroundColor Yellow
Write-Host "Quedo guardada en: $addressFile" -ForegroundColor Gray
Write-Host ''
Write-Host 'Dentro del club no hace falta: las PC entran por la direccion de siempre.' -ForegroundColor Gray
Write-Host ''
