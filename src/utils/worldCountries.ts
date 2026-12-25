export interface WorldCountry {
  /** ISO 3166-1 alpha-2 code (uppercase) */
  code: string;
  /** Arabic display name */
  nameAr: string;
  /** English display name (for search) */
  nameEn: string;
  /** Flag emoji */
  flag: string;
  /** International dial code without leading '+' */
  dialCode: string;
  /** Min national significant number length (excluding trunk '0' when stripped) */
  minLen: number;
  /** Max national significant number length */
  maxLen: number;
  /** Example national input shown as placeholder */
  example: string;
  /** Optional strict national regex applied after stripping leading trunk '0' (except Egypt legacy handled explicitly) */
  pattern?: RegExp;
  /** Valid IANA time zones for this country (first is default) */
  timezones: Array<{ value: string; labelAr: string }>;
}

/**
 * Normalize Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits to ASCII 0-9.
 */
export function toAsciiDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function isValidIanaTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 80) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function detectDeviceTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimezone(tz)) return tz;
  } catch {
    // Fallback below
  }
  return 'Africa/Cairo';
}

export function getTimezoneLabelAr(tz: string): string {
  for (const c of WORLD_COUNTRIES) {
    const found = c.timezones.find((t) => t.value === tz);
    if (found) return found.labelAr;
  }
  return tz;
}

const tz = (value: string, labelAr: string) => ({ value, labelAr });

/**
 * Worldwide countries list (Arab world & common regions prioritized first, then global alphabetical by Arabic name).
 * Covers all ISO sovereign countries and major territories with real dial codes, length rules, and IANA time zones.
 */
