// Countries for the onboarding question, each with the part of the world it is in.
// The region decides which cuisines are offered first, and which BMI ranges apply.

export type Region =
  | 'south_asia'
  | 'east_asia'
  | 'southeast_asia'
  | 'middle_east'
  | 'europe'
  | 'north_america'
  | 'latin_america'
  | 'africa'
  | 'oceania';

export interface Country {
  /** ISO 3166-1 alpha-2. */
  code: string;
  name: string;
  region: Region;
}

const REGION_KEY: Record<string, Region> = {
  sa: 'south_asia',
  ea: 'east_asia',
  se: 'southeast_asia',
  me: 'middle_east',
  eu: 'europe',
  na: 'north_america',
  la: 'latin_america',
  af: 'africa',
  oc: 'oceania',
};

// code|name|region, alphabetical by name.
const LIST = `AF|Afghanistan|sa
AL|Albania|eu
DZ|Algeria|me
AD|Andorra|eu
AO|Angola|af
AG|Antigua and Barbuda|la
AR|Argentina|la
AM|Armenia|me
AU|Australia|oc
AT|Austria|eu
AZ|Azerbaijan|me
BS|Bahamas|la
BH|Bahrain|me
BD|Bangladesh|sa
BB|Barbados|la
BY|Belarus|eu
BE|Belgium|eu
BZ|Belize|la
BJ|Benin|af
BT|Bhutan|sa
BO|Bolivia|la
BA|Bosnia and Herzegovina|eu
BW|Botswana|af
BR|Brazil|la
BN|Brunei|se
BG|Bulgaria|eu
BF|Burkina Faso|af
BI|Burundi|af
KH|Cambodia|se
CM|Cameroon|af
CA|Canada|na
CV|Cape Verde|af
CF|Central African Republic|af
TD|Chad|af
CL|Chile|la
CN|China|ea
CO|Colombia|la
KM|Comoros|af
CG|Congo|af
CD|Congo (DRC)|af
CR|Costa Rica|la
CI|Côte d'Ivoire|af
HR|Croatia|eu
CU|Cuba|la
CY|Cyprus|eu
CZ|Czechia|eu
DK|Denmark|eu
DJ|Djibouti|af
DM|Dominica|la
DO|Dominican Republic|la
EC|Ecuador|la
EG|Egypt|me
SV|El Salvador|la
GQ|Equatorial Guinea|af
ER|Eritrea|af
EE|Estonia|eu
SZ|Eswatini|af
ET|Ethiopia|af
FJ|Fiji|oc
FI|Finland|eu
FR|France|eu
GA|Gabon|af
GM|Gambia|af
GE|Georgia|me
DE|Germany|eu
GH|Ghana|af
GR|Greece|eu
GD|Grenada|la
GT|Guatemala|la
GN|Guinea|af
GW|Guinea-Bissau|af
GY|Guyana|la
HT|Haiti|la
HN|Honduras|la
HK|Hong Kong|ea
HU|Hungary|eu
IS|Iceland|eu
IN|India|sa
ID|Indonesia|se
IR|Iran|me
IQ|Iraq|me
IE|Ireland|eu
IL|Israel|me
IT|Italy|eu
JM|Jamaica|la
JP|Japan|ea
JO|Jordan|me
KZ|Kazakhstan|me
KE|Kenya|af
KI|Kiribati|oc
KW|Kuwait|me
KG|Kyrgyzstan|me
LA|Laos|se
LV|Latvia|eu
LB|Lebanon|me
LS|Lesotho|af
LR|Liberia|af
LY|Libya|me
LI|Liechtenstein|eu
LT|Lithuania|eu
LU|Luxembourg|eu
MO|Macao|ea
MG|Madagascar|af
MW|Malawi|af
MY|Malaysia|se
MV|Maldives|sa
ML|Mali|af
MT|Malta|eu
MH|Marshall Islands|oc
MR|Mauritania|af
MU|Mauritius|af
MX|Mexico|la
FM|Micronesia|oc
MD|Moldova|eu
MC|Monaco|eu
MN|Mongolia|ea
ME|Montenegro|eu
MA|Morocco|me
MZ|Mozambique|af
MM|Myanmar|se
NA|Namibia|af
NR|Nauru|oc
NP|Nepal|sa
NL|Netherlands|eu
NZ|New Zealand|oc
NI|Nicaragua|la
NE|Niger|af
NG|Nigeria|af
KP|North Korea|ea
MK|North Macedonia|eu
NO|Norway|eu
OM|Oman|me
PK|Pakistan|sa
PW|Palau|oc
PS|Palestine|me
PA|Panama|la
PG|Papua New Guinea|oc
PY|Paraguay|la
PE|Peru|la
PH|Philippines|se
PL|Poland|eu
PT|Portugal|eu
PR|Puerto Rico|la
QA|Qatar|me
RO|Romania|eu
RU|Russia|eu
RW|Rwanda|af
KN|Saint Kitts and Nevis|la
LC|Saint Lucia|la
VC|Saint Vincent and the Grenadines|la
WS|Samoa|oc
SM|San Marino|eu
ST|São Tomé and Príncipe|af
SA|Saudi Arabia|me
SN|Senegal|af
RS|Serbia|eu
SC|Seychelles|af
SL|Sierra Leone|af
SG|Singapore|se
SK|Slovakia|eu
SI|Slovenia|eu
SB|Solomon Islands|oc
SO|Somalia|af
ZA|South Africa|af
KR|South Korea|ea
SS|South Sudan|af
ES|Spain|eu
LK|Sri Lanka|sa
SD|Sudan|af
SR|Suriname|la
SE|Sweden|eu
CH|Switzerland|eu
SY|Syria|me
TW|Taiwan|ea
TJ|Tajikistan|me
TZ|Tanzania|af
TH|Thailand|se
TL|Timor-Leste|se
TG|Togo|af
TO|Tonga|oc
TT|Trinidad and Tobago|la
TN|Tunisia|me
TR|Türkiye|me
TM|Turkmenistan|me
TV|Tuvalu|oc
UG|Uganda|af
UA|Ukraine|eu
AE|United Arab Emirates|me
GB|United Kingdom|eu
US|United States|na
UY|Uruguay|la
UZ|Uzbekistan|me
VU|Vanuatu|oc
VA|Vatican City|eu
VE|Venezuela|la
VN|Vietnam|se
YE|Yemen|me
ZM|Zambia|af
ZW|Zimbabwe|af`;

export const COUNTRIES: Country[] = LIST.split('\n').map(line => {
  const [code, name, region] = line.split('|');
  return { code, name, region: REGION_KEY[region] };
});

export const countryOf = (code: string | null | undefined) => COUNTRIES.find(c => c.code === code) ?? null;

/** The flag emoji of a country: its two letters as "regional indicator" characters. */
export const flagOf = (code: string) => String.fromCodePoint(...[...code.toUpperCase()].map(ch => 0x1f1e6 + ch.charCodeAt(0) - 65));

// The time zones of the app's first market, for phones whose language setting names no country.
const ZONE_COUNTRY: Record<string, string> = { 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN' };

/** A first guess at the user's country, from the phone's region and time zone. They can change it. */
export function guessCountry(): string | null {
  try {
    const options = Intl.DateTimeFormat().resolvedOptions();
    const zone = ZONE_COUNTRY[options.timeZone];
    if (zone) return zone;
    // "en-IN", "hi-Latn-IN": the country is the two-letter part.
    const region = options.locale.split('-').find(part => /^[A-Z]{2}$/.test(part));
    return region && countryOf(region) ? region : null;
  } catch {
    return null;
  }
}
