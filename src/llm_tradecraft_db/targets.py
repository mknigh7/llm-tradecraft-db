"""The fixed lists a report's targets are named from (design 6.11): who a
report says was attacked, as a sector, a country, or a region.

Sectors are the STIX 2.1 `industry-sector-ov` values and regions its
`region-ov` values, which follow the UN M49 regions. Countries are ISO
3166-1 alpha-2 codes, each with the M49 region it lies in. The lists are
part of the code: a value is added here, and for a sector or a region in
the check constraint of `target.value` too (a migration).
"""

SECTORS: dict[str, str] = {
    "agriculture": "Agriculture",
    "aerospace": "Aerospace",
    "automotive": "Automotive",
    "chemical": "Chemical",
    "commercial": "Commercial",
    "communications": "Communications",
    "construction": "Construction",
    "defense": "Defense",
    "education": "Education",
    "energy": "Energy",
    "entertainment": "Entertainment",
    "financial-services": "Financial services",
    "government": "Government",
    "emergency-services": "Emergency services",
    "government-local": "Local government",
    "government-national": "National government",
    "government-public-services": "Government public services",
    "government-regional": "Regional government",
    "healthcare": "Healthcare",
    "hospitality-leisure": "Hospitality and leisure",
    "infrastructure": "Infrastructure",
    "dams": "Dams",
    "nuclear": "Nuclear",
    "water": "Water",
    "insurance": "Insurance",
    "manufacturing": "Manufacturing",
    "mining": "Mining",
    "non-profit": "Non-profit",
    "pharmaceuticals": "Pharmaceuticals",
    "retail": "Retail",
    "technology": "Technology",
    "telecommunications": "Telecommunications",
    "transportation": "Transportation",
    "utilities": "Utilities",
}

# A region, with its name and the region it is part of.
REGIONS: dict[str, tuple[str, str | None]] = {
    "africa": ("Africa", None),
    "eastern-africa": ("Eastern Africa", "africa"),
    "middle-africa": ("Middle Africa", "africa"),
    "northern-africa": ("Northern Africa", "africa"),
    "southern-africa": ("Southern Africa", "africa"),
    "western-africa": ("Western Africa", "africa"),
    "americas": ("Americas", None),
    "latin-america-caribbean": ("Latin America and the Caribbean", "americas"),
    "caribbean": ("Caribbean", "latin-america-caribbean"),
    "central-america": ("Central America", "latin-america-caribbean"),
    "south-america": ("South America", "latin-america-caribbean"),
    "northern-america": ("Northern America", "americas"),
    "asia": ("Asia", None),
    "central-asia": ("Central Asia", "asia"),
    "eastern-asia": ("Eastern Asia", "asia"),
    "southern-asia": ("Southern Asia", "asia"),
    "south-eastern-asia": ("South-eastern Asia", "asia"),
    "western-asia": ("Western Asia", "asia"),
    "europe": ("Europe", None),
    "eastern-europe": ("Eastern Europe", "europe"),
    "northern-europe": ("Northern Europe", "europe"),
    "southern-europe": ("Southern Europe", "europe"),
    "western-europe": ("Western Europe", "europe"),
    "oceania": ("Oceania", None),
    "australia-new-zealand": ("Australia and New Zealand", "oceania"),
    "melanesia": ("Melanesia", "oceania"),
    "micronesia": ("Micronesia", "oceania"),
    "polynesia": ("Polynesia", "oceania"),
    "antarctica": ("Antarctica", None),
}

