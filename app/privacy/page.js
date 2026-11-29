import Link from 'next/link';
export const metadata = { title: 'Privacy and terms / Privacidad y condiciones' };
export default async function Privacy({ searchParams }) {
  const es = (await searchParams)?.lang === 'es';
  const contact = process.env.PRIVACY_CONTACT_EMAIL || process.env.HIRING_CONTACT_EMAIL;
  const months = Number(process.env.INTAKE_RETENTION_MONTHS || 12);
  const term = Number.isInteger(months) && months >= 1 && months <= 120 ? months : 12;
  const paragraphs = es
    ? [
        [
          'Solicitudes y presupuestos',
          'Para empleo pedimos nombre, teléfono, zona, disponibilidad, idiomas y experiencia opcional. Para presupuestos pedimos datos de contacto y del edificio. El propietario autorizado revisa los datos para responder. Si se habilitan avisos, un proveedor de correo entrega los detalles al destinatario autorizado de la empresa. No es una oferta de empleo ni un contrato de servicio.',
        ],
        [
          'Registros laborales',
          'Los escaneos registran quién, hora y área de trabajo; la ubicación aproximada solo se solicita al registrar un escaneo y es opcional. Las señales requieren revisión humana. No seguimos recorridos. Los campos sensibles de incorporación se cifran; solo el propietario autorizado puede revelarlos con verificación adicional y un motivo registrado.',
        ],
        [
          'Conservación y solicitudes',
          `El plazo previsto para solicitudes y presupuestos es de ${term} meses, salvo contratación, incorporación u obligación de conservación. Los registros laborales y copias de seguridad tienen plazos separados. Pide acceso, corrección o eliminación al propietario por el contacto de la empresa. Verificaremos tu identidad; no envíes documentos privados por correo.`,
        ],
        [
          'Condiciones',
          'Envía solo tus propios datos para el fin indicado. No incluyas información de estudiantes, pacientes ni identificaciones en formularios públicos.',
        ],
      ]
    : [
        [
          'Applications and quotes',
          'For hiring we ask for your first name, phone, town, availability, languages and optional work experience. For quotes we ask for contact and building details. The authorized business owner reviews them to follow up. When notifications are enabled, an email provider delivers the details to the approved business recipient. Submission is not an offer of employment or a service contract.',
        ],
        [
          'Work records',
          'Scans record the worker, time and work area. Approximate location is optional and requested only when recording a scan. Flags require human review. We do not track routes. Sensitive onboarding fields are encrypted; an authorized owner must complete additional verification and give a recorded reason to reveal them.',
        ],
        [
          'Retention and requests',
          `The intended retention period for applications and quote requests is ${term} months, except hires, onboarding and records on hold. Employment records and backups have separate schedules. Ask the owner through the business contact below for access, correction or deletion. We will verify your identity; do not email private documents.`,
        ],
        [
          'Terms',
          'Submit only your own information for the stated purpose. Do not include student, patient or identity records in public forms.',
        ],
      ];
  return (
    <main className="public-main" lang={es ? 'es' : 'en'}>
      <div className="public-card">
        <Link href={es ? '/?lang=es' : '/'}>← {es ? 'Inicio' : 'Home'}</Link> ·{' '}
        <Link href={es ? '/privacy' : '/privacy?lang=es'}>{es ? 'English' : 'Español'}</Link>
        <h1>{es ? 'Privacidad y condiciones' : 'Privacy and terms'}</h1>
        <section><h2>Bubbles</h2><p>{es ? 'La guía sin conexión responde en esta pestaña. En modo IA, al enviar, el proveedor recibe tu pregunta, mensajes recientes y la guía pública de la empresa. No envíes datos privados ni códigos. El chat público no accede a expedientes. La empresa no guarda transcripciones; el proveedor aplica su propia política de conservación.' : 'The offline guide answers in this tab. In AI mode, sending shares your question, recent messages and the public site guidance with the selected AI provider. Leave out private details and invitation codes. Public chat cannot read business records. The site does not store chat transcripts; the provider’s retention policy applies.'} <Link href={es?'/bubbles?lang=es':'/bubbles'}>{es?'Pregúntale a Bubbles':'Ask Bubbles'}</Link></p></section>
        {paragraphs.map(([h, p]) => (
          <section key={h}>
            <h2>{h}</h2>
            <p>{p}</p>
          </section>
        ))}
        {contact && /^[\w.%+-]+@[\w.-]+\.[a-z]{2,}$/i.test(contact) ? (
          <a href={'mailto:' + contact}>{contact}</a>
        ) : (
          <p>
            {es
              ? 'Para solicitudes, contacta directamente a Louisiana Commercial Janitor mediante su página comercial.'
              : 'For requests, contact Louisiana Commercial Janitor directly through its business page.'}
          </p>
        )}
      </div>
    </main>
  );
}
