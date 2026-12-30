# Pruebas de la sección Socios

Lista de pruebas manuales para verificar la sección Socios antes de instalar el sistema en el club.
Las reglas de abajo son las que el sistema valida hoy; si alguna no coincide con lo que el club espera,
es una decisión a confirmar con la secretaría, no necesariamente un error del sistema.

Cómo usarla: recorrer los casos en orden y marcar el resultado. Un caso falla cuando el sistema permite
algo que la columna "Resultado esperado" prohíbe, o cuando rechaza algo que debería aceptar.

## Resultados de la segunda corrida del 14/12/2026 (bloques 6 y 7)

Corrida sobre el mismo entorno local, con la cuenta de jefa de secretaría, sobre el socio de prueba
N° 0015 (que durante esta corrida pasó a llamarse **Prueba Zabala**, DNI **45678902**).
Se ejecutaron 23 casos. **21 pasaron, 1 no es forzable desde la pantalla, 1 quedó pendiente.**

Bloque 6 (edición): pasaron 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.11, 6.12, 6.13, 6.14.
Bloque 7 (baja y reactivación): pasaron 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.9.

- **6.10 no se puede forzar desde la pantalla.** El formulario de edición ofrece las disciplinas activas
  más las inactivas que el socio ya tiene (marcadas "(inactiva)"), así que no hay forma de agregar una
  inactiva nueva. La regla sí existe en el Backend: un PUT con una inactiva no asignada responde 400
  `Inactive disciplines cannot be newly assigned` y conserva la que el socio ya tenía. Mismo motivo que 2.16.
- **7.8 pendiente.** Necesita un socio con rostro registrado y la cámara; hay que hacerlo a mano.
- **7.4 y 7.7 se verificaron contra el Backend** (409 `Member is already inactive` / `Member is already
  active`): desde la pantalla no son forzables, porque al cambiar el estado el botón pasa a ser el contrario.

Notas de esta corrida:

- El formulario de edición **muestra el tutor sólo para menores de 18**. Al subir la edad por encima de 18
  la sección desaparece y el tutor se borra al guardar (6.12); al bajarla, el tutor pasa a ser obligatorio.
- Al cambiar la fecha de nacimiento, **la categoría de cada disciplina pasa sola** a la que corresponde a la
  nueva edad, y avisa cuál tenía (6.13).
- El filtro por estado del listado (Todos / Activos / Inactivos) **no se lee de la URL**: entrar a
  `/socios?status=inactive` muestra "Filtro: Todos". Hay que apretar el filtro en la pantalla.
- La ficha del socio muestra una disciplina inactiva **sin la marca "(inactiva)"**, que sí aparece en el
  formulario de edición y en el filtro del listado.
- El cartel rojo "No se pudo guardar…" del Backend **no se limpia** al reintentar: queda el texto del
  intento anterior aunque ese error ya esté corregido y el nuevo rechazo sea de otro campo.

Datos de prueba que quedaron y hay que limpiar antes de instalar (además del socio 0015):

- La disciplina **"Prueba Caso 6.9"**, creada para armar el escenario de 6.9 y 6.10, quedó **inactiva** y
  **sigue asignada al socio 0015**.
- El socio 0015 quedó **"Debe · 1 cuota vencida"** por el hallazgo H2 de más abajo.

---

## Resultados de la corrida del 14/12/2026

Corrida sobre el entorno local (backend 3001, Vite 5173, base de Docker), con la cuenta de secretaría.
Se ejecutaron 36 casos de los bloques 1, 2, 3, 5, 8 y 10. **35 pasaron, 1 observación.**
Entre las dos corridas van 59 de los 128 casos de la lista; quedan 69.

Pasaron: 1.1, 1.2, 1.3, 1.4, 1.6, 1.7, 1.8 · 2.1, 2.2, 2.4, 2.7, 2.8, 2.9, 2.15, 2.16, 2.17, 2.18, 2.20 ·
3.1, 3.4, 3.5, 3.7, 3.9, 3.11, 3.12, 3.13, 3.14, 3.16, 3.18 · 5.1, 5.2 · 8.1 · 10.1, 10.2, 10.3.

