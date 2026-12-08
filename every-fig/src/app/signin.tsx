// Open a tree saved under an email, with a 6-digit code sent to it.
import { router } from 'expo-router';
import React, { useState } from 'react';
import { ErrorText, Field, Para, Screen, TextLink } from '../components/Screen';
import { InkButton } from '../components/ui';
import { useTree } from '../data/TreeProvider';

export default function SignInScreen() {
  const { tree, mode, startSignIn, finishSignIn } = useTree();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Open your tree">
      {mode === 'local' ? (
        <Para>Local mode keeps one tree on this device, so there is nothing to sign in to.</Para>
      ) : (
        <>
          <Para soft>Enter the email your tree is saved under. We'll send you a 6-digit code.</Para>
          {tree && (
            <Para testID="signin-warning">
              The tree on this device ({tree.profile.displayName}'s, {tree.segments.length} entries) isn't saved under an email. Opening another
              tree replaces it here, and it can't be brought back. Save it first in Account if you want to keep it.
            </Para>
          )}
          {!sent ? (
            <>
              <Field
                testID="signin-email"
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                placeholder="you@example.com"
              />
              <InkButton
                testID="signin-send"
                label="Send me a code"
                disabled={!email.trim()}
                busy={busy}
                onPress={() => run(async () => {
                  await startSignIn(email);
                  setSent(true);
                })}
              />
            </>
          ) : (
            <>
              <Para soft>We sent a code to {email.trim()}.</Para>
              <Field
                testID="signin-code"
                label="Code"
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="123456"
              />
              <InkButton
                testID="signin-confirm"
                label="Open my tree"
                disabled={code.replace(/\D/g, '').length < 6}
                busy={busy}
                onPress={() => run(async () => {
                  await finishSignIn(email, code);
                  router.replace('/');
                })}
              />
              <TextLink label="Use a different email" onPress={() => setSent(false)} />
            </>
          )}
          <ErrorText>{error}</ErrorText>
        </>
      )}
    </Screen>
  );
}
