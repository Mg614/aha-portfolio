import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { copy, isLocale, type Locale } from './locale';

const storageKey = 'aha.locale';
const LanguageContext = createContext({ locale: 'en' as Locale, selectLocale: (_locale: Locale) => {} });

export function useLanguage() {
  const preference = useContext(LanguageContext);
  return { ...preference, t: copy[preference.locale] };
}

export function LanguagePreference({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>();
  const writes = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(storageKey)
      .catch(() => null)
      .then(value => {
        if (active) setLocale(isLocale(value) ? value : 'en');
      });
    return () => { active = false; };
  }, []);

  if (!locale) return null;
  return (
    <LanguageContext.Provider value={{
      locale,
      selectLocale(next) {
        setLocale(next);
        writes.current = writes.current.then(() => AsyncStorage.setItem(storageKey, next))
          .catch(() => { console.warn('Aha could not save the language preference.'); });
      },
    }}>
      {children}
    </LanguageContext.Provider>
  );
}