Observación en 5.6: el texto del consentimiento muestra el nombre y el domicilio del club, pero deja sin
completar el correo de contacto (ver "Hallazgos" al final).

Queda pendiente el resto de los bloques: 4 (fechas), 9 (panel), 11 (permisos) y 12 (robustez), que está
entero sin probar y es el que hay que hacer antes de instalar.

Notas de la corrida, para quien siga probando:

- El alta es un asistente de **tres pasos**: Datos → Disciplinas → Cobro. Las validaciones del paso 1 se
  revisan al presionar "Continuar" y después se corrigen en vivo.
- El paso 2 **sólo ofrece las disciplinas activas**: la inactiva no aparece en la lista, así que el caso
  2.16 no se puede forzar desde la pantalla.
- El DNI repetido se detecta en el **paso 1**, antes de llegar al cobro. Es el comportamiento correcto:
  la secretaría no cobra para después encontrarse con el rechazo.
- "Socio desde" viene precargado con la fecha del día.
- La categoría aparece sola en el paso Disciplinas, una por disciplina elegida; las que no corresponden a
  la edad se ven deshabilitadas.
- El socio de prueba quedó cargado como **N° 0015, "Prueba Edad"**, con un pago en efectivo de $80.000
  (comprobante 20). Conviene darlo de baja o limpiarlo antes de instalar en el club.

---

Antes de empezar:

- Entrar con una cuenta de secretaría (no de docente).
- Tener al menos dos disciplinas activas y una disciplina inactiva en el catálogo.
- Anotar la fecha del día: varias pruebas dependen de ella.

Referencia rápida de las reglas vigentes:

| Campo | Regla |
| --- | --- |
| Nombre y apellido | Obligatorios, hasta 60 caracteres |
| DNI | 7 u 8 dígitos; los puntos y espacios se descartan; no se puede repetir entre socios |
| WhatsApp | Exactamente 10 dígitos (característica + número), sin 0, sin 15 y sin +54 |
| Correo | Opcional; si se carga, debe ser válido y de hasta 120 caracteres |
| Fecha de nacimiento | Fecha real, no futura, y edad mínima 2 años |
| Categoría | Una por disciplina, la que corresponde a la edad según Configuración → Categorías. Puede quedar sin categoría |
| Socio desde | Fecha real, no futura y no anterior al nacimiento |
| Disciplinas | Al menos una, sin repetir, existentes y activas |
| Tutor | Obligatorio si el socio es menor de 18 años |
| Consentimiento | Obligatorio al dar de alta: virtual (acepta el texto) o en papel (con la fecha de la firma) |

---

## 1. Alta de socio: camino feliz

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 1.1 | Dar de alta un socio adulto con todos los campos válidos y consentimiento virtual | Se crea, queda activo y aparece en el listado | |
| 1.2 | Verificar el número de socio asignado | Es el número más alto existente + 1, con cuatro dígitos (0001, 0002, …) | |
| 1.3 | Dar de alta un segundo socio | Recibe el número siguiente, sin repetir ni saltear | |
| 1.4 | Cargar DNI con puntos (`30.123.456`) | Se acepta y se guarda sin puntos | |
| 1.5 | Cargar WhatsApp con espacios o guiones (`388 460-5498`) | Se acepta y se guarda como 10 dígitos seguidos | |
| 1.6 | Dar de alta sin cargar correo electrónico | Se acepta: el correo es opcional | |
| 1.7 | Dar de alta con dos o más disciplinas | Se guardan todas | |
| 1.8 | Abrir el detalle del socio recién creado | Muestra los datos cargados, el número de socio y el consentimiento | |