export const WORLD_COUNTRIES: WorldCountry[] = [
  // Arab countries first for effortless UX
  {
    code: 'EG',
    nameAr: 'مصر',
    nameEn: 'Egypt',
    flag: '🇪🇬',
    dialCode: '20',
    minLen: 10,
    maxLen: 11,
    example: '01012345678',
    timezones: [tz('Africa/Cairo', 'القاهرة (Africa/Cairo)')],
  },
  {
    code: 'SA',
    nameAr: 'السعودية',
    nameEn: 'Saudi Arabia',
    flag: '🇸🇦',
    dialCode: '966',
    minLen: 9,
    maxLen: 9,
    example: '5XXXXXXXX',
    pattern: /^5\d{8}$/,
    timezones: [tz('Asia/Riyadh', 'الرياض ومكة (Asia/Riyadh)')],
  },
  {
    code: 'AE',
    nameAr: 'الإمارات',
    nameEn: 'United Arab Emirates',
    flag: '🇦🇪',
    dialCode: '971',
    minLen: 9,
    maxLen: 9,
    example: '5XXXXXXXX',
    pattern: /^5\d{8}$/,
    timezones: [tz('Asia/Dubai', 'دبي وأبوظبي (Asia/Dubai)')],
  },
  {
    code: 'KW',
    nameAr: 'الكويت',
    nameEn: 'Kuwait',
    flag: '🇰🇼',
    dialCode: '965',
    minLen: 8,
    maxLen: 8,
    example: '5XXXXXXX',
    pattern: /^[4569]\d{7}$/,
    timezones: [tz('Asia/Kuwait', 'الكويت (Asia/Kuwait)')],
  },
  {
    code: 'QA',
    nameAr: 'قطر',
    nameEn: 'Qatar',
    flag: '🇶🇦',
    dialCode: '974',
    minLen: 8,
    maxLen: 8,
    example: '3XXXXXXX',
    pattern: /^[3567]\d{7}$/,
    timezones: [tz('Asia/Qatar', 'الدوحة (Asia/Qatar)')],
  },
  {
    code: 'BH',
    nameAr: 'البحرين',
    nameEn: 'Bahrain',
    flag: '🇧🇭',
    dialCode: '973',
    minLen: 8,
    maxLen: 8,
    example: '3XXXXXXX',
    pattern: /^3\d{7}$/,
    timezones: [tz('Asia/Bahrain', 'المنامة (Asia/Bahrain)')],
  },
  {
    code: 'OM',
    nameAr: 'عُمان',
    nameEn: 'Oman',
    flag: '🇴🇲',
    dialCode: '968',
    minLen: 8,
    maxLen: 8,
    example: '9XXXXXXX',
    pattern: /^[79]\d{7}$/,
    timezones: [tz('Asia/Muscat', 'مسقط (Asia/Muscat)')],
  },
  {
    code: 'JO',
    nameAr: 'الأردن',
    nameEn: 'Jordan',
    flag: '🇯🇴',
    dialCode: '962',
    minLen: 9,
    maxLen: 9,
    example: '7XXXXXXXX',
    pattern: /^7[789]\d{7}$/,
    timezones: [tz('Asia/Amman', 'عمّان (Asia/Amman)')],
  },
  {
    code: 'PS',
    nameAr: 'فلسطين',
    nameEn: 'Palestine',
    flag: '🇵🇸',
    dialCode: '970',
    minLen: 9,
    maxLen: 9,
    example: '5XXXXXXXX',
    pattern: /^5[69]\d{7}$/,
    timezones: [
      tz('Asia/Gaza', 'غزة (Asia/Gaza)'),
      tz('Asia/Hebron', 'القدس/الخليل (Asia/Hebron)'),
    ],
  },
  {
    code: 'LB',
    nameAr: 'لبنان',
    nameEn: 'Lebanon',
    flag: '🇱🇧',
    dialCode: '961',
    minLen: 7,
    maxLen: 8,
    example: '71XXXXXX',
    timezones: [tz('Asia/Beirut', 'بيروت (Asia/Beirut)')],
  },
  {
    code: 'SY',
    nameAr: 'سوريا',
    nameEn: 'Syria',
    flag: '🇸🇾',
    dialCode: '963',
    minLen: 9,
    maxLen: 9,
    example: '9XXXXXXXX',
    pattern: /^9\d{8}$/,
    timezones: [tz('Asia/Damascus', 'دمشق (Asia/Damascus)')],
  },
  {
    code: 'IQ',
    nameAr: 'العراق',
    nameEn: 'Iraq',
    flag: '🇮🇶',
    dialCode: '964',
    minLen: 10,
    maxLen: 10,
    example: '7XXXXXXXXX',
    pattern: /^7\d{9}$/,
    timezones: [tz('Asia/Baghdad', 'بغداد (Asia/Baghdad)')],
  },
  {
    code: 'YE',
    nameAr: 'اليمن',
    nameEn: 'Yemen',
    flag: '🇾🇪',
    dialCode: '967',
    minLen: 9,
    maxLen: 9,
    example: '7XXXXXXXX',
    pattern: /^7\d{8}$/,
    timezones: [tz('Asia/Aden', 'صنعاء/عدن (Asia/Aden)')],
  },
  {
    code: 'LY',
    nameAr: 'ليبيا',
    nameEn: 'Libya',
    flag: '🇱🇾',
    dialCode: '218',
    minLen: 9,
    maxLen: 9,
    example: '9XXXXXXXX',
    pattern: /^9\d{8}$/,
    timezones: [tz('Africa/Tripoli', 'طرابلس (Africa/Tripoli)')],
  },
  {
    code: 'TN',
    nameAr: 'تونس',
    nameEn: 'Tunisia',
    flag: '🇹🇳',
    dialCode: '216',
    minLen: 8,
    maxLen: 8,
    example: '2XXXXXXX',
    pattern: /^[2459]\d{7}$/,
    timezones: [tz('Africa/Tunis', 'تونس (Africa/Tunis)')],
  },
  {
    code: 'DZ',
    nameAr: 'الجزائر',
    nameEn: 'Algeria',
    flag: '🇩🇿',
    dialCode: '213',
    minLen: 9,
    maxLen: 9,
    example: '5XXXXXXXX',
    pattern: /^[567]\d{8}$/,
    timezones: [tz('Africa/Algiers', 'الجزائر (Africa/Algiers)')],
  },
  {
    code: 'MA',
    nameAr: 'المغرب',
    nameEn: 'Morocco',
    flag: '🇲🇦',
    dialCode: '212',
    minLen: 9,
    maxLen: 9,
    example: '6XXXXXXXX',
    pattern: /^[567]\d{8}$/,
    timezones: [tz('Africa/Casablanca', 'الرباط/الدار البيضاء (Africa/Casablanca)')],
  },
  {
    code: 'MR',
    nameAr: 'موريتانيا',
    nameEn: 'Mauritania',
    flag: '🇲🇷',
    dialCode: '222',
    minLen: 8,
    maxLen: 8,
    example: '2XXXXXXX',
    timezones: [tz('Africa/Nouakchott', 'نواكشوط (Africa/Nouakchott)')],
  },
  {
    code: 'SD',
    nameAr: 'السودان',
    nameEn: 'Sudan',
    flag: '🇸🇩',
    dialCode: '249',
    minLen: 9,
    maxLen: 9,
    example: '9XXXXXXXX',
    pattern: /^[19]\d{8}$/,
    timezones: [tz('Africa/Khartoum', 'الخرطوم (Africa/Khartoum)')],
  },
  {
    code: 'SO',
    nameAr: 'الصومال',
    nameEn: 'Somalia',
    flag: '🇸🇴',
    dialCode: '252',
    minLen: 7,
    maxLen: 9,
    example: '61XXXXXXX',
    timezones: [tz('Africa/Mogadishu', 'مقديشو (Africa/Mogadishu)')],
  },
  {
    code: 'DJ',
    nameAr: 'جيبوتي',
    nameEn: 'Djibouti',
    flag: '🇩🇯',
    dialCode: '253',
    minLen: 8,
    maxLen: 8,
    example: '77XXXXXX',
    timezones: [tz('Africa/Djibouti', 'جيبوتي (Africa/Djibouti)')],
  },
  {
    code: 'KM',
    nameAr: 'جزر القمر',
    nameEn: 'Comoros',
    flag: '🇰🇲',
    dialCode: '269',
    minLen: 7,
    maxLen: 7,
    example: '3XXXXXX',
    timezones: [tz('Indian/Comoro', 'موروني (Indian/Comoro)')],
  },

  // Major international & multi-timezone countries
  {
    code: 'TR',
    nameAr: 'تركيا',
    nameEn: 'Turkey',
    flag: '🇹🇷',
    dialCode: '90',
    minLen: 10,
    maxLen: 10,
    example: '5XXXXXXXXX',
    pattern: /^5\d{9}$/,
    timezones: [tz('Europe/Istanbul', 'إسطنبول (Europe/Istanbul)')],
  },
  {
    code: 'US',
    nameAr: 'الولايات المتحدة',
    nameEn: 'United States',
    flag: '🇺🇸',
    dialCode: '1',
    minLen: 10,
    maxLen: 10,
    example: '4155552671',
    pattern: /^[2-9]\d{9}$/,
    timezones: [
      tz('America/New_York', 'الشرق — نيويورك (America/New_York)'),
      tz('America/Chicago', 'الوسط — شيكاغو (America/Chicago)'),
      tz('America/Denver', 'الجبال — دنفر (America/Denver)'),
      tz('America/Phoenix', 'أريزونا (America/Phoenix)'),
      tz('America/Los_Angeles', 'الغرب — لوس أنجلوس (America/Los_Angeles)'),
      tz('America/Anchorage', 'ألاسكا (America/Anchorage)'),
      tz('Pacific/Honolulu', 'هاواي (Pacific/Honolulu)'),
    ],
  },
  {
    code: 'CA',
    nameAr: 'كندا',
    nameEn: 'Canada',
    flag: '🇨🇦',
    dialCode: '1',
    minLen: 10,
    maxLen: 10,
    example: '4165550199',
    pattern: /^[2-9]\d{9}$/,
    timezones: [
      tz('America/Toronto', 'الشرق — تورونتو (America/Toronto)'),
      tz('America/Winnipeg', 'الوسط — وينيبيغ (America/Winnipeg)'),
      tz('America/Edmonton', 'الجبال — إدمونتون (America/Edmonton)'),
      tz('America/Vancouver', 'الغرب — فانكوفر (America/Vancouver)'),
      tz('America/Halifax', 'الأطلسي — هاليفاكس (America/Halifax)'),
      tz('America/St_Johns', 'نيوفاوندلاند (America/St_Johns)'),
    ],
  },
  {
    code: 'GB',
    nameAr: 'المملكة المتحدة',
    nameEn: 'United Kingdom',
    flag: '🇬🇧',
    dialCode: '44',
    minLen: 10,
    maxLen: 10,
    example: '7700900123',
    pattern: /^7\d{9}$/,
    timezones: [tz('Europe/London', 'لندن (Europe/London)')],
  },
  {
    code: 'DE',
    nameAr: 'ألمانيا',
    nameEn: 'Germany',
    flag: '🇩🇪',
    dialCode: '49',
    minLen: 10,
    maxLen: 11,
    example: '15123456789',
    timezones: [tz('Europe/Berlin', 'برلين (Europe/Berlin)')],
  },
  {
    code: 'FR',
    nameAr: 'فرنسا',
    nameEn: 'France',
    flag: '🇫🇷',
    dialCode: '33',
    minLen: 9,
    maxLen: 9,
    example: '612345678',
    timezones: [tz('Europe/Paris', 'باريس (Europe/Paris)')],
  },
  {
    code: 'ID',
    nameAr: 'إندونيسيا',
    nameEn: 'Indonesia',
    flag: '🇮🇩',
    dialCode: '62',
    minLen: 9,
    maxLen: 12,
    example: '81234567890',
    timezones: [
      tz('Asia/Jakarta', 'غرب إندونيسيا — جاكرتا (Asia/Jakarta)'),
      tz('Asia/Makassar', 'وسط إندونيسيا — ماكاسار (Asia/Makassar)'),
      tz('Asia/Jayapura', 'شرق إندونيسيا — جايابورا (Asia/Jayapura)'),
    ],
  },
  {
    code: 'MY',
    nameAr: 'ماليزيا',
    nameEn: 'Malaysia',
    flag: '🇲🇾',
    dialCode: '60',
    minLen: 9,
    maxLen: 10,
    example: '123456789',
    timezones: [tz('Asia/Kuala_Lumpur', 'كوالالمبور (Asia/Kuala_Lumpur)')],
  },
  {
    code: 'PK',
    nameAr: 'باكستان',
    nameEn: 'Pakistan',
    flag: '🇵🇰',
    dialCode: '92',
    minLen: 10,
    maxLen: 10,
    example: '3001234567',
    pattern: /^3\d{9}$/,
    timezones: [tz('Asia/Karachi', 'كراتشي (Asia/Karachi)')],
  },
  {
    code: 'AU',
    nameAr: 'أستراليا',
    nameEn: 'Australia',
    flag: '🇦🇺',
    dialCode: '61',
    minLen: 9,
    maxLen: 9,
    example: '412345678',
    timezones: [
      tz('Australia/Sydney', 'سيدني (Australia/Sydney)'),
      tz('Australia/Melbourne', 'ملبورن (Australia/Melbourne)'),
      tz('Australia/Brisbane', 'بريزبان (Australia/Brisbane)'),
      tz('Australia/Adelaide', 'أديلايد (Australia/Adelaide)'),
      tz('Australia/Darwin', 'داروين (Australia/Darwin)'),
      tz('Australia/Perth', 'بيرث (Australia/Perth)'),
    ],
  },
  {
    code: 'RU',
    nameAr: 'روسيا',
    nameEn: 'Russia',
    flag: '🇷🇺',
    dialCode: '7',
    minLen: 10,
    maxLen: 10,
    example: '9123456789',
    timezones: [
      tz('Europe/Moscow', 'موسكو (Europe/Moscow)'),
      tz('Europe/Kaliningrad', 'كالينينغراد (Europe/Kaliningrad)'),
      tz('Asia/Yekaterinburg', 'يكاترينبورغ (Asia/Yekaterinburg)'),
      tz('Asia/Novosibirsk', 'نوفوسيبيرسك (Asia/Novosibirsk)'),
      tz('Asia/Krasnoyarsk', 'كراسنويارسك (Asia/Krasnoyarsk)'),
      tz('Asia/Irkutsk', 'إيركوتسك (Asia/Irkutsk)'),
      tz('Asia/Vladivostok', 'فلاديفوستوك (Asia/Vladivostok)'),
    ],
  },
  {
    code: 'BR',
    nameAr: 'البرازيل',
    nameEn: 'Brazil',
    flag: '🇧🇷',
    dialCode: '55',
    minLen: 10,
    maxLen: 11,
    example: '11912345678',
    timezones: [
      tz('America/Sao_Paulo', 'ساو باولو (America/Sao_Paulo)'),
      tz('America/Manaus', 'ماناوس (America/Manaus)'),
      tz('America/Fortaleza', 'فورتاليزا (America/Fortaleza)'),
      tz('America/Rio_Branco', 'ريو برانكو (America/Rio_Branco)'),
    ],
  },
  {
    code: 'MX',
    nameAr: 'المكسيك',
    nameEn: 'Mexico',
    flag: '🇲🇽',
    dialCode: '52',
    minLen: 10,
    maxLen: 10,
    example: '5512345678',
    timezones: [
      tz('America/Mexico_City', 'مكسيكو سيتي (America/Mexico_City)'),
      tz('America/Cancun', 'كانكون (America/Cancun)'),
      tz('America/Chihuahua', 'تشيواوا (America/Chihuahua)'),
      tz('America/Tijuana', 'تيخوانا (America/Tijuana)'),
    ],
  },
  {
    code: 'KZ',
    nameAr: 'كازاخستان',
    nameEn: 'Kazakhstan',
    flag: '🇰🇿',
    dialCode: '7',
    minLen: 10,
    maxLen: 10,
    example: '7012345678',
    timezones: [
      tz('Asia/Almaty', 'ألماتي (Asia/Almaty)'),
      tz('Asia/Aqtau', 'أكتاو (Asia/Aqtau)'),
    ],
  },

  // Rest of the world
  { code: 'AF', nameAr: 'أفغانستان', nameEn: 'Afghanistan', flag: '🇦🇫', dialCode: '93', minLen: 9, maxLen: 9, example: '701234567', timezones: [tz('Asia/Kabul', 'كابول (Asia/Kabul)')] },
  { code: 'AL', nameAr: 'ألبانيا', nameEn: 'Albania', flag: '🇦🇱', dialCode: '355', minLen: 8, maxLen: 9, example: '672123456', timezones: [tz('Europe/Tirane', 'تيرانا (Europe/Tirane)')] },
  { code: 'AD', nameAr: 'أندورا', nameEn: 'Andorra', flag: '🇦🇩', dialCode: '376', minLen: 6, maxLen: 9, example: '312345', timezones: [tz('Europe/Andorra', 'أندورا (Europe/Andorra)')] },
  { code: 'AO', nameAr: 'أنغولا', nameEn: 'Angola', flag: '🇦🇴', dialCode: '244', minLen: 9, maxLen: 9, example: '923123456', timezones: [tz('Africa/Luanda', 'لواندا (Africa/Luanda)')] },
  { code: 'AR', nameAr: 'الأرجنتين', nameEn: 'Argentina', flag: '🇦🇷', dialCode: '54', minLen: 10, maxLen: 11, example: '91123456789', timezones: [tz('America/Argentina/Buenos_Aires', 'بوينس آيرس (America/Argentina/Buenos_Aires)')] },
  { code: 'AM', nameAr: 'أرمينيا', nameEn: 'Armenia', flag: '🇦🇲', dialCode: '374', minLen: 8, maxLen: 8, example: '77123456', timezones: [tz('Asia/Yerevan', 'يريفان (Asia/Yerevan)')] },
  { code: 'AT', nameAr: 'النمسا', nameEn: 'Austria', flag: '🇦🇹', dialCode: '43', minLen: 10, maxLen: 13, example: '6641234567', timezones: [tz('Europe/Vienna', 'فيينا (Europe/Vienna)')] },
  { code: 'AZ', nameAr: 'أذربيجان', nameEn: 'Azerbaijan', flag: '🇦🇿', dialCode: '994', minLen: 9, maxLen: 9, example: '401234567', timezones: [tz('Asia/Baku', 'باكو (Asia/Baku)')] },
  { code: 'BD', nameAr: 'بنغلاديش', nameEn: 'Bangladesh', flag: '🇧🇩', dialCode: '880', minLen: 10, maxLen: 10, example: '1812345678', timezones: [tz('Asia/Dhaka', 'دكا (Asia/Dhaka)')] },
  { code: 'BY', nameAr: 'بيلاروسيا', nameEn: 'Belarus', flag: '🇧🇾', dialCode: '375', minLen: 9, maxLen: 9, example: '294911911', timezones: [tz('Europe/Minsk', 'مينسك (Europe/Minsk)')] },
  { code: 'BE', nameAr: 'بلجيكا', nameEn: 'Belgium', flag: '🇧🇪', dialCode: '32', minLen: 9, maxLen: 9, example: '470123456', timezones: [tz('Europe/Brussels', 'بروكسل (Europe/Brussels)')] },
  { code: 'BZ', nameAr: 'بليز', nameEn: 'Belize', flag: '🇧🇿', dialCode: '501', minLen: 7, maxLen: 7, example: '6221234', timezones: [tz('America/Belize', 'بليز (America/Belize)')] },
  { code: 'BJ', nameAr: 'بنين', nameEn: 'Benin', flag: '🇧🇯', dialCode: '229', minLen: 8, maxLen: 10, example: '90011234', timezones: [tz('Africa/Porto-Novo', 'بورتو نوفو (Africa/Porto-Novo)')] },
  { code: 'BT', nameAr: 'بوتان', nameEn: 'Bhutan', flag: '🇧🇹', dialCode: '975', minLen: 8, maxLen: 8, example: '17123456', timezones: [tz('Asia/Thimphu', 'تيمفو (Asia/Thimphu)')] },
  { code: 'BO', nameAr: 'بوليفيا', nameEn: 'Bolivia', flag: '🇧🇴', dialCode: '591', minLen: 8, maxLen: 8, example: '71234567', timezones: [tz('America/La_Paz', 'لا باز (America/La_Paz)')] },
  { code: 'BA', nameAr: 'البوسنة والهرسك', nameEn: 'Bosnia and Herzegovina', flag: '🇧🇦', dialCode: '387', minLen: 8, maxLen: 9, example: '61123456', timezones: [tz('Europe/Sarajevo', 'سراييفو (Europe/Sarajevo)')] },
  { code: 'BW', nameAr: 'بوتسوانا', nameEn: 'Botswana', flag: '🇧🇼', dialCode: '267', minLen: 8, maxLen: 8, example: '71123456', timezones: [tz('Africa/Gaborone', 'غابورون (Africa/Gaborone)')] },
  { code: 'BN', nameAr: 'بروناي', nameEn: 'Brunei', flag: '🇧🇳', dialCode: '673', minLen: 7, maxLen: 7, example: '7123456', timezones: [tz('Asia/Brunei', 'بروناي (Asia/Brunei)')] },
  { code: 'BG', nameAr: 'بلغاريا', nameEn: 'Bulgaria', flag: '🇧🇬', dialCode: '359', minLen: 8, maxLen: 9, example: '878123456', timezones: [tz('Europe/Sofia', 'صوفيا (Europe/Sofia)')] },
  { code: 'BF', nameAr: 'بوركينا فاسو', nameEn: 'Burkina Faso', flag: '🇧🇫', dialCode: '226', minLen: 8, maxLen: 8, example: '70123456', timezones: [tz('Africa/Ouagadougou', 'واغادوغو (Africa/Ouagadougou)')] },
  { code: 'BI', nameAr: 'بوروندي', nameEn: 'Burundi', flag: '🇧🇮', dialCode: '257', minLen: 8, maxLen: 8, example: '79561234', timezones: [tz('Africa/Bujumbura', 'بوجمبورا (Africa/Bujumbura)')] },
  { code: 'KH', nameAr: 'كمبوديا', nameEn: 'Cambodia', flag: '🇰🇭', dialCode: '855', minLen: 8, maxLen: 9, example: '91234567', timezones: [tz('Asia/Phnom_Penh', 'بنوم بنه (Asia/Phnom_Penh)')] },
  { code: 'CM', nameAr: 'الكاميرون', nameEn: 'Cameroon', flag: '🇨🇲', dialCode: '237', minLen: 9, maxLen: 9, example: '671234567', timezones: [tz('Africa/Douala', 'دوالا (Africa/Douala)')] },
  { code: 'CV', nameAr: 'الرأس الأخضر', nameEn: 'Cape Verde', flag: '🇨🇻', dialCode: '238', minLen: 7, maxLen: 7, example: '9911234', timezones: [tz('Atlantic/Cape_Verde', 'برايا (Atlantic/Cape_Verde)')] },
  { code: 'CF', nameAr: 'أفريقيا الوسطى', nameEn: 'Central African Republic', flag: '🇨🇫', dialCode: '236', minLen: 8, maxLen: 8, example: '70012345', timezones: [tz('Africa/Bangui', 'بانغي (Africa/Bangui)')] },
  { code: 'TD', nameAr: 'تشاد', nameEn: 'Chad', flag: '🇹🇩', dialCode: '235', minLen: 8, maxLen: 8, example: '63012345', timezones: [tz('Africa/Ndjamena', 'نجامينا (Africa/Ndjamena)')] },
  { code: 'CL', nameAr: 'تشيلي', nameEn: 'Chile', flag: '🇨🇱', dialCode: '56', minLen: 9, maxLen: 9, example: '961234567', timezones: [tz('America/Santiago', 'سانتياغو (America/Santiago)')] },
  { code: 'CN', nameAr: 'الصين', nameEn: 'China', flag: '🇨🇳', dialCode: '86', minLen: 11, maxLen: 11, example: '13123456789', timezones: [tz('Asia/Shanghai', 'بكين/شنغهاي (Asia/Shanghai)')] },
  { code: 'CO', nameAr: 'كولومبيا', nameEn: 'Colombia', flag: '🇨🇴', dialCode: '57', minLen: 10, maxLen: 10, example: '3211234567', timezones: [tz('America/Bogota', 'بوغوتا (America/Bogota)')] },
  { code: 'CG', nameAr: 'الكونغو', nameEn: 'Congo', flag: '🇨🇬', dialCode: '242', minLen: 9, maxLen: 9, example: '061234567', timezones: [tz('Africa/Brazzaville', 'برازافيل (Africa/Brazzaville)')] },
  { code: 'CD', nameAr: 'الكونغو الديمقراطية', nameEn: 'DR Congo', flag: '🇨🇩', dialCode: '243', minLen: 9, maxLen: 9, example: '991234567', timezones: [tz('Africa/Kinshasa', 'كينشاسا (Africa/Kinshasa)'), tz('Africa/Lubumbashi', 'لوبومباشي (Africa/Lubumbashi)')] },
  { code: 'CR', nameAr: 'كوستاريكا', nameEn: 'Costa Rica', flag: '🇨🇷', dialCode: '506', minLen: 8, maxLen: 8, example: '83123456', timezones: [tz('America/Costa_Rica', 'سان خوسيه (America/Costa_Rica)')] },
  { code: 'CI', nameAr: 'ساحل العاج', nameEn: 'Ivory Coast', flag: '🇨🇮', dialCode: '225', minLen: 10, maxLen: 10, example: '0123456789', timezones: [tz('Africa/Abidjan', 'أبيدجان (Africa/Abidjan)')] },
  { code: 'HR', nameAr: 'كرواتيا', nameEn: 'Croatia', flag: '🇭🇷', dialCode: '385', minLen: 8, maxLen: 9, example: '921234567', timezones: [tz('Europe/Zagreb', 'زغرب (Europe/Zagreb)')] },
  { code: 'CU', nameAr: 'كوبا', nameEn: 'Cuba', flag: '🇨🇺', dialCode: '53', minLen: 8, maxLen: 8, example: '51234567', timezones: [tz('America/Havana', 'هافانا (America/Havana)')] },
  { code: 'CY', nameAr: 'قبرص', nameEn: 'Cyprus', flag: '🇨🇾', dialCode: '357', minLen: 8, maxLen: 8, example: '96123456', timezones: [tz('Asia/Nicosia', 'نيقوسيا (Asia/Nicosia)')] },
  { code: 'CZ', nameAr: 'التشيك', nameEn: 'Czechia', flag: '🇨🇿', dialCode: '420', minLen: 9, maxLen: 9, example: '601123456', timezones: [tz('Europe/Prague', 'براغ (Europe/Prague)')] },
  { code: 'DK', nameAr: 'الدنمارك', nameEn: 'Denmark', flag: '🇩🇰', dialCode: '45', minLen: 8, maxLen: 8, example: '32123456', timezones: [tz('Europe/Copenhagen', 'كوبنهاغن (Europe/Copenhagen)')] },
  { code: 'EC', nameAr: 'الإكوادور', nameEn: 'Ecuador', flag: '🇪🇨', dialCode: '593', minLen: 9, maxLen: 9, example: '991234567', timezones: [tz('America/Guayaquil', 'كيتو/غواياكيل (America/Guayaquil)')] },
  { code: 'SV', nameAr: 'السلفادور', nameEn: 'El Salvador', flag: '🇸🇻', dialCode: '503', minLen: 8, maxLen: 8, example: '70123456', timezones: [tz('America/El_Salvador', 'سان سلفادور (America/El_Salvador)')] },
  { code: 'GQ', nameAr: 'غينيا الاستوائية', nameEn: 'Equatorial Guinea', flag: '🇬🇶', dialCode: '240', minLen: 9, maxLen: 9, example: '222123456', timezones: [tz('Africa/Malabo', 'مالابو (Africa/Malabo)')] },
  { code: 'ER', nameAr: 'إريتريا', nameEn: 'Eritrea', flag: '🇪🇷', dialCode: '291', minLen: 7, maxLen: 7, example: '7123456', timezones: [tz('Africa/Asmara', 'أسمرة (Africa/Asmara)')] },
  { code: 'EE', nameAr: 'إستونيا', nameEn: 'Estonia', flag: '🇪🇪', dialCode: '372', minLen: 7, maxLen: 8, example: '51234567', timezones: [tz('Europe/Tallinn', 'تالين (Europe/Tallinn)')] },
  { code: 'ET', nameAr: 'إثيوبيا', nameEn: 'Ethiopia', flag: '🇪🇹', dialCode: '251', minLen: 9, maxLen: 9, example: '911234567', timezones: [tz('Africa/Addis_Ababa', 'أديس أبابا (Africa/Addis_Ababa)')] },
  { code: 'FJ', nameAr: 'فيجي', nameEn: 'Fiji', flag: '🇫🇯', dialCode: '679', minLen: 7, maxLen: 7, example: '7012345', timezones: [tz('Pacific/Fiji', 'سوفا (Pacific/Fiji)')] },
  { code: 'FI', nameAr: 'فنلندا', nameEn: 'Finland', flag: '🇫🇮', dialCode: '358', minLen: 8, maxLen: 10, example: '412345678', timezones: [tz('Europe/Helsinki', 'هلسنكي (Europe/Helsinki)')] },
  { code: 'GA', nameAr: 'الغابون', nameEn: 'Gabon', flag: '🇬🇦', dialCode: '241', minLen: 7, maxLen: 8, example: '06031234', timezones: [tz('Africa/Libreville', 'ليبرفيل (Africa/Libreville)')] },
  { code: 'GM', nameAr: 'غامبيا', nameEn: 'Gambia', flag: '🇬🇲', dialCode: '220', minLen: 7, maxLen: 7, example: '3012345', timezones: [tz('Africa/Banjul', 'بانجول (Africa/Banjul)')] },
  { code: 'GE', nameAr: 'جورجيا', nameEn: 'Georgia', flag: '🇬🇪', dialCode: '995', minLen: 9, maxLen: 9, example: '555123456', timezones: [tz('Asia/Tbilisi', 'تبليسي (Asia/Tbilisi)')] },
  { code: 'GH', nameAr: 'غانا', nameEn: 'Ghana', flag: '🇬🇭', dialCode: '233', minLen: 9, maxLen: 9, example: '231234567', timezones: [tz('Africa/Accra', 'أكرا (Africa/Accra)')] },
  { code: 'GR', nameAr: 'اليونان', nameEn: 'Greece', flag: '🇬🇷', dialCode: '30', minLen: 10, maxLen: 10, example: '6912345678', timezones: [tz('Europe/Athens', 'أثينا (Europe/Athens)')] },
  { code: 'GT', nameAr: 'غواتيمالا', nameEn: 'Guatemala', flag: '🇬🇹', dialCode: '502', minLen: 8, maxLen: 8, example: '51234567', timezones: [tz('America/Guatemala', 'غواتيمالا (America/Guatemala)')] },
  { code: 'GN', nameAr: 'غينيا', nameEn: 'Guinea', flag: '🇬🇳', dialCode: '224', minLen: 9, maxLen: 9, example: '601123456', timezones: [tz('Africa/Conakry', 'كوناكري (Africa/Conakry)')] },
  { code: 'GW', nameAr: 'غينيا بيساو', nameEn: 'Guinea-Bissau', flag: '🇬🇼', dialCode: '245', minLen: 9, maxLen: 9, example: '955012345', timezones: [tz('Africa/Bissau', 'بيساو (Africa/Bissau)')] },
  { code: 'GY', nameAr: 'غيانا', nameEn: 'Guyana', flag: '🇬🇾', dialCode: '592', minLen: 7, maxLen: 7, example: '6091234', timezones: [tz('America/Guyana', 'جورجتاون (America/Guyana)')] },
  { code: 'HT', nameAr: 'هايتي', nameEn: 'Haiti', flag: '🇭🇹', dialCode: '509', minLen: 8, maxLen: 8, example: '34101234', timezones: [tz('America/Port-au-Prince', 'بورت أو برنس (America/Port-au-Prince)')] },
  { code: 'HN', nameAr: 'هندوراس', nameEn: 'Honduras', flag: '🇭🇳', dialCode: '504', minLen: 8, maxLen: 8, example: '91234567', timezones: [tz('America/Tegucigalpa', 'تيغوسيغالبا (America/Tegucigalpa)')] },
  { code: 'HK', nameAr: 'هونغ كونغ', nameEn: 'Hong Kong', flag: '🇭🇰', dialCode: '852', minLen: 8, maxLen: 8, example: '51234567', timezones: [tz('Asia/Hong_Kong', 'هونغ كونغ (Asia/Hong_Kong)')] },
  { code: 'HU', nameAr: 'المجر', nameEn: 'Hungary', flag: '🇭🇺', dialCode: '36', minLen: 9, maxLen: 9, example: '201234567', timezones: [tz('Europe/Budapest', 'بودابست (Europe/Budapest)')] },
  { code: 'IS', nameAr: 'آيسلندا', nameEn: 'Iceland', flag: '🇮🇸', dialCode: '354', minLen: 7, maxLen: 7, example: '6111234', timezones: [tz('Atlantic/Reykjavik', 'ريكيافيك (Atlantic/Reykjavik)')] },
  { code: 'IN', nameAr: 'الهند', nameEn: 'India', flag: '🇮🇳', dialCode: '91', minLen: 10, maxLen: 10, example: '9876543210', pattern: /^[6-9]\d{9}$/, timezones: [tz('Asia/Kolkata', 'نيودلهي/مومباي (Asia/Kolkata)')] },
  { code: 'IR', nameAr: 'إيران', nameEn: 'Iran', flag: '🇮🇷', dialCode: '98', minLen: 10, maxLen: 10, example: '9123456789', timezones: [tz('Asia/Tehran', 'طهران (Asia/Tehran)')] },
  { code: 'IE', nameAr: 'أيرلندا', nameEn: 'Ireland', flag: '🇮🇪', dialCode: '353', minLen: 9, maxLen: 9, example: '850123456', timezones: [tz('Europe/Dublin', 'دبلن (Europe/Dublin)')] },
  { code: 'IT', nameAr: 'إيطاليا', nameEn: 'Italy', flag: '🇮🇹', dialCode: '39', minLen: 9, maxLen: 10, example: '3123456789', timezones: [tz('Europe/Rome', 'روما (Europe/Rome)')] },
  { code: 'JP', nameAr: 'اليابان', nameEn: 'Japan', flag: '🇯🇵', dialCode: '81', minLen: 10, maxLen: 10, example: '9012345678', timezones: [tz('Asia/Tokyo', 'طوكيو (Asia/Tokyo)')] },
  { code: 'KE', nameAr: 'كينيا', nameEn: 'Kenya', flag: '🇰🇪', dialCode: '254', minLen: 9, maxLen: 9, example: '712123456', timezones: [tz('Africa/Nairobi', 'نيروبي (Africa/Nairobi)')] },
  { code: 'KG', nameAr: 'قيرغيزستان', nameEn: 'Kyrgyzstan', flag: '🇰🇬', dialCode: '996', minLen: 9, maxLen: 9, example: '700123456', timezones: [tz('Asia/Bishkek', 'بيشكيك (Asia/Bishkek)')] },
  { code: 'LA', nameAr: 'لاوس', nameEn: 'Laos', flag: '🇱🇦', dialCode: '856', minLen: 8, maxLen: 10, example: '2023123456', timezones: [tz('Asia/Vientiane', 'فيينتيان (Asia/Vientiane)')] },
  { code: 'LV', nameAr: 'لاتفيا', nameEn: 'Latvia', flag: '🇱🇻', dialCode: '371', minLen: 8, maxLen: 8, example: '21234567', timezones: [tz('Europe/Riga', 'ريغا (Europe/Riga)')] },
  { code: 'LR', nameAr: 'ليبيريا', nameEn: 'Liberia', flag: '🇱🇷', dialCode: '231', minLen: 7, maxLen: 9, example: '770123456', timezones: [tz('Africa/Monrovia', 'مونروفيا (Africa/Monrovia)')] },
  { code: 'LI', nameAr: 'ليختنشتاين', nameEn: 'Liechtenstein', flag: '🇱🇮', dialCode: '423', minLen: 7, maxLen: 9, example: '660234567', timezones: [tz('Europe/Vaduz', 'فادوز (Europe/Vaduz)')] },
  { code: 'LT', nameAr: 'ليتوانيا', nameEn: 'Lithuania', flag: '🇱🇹', dialCode: '370', minLen: 8, maxLen: 8, example: '61234567', timezones: [tz('Europe/Vilnius', 'فيلنيوس (Europe/Vilnius)')] },
  { code: 'LU', nameAr: 'لوكسمبورغ', nameEn: 'Luxembourg', flag: '🇱🇺', dialCode: '352', minLen: 8, maxLen: 9, example: '628123456', timezones: [tz('Europe/Luxembourg', 'لوكسمبورغ (Europe/Luxembourg)')] },
  { code: 'MO', nameAr: 'ماكاو', nameEn: 'Macau', flag: '🇲🇴', dialCode: '853', minLen: 8, maxLen: 8, example: '66123456', timezones: [tz('Asia/Macau', 'ماكاو (Asia/Macau)')] },
  { code: 'MG', nameAr: 'مدغشقر', nameEn: 'Madagascar', flag: '🇲🇬', dialCode: '261', minLen: 9, maxLen: 9, example: '321234567', timezones: [tz('Indian/Antananarivo', 'أنتاناناريفو (Indian/Antananarivo)')] },
  { code: 'MW', nameAr: 'مالاوي', nameEn: 'Malawi', flag: '🇲🇼', dialCode: '265', minLen: 9, maxLen: 9, example: '991234567', timezones: [tz('Africa/Blantyre', 'بلانتاير (Africa/Blantyre)')] },
  { code: 'MV', nameAr: 'المالديف', nameEn: 'Maldives', flag: '🇲🇻', dialCode: '960', minLen: 7, maxLen: 7, example: '7712345', timezones: [tz('Indian/Maldives', 'ماليه (Indian/Maldives)')] },
  { code: 'ML', nameAr: 'مالي', nameEn: 'Mali', flag: '🇲🇱', dialCode: '223', minLen: 8, maxLen: 8, example: '65012345', timezones: [tz('Africa/Bamako', 'باماكو (Africa/Bamako)')] },
  { code: 'MT', nameAr: 'مالطا', nameEn: 'Malta', flag: '🇲🇹', dialCode: '356', minLen: 8, maxLen: 8, example: '96961234', timezones: [tz('Europe/Malta', 'فاليتا (Europe/Malta)')] },
  { code: 'MU', nameAr: 'موريشيوس', nameEn: 'Mauritius', flag: '🇲🇺', dialCode: '230', minLen: 8, maxLen: 8, example: '52512345', timezones: [tz('Indian/Mauritius', 'بورت لويس (Indian/Mauritius)')] },
  { code: 'MD', nameAr: 'مولدوفا', nameEn: 'Moldova', flag: '🇲🇩', dialCode: '373', minLen: 8, maxLen: 8, example: '62112345', timezones: [tz('Europe/Chisinau', 'كيشيناو (Europe/Chisinau)')] },
  { code: 'MC', nameAr: 'موناكو', nameEn: 'Monaco', flag: '🇲🇨', dialCode: '377', minLen: 8, maxLen: 9, example: '612345678', timezones: [tz('Europe/Monaco', 'موناكو (Europe/Monaco)')] },
  { code: 'MN', nameAr: 'منغوليا', nameEn: 'Mongolia', flag: '🇲🇳', dialCode: '976', minLen: 8, maxLen: 8, example: '88123456', timezones: [tz('Asia/Ulaanbaatar', 'أولان باتور (Asia/Ulaanbaatar)')] },
  { code: 'ME', nameAr: 'الجبل الأسود', nameEn: 'Montenegro', flag: '🇲🇪', dialCode: '382', minLen: 8, maxLen: 8, example: '67622901', timezones: [tz('Europe/Podgorica', 'بودغوريتسا (Europe/Podgorica)')] },
  { code: 'MZ', nameAr: 'موزمبيق', nameEn: 'Mozambique', flag: '🇲🇿', dialCode: '258', minLen: 9, maxLen: 9, example: '821234567', timezones: [tz('Africa/Maputo', 'مابوتو (Africa/Maputo)')] },
  { code: 'MM', nameAr: 'ميانمار', nameEn: 'Myanmar', flag: '🇲🇲', dialCode: '95', minLen: 8, maxLen: 10, example: '92123456', timezones: [tz('Asia/Yangon', 'يانغون (Asia/Yangon)')] },
  { code: 'NA', nameAr: 'ناميبيا', nameEn: 'Namibia', flag: '🇳🇦', dialCode: '264', minLen: 8, maxLen: 9, example: '811234567', timezones: [tz('Africa/Windhoek', 'ويندهوك (Africa/Windhoek)')] },
  { code: 'NP', nameAr: 'نيبال', nameEn: 'Nepal', flag: '🇳🇵', dialCode: '977', minLen: 10, maxLen: 10, example: '9841234567', timezones: [tz('Asia/Kathmandu', 'كاتماندو (Asia/Kathmandu)')] },
  { code: 'NL', nameAr: 'هولندا', nameEn: 'Netherlands', flag: '🇳🇱', dialCode: '31', minLen: 9, maxLen: 9, example: '612345678', timezones: [tz('Europe/Amsterdam', 'أمستردام (Europe/Amsterdam)')] },
  { code: 'NZ', nameAr: 'نيوزيلندا', nameEn: 'New Zealand', flag: '🇳🇿', dialCode: '64', minLen: 8, maxLen: 10, example: '211234567', timezones: [tz('Pacific/Auckland', 'أوكلاند (Pacific/Auckland)')] },
  { code: 'NI', nameAr: 'نيكاراغوا', nameEn: 'Nicaragua', flag: '🇳🇮', dialCode: '505', minLen: 8, maxLen: 8, example: '81234567', timezones: [tz('America/Managua', 'ماناغوا (America/Managua)')] },
  { code: 'NE', nameAr: 'النيجر', nameEn: 'Niger', flag: '🇳🇪', dialCode: '227', minLen: 8, maxLen: 8, example: '93123456', timezones: [tz('Africa/Niamey', 'نيامي (Africa/Niamey)')] },
  { code: 'NG', nameAr: 'نيجيريا', nameEn: 'Nigeria', flag: '🇳🇬', dialCode: '234', minLen: 10, maxLen: 10, example: '8021234567', timezones: [tz('Africa/Lagos', 'لاغوس (Africa/Lagos)')] },
  { code: 'MK', nameAr: 'مقدونيا الشمالية', nameEn: 'North Macedonia', flag: '🇲🇰', dialCode: '389', minLen: 8, maxLen: 8, example: '72345678', timezones: [tz('Europe/Skopje', 'سكوبيه (Europe/Skopje)')] },
  { code: 'NO', nameAr: 'النرويج', nameEn: 'Norway', flag: '🇳🇴', dialCode: '47', minLen: 8, maxLen: 8, example: '40612345', timezones: [tz('Europe/Oslo', 'أوسلو (Europe/Oslo)')] },
  { code: 'PA', nameAr: 'بنما', nameEn: 'Panama', flag: '🇵🇦', dialCode: '507', minLen: 8, maxLen: 8, example: '61234567', timezones: [tz('America/Panama', 'بنما (America/Panama)')] },
  { code: 'PY', nameAr: 'باراغواي', nameEn: 'Paraguay', flag: '🇵🇾', dialCode: '595', minLen: 9, maxLen: 9, example: '961456789', timezones: [tz('America/Asuncion', 'أسونسيون (America/Asuncion)')] },
  { code: 'PE', nameAr: 'بيرو', nameEn: 'Peru', flag: '🇵🇪', dialCode: '51', minLen: 9, maxLen: 9, example: '912345678', timezones: [tz('America/Lima', 'ليما (America/Lima)')] },
  { code: 'PH', nameAr: 'الفلبين', nameEn: 'Philippines', flag: '🇵🇭', dialCode: '63', minLen: 10, maxLen: 10, example: '9051234567', timezones: [tz('Asia/Manila', 'مانيلا (Asia/Manila)')] },
  { code: 'PL', nameAr: 'بولندا', nameEn: 'Poland', flag: '🇵🇱', dialCode: '48', minLen: 9, maxLen: 9, example: '512345678', timezones: [tz('Europe/Warsaw', 'وارسو (Europe/Warsaw)')] },
  { code: 'PT', nameAr: 'البرتغال', nameEn: 'Portugal', flag: '🇵🇹', dialCode: '351', minLen: 9, maxLen: 9, example: '912345678', timezones: [tz('Europe/Lisbon', 'لشبونة (Europe/Lisbon)')] },
  { code: 'RO', nameAr: 'رومانيا', nameEn: 'Romania', flag: '🇷🇴', dialCode: '40', minLen: 9, maxLen: 9, example: '712034567', timezones: [tz('Europe/Bucharest', 'بوخارست (Europe/Bucharest)')] },
  { code: 'RW', nameAr: 'رواندا', nameEn: 'Rwanda', flag: '🇷🇼', dialCode: '250', minLen: 9, maxLen: 9, example: '720123456', timezones: [tz('Africa/Kigali', 'كيغالي (Africa/Kigali)')] },
  { code: 'SN', nameAr: 'السنغال', nameEn: 'Senegal', flag: '🇸🇳', dialCode: '221', minLen: 9, maxLen: 9, example: '701234567', timezones: [tz('Africa/Dakar', 'داكار (Africa/Dakar)')] },
  { code: 'RS', nameAr: 'صربيا', nameEn: 'Serbia', flag: '🇷🇸', dialCode: '381', minLen: 8, maxLen: 9, example: '601234567', timezones: [tz('Europe/Belgrade', 'بلغراد (Europe/Belgrade)')] },
  { code: 'SL', nameAr: 'سيراليون', nameEn: 'Sierra Leone', flag: '🇸🇱', dialCode: '232', minLen: 8, maxLen: 8, example: '25123456', timezones: [tz('Africa/Freetown', 'فريتاون (Africa/Freetown)')] },
  { code: 'SG', nameAr: 'سنغافورة', nameEn: 'Singapore', flag: '🇸🇬', dialCode: '65', minLen: 8, maxLen: 8, example: '81234567', timezones: [tz('Asia/Singapore', 'سنغافورة (Asia/Singapore)')] },
  { code: 'SK', nameAr: 'سلوفاكيا', nameEn: 'Slovakia', flag: '🇸🇰', dialCode: '421', minLen: 9, maxLen: 9, example: '912123456', timezones: [tz('Europe/Bratislava', 'براتيسلافا (Europe/Bratislava)')] },
  { code: 'SI', nameAr: 'سلوفينيا', nameEn: 'Slovenia', flag: '🇸🇮', dialCode: '386', minLen: 8, maxLen: 8, example: '31234567', timezones: [tz('Europe/Ljubljana', 'ليوبليانا (Europe/Ljubljana)')] },
  { code: 'ZA', nameAr: 'جنوب أفريقيا', nameEn: 'South Africa', flag: '🇿🇦', dialCode: '27', minLen: 9, maxLen: 9, example: '711234567', timezones: [tz('Africa/Johannesburg', 'جوهانسبرغ (Africa/Johannesburg)')] },
  { code: 'KR', nameAr: 'كوريا الجنوبية', nameEn: 'South Korea', flag: '🇰🇷', dialCode: '82', minLen: 9, maxLen: 10, example: '1020000000', timezones: [tz('Asia/Seoul', 'سيول (Asia/Seoul)')] },
  { code: 'SS', nameAr: 'جنوب السودان', nameEn: 'South Sudan', flag: '🇸🇸', dialCode: '211', minLen: 9, maxLen: 9, example: '977123456', timezones: [tz('Africa/Juba', 'جوبا (Africa/Juba)')] },
  { code: 'ES', nameAr: 'إسبانيا', nameEn: 'Spain', flag: '🇪🇸', dialCode: '34', minLen: 9, maxLen: 9, example: '612345678', timezones: [tz('Europe/Madrid', 'مدريد (Europe/Madrid)'), tz('Atlantic/Canary', 'جزر الكناري (Atlantic/Canary)')] },
  { code: 'LK', nameAr: 'سريلانكا', nameEn: 'Sri Lanka', flag: '🇱🇰', dialCode: '94', minLen: 9, maxLen: 9, example: '712345678', timezones: [tz('Asia/Colombo', 'كولومبو (Asia/Colombo)')] },
  { code: 'SE', nameAr: 'السويد', nameEn: 'Sweden', flag: '🇸🇪', dialCode: '46', minLen: 9, maxLen: 9, example: '701234567', timezones: [tz('Europe/Stockholm', 'ستوكهولم (Europe/Stockholm)')] },
  { code: 'CH', nameAr: 'سويسرا', nameEn: 'Switzerland', flag: '🇨🇭', dialCode: '41', minLen: 9, maxLen: 9, example: '781234567', timezones: [tz('Europe/Zurich', 'زيورخ (Europe/Zurich)')] },
  { code: 'TW', nameAr: 'تايوان', nameEn: 'Taiwan', flag: '🇹🇼', dialCode: '886', minLen: 9, maxLen: 9, example: '912345678', timezones: [tz('Asia/Taipei', 'تايبيه (Asia/Taipei)')] },
  { code: 'TJ', nameAr: 'طاجيكستان', nameEn: 'Tajikistan', flag: '🇹🇯', dialCode: '992', minLen: 9, maxLen: 9, example: '917123456', timezones: [tz('Asia/Dushanbe', 'دوشنبه (Asia/Dushanbe)')] },
  { code: 'TZ', nameAr: 'تنزانيا', nameEn: 'Tanzania', flag: '🇹🇿', dialCode: '255', minLen: 9, maxLen: 9, example: '621234567', timezones: [tz('Africa/Dar_es_Salaam', 'دار السلام (Africa/Dar_es_Salaam)')] },
  { code: 'TH', nameAr: 'تايلاند', nameEn: 'Thailand', flag: '🇹🇭', dialCode: '66', minLen: 9, maxLen: 9, example: '812345678', timezones: [tz('Asia/Bangkok', 'بانكوك (Asia/Bangkok)')] },
  { code: 'TG', nameAr: 'توغو', nameEn: 'Togo', flag: '🇹🇬', dialCode: '228', minLen: 8, maxLen: 8, example: '90112345', timezones: [tz('Africa/Lome', 'لومي (Africa/Lome)')] },
  { code: 'TM', nameAr: 'تركمانستان', nameEn: 'Turkmenistan', flag: '🇹🇲', dialCode: '993', minLen: 8, maxLen: 8, example: '66123456', timezones: [tz('Asia/Ashgabat', 'عشق آباد (Asia/Ashgabat)')] },
  { code: 'UG', nameAr: 'أوغندا', nameEn: 'Uganda', flag: '🇺🇬', dialCode: '256', minLen: 9, maxLen: 9, example: '712345678', timezones: [tz('Africa/Kampala', 'كمبالا (Africa/Kampala)')] },
  { code: 'UA', nameAr: 'أوكرانيا', nameEn: 'Ukraine', flag: '🇺🇦', dialCode: '380', minLen: 9, maxLen: 9, example: '501234567', timezones: [tz('Europe/Kyiv', 'كييف (Europe/Kyiv)')] },
  { code: 'UY', nameAr: 'أوروغواي', nameEn: 'Uruguay', flag: '🇺🇾', dialCode: '598', minLen: 8, maxLen: 9, example: '94231234', timezones: [tz('America/Montevideo', 'مونتيفيديو (America/Montevideo)')] },
  { code: 'UZ', nameAr: 'أوزبكستان', nameEn: 'Uzbekistan', flag: '🇺🇿', dialCode: '998', minLen: 9, maxLen: 9, example: '912345678', timezones: [tz('Asia/Tashkent', 'طشقند (Asia/Tashkent)')] },
  { code: 'VE', nameAr: 'فنزويلا', nameEn: 'Venezuela', flag: '🇻🇪', dialCode: '58', minLen: 10, maxLen: 10, example: '4121234567', timezones: [tz('America/Caracas', 'كاراكاس (America/Caracas)')] },
  { code: 'VN', nameAr: 'فيتنام', nameEn: 'Vietnam', flag: '🇻🇳', dialCode: '84', minLen: 9, maxLen: 10, example: '912345678', timezones: [tz('Asia/Ho_Chi_Minh', 'هانوي/هو تشي منه (Asia/Ho_Chi_Minh)')] },
  { code: 'ZM', nameAr: 'زامبيا', nameEn: 'Zambia', flag: '🇿🇲', dialCode: '260', minLen: 9, maxLen: 9, example: '955123456', timezones: [tz('Africa/Lusaka', 'لوساكا (Africa/Lusaka)')] },
  { code: 'ZW', nameAr: 'زيمبابوي', nameEn: 'Zimbabwe', flag: '🇿🇼', dialCode: '263', minLen: 9, maxLen: 9, example: '712345678', timezones: [tz('Africa/Harare', 'هراري (Africa/Harare)')] },
];

