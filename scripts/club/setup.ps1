<#
.SYNOPSIS
    Prepara el sistema del club en esta PC: revisa los programas, crea la configuracion, levanta la base de datos,
    instala, compila y aplica las migraciones. Se puede ejecutar de nuevo, tambien para actualizar.

.DESCRIPTION
    Windows PowerShell 5.1. Ejecutar desde la carpeta del proyecto:
        powershell -ExecutionPolicy Bypass -File scripts\club\setup.ps1

    Nunca pisa un archivo .env que ya exista y nunca muestra la clave de la base de datos.
#>
[CmdletBinding()]
param(
    # Puerto en el que el sistema atiende a los demas equipos (solo se usa al crear la configuracion).
    [ValidateRange(1024, 65535)][int]$Port = 3001
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'club-lib.ps1')

$root = Get-ClubRoot
$totalSteps = 7
$step = 0

function Write-Step {
    param([string]$Text)
    $script:step += 1
    Write-Host ''
    Write-Host ('Paso {0} de {1}: {2}' -f $script:step, $totalSteps, $Text) -ForegroundColor Cyan
}

function Stop-Setup {
    param([string]$Message)
    throw $Message
}

try {
    if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json'))) {
        Stop-Setup "No se encontro el proyecto en $root. Ejecute este archivo desde la carpeta scripts\club del proyecto."
    }

    # ---- 1. programas
    Write-Step 'Revisando los programas necesarios'
    if (-not (Test-ClubCommand 'node')) {
        Stop-Setup 'Falta Node.js. Instale la version 22 o mas nueva desde https://nodejs.org y vuelva a ejecutar este archivo.'
    }
    $nodeVersion = ((Invoke-ClubNativeCapture -File 'node' -Arguments @('--version')).Output | Select-Object -First 1)
    if ("$nodeVersion" -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 22) {
        Stop-Setup "Node.js es demasiado viejo ($nodeVersion). Instale la version 22 o mas nueva desde https://nodejs.org."
    }
    Write-Host "  Node.js $nodeVersion"
    if (-not (Test-ClubCommand 'pnpm')) {
        Stop-Setup 'Falta pnpm. Abra PowerShell, ejecute "npm.cmd install -g pnpm@11.6.0", cierre esa ventana y vuelva a ejecutar este archivo.'
    }
    Write-Host ('  pnpm {0}' -f ((Invoke-ClubNativeCapture -File 'pnpm' -Arguments @('--version')).Output | Select-Object -First 1))
    if (-not (Test-ClubCommand 'docker')) {
        Stop-Setup 'Falta Docker Desktop. Instalelo desde https://www.docker.com/products/docker-desktop, abralo una vez y vuelva a ejecutar este archivo.'
    }
    if (-not (Test-ClubDockerReady)) {
        $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
        if ((Test-Path -LiteralPath $desktop) -and -not (Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue)) {
            Write-Host '  Docker Desktop esta cerrado. Se abre ahora...'
            Start-Process -FilePath $desktop
        }
        if (-not (Wait-ClubUntil -Condition { Test-ClubDockerReady } -TimeoutSeconds 180 -IntervalSeconds 5 -Waiting 'Esperando a Docker Desktop')) {
            Stop-Setup 'Docker Desktop no respondio en 3 minutos. Abralo, espere a que diga que esta funcionando y vuelva a ejecutar este archivo.'
        }
    }
    Write-Host '  Docker funcionando'

    # ---- 2. configuracion
    Write-Step 'Revisando la configuracion'
    $rootEnv = Join-Path $root '.env'
    $backendEnv = Join-Path $root 'backend\.env'
    $hasRootEnv = Test-Path -LiteralPath $rootEnv -PathType Leaf
    $hasBackendEnv = Test-Path -LiteralPath $backendEnv -PathType Leaf
    if ($hasRootEnv -and $hasBackendEnv) {
        $dbPassword = Get-ClubEnvValue -Path $rootEnv -Name 'POSTGRES_PASSWORD'
        $urlPassword = Get-ClubUrlPassword -Url (Get-ClubEnvValue -Path $backendEnv -Name 'DATABASE_URL')
        if ($dbPassword -and $urlPassword -and $dbPassword -ne $urlPassword) {
            Stop-Setup 'La clave de la base de datos del archivo .env (raiz del proyecto) no coincide con la de DATABASE_URL en backend\.env. No se cambio nada. Corrija una de las dos para que sean iguales y vuelva a ejecutar este archivo.'
        }
        Write-Host '  Ya existe la configuracion: se conserva sin cambios.'
    }
    elseif ($hasRootEnv -or $hasBackendEnv) {
        Stop-Setup 'Existe solo uno de los dos archivos .env (el de la raiz del proyecto y backend\.env). No se creo nada para no dejar claves distintas. Complete el que falta con la misma clave de base de datos, o pida ayuda.'
    }
    elseif (Test-ClubDataVolume -Root $root) {
        Stop-Setup 'Ya existe una base de datos de este sistema en Docker, pero faltan los archivos .env con su clave. Una clave nueva no abriria esa base. No se creo nada: recupere los archivos .env originales, o pida ayuda antes de borrar datos.'
    }
    else {
        New-ClubEnvFiles -Root $root -Port $Port
        Write-Host '  Se crearon los dos archivos .env con una clave nueva (no se muestra).'
    }

    # ---- 3. base de datos
    Write-Step 'Iniciando la base de datos'
    Push-Location -LiteralPath $root
    try {
        Invoke-ClubNative -Description 'Iniciar la base de datos' -File 'docker' -Arguments @('compose', 'up', '-d', 'db')
    }
    finally {
        Pop-Location
    }
    if (-not (Wait-ClubUntil -Condition { Test-ClubDatabaseHealthy -Root $root } -TimeoutSeconds 120 -IntervalSeconds 3 -Waiting 'Esperando a la base de datos')) {
        Stop-Setup 'La base de datos no quedo lista en 2 minutos. Revise Docker Desktop (contenedor "db") y vuelva a ejecutar este archivo.'
    }
    Write-Host '  Base de datos lista'

    # ---- 4 a 6. instalar, compilar, migrar
    Push-Location -LiteralPath $root
    try {
        Write-Step 'Instalando las dependencias (puede tardar unos minutos)'
        Invoke-ClubNative -Description 'Instalar las dependencias' -File 'pnpm' -Arguments @('install', '--frozen-lockfile')

        Write-Step 'Compilando el sistema'
        Invoke-ClubNative -Description 'Compilar el sistema' -File 'pnpm' -Arguments @('build')

        Write-Step 'Aplicando los cambios de la base de datos'
        try {
            Invoke-ClubNative -Description 'Aplicar las migraciones' -File 'pnpm' -Arguments @('--filter', '@club-socios/backend', 'migrate')
        }
        catch {
            throw ($_.Exception.Message + ' Si la base de datos ya existia con otra clave, la clave de los archivos .env no coincide con la de esa base.')
        }
    }
    finally {
        Pop-Location
    }

    # ---- 7. siguientes pasos
    Write-Step 'Listo'
    Write-Host ''
    Write-Host 'La instalacion termino. Siguientes pasos:' -ForegroundColor Green
    Write-Host '  1. Primera vez: cree la cuenta de la jefa de secretaria (pide nombre, correo y clave):'
    Write-Host '       pnpm.cmd --filter @club-socios/backend create-head-secretary'
    Write-Host '  2. Para que el sistema arranque solo al iniciar sesion en Windows:'
    Write-Host '       powershell -ExecutionPolicy Bypass -File scripts\club\autostart.ps1'
    Write-Host '  3. Para iniciarlo ahora, sin esperar:'
    Write-Host '       powershell -ExecutionPolicy Bypass -File scripts\club\start.ps1'
    $addresses = @(Get-ClubAddresses)
    if ($addresses.Count -gt 0) {
        # Otro nombre que $Port: PowerShell no distingue mayusculas y validaria el valor leido como si fuera el parametro.
        $configuredPort = Get-ClubEnvValue -Path $backendEnv -Name 'PORT'
        if (-not $configuredPort) { $configuredPort = '3001' }
        Write-Host ('  Desde las otras PC de la red del club se abre en: http://{0}:{1}' -f $addresses[0], $configuredPort)
    }
}
catch {
    Write-Host ''
    Write-Host ('No se pudo completar la instalacion: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