## 2. Alta de socio: validaciones que deben rechazar

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 2.1 | Guardar con nombre vacío | Rechaza, con el error sobre el campo Nombre | |
| 2.2 | Guardar con apellido vacío | Rechaza, con el error sobre el campo Apellido | |
| 2.3 | Nombre de más de 60 caracteres | Rechaza o corta en 60 | |
| 2.4 | DNI de 6 dígitos | Rechaza: debe tener 7 u 8 | |
| 2.5 | DNI de 9 dígitos | Rechaza | |
| 2.6 | DNI con letras | Rechaza | |
| 2.7 | DNI ya usado por otro socio | Rechaza avisando que ya existe un socio con ese DNI | |
| 2.8 | DNI repetido escrito distinto (`30123456` contra `30.123.456`) | Rechaza igual: se comparan los dígitos, no el formato | |
| 2.9 | WhatsApp de 9 dígitos | Rechaza: deben ser exactamente 10 | |
| 2.10 | WhatsApp de 11 dígitos | Rechaza | |
| 2.11 | WhatsApp con 0 adelante (`03884605498`) | Rechaza | |
| 2.12 | WhatsApp con 15 (`3884156 05498`) | Rechaza | |
| 2.13 | WhatsApp con +54 | Rechaza | |
| 2.14 | Correo sin arroba o mal formado | Rechaza | |
| 2.15 | Guardar sin ninguna disciplina | Rechaza: se exige al menos una | |
| 2.16 | Intentar asignar una disciplina inactiva a un socio nuevo | Rechaza: una disciplina inactiva no se puede asignar | |
| 2.17 | Guardar con una disciplina que no tiene categoría para esa edad | Acepta: queda "Sin categoría" | |
| 2.18 | Guardar sin fecha de nacimiento | Rechaza | |
| 2.19 | Guardar sin "Socio desde" | Rechaza | |
| 2.20 | Dejar el alta a medias y volver a entrar | No queda ningún socio a medio crear | |

## 3. Edad, categoría y tutor

Calcular las fechas de nacimiento a partir de la fecha del día de la prueba.

Las categorías ya no están fijas en el código: la secretaría las define en **Configuración → Categorías**
con la disciplina, el nombre y el rango de edades. Antes de correr este bloque, cargar estas cuatro en una
misma disciplina, que son las que usan los casos 3.1 a 3.13:

| Nombre | Edad mínima | Edad máxima |
| --- | --- | --- |
| Infantil | 2 | 12 |
| Cadete | 13 | 17 |
| Mayor | 18 | 64 |
| Vitalicia | 65 | *(vacía)* |

Dentro de una disciplina ninguna edad puede estar en dos categorías activas, así que a cada socio le
corresponde una sola. La categoría aparece sola al marcar la disciplina.

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 3.1 | Socio de 1 año | Rechaza: la edad mínima es 2 años, cualquiera sea la categoría cargada | |
| 3.2 | Marcar la disciplina con un socio de 2 años | Aparece Infantil | |
| 3.3 | Socio de 12 años | Aparece Infantil | |
| 3.4 | Socio de 12 años: abrir la lista de categorías | Cadete, Mayor y Vitalicia están deshabilitadas | |
| 3.5 | Socio de 13 años | Aparece Cadete | |
| 3.6 | Socio de 17 años | Aparece Cadete | |
| 3.7 | Marcar una segunda disciplina que tenga otras categorías | Aparece otra categoría, la de esa disciplina | |
| 3.8 | Socio de 18 años | Aparece Mayor | |
| 3.9 | Volver al paso 1, cambiar la fecha de nacimiento y continuar | La categoría pasa a la de la nueva edad | |
| 3.10 | Socio de 64 años | Aparece Mayor | |
| 3.11 | Socio de 65 años | Aparece Vitalicia | |
| 3.12 | Socio sin fecha de nacimiento | Queda "Sin categoría" y se puede elegir cualquiera a mano | |
| 3.13 | Desmarcar la disciplina | Su categoría desaparece | |
| 3.14 | Socio menor de 18 sin cargar tutor | Rechaza: pide nombre y contacto del tutor | |
| 3.15 | Socio menor de 18 con tutor cargado | Acepta y guarda el tutor | |
| 3.16 | Tutor con contacto de 9 dígitos | Rechaza: también son 10 dígitos | |
| 3.17 | Socio mayor de 18 sin tutor | Acepta: el tutor no es obligatorio | |
| 3.18 | Socio que cumple 18 años justo hoy | Se toma como mayor: no exige tutor | |
| 3.19 | Socio nacido un 29 de febrero, probado en un año no bisiesto | Cumple el 1 de marzo a los efectos del cálculo de edad | |

## 3-bis. Configuración → Categorías

