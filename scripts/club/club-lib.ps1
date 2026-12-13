# Funciones compartidas por setup.ps1, start.ps1 y autostart.ps1 (Windows PowerShell 5.1).
# Se carga con ". club-lib.ps1". Por si solo no cambia nada.
# Los tres scripts y este archivo son ASCII puro (sin acentos): si agrega acentos, guarde el archivo como UTF-8 con BOM,
# o PowerShell 5.1 los leera mal.

$script:ClubLibDir = $PSScriptRoot
$script:ClubLogPath = $null
$script:ClubLogMaxBytes = 5MB
$script:ClubLogKeep = 5

function Get-ClubRoot {
    [System.IO.Path]::GetFullPath((Join-Path $script:ClubLibDir '..\..'))
}

# ---------------------------------------------------------------- claves y archivos .env

# Clave aleatoria con el generador criptografico del sistema. Solo letras y numeros, para que sirva tal cual dentro de una
# URL de conexion y de un archivo .env. Los bytes desde 248 se descartan para que cada caracter tenga la misma probabilidad.
function New-ClubPassword {
    param([ValidateRange(16, 128)][int]$Length = 32)
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    $limit = 256 - (256 % $alphabet.Length)
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $bytes = New-Object 'byte[]' 64
        $text = New-Object System.Text.StringBuilder
        while ($text.Length -lt $Length) {
            $generator.GetBytes($bytes)
            foreach ($byte in $bytes) {
                if ($byte -lt $limit -and $text.Length -lt $Length) {
                    [void]$text.Append($alphabet[$byte % $alphabet.Length])
                }
            }
        }
        return $text.ToString()
    }
    finally {
        $generator.Dispose()
    }
}

# Crea un archivo de texto UTF-8 SIN BOM (docker compose y node no lo toleran en un .env). Falla si el archivo ya existe:
# nunca pisa uno que alguien tenia.
function New-ClubTextFile {
    param([string]$Path, [string[]]$Lines)
    $encoding = New-Object System.Text.UTF8Encoding($false)
    $bytes = $encoding.GetBytes((($Lines -join "`n") + "`n"))
    $stream = [System.IO.File]::Open($Path, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
    try {
        $stream.Write($bytes, 0, $bytes.Length)
    }
    finally {
        $stream.Dispose()
    }
}

# El valor de NOMBRE=valor de un archivo .env, o $null. Nunca muestra nada.
function Get-ClubEnvValue {
    param([string]$Path, [string]$Name)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    $pattern = '^\s*(?:export\s+)?' + [regex]::Escape($Name) + '\s*=\s*(.*?)\s*$'
    foreach ($line in [System.IO.File]::ReadAllLines($Path)) {
        if ($line -match $pattern) {
            return $Matches[1].Trim('"', "'")
        }
    }
    return $null
}

# La clave que lleva una URL postgres://usuario:clave@servidor/base, o $null.
function Get-ClubUrlPassword {
    param([string]$Url)
    if ($Url -match '^postgres(?:ql)?://[^:/@]+:([^@]+)@') { return $Matches[1] }
    return $null
}

# Crea los dos .env con la MISMA clave de base de datos: el de la raiz (lo lee docker compose para crear la base) y backend/.env
# (DATABASE_URL, lo lee el servidor). Si no se puede escribir el segundo, borra el primero: o se crean los dos o ninguno.
function New-ClubEnvFiles {
    param([string]$Root, [ValidateRange(1024, 65535)][int]$Port = 3001)
    $password = New-ClubPassword -Length 32
    $rootEnv = Join-Path $Root '.env'
    $backendEnv = Join-Path $Root 'backend\.env'
    $rootLines = @(
        '# Creado por scripts/club/setup.ps1. Contiene la clave de la base de datos: no lo comparta ni lo suba a git.',
        'POSTGRES_USER=club',
        "POSTGRES_PASSWORD=$password",
        'POSTGRES_DB=club_socios'
    )
    $backendLines = @(
        '# Creado por scripts/club/setup.ps1. Contiene la clave de la base de datos: no lo comparta ni lo suba a git.',
        "DATABASE_URL=postgres://club:$password@127.0.0.1:5432/club_socios",
        "PORT=$Port",
        '# Descomente y ajuste solo si hace falta:',
        '# BACKUP_DIR=D:\copias-club',
        '# COOKIE_SECURE=true'
    )
    New-ClubTextFile -Path $rootEnv -Lines $rootLines
    try {
        New-ClubTextFile -Path $backendEnv -Lines $backendLines
    }
    catch {
        Remove-Item -LiteralPath $rootEnv -Force -ErrorAction SilentlyContinue
        throw
    }
}

# ---------------------------------------------------------------- programas externos

# PowerShell no trata un codigo de salida distinto de 0 como error ($ErrorActionPreference no lo cubre): se revisa aqui.
# Nunca se redirige stderr con 2>&1, porque en PowerShell 5.1 convertiria cada linea de error en una excepcion.
function Invoke-ClubNative {
    param([string]$Description, [string]$File, [string[]]$Arguments = @())
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $File @Arguments
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previous
    }
    if ($code -ne 0) { throw "$Description no se pudo completar (codigo $code)." }
}