# A country, with its name and the smallest region it lies in.
COUNTRIES: dict[str, tuple[str, str]] = {
    "AD": ("Andorra", "southern-europe"),
    "AE": ("United Arab Emirates", "western-asia"),
    "AF": ("Afghanistan", "southern-asia"),
    "AG": ("Antigua and Barbuda", "caribbean"),
    "AI": ("Anguilla", "caribbean"),
    "AL": ("Albania", "southern-europe"),
    "AM": ("Armenia", "western-asia"),
    "AO": ("Angola", "middle-africa"),
    "AQ": ("Antarctica", "antarctica"),
    "AR": ("Argentina", "south-america"),
    "AS": ("American Samoa", "polynesia"),
    "AT": ("Austria", "western-europe"),
    "AU": ("Australia", "australia-new-zealand"),
    "AW": ("Aruba", "caribbean"),
    "AX": ("Åland Islands", "northern-europe"),
    "AZ": ("Azerbaijan", "western-asia"),
    "BA": ("Bosnia and Herzegovina", "southern-europe"),
    "BB": ("Barbados", "caribbean"),
    "BD": ("Bangladesh", "southern-asia"),
    "BE": ("Belgium", "western-europe"),
    "BF": ("Burkina Faso", "western-africa"),
    "BG": ("Bulgaria", "eastern-europe"),
    "BH": ("Bahrain", "western-asia"),
    "BI": ("Burundi", "eastern-africa"),
    "BJ": ("Benin", "western-africa"),
    "BL": ("Saint Barthelemy", "caribbean"),
    "BM": ("Bermuda", "northern-america"),
    "BN": ("Brunei", "south-eastern-asia"),
    "BO": ("Bolivia", "south-america"),
    "BQ": ("Caribbean NL", "caribbean"),
    "BR": ("Brazil", "south-america"),
    "BS": ("Bahamas", "caribbean"),
    "BT": ("Bhutan", "southern-asia"),
    "BV": ("Bouvet Island", "south-america"),
    "BW": ("Botswana", "southern-africa"),
    "BY": ("Belarus", "eastern-europe"),
    "BZ": ("Belize", "central-america"),
    "CA": ("Canada", "northern-america"),
    "CC": ("Cocos (Keeling) Islands", "australia-new-zealand"),
    "CD": ("Democratic Republic of the Congo", "middle-africa"),
    "CF": ("Central African Rep.", "middle-africa"),
    "CG": ("Republic of the Congo", "middle-africa"),
    "CH": ("Switzerland", "western-europe"),
    "CI": ("Côte d'Ivoire", "western-africa"),
    "CK": ("Cook Islands", "polynesia"),
    "CL": ("Chile", "south-america"),
    "CM": ("Cameroon", "middle-africa"),
    "CN": ("China", "eastern-asia"),
    "CO": ("Colombia", "south-america"),
    "CR": ("Costa Rica", "central-america"),
    "CU": ("Cuba", "caribbean"),
    "CV": ("Cape Verde", "western-africa"),
    "CW": ("Curaçao", "caribbean"),
    "CX": ("Christmas Island", "australia-new-zealand"),
    "CY": ("Cyprus", "western-asia"),
    "CZ": ("Czech Republic", "eastern-europe"),
    "DE": ("Germany", "western-europe"),
    "DJ": ("Djibouti", "eastern-africa"),
    "DK": ("Denmark", "northern-europe"),
    "DM": ("Dominica", "caribbean"),
    "DO": ("Dominican Republic", "caribbean"),
    "DZ": ("Algeria", "northern-africa"),
    "EC": ("Ecuador", "south-america"),
    "EE": ("Estonia", "northern-europe"),
    "EG": ("Egypt", "northern-africa"),
    "EH": ("Western Sahara", "northern-africa"),
    "ER": ("Eritrea", "eastern-africa"),
    "ES": ("Spain", "southern-europe"),
    "ET": ("Ethiopia", "eastern-africa"),
    "FI": ("Finland", "northern-europe"),
    "FJ": ("Fiji", "melanesia"),
    "FK": ("Falkland Islands", "south-america"),
    "FM": ("Micronesia", "micronesia"),
    "FO": ("Faroe Islands", "northern-europe"),
    "FR": ("France", "western-europe"),
    "GA": ("Gabon", "middle-africa"),
    "GB": ("United Kingdom", "northern-europe"),
    "GD": ("Grenada", "caribbean"),
    "GE": ("Georgia", "western-asia"),
    "GF": ("French Guiana", "south-america"),
    "GG": ("Guernsey", "northern-europe"),
    "GH": ("Ghana", "western-africa"),
    "GI": ("Gibraltar", "southern-europe"),
    "GL": ("Greenland", "northern-america"),
    "GM": ("Gambia", "western-africa"),
    "GN": ("Guinea", "western-africa"),
    "GP": ("Guadeloupe", "caribbean"),
    "GQ": ("Equatorial Guinea", "middle-africa"),
    "GR": ("Greece", "southern-europe"),
    "GS": ("South Georgia and the South Sandwich Islands", "south-america"),
    "GT": ("Guatemala", "central-america"),
    "GU": ("Guam", "micronesia"),
    "GW": ("Guinea-Bissau", "western-africa"),
    "GY": ("Guyana", "south-america"),
    "HK": ("Hong Kong", "eastern-asia"),
    "HM": ("Heard Island and McDonald Islands", "australia-new-zealand"),
    "HN": ("Honduras", "central-america"),
    "HR": ("Croatia", "southern-europe"),
    "HT": ("Haiti", "caribbean"),
    "HU": ("Hungary", "eastern-europe"),
    "ID": ("Indonesia", "south-eastern-asia"),
    "IE": ("Ireland", "northern-europe"),
    "IL": ("Israel", "western-asia"),
    "IM": ("Isle of Man", "northern-europe"),
    "IN": ("India", "southern-asia"),
    "IO": ("British Indian Ocean Territory", "eastern-africa"),
    "IQ": ("Iraq", "western-asia"),
    "IR": ("Iran", "southern-asia"),
    "IS": ("Iceland", "northern-europe"),
    "IT": ("Italy", "southern-europe"),
    "JE": ("Jersey", "northern-europe"),
    "JM": ("Jamaica", "caribbean"),
    "JO": ("Jordan", "western-asia"),
    "JP": ("Japan", "eastern-asia"),
    "KE": ("Kenya", "eastern-africa"),
    "KG": ("Kyrgyzstan", "central-asia"),
    "KH": ("Cambodia", "south-eastern-asia"),
    "KI": ("Kiribati", "micronesia"),
    "KM": ("Comoros", "eastern-africa"),
    "KN": ("Saint Kitts and Nevis", "caribbean"),
    "KP": ("North Korea", "eastern-asia"),
    "KR": ("South Korea", "eastern-asia"),
    "KW": ("Kuwait", "western-asia"),
    "KY": ("Cayman Islands", "caribbean"),
    "KZ": ("Kazakhstan", "central-asia"),
    "LA": ("Laos", "south-eastern-asia"),
    "LB": ("Lebanon", "western-asia"),
    "LC": ("Saint Lucia", "caribbean"),
    "LI": ("Liechtenstein", "western-europe"),
    "LK": ("Sri Lanka", "southern-asia"),
    "LR": ("Liberia", "western-africa"),
    "LS": ("Lesotho", "southern-africa"),
    "LT": ("Lithuania", "northern-europe"),
    "LU": ("Luxembourg", "western-europe"),
    "LV": ("Latvia", "northern-europe"),
    "LY": ("Libya", "northern-africa"),
    "MA": ("Morocco", "northern-africa"),
    "MC": ("Monaco", "western-europe"),
    "MD": ("Moldova", "eastern-europe"),
    "ME": ("Montenegro", "southern-europe"),
    "MF": ("Saint Martin", "caribbean"),
    "MG": ("Madagascar", "eastern-africa"),
    "MH": ("Marshall Islands", "micronesia"),
    "MK": ("North Macedonia", "southern-europe"),
    "ML": ("Mali", "western-africa"),
    "MM": ("Myanmar", "south-eastern-asia"),
    "MN": ("Mongolia", "eastern-asia"),
    "MO": ("Macau", "eastern-asia"),
    "MP": ("Northern Mariana Islands", "micronesia"),
    "MQ": ("Martinique", "caribbean"),
    "MR": ("Mauritania", "western-africa"),
    "MS": ("Montserrat", "caribbean"),
    "MT": ("Malta", "southern-europe"),
    "MU": ("Mauritius", "eastern-africa"),
    "MV": ("Maldives", "southern-asia"),
    "MW": ("Malawi", "eastern-africa"),
    "MX": ("Mexico", "central-america"),
    "MY": ("Malaysia", "south-eastern-asia"),
    "MZ": ("Mozambique", "eastern-africa"),
    "NA": ("Namibia", "southern-africa"),
    "NC": ("New Caledonia", "melanesia"),
    "NE": ("Niger", "western-africa"),
    "NF": ("Norfolk Island", "australia-new-zealand"),
    "NG": ("Nigeria", "western-africa"),
    "NI": ("Nicaragua", "central-america"),
    "NL": ("Netherlands", "western-europe"),
    "NO": ("Norway", "northern-europe"),
    "NP": ("Nepal", "southern-asia"),
    "NR": ("Nauru", "micronesia"),
    "NU": ("Niue", "polynesia"),
    "NZ": ("New Zealand", "australia-new-zealand"),
    "OM": ("Oman", "western-asia"),
    "PA": ("Panama", "central-america"),
    "PE": ("Peru", "south-america"),
    "PF": ("French Polynesia", "polynesia"),
    "PG": ("Papua New Guinea", "melanesia"),
    "PH": ("Philippines", "south-eastern-asia"),
    "PK": ("Pakistan", "southern-asia"),
    "PL": ("Poland", "eastern-europe"),
    "PM": ("Saint Pierre and Miquelon", "northern-america"),
    "PN": ("Pitcairn", "polynesia"),
    "PR": ("Puerto Rico", "caribbean"),
    "PS": ("Palestine", "western-asia"),
    "PT": ("Portugal", "southern-europe"),
    "PW": ("Palau", "micronesia"),
    "PY": ("Paraguay", "south-america"),
    "QA": ("Qatar", "western-asia"),
    "RE": ("Réunion", "eastern-africa"),
    "RO": ("Romania", "eastern-europe"),
    "RS": ("Serbia", "southern-europe"),
    "RU": ("Russia", "eastern-europe"),
    "RW": ("Rwanda", "eastern-africa"),
    "SA": ("Saudi Arabia", "western-asia"),
    "SB": ("Solomon Islands", "melanesia"),
    "SC": ("Seychelles", "eastern-africa"),
    "SD": ("Sudan", "northern-africa"),
    "SE": ("Sweden", "northern-europe"),
    "SG": ("Singapore", "south-eastern-asia"),
    "SH": ("Saint Helena", "western-africa"),
    "SI": ("Slovenia", "southern-europe"),
    "SJ": ("Svalbard and Jan Mayen", "northern-europe"),
    "SK": ("Slovakia", "eastern-europe"),
    "SL": ("Sierra Leone", "western-africa"),
    "SM": ("San Marino", "southern-europe"),
    "SN": ("Senegal", "western-africa"),
    "SO": ("Somalia", "eastern-africa"),
    "SR": ("Suriname", "south-america"),
    "SS": ("South Sudan", "eastern-africa"),
    "ST": ("Sao Tome and Principe", "middle-africa"),
    "SV": ("El Salvador", "central-america"),
    "SX": ("Sint Maarten", "caribbean"),
    "SY": ("Syria", "western-asia"),
    "SZ": ("Eswatini", "southern-africa"),
    "TC": ("Turks and Caicos Islands", "caribbean"),
    "TD": ("Chad", "middle-africa"),
    "TF": ("French S. Terr.", "eastern-africa"),
    "TG": ("Togo", "western-africa"),
    "TH": ("Thailand", "south-eastern-asia"),
    "TJ": ("Tajikistan", "central-asia"),
    "TK": ("Tokelau", "polynesia"),
    "TL": ("East Timor", "south-eastern-asia"),
    "TM": ("Turkmenistan", "central-asia"),
    "TN": ("Tunisia", "northern-africa"),
    "TO": ("Tonga", "polynesia"),
    "TR": ("Turkey", "western-asia"),
    "TT": ("Trinidad and Tobago", "caribbean"),
    "TV": ("Tuvalu", "polynesia"),
    "TW": ("Taiwan", "eastern-asia"),
    "TZ": ("Tanzania", "eastern-africa"),
    "UA": ("Ukraine", "eastern-europe"),
    "UG": ("Uganda", "eastern-africa"),
    "UM": ("US minor outlying islands", "micronesia"),
    "US": ("United States", "northern-america"),
    "UY": ("Uruguay", "south-america"),
    "UZ": ("Uzbekistan", "central-asia"),
    "VA": ("Vatican City", "southern-europe"),
    "VC": ("Saint Vincent and the Grenadines", "caribbean"),
    "VE": ("Venezuela", "south-america"),
    "VG": ("British Virgin Islands", "caribbean"),
    "VI": ("United States Virgin Islands", "caribbean"),
    "VN": ("Vietnam", "south-eastern-asia"),
    "VU": ("Vanuatu", "melanesia"),
    "WF": ("Wallis and Futuna", "polynesia"),
    "WS": ("Samoa", "polynesia"),
    "YE": ("Yemen", "western-asia"),
    "YT": ("Mayotte", "eastern-africa"),
    "ZA": ("South Africa", "southern-africa"),
    "ZM": ("Zambia", "eastern-africa"),
    "ZW": ("Zimbabwe", "eastern-africa"),
}