La secretaría define acá las categorías de cada disciplina. El alta de socio ofrece sólo las activas de las
disciplinas elegidas.

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 3b.1 | Entrar a Configuración con un usuario que sólo tiene lectura | Ve las dos pestañas y la tabla, sin botones de crear, editar ni dar de baja | |
| 3b.2 | Abrir Configuración sin ninguna categoría cargada | Dice que hay que crear las de cada disciplina y avisa que hasta entonces los socios quedan sin categoría | |
| 3b.3 | Dar de alta un socio sin ninguna categoría cargada | El selector de categoría aparece deshabilitado, avisa que la disciplina no tiene categorías y el alta sigue | |
| 3b.4 | Crear "U13" de 12 a 13 marcando Básquet | Queda en la lista como activa y con su disciplina, y el alta de socio la muestra al marcar Básquet | |
| 3b.5 | Crear otra categoría llamada "u13" en Básquet, y después en Vóley | En Básquet rechaza: esa disciplina ya tiene una con ese nombre (no distingue mayúsculas ni acentos). En Vóley acepta | |
| 3b.6 | Crear una categoría con edad máxima 5 y mínima 13 | Rechaza antes de enviar: la máxima no puede ser menor que la mínima | |
| 3b.7 | Crear una categoría dejando la edad máxima vacía | Acepta y la lista la muestra como "desde N años" | |
| 3b.8 | Con U13 12-13 en Básquet, crear Mini 10-12 en Básquet | Rechaza: la edad 12 se repite con U13. Con 10-11 acepta, y en otra disciplina también acepta 10-12 | |
| 3b.9 | Editar "U13" y pasarla a 12-14 | Guarda, y el alta de socio ya ofrece U13 a los 14 | |
| 3b.10 | Dar de baja "U13" teniendo socios con esa categoría | Antes de confirmar avisa que no se elimina y que los socios la conservan. Al confirmar queda inactiva y ningún socio cambia de categoría | |
| 3b.11 | Dar de alta un socio nuevo después de esa baja | "U13" ya no aparece en el selector | |
| 3b.12 | Editar un socio que tiene "U13" dada de baja, cambiando sólo el teléfono | Guarda. La categoría sigue ofreciéndose marcada como inactiva y no se pierde | |
| 3b.13 | A ese mismo socio cambiarle la fecha de nacimiento a una edad fuera del rango de "U13" | La categoría pasa a la que corresponde a la nueva edad, o a "Sin categoría", y avisa que tenía "U13" | |
| 3b.14 | Crear una categoría con el mismo nombre que una dada de baja | En la misma disciplina rechaza: el nombre sigue reservado mientras exista la categoría inactiva | |
| 3b.15 | Reactivar "U13" | Vuelve a estar activa, se borra la fecha de baja y el alta de socio la ofrece de nuevo | |
| 3b.16 | Cambiar el campo Orden de una categoría | La lista y el selector del alta la muestran en el lugar nuevo | |
| 3b.17 | Revisar Auditoría después de los casos anteriores | Hay un registro por cada creación, edición, baja y reactivación, con usuario y fecha | |
| 3b.19 | Crear una categoría sin marcar disciplina | Rechaza: pide elegir a qué disciplina pertenece | |
| 3b.20 | Reactivar una categoría cuyas edades ya usa otra activa de la misma disciplina | Avisa cuál es y no deja confirmar | |
| 3b.21 | Mirar las categorías cargadas antes de este cambio | Figuran al final como "Sin disciplina" y no se ofrecen en el alta | |
| 3b.18 | Cortar la red y abrir la pestaña Categorías | Muestra el error con botón Reintentar, y al volver la red carga la lista | |

## 4. Fechas

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 4.1 | Fecha de nacimiento posterior a hoy | Rechaza | |
| 4.2 | Fecha de nacimiento inexistente (30 de febrero) | Rechaza | |
| 4.3 | "Socio desde" posterior a hoy | Rechaza | |
| 4.4 | "Socio desde" anterior a la fecha de nacimiento | Rechaza | |
| 4.5 | "Socio desde" igual a hoy | Acepta | |
| 4.6 | "Socio desde" de años atrás (socio viejo del club) | Acepta | |

