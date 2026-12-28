import { countryList, type Country } from '@/lib/geo/city-companies';

/** On top of the list; the others follow by name. */
const FIRST = ['IN', 'US', 'GB', 'CA', 'AU', 'NZ', 'DE', 'SG', 'AE'];
const option = (c: Country) => (
  <option key={c.code} value={c.code}>
    {c.name}
  </option>
);

/**
 * The country you live in, in onboarding and Preferences. `value` is its two letters, '' before a choice: browsers do
 * not agree on every name, so the letters are what is sent (countryFrom reads them).
 */
export function CountrySelect({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (country: Country) => void;
  className: string;
}) {
  const all = countryList();
  const pick = (code: string) => all.find((c) => c.code === code)!;
  return (
    <select
      aria-label="Country you live in"
      value={value}
      onChange={(e) => onChange(pick(e.target.value))}
      className={className}
    >
      {!value && <option value="">Choose your country</option>}
      {FIRST.map(pick).map(option)}
      <optgroup label="All other countries">{all.filter((c) => !FIRST.includes(c.code)).map(option)}</optgroup>
    </select>
  );
}