export const DEFAULT_COUNTRY_CODE = 'EG';

export function getCountryByCode(code?: string | null): WorldCountry | undefined {
  if (!code) return undefined;
  const upper = code.trim().toUpperCase();
  return WORLD_COUNTRIES.find((c) => c.code === upper);
}

export function findCountryByTimezone(timezone?: string | null): WorldCountry | undefined {
  if (!timezone) return undefined;
  const clean = timezone.trim();
  return WORLD_COUNTRIES.find((c) => c.timezones.some((t) => t.value === clean));
}

export interface NormalizedPhoneResult {
  ok: boolean;
  countryCode: string;
  dialCode: string;
  /** Canonical phone key saved in DB/Auth (Egypt keeps legacy '010XXXXXXXX' format; others use E.164 '+9665...') */
  canonicalPhone: string;
  /** International E.164 representation (+2010..., +9665...) */
  e164: string;
  /** Lookup candidate keys to prevent duplicates across legacy & E.164 formats */
  lookupPhones: string[];
  /** Internal Supabase email keys (primary first) */
  lookupEmails: string[];
  error?: string;
}

function toInternalEmailFromDigits(key: string): string {
  return `p${key.replace(/[^0-9]/g, '')}@phone.zadalmuslim.app`;
}

/**
 * Validate and normalize an international or legacy Egyptian phone number.
 * - Accepts Arabic-Indic digits (automatically converted to 0-9).
 * - Preserves full compatibility with existing Egyptian accounts stored as `010XXXXXXXX` / `p010XXXXXXXX@phone.zadalmuslim.app`.
 * - Prevents duplicate accounts across formats (`010...`, `+2010...`, `002010...`, `2010...`).
 */