## 5. Consentimiento de datos personales

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 5.1 | Alta con consentimiento virtual sin tildar la aceptación | Rechaza: el socio debe aceptar el texto | |
| 5.2 | Alta con consentimiento virtual aceptado | Acepta y guarda la fecha del día como fecha del consentimiento | |
| 5.3 | Alta con consentimiento en papel y fecha de firma válida | Acepta y guarda esa fecha, no la de hoy | |
| 5.4 | Consentimiento en papel con fecha futura | Rechaza | |
| 5.5 | Consentimiento en papel sin fecha | Rechaza | |
| 5.6 | Leer el texto del consentimiento en pantalla | Figura el nombre y el domicilio del club y se entiende qué se está aceptando | |
| 5.7 | Ver el detalle de un socio con consentimiento | Muestra la forma (virtual o papel), la fecha y quién lo registró | |
| 5.8 | Registrar el consentimiento de un socio importado que no tenía | Lo acepta y queda registrado | |
| 5.9 | Intentar registrar un segundo consentimiento sobre el mismo socio | Rechaza: el consentimiento no se sobreescribe | |
| 5.10 | Filtrar o ver el conteo de socios sin consentimiento | El número coincide con los socios que efectivamente no lo tienen | |

## 6. Edición de un socio

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 6.1 | Abrir la edición de un socio existente | El formulario llega cargado con los datos actuales | |
| 6.2 | Cambiar el apellido y guardar | Se guarda y el listado se reordena si corresponde | |
| 6.3 | Cambiar el DNI por uno libre | Se acepta | |
| 6.4 | Cambiar el DNI por el de otro socio | Rechaza | |
| 6.5 | Dejar el mismo DNI y guardar sin cambios | Acepta: no se toma como duplicado de sí mismo | |
| 6.6 | Agregar una disciplina | Queda agregada | |
| 6.7 | Quitar una disciplina dejando al menos una | Queda quitada | |
| 6.8 | Quitar todas las disciplinas | Rechaza: siempre debe quedar al menos una | |
| 6.9 | Editar un socio que tiene asignada una disciplina que después se desactivó, sin tocar esa disciplina | Acepta: la disciplina ya asignada se puede conservar | |
| 6.10 | En ese mismo socio, intentar agregar otra disciplina inactiva | Rechaza: sólo se conserva la que ya tenía | |
| 6.11 | Borrar el correo de un socio que lo tenía | Queda sin correo | |
| 6.12 | Borrar el tutor de un socio que ya cumplió 18 | Acepta | |
| 6.13 | Cambiar la fecha de nacimiento a una edad que no corresponde a la categoría guardada | La categoría pasa sola a la que corresponde y avisa cuál tenía | |
| 6.14 | Cancelar la edición sin guardar | No se modifica nada | |

## 7. Baja y reactivación

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 7.1 | Dar de baja un socio sin escribir el motivo | Rechaza: el motivo es obligatorio | |
| 7.2 | Dar de baja con motivo | Queda inactivo, con la fecha del día y el motivo guardados | |
| 7.3 | Ver el detalle del socio dado de baja | Muestra el motivo y la fecha de la baja | |
| 7.4 | Intentar dar de baja un socio ya inactivo | Rechaza: ya está inactivo | |
| 7.5 | Verificar que el socio no desapareció del sistema | Sigue existiendo y se puede encontrar filtrando por inactivos | |
| 7.6 | Reactivar el socio | Vuelve a activo y deja de mostrar el motivo de baja | |
| 7.7 | Intentar reactivar un socio ya activo | Rechaza | |
| 7.8 | Dar de baja un socio que tenía rostro registrado y verificar el control de acceso | El rostro deja de servir para entrar | |
| 7.9 | Dar de baja y volver a reactivar, y revisar el historial de auditoría | Figuran las dos acciones con quién y cuándo | |

