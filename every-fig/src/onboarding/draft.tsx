import React, { createContext, useContext, useMemo, useState } from 'react';

/** Answers collected across the onboarding screens; saved in one go at the end. */
interface Draft {
  name: string;
  choices: string[];
  trying: string;
  setName(v: string): void;
  setChoices(v: string[]): void;
  setTrying(v: string): void;
}

const DraftContext = createContext<Draft | null>(null);

export function OnboardingDraftProvider({ children }: { children: React.ReactNode }) {
  const [name, setName] = useState('');
  const [choices, setChoices] = useState<string[]>([]);
  const [trying, setTrying] = useState('');
  const value = useMemo(() => ({ name, choices, trying, setName, setChoices, setTrying }), [name, choices, trying]);
  return <DraftContext.Provider value={value}>{children}</DraftContext.Provider>;
}

export function useDraft(): Draft {
  const d = useContext(DraftContext);
  if (!d) throw new Error('useDraft must be used inside onboarding');
  return d;
}
