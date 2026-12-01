import type { Metadata } from 'next'
import { WHATSAPP_URL, PHONE_DISPLAY, PHONE_E164 } from '@/content/site-contact'
import { LegalDocument, LegalSection } from '@/components/legal/legal-document'

export const metadata: Metadata = {
  title: 'سياسة الإلغاء والاسترجاع | مساحة أحلام',
  description: 'مهلة إلغاء الحصص وسياسة الإلغاء المتأخر في مساحة أحلام.',
}

export default function CancellationPage() {
  return (
    <LegalDocument
      title="سياسة الإلغاء والاسترجاع"
      introduction="يرجى مراجعة مهلة الإلغاء قبل حجز الحصة، والتواصل معنا إذا احتجت إلى توضيح."
    >
      <LegalSection title="حجز بدون دفع مسبق">
        <p>يمكنك إلغاء الحجز من الموقع حتى 12 ساعة قبل موعد الحصة.</p>
        <p>
          إذا بقي أقل من 12 ساعة على موعد الحصة، لا يتوفر الإلغاء من الموقع، وللإلغاء
          تواصلي معنا مباشرة.
        </p>
      </LegalSection>
      <LegalSection title="حجز مدفوع">
        <p>
          الحجز المدفوع لا يمكن إلغاؤه من الموقع في أي وقت. للإلغاء أو الاستفسار عن
          الاسترجاع تواصلي معنا مباشرة، وتُحسم كل حالة على حدة.
        </p>
      </LegalSection>
      <LegalSection title="حجز بالباقة">
        <p>يمكنك إلغاء الحجز حتى 12 ساعة قبل موعد الحصة، وتعود الحصة إلى رصيد باقتك.</p>
        <p>
          إذا بقي أقل من 12 ساعة على موعد الحصة، لا يتوفر الإلغاء من الموقع، وللإلغاء
          تواصلي معنا مباشرة.
        </p>
      </LegalSection>
      <LegalSection title="إذا ألغينا الحصة">
        <p>
          إذا ألغت مساحة أحلام حصة محجوزة بالباقة، تعود الحصة إلى رصيد باقتك تلقائيًا،
          وسنتواصل معك لإعلامك بذلك.
        </p>
      </LegalSection>
      <LegalSection title="صلاحية الباقات">
        <p>تبقى الباقة صالحة لمدة شهر واحد من تاريخ تأكيد الدفع.</p>
        <p>الرصيد المُعاد إلى الباقة بعد انتهاء صلاحيتها لا يمكن استخدامه.</p>
      </LegalSection>
      <LegalSection title="تواصلي معنا">
        <p>
          لإلغاء حجز مدفوع، أو إلغاء بعد انتهاء مهلة 12 ساعة، أو أي استفسار عن
          الاسترجاع، تواصلي معنا عبر{' '}
          <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            واتساب
          </a>{' '}
          أو اتصال على{' '}
          <a href={`tel:${PHONE_E164}`} className="underline underline-offset-4">
            <bdi dir="ltr">{PHONE_DISPLAY}</bdi>
          </a>
          ، مع ذكر رقم الحجز أو الطلب إن توفر.
        </p>
      </LegalSection>
    </LegalDocument>
  )
}