## 8. Listado, búsqueda y filtros

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 8.1 | Abrir el listado sin filtros | Ordenado por apellido y después por nombre | |
| 8.2 | Buscar por apellido | Encuentra al socio | |
| 8.3 | Buscar por nombre | Encuentra al socio | |
| 8.4 | Buscar "apellido nombre" y después "nombre apellido" | Encuentra en los dos órdenes | |
| 8.5 | Buscar sin tildes un socio que las tiene (`perez` por "Pérez") | Encuentra igual | |
| 8.6 | Buscar en mayúsculas y en minúsculas | Mismo resultado | |
| 8.7 | Buscar por número de socio exacto (`7`) | Encuentra al socio 0007 | |
| 8.8 | Buscar por número de socio con ceros (`0007`) | Encuentra al mismo socio | |
| 8.9 | Buscar por DNI completo | Encuentra al socio | |
| 8.10 | Buscar por parte del DNI, 5 dígitos o más | Encuentra al socio | |
| 8.11 | Buscar sólo 3 dígitos | No debe devolver todos los socios cuyo DNI contiene esos dígitos | |
| 8.12 | Buscar un texto que no existe | Muestra el mensaje de "sin resultados", no una pantalla rota | |
| 8.13 | Filtrar por activos | Sólo activos | |
| 8.14 | Filtrar por inactivos | Sólo inactivos | |
| 8.15 | Filtrar por disciplina | Sólo los socios de esa disciplina | |
| 8.16 | Combinar filtro de disciplina con búsqueda por nombre | Se aplican los dos a la vez | |
| 8.17 | Combinar filtro de estado con filtro de disciplina | Se aplican los dos a la vez | |
| 8.18 | Pasar a la segunda página del listado | La paginación funciona y no repite ni saltea socios | |
| 8.19 | Dar de alta un socio y volver al listado | Aparece sin tener que refrescar la página a mano | |

## 9. Panel de estado de los socios

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 9.1 | Ver los totales de activos e inactivos | Coinciden con los que se cuentan filtrando el listado | |
| 9.2 | Ver el total de socios al día, deudores y dados de baja por deuda | La suma de los tres da el total de activos | |
| 9.3 | Registrar un pago de un socio deudor y volver al panel | El socio pasa a la categoría que corresponde | |
| 9.4 | Ver el total de socios sin consentimiento | Coincide con el listado filtrado | |

## 10. Detalle del socio

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 10.1 | Abrir el detalle de un socio | Muestra datos personales, disciplinas, número de socio y estado | |
| 10.2 | Ver el estado de cuenta en el detalle | Coincide con lo que muestra el control de acceso para ese socio | |
| 10.3 | Ver el historial de pagos del socio | Figuran los pagos registrados, el más reciente visible | |
| 10.4 | Ver el detalle de un socio recién creado, sin pagos | No rompe: muestra que no hay pagos todavía | |
| 10.5 | Ver las clases de prueba del socio, si tiene | Se listan correctamente | |
| 10.6 | Abrir el detalle de un socio inactivo | Se puede consultar igual | |

## 11. Permisos

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 11.1 | Entrar con una cuenta de docente e intentar llegar a la sección Socios | No puede dar de alta, editar ni dar de baja socios | |
| 11.2 | Cerrar sesión e intentar abrir la pantalla de socios directamente por la dirección | Lleva al inicio de sesión | |
| 11.3 | Dar de alta un socio y revisar la auditoría | Figura qué cuenta lo creó y cuándo | |
| 11.4 | Editar un socio y revisar la auditoría | Figura qué campos se cambiaron | |
| 11.5 | Revisar que el motivo de la baja no aparezca en el registro de auditoría | El motivo es texto libre y queda fuera del log | |

## 12. Robustez (hacer antes de instalar)

| # | Prueba | Resultado esperado | OK |
| --- | --- | --- | --- |
| 12.1 | Apagar el backend y abrir la pantalla de socios | Muestra un mensaje de error claro, no una pantalla en blanco | |
| 12.2 | Guardar un socio con el backend caído | Avisa que no se pudo guardar; al volver no queda un socio duplicado | |
| 12.3 | Hacer doble clic rápido en "Guardar" al dar un alta | Se crea un solo socio, no dos | |
| 12.4 | Dar de alta el mismo socio desde dos computadoras a la vez | El segundo intento es rechazado por DNI repetido | |
| 12.5 | Reiniciar el backend y volver a abrir el listado | Los socios cargados siguen estando | |
| 12.6 | Verificar que se hizo la copia de respaldo del día | Figura en la sección Respaldo | |
| 12.7 | Pegar texto muy largo en un campo de texto | No rompe la pantalla | |
| 12.8 | Cargar nombres con tildes y con ñ | Se guardan y se muestran bien, también en el PDF del recibo | |

