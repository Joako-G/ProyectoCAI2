import { useCallback, useState } from 'react';
import { ReceiptSendFlow } from '../../notices/components/ReceiptSendFlow';
import { useRead } from '../hooks/useRead';
import { campReceiptPdfUrl, fetchCampReceiptContacts } from '../services/camp-charge-api';
import type { CampReceiptContact } from '../types/charge';
import { CampChoice } from './CampChoice';
import { ReadNotice } from './ReadNotice';

const RELATION = {
  mother: { title: 'Mamá', to: 'a la mamá' },
  father: { title: 'Papá', to: 'al papá' },
} as const satisfies Record<CampReceiptContact['relation'], { title: string; to: string }>;

/** Sends the receipt to a parent like the members' one: download the PDF, open the chat, attach it by hand. */
export function CampReceiptSend({ chargeId, childName }: { chargeId: string; childName: string }) {
  const { state, reload } = useRead(useCallback((signal: AbortSignal) => fetchCampReceiptContacts(chargeId, signal), [chargeId]));
  const [chosen, setChosen] = useState<string>();

  if (state.phase !== 'ready') return <ReadNotice state={state} loading="Preparando el mensaje…" failed="No se pudo preparar el mensaje." onRetry={reload} />;
  const usable = state.data.contacts.flatMap(({ link, ...contact }) => (link === null ? [] : [{ ...contact, link }]));
  const contact = usable.find(({ relation }) => relation === chosen) ?? usable[0];
  if (!contact) return <p className="form-alert" role="alert">Ningún teléfono de los padres sirve para WhatsApp. Corríjalo desde Editar.</p>;

  return (
    <div className="camp-send">
      {usable.length > 1 ? (
        <CampChoice label="Enviar a" options={usable.map(({ relation, phone }) => ({ value: relation, title: RELATION[relation].title, detail: phone }))} value={contact.relation} onChange={setChosen} />
      ) : (
        <p className="camp-section__hint">{`Se envía ${RELATION[contact.relation].to}, al ${contact.phone}.`}</p>
      )}
      <ReceiptSendFlow
        key={contact.relation}
        pdfHref={campReceiptPdfUrl(chargeId)}
        whatsappLink={contact.link}
        sendLabel="Abrir WhatsApp"
        sendName={`Abrir WhatsApp ${RELATION[contact.relation].to} de ${childName}`}
      />
    </div>
  );
}
