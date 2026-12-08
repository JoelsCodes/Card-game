// Terms of use and privacy policy (also the public URLs for the store listings on the web build).
import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { Para, Screen, Section } from '../../components/Screen';
import { LEGAL_UPDATED, PRIVACY, TERMS } from '../../legal';

export default function LegalScreen() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const d = doc === 'privacy' ? PRIVACY : TERMS;
  return (
    <Screen title={d.title}>
      <Para soft>Last updated {LEGAL_UPDATED}</Para>
      <Para>{d.intro}</Para>
      {d.sections.map((s) => (
        <Section key={s.heading} title={s.heading}>
          {s.paragraphs.flatMap((p, i) =>
            // "• a; • b" paragraphs become one line per point.
            p.startsWith('•')
              ? p
                  .split(/\s*•\s*/)
                  .filter(Boolean)
                  .map((x, j) => <Para key={`${i}-${j}`}>{`•  ${x.replace(/;\s*$/, '')}`}</Para>)
              : [<Para key={i}>{p}</Para>],
          )}
        </Section>
      ))}
    </Screen>
  );
}