---

## Hallazgos

### H1. El texto del consentimiento tiene un dato sin completar

En el texto legal que firma el socio, el párrafo "Sus derechos" dice:

> Puede pedir en cualquier momento el acceso, la rectificación o la supresión de sus datos en la
> secretaría del club o escribiendo a **[correo del club]**.

El marcador `[correo del club]` nunca se reemplazó por una dirección real. Está en
`frontend/src/features/members/consent/consent-text.ts` (línea 29) y en `docs/member-consent-draft.md`.

Por qué importa: es el texto que el club presenta por la Ley 25.326 y es justamente el que le dice al
socio adónde reclamar por sus datos. Cada alta lo muestra en pantalla y queda registrada la versión que
el socio aceptó. Si se instala así, los socios van a aceptar un texto que no indica dónde ejercer sus
derechos.

Además, la versión del texto se llama `draft-2026-12` (borrador). Conviene que la versión que se instale
no se llame borrador, porque ese identificador queda guardado en el registro de cada socio.

Para corregirlo hay que cambiar el correo y el identificador de versión en los dos lugares a la vez:
`consent-text.ts` en el frontend y `member.consent.ts` en el backend. Hay un test que falla si quedan
distintos.

---

### H2. Agregar una disciplina por error deja al socio debiendo esa cuota, y quitarla no lo arregla

Detectado el 14/12/2026 corriendo los casos 6.6 y 6.7 sobre el socio 0015, que estaba **al día**.

Al agregarle la disciplina Taekwondo, la cuenta pasó en el acto a **"Debe · 1 cuota vencida"**. Al quitarla
en el paso siguiente, **la deuda quedó igual**. La cuenta del socio responde esto:

```
"owed": [ { "period": "2026-12",
            "concepts": [ { "kind": "activityFee", "period": "2026-12", "disciplineId": "disc-taekwondo" } ] } ]
```

Es decir: debe la cuota de una disciplina que ya no tiene.

No es un error de programación: es la regla tal como está escrita. `activeDisciplineIdsForPeriod`
(`backend/src/modules/memberships/membership.period.ts`) cuenta un mes cuando la inscripción estuvo activa
**al menos un día de ese mes**, y la inscripción quedó registrada `desde 2026-12-14 hasta 2026-12-14`.
La cuota se devenga igual.

Por qué importa: si la secretaría marca una disciplina por equivocación y la desmarca, el socio queda
debiendo esa cuota del mes **sin forma de deshacerlo desde la pantalla**. Un socio al día pasa a figurar
como deudor, entra en Morosos y recibe avisos de deuda por un error de tipeo.

Qué hay que decidir con la secretaría: si la cuota del mes corresponde cuando el alta y la baja de la
disciplina ocurren el mismo día. Si no corresponde, hace falta o bien una forma de anular esa cuota, o
bien que una inscripción que empieza y termina el mismo día no devengue.

---

## Puntos a confirmar con la secretaría

Estos no son errores: son decisiones tomadas en el código que conviene validar con el club antes de instalar.

1. **Edad mínima: 2 años.** Confirmar que el club no acepta socios más chicos.
2. **A los 65 años se aceptan Mayor y Vitalicia.** Confirmar que Vitalicia no es automática a esa edad.
3. **El correo es opcional.** Si el club manda avisos de deuda por mail, un socio sin correo no los va a recibir.
4. **El consentimiento no se puede revocar ni corregir** una vez registrado. Si se carga mal, hoy no hay forma de rehacerlo desde la pantalla.
5. **La baja no borra al socio**, sólo lo marca inactivo. Confirmar que eso alcanza para lo que el club entiende por "dar de baja".
6. **Las disciplinas de un socio se asignan desde el alta del socio**, mientras que las de un docente se asignan desde la pantalla de Disciplinas. Avisar a quien vaya a usar el sistema para que no las busque en el mismo lugar.
