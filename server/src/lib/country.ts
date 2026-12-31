/** Works out the country of an imported row that has no Country column, so it can still be filtered by country. */

const INDIA =
  'andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|' +
  'maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|orissa|rajasthan|sikkim|tamil ?nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|' +
  'jammu|kashmir|ladakh|puducherry|pondicherry|chandigarh|new delhi|delhi|delhi ncr|mumbai|navi mumbai|thane|pune|nagpur|nashik|bengaluru|bangalore|' +
  'mysore|mysuru|mangalore|mangaluru|hubli|chennai|coimbatore|madurai|trichy|tiruchirappalli|salem district|kochi|cochin|ernakulam|trivandrum|' +
  'thiruvananthapuram|kozhikode|calicut|kolkata|calcutta|howrah|ahmedabad|gandhinagar|surat|vadodara|baroda|rajkot|vapi|noida|greater noida|' +
  'ghaziabad|lucknow|kanpur|agra|varanasi|gurgaon|gurugram|faridabad|panipat|jaipur|jodhpur|udaipur|kota|indore|bhopal|raipur|ranchi|jamshedpur|' +
  'patna|bhubaneswar|cuttack|guwahati|dehradun|amritsar|ludhiana|jalandhar|mohali|visakhapatnam|vizag|vijayawada|secunderabad|hyderabad';
const inIndia = new RegExp(`\\b(${INDIA})\\b`, 'i');

/** Spelled the way prospect lists do, so they fall under one name in the filter. */
const SHORT: Record<string, string> = { US: 'USA', USA: 'USA', UK: 'United Kingdom', UAE: 'United Arab Emirates' };
const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const COUNTRIES = new Map<string, string>();
for (let a = 65; a <= 90; a++)
  for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    const name = names.of(code);
    if (name && !['EU', 'EZ', 'UN', 'XA', 'XB', 'ZZ', 'QO'].includes(code)) COUNTRIES.set(name.toLowerCase(), code === 'US' ? 'USA' : name);
  }

function countryIn(text: string): string | null {
  // Short forms in capitals only: "US leads", not "contact us".
  const short = /\b(USA|US|UK|UAE)\b/.exec(text.replace(/\./g, ''));
  if (short) return SHORT[short[1]!]!;
  const words = text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  for (let n = 4; n > 0; n--)
    for (let i = 0; i + n <= words.length; i++) {
      const hit = COUNTRIES.get(words.slice(i, i + n).join(' '));
      if (hit) return hit;
    }
  return null;
}

/** From the city or state ("Kochi, Kerala"), else from the sheet name ("India Business Leads"). */
export function guessCountry(place: string | undefined, sheet: string | null): string | undefined {
  // The last part only: "Austin, Texas, United States"; a city can share its name with a country.
  const last = place?.includes(',') ? place.split(',').pop()! : '';
  return countryIn(last) ?? (place && inIndia.test(place) ? 'India' : null) ?? (sheet ? countryIn(sheet) : null) ?? undefined;
}
