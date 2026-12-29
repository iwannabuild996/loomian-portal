import { MessageCircle, Phone } from 'lucide-react';

/**
 * Call and WhatsApp buttons for one of a lead's numbers. WhatsApp is offered for every number:
 * the "has WhatsApp" tick is often left unset.
 */
export function PhoneActions({ countryCode, number }: { countryCode: string; number: string }) {
  const full = `${countryCode} ${number}`;
  return (
    <div className="flex gap-2">
      <a href={`tel:${countryCode}${number}`} aria-label={`Call ${full}`} className="flex min-h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg font-medium ring-1 ring-slate-300 hover:bg-slate-50 active:bg-slate-100">
        <Phone className="size-4 shrink-0 text-indigo-600" /> {full}
      </a>
      <a
        href={`https://wa.me/${(countryCode + number).replace(/\D/g, '')}`}
        target="_blank"
        rel="noreferrer"
        aria-label={`WhatsApp ${full}`}
        title="WhatsApp"
        className="flex min-h-10 w-12 shrink-0 items-center justify-center rounded-lg text-green-600 ring-1 ring-slate-300 hover:bg-slate-50 active:bg-slate-100"
      >
        <MessageCircle className="size-5" />
      </a>
    </div>
  );
}
