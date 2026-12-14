import type { EntranceKind, GreetingEvent } from '../types/greeting';
import { monthLabel } from './access-format';

/**
 * Every word the client screen says, in one module so the club can change the wording in one place. The screen
 * never shows a DNI, an amount, a number of months or the reason of a refusal; this module has no way to.
 */
export const KIOSK_TEXT = {
  idle: {
    title: 'Bienvenido al club',
    help: 'Mirá a la cámara para ingresar. No hace falta el carnet ni el DNI.',
    fallbackLead: '¿Preferís no usar la cámara o no funciona? ',
    fallbackStrong: 'Decile tu DNI al personal de secretaría',
    fallbackRest: ': te buscan y registran tu ingreso.',
    waiting: 'EN ESPERA · ACERCATE Y MIRÁ A LA CÁMARA',
    frameLabel: 'BUSCANDO ROSTRO',
  },
  identifying: {
    label: 'IDENTIFICANDO',
    title: 'Quedate quieto un segundo…',
    body: 'Estamos verificando tu rostro y el estado de tu cuota.',
    frameLabel: 'ANALIZANDO ROSTRO',
    comparing: 'COMPARANDO CON EL PADRÓN',
    notStored: 'NO SE GUARDA LA IMAGEN',
  },
  // The desk is checking a DNI for someone who chose not to use the camera. The number itself never reaches this screen.
  checking: {
    label: 'CONTROL POR DNI',
    title: 'Controlando tu DNI…',
    body: 'El personal de secretaría está verificando el estado de tu cuota.',
    frameLabel: 'CONTROLANDO DNI',
    comparing: 'CONSULTANDO EL PADRÓN',
    notShown: 'EL DNI NO SE MUESTRA EN PANTALLA',
  },
  // The member types their own DNI on this screen: the digits are only ever shown as dots.
  dniEntry: {
    restingBody: 'Mirá a la cámara o tocá un número para escribir tu DNI. No se muestra en pantalla, solo puntos.',
    label: 'INGRESO POR DNI',
    frameLabel: 'INGRESO POR DNI',
    title: 'Escribí tu DNI',
    body: 'Los números no se muestran en pantalla, solo puntos.',
    caption: 'EL DNI NO SE MUESTRA EN PANTALLA',
    keypad: 'Teclado numérico',
    backspace: 'Borrar',
    clear: 'Limpiar',
    submit: 'Ingresar',
    cancel: 'Cancelar',
    digits: (count: number) => (count === 0 ? 'No se escribió ningún dígito' : count === 1 ? 'Se escribió 1 dígito' : `Se escribieron ${count} dígitos`),
    locked: 'Demasiados intentos. Consultá en secretaría.',
    invalid: 'Revisá el número: tiene 7 u 8 dígitos.',
    failed: 'No pudimos controlar tu DNI. Probá de nuevo o consultá en secretaría.',
    offline: 'No hay conexión con el sistema. Consultá en secretaría.',
  },
  camera: {
    live: 'CÁMARA DE ACCESO · EN VIVO',
    placeholder: 'VISTA DE LA CÁMARA',
    starting: 'Preparando la cámara…',
    offline: 'Reconectando…',
  },
  // Registering a member's face: staff start it from the member record and the member is guided here.
  enrolling: {
    label: 'REGISTRO DE ROSTRO',
    frameLabel: 'REGISTRANDO ROSTRO',
    greeting: 'Hola',
    lookAtCamera: 'Mirá a la cámara y poné tu cara dentro del óvalo',
    note: 'Es solo un momento. Seguí lo que te indica la pantalla.',
    notStored: 'NO SE GUARDA LA IMAGEN',
    saving: 'Guardando…',
    done: 'Listo, tu rostro quedó registrado',
    inconsistent: 'Esa captura no coincide con las anteriores. Probemos de nuevo.',
    restart: 'Las capturas no fueron consistentes. Empezamos de nuevo.',
    saveFailed: 'No se pudo guardar el rostro',
    progress: (current: number, total: number) => `Captura ${current} de ${total}`,
    countdown: (current: number, total: number, number: number) => `Foto ${current} de ${total}: quedate quieto… ${number}`,  },
  registered: 'REGISTRADO EN EL SISTEMA',
  unavailable: 'Reconocimiento no disponible: pedí ayuda en secretaría',
  sessionExpired: 'Sesión vencida: iniciá sesión en esta PC',
  signIn: 'Iniciar sesión',
  outOfService: { label: 'SIN SERVICIO', frameLabel: 'SIN SERVICIO', icon: '–' },
} as const;

/** What the result view needs, with no colors: the screen maps `tone` to its palette. */
export type ResultTone = 'green' | 'amber' | 'red' | 'gray' | 'dark';

