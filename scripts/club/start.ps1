<#
.SYNOPSIS
    Inicia el sistema del club y lo mantiene en marcha: espera a Docker y a la base de datos, ejecuta el servidor en modo club
    y lo vuelve a iniciar si se detiene.

.DESCRIPTION
    Windows PowerShell 5.1. Escribe el registro en logs\club.log (se rota al llegar a 5 MB y se guardan 5 copias).
    Solo puede haber una copia en marcha: si ya hay otra, esta termina sin hacer nada.

    -CheckOnly: solo revisa que todo este instalado y termina, sin iniciar nada ni escribir archivos.
#>
[CmdletBinding()]
param(
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'club-lib.ps1')

$root = Get-ClubRoot
$backendDir = Join-Path $root 'backend'
$envFile = Join-Path $backendDir '.env'
$serverJs = Join-Path $backendDir 'dist\server.js'
$webIndex = Join-Path $root 'frontend\dist\index.html'

# ---- revision de lo instalado
$missing = @()
if (-not (Test-ClubCommand 'node')) { $missing += 'Node.js (no esta instalado)' }
if (-not (Test-ClubCommand 'docker')) { $missing += 'Docker Desktop (no esta instalado)' }
if (-not (Test-Path -LiteralPath $envFile -PathType Leaf)) { $missing += 'backend\.env (la configuracion)' }
if (-not (Test-Path -LiteralPath $serverJs -PathType Leaf)) { $missing += 'backend\dist\server.js (el servidor compilado)' }
if (-not (Test-Path -LiteralPath $webIndex -PathType Leaf)) { $missing += 'frontend\dist (las pantallas compiladas)' }
if ($missing.Count -gt 0) {
    Write-Host 'Falta: ' -ForegroundColor Red
    $missing | ForEach-Object { Write-Host ('  - ' + $_) -ForegroundColor Red }
    Write-Host 'Ejecute primero scripts\club\setup.ps1.' -ForegroundColor Red
    exit 1
}
if ($CheckOnly) {
    Write-Host 'Todo esta instalado. No se inicio nada (-CheckOnly).'
    exit 0
}

# ---- una sola copia a la vez
$created = $false
$mutex = $null
$owned = $false
try {
    $mutex = New-Object System.Threading.Mutex($false, 'Global\ClubSociosStart', [ref]$created)
    try {
        $owned = $mutex.WaitOne(0)
    }
    catch [System.Threading.AbandonedMutexException] {
        # La copia anterior se cerro de golpe: este proceso queda como dueno.
        $owned = $true
    }
}
catch [System.UnauthorizedAccessException] {
    $owned = $false
}
if (-not $owned) {
    Write-Host 'Ya hay otra copia del sistema en marcha. Esta no inicia nada.'
    exit 0
}

try {
    New-Item -ItemType Directory -Path (Join-Path $root 'logs') -Force | Out-Null
    $script:ClubLogPath = Join-Path $root 'logs\club.log'
    Write-ClubLog 'Inicio del sistema del club.'

    $port = Get-ClubEnvValue -Path $envFile -Name 'PORT'
    if (-not $port) { $port = '3001' }
    foreach ($address in (Get-ClubAddresses)) { Write-ClubLog "Las otras PC de la red lo abren en: http://${address}:$port" }

    $node = (Get-Command node).Source
    $delay = 0
    while ($true) {
        $began = Get-Date
        try {
            # Docker Desktop arranca al iniciar sesion: se le da tiempo, y si esta cerrado se abre.
            if (-not (Test-ClubDockerReady)) {
                $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
                if ((Test-Path -LiteralPath $desktop) -and -not (Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue)) {
                    Write-ClubLog 'Docker Desktop esta cerrado. Se abre ahora.'
                    Start-Process -FilePath $desktop
                }
                if (-not (Wait-ClubUntil -Condition { Test-ClubDockerReady } -TimeoutSeconds 300 -IntervalSeconds 10 -Waiting 'Esperando a Docker Desktop')) {
                    throw 'Docker Desktop no respondio en 5 minutos.'
                }
            }
            Write-ClubLog 'Docker listo.'

            Push-Location -LiteralPath $root
            try {
                Invoke-ClubNative -Description 'Iniciar la base de datos' -File 'docker' -Arguments @('compose', 'up', '-d', 'db')
            }
            finally {
                Pop-Location
            }
            if (-not (Wait-ClubUntil -Condition { Test-ClubDatabaseHealthy -Root $root } -TimeoutSeconds 120 -IntervalSeconds 3 -Waiting 'Esperando a la base de datos')) {
                throw 'La base de datos no quedo lista en 2 minutos.'
            }
            Write-ClubLog 'Base de datos lista.'

            # Si una copia anterior se cerro de golpe, su servidor puede seguir ocupando el puerto: se cierra.
            Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
                Where-Object { $_.CommandLine -and $_.CommandLine.Contains($serverJs) } |
                ForEach-Object {
                    Write-ClubLog "Se cierra un servidor anterior que seguia abierto (proceso $($_.ProcessId))."
                    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
                }

            Write-ClubLog 'Iniciando el servidor.'
            $arguments = '"--env-file={0}" "{1}"' -f $envFile, $serverJs
            $code = Invoke-ClubProcess -File $node -Arguments $arguments -WorkingDirectory $backendDir -Environment @{ NODE_ENV = 'production' }
            Write-ClubLog "El servidor se detuvo (codigo $code)."
        }
        catch {
            Write-ClubLog ('Error: ' + $_.Exception.Message)
        }
        $delay = Get-ClubRestartDelay -PreviousDelay $delay -RanSeconds ((Get-Date) - $began).TotalSeconds
        Write-ClubLog "Se vuelve a intentar en $delay segundos."
        Start-Sleep -Seconds $delay
    }
}
finally {
    if ($owned -and $mutex) {
        try { $mutex.ReleaseMutex() } catch { }
    }
}
