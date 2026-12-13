# Instalar el sistema en la PC del club

El sistema se instala en **una sola PC**, la principal. Las demás lo abren con el navegador, sin instalar nada. Calcule alrededor de una hora, casi toda de espera.

## Antes de empezar

| Hace falta | Detalle |
| --- | --- |
| Una PC con Windows 10 u 11 | Será la principal. Recomendado: 8 GB de memoria o más y 20 GB libres |
| Permisos de administrador | Para instalar los programas y abrir el puerto |
| Una red propia del club, con clave | Los datos viajan sin cifrar dentro de la red. **No use el wifi de los socios** |
| Internet | Para instalar y actualizar. La gestión de socios y la caja funcionan sin internet |
| Un disco externo (recomendado) | Para las copias de respaldo. Sin él, las copias quedan en la misma PC y no protegen si se rompe o se la roban |

La cámara funciona solo en la PC principal. Si el ingreso va a ser por reconocimiento facial, la PC principal tiene que estar en la entrada. El ingreso por DNI funciona en cualquier PC.

## Instalación

Los comandos se escriben en **PowerShell** (menú Inicio → "PowerShell"), de a uno por vez.

### 1. Instale los programas

1. [Node.js](https://nodejs.org), versión 22 o más nueva.
2. [Git](https://git-scm.com/download/win).
3. [Docker Desktop](https://www.docker.com/products/docker-desktop). Reinicie la PC si lo pide y ábralo una vez. En *Settings → General*, active **Start Docker Desktop when you sign in to your computer**.
4. pnpm, con este comando:

```powershell
npm.cmd install -g pnpm@11.6.0
```

Cierre PowerShell y vuelva a abrirlo.

### 2. Descargue el sistema

```powershell
git clone https://github.com/Joako-G/ProyectoCAI2.git C:\club
```

```powershell
cd C:\club
```

No cambie después el nombre de esa carpeta: Docker lo usa para encontrar la base de datos.

### 3. Prepárelo

```powershell
powershell -ExecutionPolicy Bypass -File scripts\club\setup.ps1
```

Revisa los programas, crea una clave propia para la base de datos, instala y compila. Al terminar dice **"La instalacion termino"** y muestra la dirección para las otras PC. Anótela.

### 4. Cree la primera cuenta

```powershell
pnpm.cmd --filter @club-socios/backend create-head-secretary
```

Pide nombre, correo y contraseña. La contraseña no se ve mientras la escribe. Esta cuenta tiene el rol **Jefa de secretaría** y crea las demás desde la pantalla Usuarios.

### 5. Haga que arranque solo

```powershell
powershell -ExecutionPolicy Bypass -File scripts\club\autostart.ps1
```

Windows pide permiso para abrir el puerto: acepte. Si no deja crear la tarea, abra PowerShell con "Ejecutar como administrador", con el mismo usuario de Windows, y repita el comando.

La red de la PC tiene que figurar como **Privada** (Configuración → Red e Internet → propiedades de la conexión). Si figura como Pública, las otras PC no pueden entrar.

### 6. Reinicie la PC y compruebe

Inicie sesión en Windows y espere unos dos minutos.

- [ ] En la PC principal abre `http://localhost:3001` y la cuenta nueva puede ingresar.
- [ ] En otra PC abre la dirección del paso 3, por ejemplo `http://192.168.0.10:3001`, y también puede ingresar.
- [ ] En **Respaldo**, "Hacer un respaldo ahora" termina sin avisos.
- [ ] Un comprobante se imprime bien en la impresora del club.

## Ajustes para el uso diario

| Ajuste | Cómo |
| --- | --- |
| La PC no se duerme | Configuración → Sistema → Energía: suspender "Nunca" cuando está enchufada |
| La dirección no cambia | En el router, reserve una dirección IP fija para la PC principal |
| Copias en el disco externo, cuando lo tengan | Cree una carpeta en el disco. En `C:\club\backend\.env`, quite el `#` de `BACKUP_DIR` y escriba la carpeta, por ejemplo `BACKUP_DIR=E:\respaldos-club`. Reinicie la PC |

La PC principal tiene que estar **encendida y con la sesión de Windows iniciada**. Si se cierra la sesión, el sistema se detiene. Puede dejarla bloqueada con `Windows + L`.

Guarde una copia de los archivos `C:\club\.env` y `C:\club\backend\.env` en un lugar seguro, fuera de esa PC: contienen la clave de la base de datos.

## Cargar el histórico de ingresos

Se hace una vez, con el Excel del club. Cambie la ruta por la del archivo:

```powershell
pnpm.cmd --filter @club-socios/backend import-history -- "C:\ruta\ingresos.xlsx"
```

## Actualizar a una versión nueva

Hágalo con la oficina cerrada.

1. En **Respaldo**, pulse "Hacer un respaldo ahora".
2. En PowerShell, estos tres comandos:

```powershell
cd C:\club
```

```powershell
git pull
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\club\setup.ps1
```

3. Reinicie la PC.

La configuración, las cuentas y los datos se conservan.

## Si algo no funciona

| Problema | Qué hacer |
| --- | --- |
| No abre en ninguna PC | Espere dos minutos. Si sigue igual, abra Docker Desktop y confirme que está funcionando. Después, reinicie la PC |
| Abre en la principal pero no en las otras | Revise que la red sea Privada, repita el paso 5 y confirme que la dirección no cambió |
| `setup.ps1` dice que falta un archivo `.env` | No borre nada. Recupere los dos archivos `.env` de la copia que guardó |
| No queda ninguna jefa de secretaría activa | Repita el paso 4 con un correo que no tenga cuenta |
| Hay que recuperar los datos | Siga [`backup-restore.md`](backup-restore.md) (en inglés) |
| Ninguna de las anteriores | Abra `C:\club\logs\club.log`: las últimas líneas dicen qué pasó |

## Quitar el arranque automático

```powershell
powershell -ExecutionPolicy Bypass -File scripts\club\autostart.ps1 -Remove
```

No borra datos. El sistema sigue abierto hasta que se reinicie la PC.
