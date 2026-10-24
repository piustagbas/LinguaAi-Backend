import { realNumberOverrides } from './config';
import { CountryCode, VirtualLine } from './types';

export const COUNTRIES: Record<CountryCode, { name: string; flag: string; dialCode: string }> = {
  US: { name: 'United States', flag: '🇺🇸', dialCode: '+1' },
  CA: { name: 'Canada', flag: '🇨🇦', dialCode: '+1' },
  UK: { name: 'United Kingdom', flag: '🇬🇧', dialCode: '+44' },
};

/**
 * Mock inventory of "pre-purchased" lines. The numbers use reserved fictional
 * ranges (NANP 555-01xx, Ofcom 07700 900xxx) so they can't reach anyone.
 * Set TELNYX_NUMBER_<COUNTRY> to swap the first line of a country for a
 * real number on your Telnyx account.
 */
const MOCK_LINES: Array<Omit<VirtualLine, 'assignedTo'>> = [
  { id: 'us-1', country: 'US', phoneNumber: '+12025550101', city: 'Washington, DC' },
  { id: 'us-2', country: 'US', phoneNumber: '+13105550142', city: 'Los Angeles, CA' },
  { id: 'ca-1', country: 'CA', phoneNumber: '+14165550123', city: 'Toronto, ON' },
  { id: 'ca-2', country: 'CA', phoneNumber: '+16045550177', city: 'Vancouver, BC' },
  { id: 'uk-1', country: 'UK', phoneNumber: '+447700900123', city: 'London' },
  { id: 'uk-2', country: 'UK', phoneNumber: '+447700900456', city: 'Manchester' },
];

export function buildSeedInventory(): VirtualLine[] {
  const overridden = new Set<CountryCode>();

  return MOCK_LINES.map((line) => {
    const real = realNumberOverrides[line.country];
    if (real && !overridden.has(line.country)) {
      overridden.add(line.country);
      return { ...line, phoneNumber: real, isReal: true, assignedTo: null };
    }
    return { ...line, assignedTo: null };
  });
}

export const isCountryCode = (value: unknown): value is CountryCode =>
  typeof value === 'string' && value in COUNTRIES;