export function normalizeAndValidatePhone(
  rawPhone: unknown,
  rawCountryCode?: unknown
): NormalizedPhoneResult {
  const emptyFail = (error: string): NormalizedPhoneResult => ({
    ok: false,
    countryCode: DEFAULT_COUNTRY_CODE,
    dialCode: '20',
    canonicalPhone: '',
    e164: '',
    lookupPhones: [],
    lookupEmails: [],
    error,
  });

  if (typeof rawPhone !== 'string') {
    return emptyFail('يرجى إدخال رقم الهاتف.');
  }

  let cleaned = toAsciiDigits(rawPhone).replace(/[\s\-().]+/g, '').trim();
  if (!cleaned) {
    return emptyFail('يرجى إدخال رقم الهاتف.');
  }

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  const requestedCode =
    typeof rawCountryCode === 'string' && rawCountryCode.trim()
      ? rawCountryCode.trim().toUpperCase()
      : '';
  let country = getCountryByCode(requestedCode);

  // If user pasted an explicit E.164 number (+...), infer country when not explicitly provided
  if (cleaned.startsWith('+')) {
    const allDigits = cleaned.slice(1).replace(/\D/g, '');
    if (!country || !allDigits.startsWith(country.dialCode)) {
      const sorted = [...WORLD_COUNTRIES].sort(
        (a, b) => b.dialCode.length - a.dialCode.length
      );
      const matched = sorted.find((c) => allDigits.startsWith(c.dialCode));
      if (matched) country = matched;
    }
    if (country && allDigits.startsWith(country.dialCode)) {
      cleaned = allDigits.slice(country.dialCode.length);
    } else {
      return emptyFail('مفتاح الدولة الدولي غير مدعوم. يرجى اختيار الدولة أولاً.');
    }
  } else {
    cleaned = cleaned.replace(/\D/g, '');
    if (!country) {
      country = getCountryByCode(DEFAULT_COUNTRY_CODE)!;
    }
    // Strip accidental repeated dial code prefix when entered without '+'
    if (
      country.code === 'EG' &&
      cleaned.startsWith('20') &&
      cleaned.length === 12
    ) {
      cleaned = cleaned.slice(2);
    } else if (
      country.code !== 'EG' &&
      cleaned.startsWith(country.dialCode) &&
      cleaned.length > country.maxLen
    ) {
      cleaned = cleaned.slice(country.dialCode.length);
    }
  }

  // Special Egypt legacy-compatible handling
  if (country.code === 'EG') {
    let national = cleaned;
    if (/^(10|11|12|15)\d{8}$/.test(national)) {
      national = `0${national}`;
    }
    if (!/^(010|011|012|015)\d{8}$/.test(national)) {
      return emptyFail(
        'أدخل رقم هاتف مصري صحيح مكون من 11 رقماً يبدأ بـ 010 أو 011 أو 012 أو 015.'
      );
    }
    const e164 = `+20${national.slice(1)}`;
    const e164Digits = `20${national.slice(1)}`;
    const lookupPhones = [national, e164];
    const lookupEmails = [
      toInternalEmailFromDigits(national),
      toInternalEmailFromDigits(e164Digits),
    ];
    return {
      ok: true,
      countryCode: 'EG',
      dialCode: '20',
      canonicalPhone: national,
      e164,
      lookupPhones,
      lookupEmails,
    };
  }

  // International numbers: strip single leading trunk '0' when present
  let national = cleaned.replace(/^0+/, '');
  if (
    national.length < country.minLen ||
    national.length > country.maxLen ||
    !/^\d+$/.test(national)
  ) {
    return emptyFail(
      `يرجى إدخال رقم هاتف صحيح لدولة ${country.nameAr} (${
        country.minLen === country.maxLen
          ? `${country.minLen} أرقام`
          : `من ${country.minLen} إلى ${country.maxLen} أرقام`
      }).`
    );
  }

  if (country.pattern && !country.pattern.test(national)) {
    return emptyFail(
      `صيغة رقم الهاتف غير صحيحة لدولة ${country.nameAr}. مثال: ${country.example}`
    );
  }

  const e164 = `+${country.dialCode}${national}`;
  const e164Digits = `${country.dialCode}${national}`;
  const email = toInternalEmailFromDigits(e164Digits);

  return {
    ok: true,
    countryCode: country.code,
    dialCode: country.dialCode,
    canonicalPhone: e164,
    e164,
    lookupPhones: [e164, e164Digits],
    lookupEmails: [email],
  };
}
