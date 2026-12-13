<#
.SYNOPSIS
    Hace que el sistema del club arranque solo cuando se inicia sesion en Windows, y abre su puerto solo en redes privadas.
    Con -Remove deshace exactamente eso.

.DESCRIPTION
    Windows PowerShell 5.1. Registra:
      1. La tarea programada "ClubSocios" (ejecuta start.ps1 al iniciar sesion este usuario). No pide permisos de administrador.
      2. La regla de firewall "Club Socios (red local)": entrada TCP, un solo puerto, solo perfil de red Privado.
         Es lo unico que pide permisos de administrador (Windows muestra su aviso).
    -Remove borra esas dos cosas y nada mas. Si el sistema esta en marcha en ese momento, sigue hasta que se cierre la sesion
    o se reinicie la PC.
    -WhatIf muestra lo que haria, sin cambiar nada (tampoco pide permisos).

    Uso:
        powershell -ExecutionPolicy Bypass -File scripts\club\autostart.ps1
        powershell -ExecutionPolicy Bypass -File scripts\club\autostart.ps1 -Remove
        powershell -ExecutionPolicy Bypass -File scripts\club\autostart.ps1 -WhatIf
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [switch]$Remove,
    # Puerto del sistema. Si no se indica, se lee PORT de backend\.env (3001 si no esta).
    [ValidateRange(0, 65535)][int]$Port = 0,
    # Uso interno: la copia con permisos de administrador que solo toca la regla de firewall.
    [switch]$FirewallOnly
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'club-lib.ps1')

$taskName = 'ClubSocios'
$ruleName = 'Club Socios (red local)'
$root = Get-ClubRoot
$startScript = Join-Path $PSScriptRoot 'start.ps1'

function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    (New-Object Security.Principal.WindowsPrincipal($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Crea (o quita) la regla de firewall. Necesita permisos de administrador.
function Set-ClubFirewallRule {
    param([bool]$Delete, [int]$LocalPort)
    Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
    if (-not $Delete) {
        New-NetFirewallRule -DisplayName $ruleName -Description 'Deja que las otras PC de la red del club abran el sistema.' `
            -Direction Inbound -Action Allow -Protocol TCP -LocalPort $LocalPort -Profile Private | Out-Null
    }
}

# Hace el cambio de firewall: directo si ya hay permisos, o con una copia de este script que pide los permisos a Windows.
function Invoke-ClubFirewallChange {
    param([bool]$Delete, [int]$LocalPort)
    if (Test-IsAdministrator) {
        Set-ClubFirewallRule -Delete $Delete -LocalPort $LocalPort
        return
    }
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $PSCommandPath), '-FirewallOnly', '-Port', $LocalPort)
    if ($Delete) { $arguments += '-Remove' }
    $child = Start-Process -FilePath 'powershell.exe' -ArgumentList $arguments -Verb RunAs -Wait -PassThru
    if ($child.ExitCode -ne 0) { throw "El cambio del firewall no se completo (codigo $($child.ExitCode))." }
}

# ---- la copia con permisos de administrador: solo el firewall
if ($FirewallOnly) {
    try {
        if ($Port -le 0) { throw 'Falta el puerto.' }
        Set-ClubFirewallRule -Delete ([bool]$Remove) -LocalPort $Port
        exit 0
    }
    catch {
        Write-Host ('Firewall: ' + $_.Exception.Message) -ForegroundColor Red
        exit 1
    }
}

if ($Port -le 0) {
    $configured = Get-ClubEnvValue -Path (Join-Path $root 'backend\.env') -Name 'PORT'
    if ($configured -and $configured -match '^\d+$' -and [int]$configured -ge 1 -and [int]$configured -le 65535) { $Port = [int]$configured } else { $Port = 3001 }
}

try {
    if ($Remove) {
        $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
        if ($task) {
            if ($PSCmdlet.ShouldProcess("tarea programada '$taskName'", 'Borrar')) {
                Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
                Write-Host "Se borro la tarea programada '$taskName'."
            }
        }
        else {
            Write-Host "No habia tarea programada '$taskName'."
        }
        # Si no se puede consultar el firewall sin permisos, se intenta borrar de todos modos.
        $rule = $null
        $canRead = $true
        try { $rule = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction Stop } catch { $canRead = ($_.Exception.Message -notmatch 'denied|acceso') }
        if ($rule -or -not $canRead) {
            if ($PSCmdlet.ShouldProcess("regla de firewall '$ruleName'", 'Borrar')) {
                Invoke-ClubFirewallChange -Delete $true -LocalPort $Port
                Write-Host "Se borro la regla de firewall '$ruleName'."
            }
        }
        else {
            Write-Host "No habia regla de firewall '$ruleName'."
        }
        if (-not $WhatIfPreference) {
            Write-Host 'Listo. Si el sistema estaba en marcha, sigue hasta que se cierre la sesion o se reinicie la PC.'
        }
        return
    }

    if (-not (Test-Path -LiteralPath $startScript -PathType Leaf)) { throw "No se encontro $startScript." }

    $userId = '{0}\{1}' -f $env:USERDOMAIN, $env:USERNAME
    $actionArguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $startScript
    if ($PSCmdlet.ShouldProcess("tarea programada '$taskName' (ejecuta start.ps1 al iniciar sesion $userId)", 'Registrar')) {
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $actionArguments -WorkingDirectory $root
        $trigger = New-ScheduledTaskTrigger -AtLogOn -User $userId
        # Treinta segundos de margen para que Windows y Docker Desktop terminen de arrancar.
        $trigger.Delay = 'PT30S'
        $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
            -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
        $principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive -RunLevel Limited
        Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
            -Description 'Inicia el sistema del club al iniciar sesion en Windows.' -Force | Out-Null
        Write-Host "Se registro la tarea programada '$taskName'."
    }

    if ($PSCmdlet.ShouldProcess("regla de firewall '$ruleName' (TCP $Port, solo redes privadas)", 'Crear')) {
        try {
            Invoke-ClubFirewallChange -Delete $false -LocalPort $Port
            Write-Host "Se abrio el puerto TCP $Port solo para redes privadas (regla '$ruleName')."
        }
        catch {
            Write-Host ('No se abrio el puerto: ' + $_.Exception.Message) -ForegroundColor Yellow
            Write-Host 'Sin esa regla, las otras PC no podran abrir el sistema. Vuelva a ejecutar este archivo y acepte el aviso de Windows.' -ForegroundColor Yellow
            exit 1
        }
    }

    if (-not $WhatIfPreference) {
        Write-Host ''
        Write-Host 'Listo. El sistema arrancara solo la proxima vez que se inicie sesion en esta PC.'
        Write-Host "Para iniciarlo ahora sin reiniciar: Start-ScheduledTask -TaskName $taskName"
        Write-Host 'Para deshacerlo: powershell -ExecutionPolicy Bypass -File scripts\club\autostart.ps1 -Remove'
    }
}
catch {
    Write-Host ('No se pudo completar: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
