// The consent text the registration screen shows (RNF-09, Ley 25.326). Draft of docs/member-consent-draft.md: not legal
// advice, to be reviewed before real use. The `[bracketed]` club email stays until the club provides it.
// CONSENT_TEXT_VERSION must equal CURRENT_CONSENT_TEXT_VERSION in backend/src/modules/members/member.consent.ts; the
// server refuses a virtual consent of any other version. Change both ids together whenever this text changes.
export const CONSENT_TEXT_VERSION = 'draft-2026-12';

export const CONSENT_TITLE = 'Consentimiento para el tratamiento de datos personales';

export interface ConsentParagraph {
  /** Bold lead-in of the paragraph, if any. */
  lead?: string;
  text: string;
}

export const CONSENT_PARAGRAPHS: readonly ConsentParagraph[] = [
  {
    text: 'En cumplimiento de la Ley 25.326 de Protección de los Datos Personales, le informamos que los datos que nos proporciona (nombre y apellido, DNI, fecha de nacimiento, domicilio, teléfono, correo electrónico y disciplinas en las que participa) serán incorporados a una base de datos de Club Atlético Independiente, con domicilio en Av. Senador Pérez 178, San Salvador de Jujuy, que es la responsable de esa base.',
  },
  {
    lead: 'Finalidad.',
    text: 'Los datos se usan solo para administrar su condición de socio: inscripción, cobro de cuotas, emisión de recibos, control de ingreso al club, avisos de vencimiento y comunicaciones del club. No se ceden a terceros, salvo obligación legal.',
  },
  {
    lead: 'Datos obligatorios.',
    text: 'El nombre, el apellido y el DNI son obligatorios para asociarse. Sin ellos no es posible registrarlo como socio. Los demás datos son optativos, pero sin el teléfono o el correo no podremos enviarle avisos ni recibos.',
  },
  {
    lead: 'Sus derechos.',
    text: 'Puede pedir en cualquier momento el acceso, la rectificación o la supresión de sus datos en la secretaría del club o escribiendo a [correo del club].',
  },
  {
    text: 'El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme lo establecido en el artículo 14, inciso 3 de la Ley N° 25.326. La Agencia de Acceso a la Información Pública, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.',
  },
];

/** The statement the secretary ticks on behalf of the member when the consent is given on screen. */
export const CONSENT_ACCEPTANCE_LABEL = 'El socio leyó la información y presta su consentimiento';
