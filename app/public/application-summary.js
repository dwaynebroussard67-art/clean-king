import { intakeCopy } from './intake-copy.mjs';

export default function ApplicationSummary({ data: d, lang = 'en', demoFields = false }) {
  const t = intakeCopy[lang];
  const choices = (value) => (value ? t[value] || value : t.notProvided);
  const rows = [
    [t.firstName, d.firstName],
    [t.phone, d.phone],
    [t.area, d.area],
    [t.shifts, d.shifts.map((x) => t[x]).join(', ')],
    [t.transport, choices(d.transportation)],
    [t.languages, d.languages.map((x) => (x === 'en' ? t.english : t.spanish)).join(', ')],
    ...(demoFields
      ? [
          [t.referrer, d.referrer || t.notProvided],
          [t.invitationIncluded, d.referralCode ? t.yesIncluded : t.noIncluded],
        ]
      : []),
    [t.experienceLevel, choices(d.experienceLevel)],
    [t.commercialExperience, choices(d.commercialExperience)],
    [t.residentialExperience, choices(d.residentialExperience)],
    [t.equipmentExperience, choices(d.equipmentExperience)],
    [t.trainingWillingness, choices(d.trainingWillingness)],
    ...(demoFields ? [[t.textConsent, d.smsConsent ? t.yes : t.no]] : []),
  ];
  return (
    <dl>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
