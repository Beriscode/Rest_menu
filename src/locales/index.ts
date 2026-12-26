import { en } from './en';
import { am } from './am';
import { om } from './om';
import { sw } from './sw';
import { ar } from './ar';
import { fr } from './fr';
import { es } from './es';
import { SupportedLanguage, TranslationSchema } from './types';

export * from './types';

export const TRANSLATIONS: Record<SupportedLanguage, TranslationSchema> = {
  en,
  am,
  om,
  sw,
  ar,
  fr,
  es,
};