export interface KioskResultView {
  tone: ResultTone;
  frameLabel: string;
  icon: string;
  label: string;
  title: string;
  /** Present only for an identified member. */
  member?: { name: string; initials: string; number: string; fee: string };
  message: string;
  detail?: { label: string; value: string };
  footer: string;
}

const MEMBER_FOOTER = 'ACCESO REGISTRADO · PUERTA PRINCIPAL';
const FOUND_FRAME = 'ROSTRO IDENTIFICADO';
const FOUND_FRAME_BY_DNI = 'SOCIO IDENTIFICADO';

/** First letter of the first and of the last word of a name, uppercase; one letter for a single word. */
export function initialsOf(fullName: string): string {
  const words = fullName.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const first = words[0]!;
  const last = words.length > 1 ? words[words.length - 1]! : '';
  return `${first[0]}${last[0] ?? ''}`.toUpperCase();
}

/** `2026-09-10` as "10/09/2026". */
function dayLabel(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

const NOT_RECOGNIZED_VIEW: KioskResultView = {
  tone: 'dark',
  frameLabel: 'SIN COINCIDENCIA',
  icon: '?',
  label: 'NO PUDIMOS RECONOCERTE',
  title: 'Probá otra vez',
  message: 'Mirá de frente a la cámara, sin gorra ni anteojos. Si sigue sin funcionar, pedí ayuda en secretaría.',
  footer: 'SIEMPRE PODÉS PEDIR AYUDA EN SECRETARÍA',
};

// A DNI that matched nobody: no wording about the camera, and never the number that was typed.
const DNI_NOT_FOUND_VIEW: KioskResultView = {
  tone: 'dark',
  frameLabel: 'DNI NO ENCONTRADO',
  icon: '?',
  label: 'NO ENCONTRAMOS TUS DATOS',
  title: 'Consultá en secretaría',
  message: 'No pudimos encontrar tu ficha. El personal de secretaría te ayuda a revisarla.',
  footer: 'SIEMPRE PODÉS PEDIR AYUDA EN SECRETARÍA',
};

type MemberKind = Exclude<EntranceKind, 'not_recognized' | 'not_found'>;

const MEMBER_VIEWS: Record<MemberKind, { tone: ResultTone; icon: string; label: string; fee: string; title: (firstName: string) => string }> = {
  up_to_date: { tone: 'green', icon: '✓', label: 'ACCESO AUTORIZADO', fee: 'AL DÍA', title: (name) => `Pasá, ${name}` },
  debtor: { tone: 'amber', icon: '!', label: 'ACCESO AUTORIZADO · AVISO', fee: 'PENDIENTE', title: (name) => `Pasá, ${name}` },
  deregistered: { tone: 'red', icon: '×', label: 'ACCESO NO HABILITADO', fee: 'VENCIDA', title: (name) => `${name}, pasá por secretaría` },
  inactive: { tone: 'gray', icon: '–', label: 'SOCIO INACTIVO', fee: 'INACTIVA', title: (name) => `${name}, hablá con secretaría` },
};

function messageFor(kind: MemberKind, fullName: string, event: GreetingEvent): string {
  if (kind === 'up_to_date') {
    const paid = event.paidThrough ? `Tu cuota está paga hasta ${monthLabel(event.paidThrough)}.` : 'Tu cuota está al día.';
    const disciplines = event.member?.disciplines ?? [];
    return disciplines.length > 0 ? `${paid} Disciplinas: ${disciplines.join(', ')}.` : paid;
  }
  if (kind === 'inactive') return `Hola, ${fullName}. Tu ficha figura inactiva. Pasá por secretaría.`;
  const since = event.debtSince ? ` desde ${monthLabel(event.debtSince)}` : '';
  return `Hola, ${fullName}. Tenés cuotas pendientes${since}. Pasá por secretaría.`;
}

/**
 * The result panel for one entrance event. A check that named nobody, or an event that carries no member, gives a
 * view with no member data: nothing about a person appears unless the face or the DNI matched. The wording follows
 * the method: a check by DNI never talks about the camera.
 */
export function buildResultView(event: GreetingEvent): KioskResultView {
  const { kind, member, method } = event;
  if (kind === 'not_recognized' || kind === 'not_found' || !member) return method === 'dni' ? DNI_NOT_FOUND_VIEW : NOT_RECOGNIZED_VIEW;
  const style = MEMBER_VIEWS[kind];
  return {
    tone: style.tone,
    frameLabel: method === 'dni' ? FOUND_FRAME_BY_DNI : FOUND_FRAME,
    icon: style.icon,
    label: style.label,
    title: style.title(member.firstName),
    member: { name: member.fullName, initials: initialsOf(member.fullName), number: member.memberNumber, fee: style.fee },
    message: messageFor(kind, member.fullName, event),
    ...(kind === 'up_to_date' && event.dueDate ? { detail: { label: 'Próximo vencimiento', value: dayLabel(event.dueDate) } } : {}),
    footer: MEMBER_FOOTER,
  };
}