# Ejecuta un programa y devuelve su codigo y su salida estandar. No muestra nada y no falla por un codigo distinto de 0.
function Invoke-ClubNativeCapture {
    param([string]$File, [string[]]$Arguments = @())
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = & $File @Arguments 2>$null
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previous
    }
    [pscustomobject]@{ ExitCode = $code; Output = @($output) }
}

function Test-ClubCommand {
    param([string]$Name)
    [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

# Docker responde (el motor de Docker Desktop ya arranco).
function Test-ClubDockerReady {
    if (-not (Test-ClubCommand 'docker')) { return $false }
    (Invoke-ClubNativeCapture -File 'docker' -Arguments @('info', '--format', '{{.ServerVersion}}')).ExitCode -eq 0
}

# El nombre de proyecto que docker compose usa para el volumen: la carpeta en minusculas, sin caracteres raros.
function Get-ClubComposeProject {
    param([string]$Root)
    if ($env:COMPOSE_PROJECT_NAME) { return $env:COMPOSE_PROJECT_NAME.ToLowerInvariant() }
    $fromFile = Get-ClubEnvValue -Path (Join-Path $Root '.env') -Name 'COMPOSE_PROJECT_NAME'
    if ($fromFile) { return $fromFile.ToLowerInvariant() }
    ((Split-Path -Leaf $Root).ToLowerInvariant()) -replace '[^a-z0-9_-]', ''
}

# Ya existe el volumen con los datos de la base de este proyecto (aunque falten los .env).
function Test-ClubDataVolume {
    param([string]$Root)
    $project = Get-ClubComposeProject -Root $Root
    $found = Invoke-ClubNativeCapture -File 'docker' -Arguments @('volume', 'ls', '-q', '--filter', 'label=com.docker.compose.volume=club_db_data', '--filter', "label=com.docker.compose.project=$project")
    if ($found.ExitCode -ne 0) { throw 'No se pudo consultar a Docker por los volumenes existentes.' }
    @($found.Output | Where-Object { $_ -and "$_".Trim() }).Count -gt 0
}

# El contenedor de la base esta "healthy".
function Test-ClubDatabaseHealthy {
    param([string]$Root)
    Push-Location -LiteralPath $Root
    try {
        $id = Invoke-ClubNativeCapture -File 'docker' -Arguments @('compose', 'ps', '-q', 'db')
        if ($id.ExitCode -ne 0 -or -not $id.Output -or -not "$($id.Output[0])".Trim()) { return $false }
        $state = Invoke-ClubNativeCapture -File 'docker' -Arguments @('inspect', '--format', '{{.State.Health.Status}}', "$($id.Output[0])".Trim())
        ($state.ExitCode -eq 0) -and ("$($state.Output[0])".Trim() -eq 'healthy')
    }
    finally {
        Pop-Location
    }
}

# ---------------------------------------------------------------- esperas, reintentos y registro

# Espera hasta que la condicion sea verdadera, como mucho TimeoutSeconds, y avisa que sigue esperando cada 15 segundos.
function Wait-ClubUntil {
    param([scriptblock]$Condition, [int]$TimeoutSeconds, [int]$IntervalSeconds = 5, [string]$Waiting = 'Esperando')
    $started = Get-Date
    $deadline = $started.AddSeconds($TimeoutSeconds)
    $lastReport = $started
    while ($true) {
        if ([bool](& $Condition)) { return $true }
        $now = Get-Date
        if ($now -ge $deadline) { return $false }
        if (($now - $lastReport).TotalSeconds -ge 15) {
            Write-ClubLog ('{0} ({1} s de {2} s)...' -f $Waiting, [int](($now - $started).TotalSeconds), $TimeoutSeconds)
            $lastReport = $now
        }
        Start-Sleep -Seconds $IntervalSeconds
    }
}

# Espera antes de reiniciar: 5 s, y el doble cada vez que el servidor cae enseguida, hasta 5 minutos. Si estuvo en marcha
# un buen rato (2 minutos), vuelve a 5 s.
function Get-ClubRestartDelay {
    param([int]$PreviousDelay, [double]$RanSeconds, [int]$Initial = 5, [int]$Maximum = 300, [int]$HealthySeconds = 120)
    if ($RanSeconds -ge $HealthySeconds) { return $Initial }
    if ($PreviousDelay -le 0) { return $Initial }
    [Math]::Min($PreviousDelay * 2, $Maximum)
}

# Si el registro pasa del limite, lo guarda como nombre.1.ext y corre los anteriores (se conservan $Keep). Nunca falla.
function Invoke-ClubLogRotation {
    param([string]$Path, [long]$MaxBytes = $script:ClubLogMaxBytes, [int]$Keep = $script:ClubLogKeep)
    try {
        if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return }
        if ((Get-Item -LiteralPath $Path).Length -lt $MaxBytes) { return }
        $directory = Split-Path -Parent $Path
        $base = [System.IO.Path]::GetFileNameWithoutExtension($Path)
        $extension = [System.IO.Path]::GetExtension($Path)
        $numbered = { param([int]$n) Join-Path $directory ('{0}.{1}{2}' -f $base, $n, $extension) }
        $oldest = & $numbered $Keep
        if (Test-Path -LiteralPath $oldest) { Remove-Item -LiteralPath $oldest -Force }
        for ($n = $Keep - 1; $n -ge 1; $n--) {
            $from = & $numbered $n
            if (Test-Path -LiteralPath $from) { Move-Item -LiteralPath $from -Destination (& $numbered ($n + 1)) -Force }
        }
        Move-Item -LiteralPath $Path -Destination (& $numbered 1) -Force
    }
    catch {
        # Un registro abierto en otro programa no debe detener el servicio.
    }
}

# Escribe una linea con la hora en pantalla y, si hay $script:ClubLogPath, en el archivo de registro (UTF-8 sin BOM).
function Write-ClubLog {
    param([string]$Message)
    $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    try { Write-Host $line } catch { }
    if ($script:ClubLogPath) {
        try {
            Invoke-ClubLogRotation -Path $script:ClubLogPath
            [System.IO.File]::AppendAllText($script:ClubLogPath, $line + "`r`n", (New-Object System.Text.UTF8Encoding($false)))
        }
        catch {
            # Si no se puede escribir el registro, el servicio sigue.
        }
    }
}

# Ejecuta un programa, copia cada linea de su salida (y de sus errores) al registro con el prefijo, y devuelve su codigo de
# salida. Si el script se interrumpe, el programa se cierra.
function Invoke-ClubProcess {
    param(
        [string]$File,
        [string]$Arguments,
        [string]$WorkingDirectory,
        [hashtable]$Environment = @{},
        [string]$Prefix = '[servidor]'
    )
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $File
    $info.Arguments = $Arguments
    $info.WorkingDirectory = $WorkingDirectory
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $info.StandardErrorEncoding = [System.Text.Encoding]::UTF8
    foreach ($name in $Environment.Keys) { $info.EnvironmentVariables[$name] = [string]$Environment[$name] }
    $process = [System.Diagnostics.Process]::Start($info)
    try {
        $outputTask = $process.StandardOutput.ReadLineAsync()
        $errorTask = $process.StandardError.ReadLineAsync()
        $outputOpen = $true
        $errorOpen = $true
        while ($outputOpen -or $errorOpen) {
            $moved = $false
            if ($outputOpen -and $outputTask.IsCompleted) {
                $moved = $true
                $line = $outputTask.Result
                if ($null -eq $line) { $outputOpen = $false } else { Write-ClubLog "$Prefix $line"; $outputTask = $process.StandardOutput.ReadLineAsync() }
            }
            if ($errorOpen -and $errorTask.IsCompleted) {
                $moved = $true
                $line = $errorTask.Result
                if ($null -eq $line) { $errorOpen = $false } else { Write-ClubLog "$Prefix $line"; $errorTask = $process.StandardError.ReadLineAsync() }
            }
            if (-not $moved) { Start-Sleep -Milliseconds 200 }
        }
        $process.WaitForExit()
        return $process.ExitCode
    }
    finally {
        if (-not $process.HasExited) {
            try { $process.Kill() } catch { }
        }
        $process.Dispose()
    }
}

# Direcciones IPv4 de esta PC en la red del club, para decir donde abrir el sistema. Solo cuentan las conexiones con un router
# (puerta de enlace): Docker y WSL crean redes internas de esta PC, que las otras PC no pueden abrir.
function Get-ClubAddresses {
    try {
        $withRouter = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction Stop | ForEach-Object { $_.InterfaceIndex })
        @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object { $withRouter -contains $_.InterfaceIndex -and $_.IPAddress -notlike '169.254.*' } |
            ForEach-Object { $_.IPAddress })
    }
    catch {
        @()
    }
}