def name(kind: str, value: str) -> str:
    """What a value is called. The value itself when it is not on a list."""
    if kind == "sector":
        return SECTORS.get(value, value)
    if kind == "region":
        return REGIONS[value][0] if value in REGIONS else value
    return COUNTRIES[value][0] if value in COUNTRIES else value


def known(kind: str, value: str) -> bool:
    return value in {"sector": SECTORS, "region": REGIONS, "country": COUNTRIES}.get(kind, {})


def regions_of(value: str) -> list[str]:
    """A region and every region it is part of, smallest first."""
    out = []
    current: str | None = value
    while current is not None:
        out.append(current)
        current = REGIONS[current][1]
    return out


def within(region: str) -> tuple[set[str], set[str]]:
    """The regions and the countries that lie in a region, itself included."""
    regions = {value for value in REGIONS if region in regions_of(value)}
    return regions, {code for code, (_, home) in COUNTRIES.items() if home in regions}


def sectors_within(sector: str) -> set[str]:
    """A sector and the narrower ones named after it: `government` holds
    `government-national` and the other `government-` values."""
    return {value for value in SECTORS if value == sector or value.startswith(sector + "-")}


def _lookup(*lists: dict[str, str]) -> dict[str, str]:
    """A value by its own spelling and by its name, both in any case. Of
    two lists that share a name the first has it: `Micronesia` is the
    region, and the country is `FM`."""
    out: dict[str, str] = {}
    for names in lists:
        for value, called in names.items():
            out.setdefault(called.casefold(), value)
    for names in lists:
        for value in names:
            out[value.casefold()] = value
    return out


_SECTOR = _lookup(SECTORS)
_LOCATION = _lookup(
    {value: called for value, (called, _) in REGIONS.items()},
    {code: called for code, (called, _) in COUNTRIES.items()},
)


def sector(text: str) -> str | None:
    """The sector a caller means by a value or a name, in any case."""
    return _SECTOR.get(text.strip().casefold())


def location(text: str) -> str | None:
    """The country code or the region a caller means by a code, a value or
    a name, in any case."""
    return _LOCATION.get(text.strip().casefold())
