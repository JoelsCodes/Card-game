// Your account: save the tree under an email (6-digit code), sign out, review (moderators),
// the terms and privacy policy, and deleting the account.
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Confirm, DangerLink } from '../components/Confirm';
import { ErrorText, Field, Para, Screen, Section, TextLink } from '../components/Screen';
import { InkButton } from '../components/ui';
import { useTree } from '../data/TreeProvider';
import { colors } from '../theme';
import type { Account } from '../types';

export default function AccountScreen() {
  const { tree, mode, account, startLinkEmail, finishLinkEmail, signOut, deleteAccount } = useTree();
  const [acc, setAcc] = useState<Account | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'signout' | 'delete' | null>(null);
  const [typed, setTyped] = useState('');

  const refresh = useCallback(async () => {
    try {
      setAcc(await account());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [account]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const online = mode === 'supabase';
  const saved = !!acc?.email;

  return (
    <Screen title="Your account" back="Tree">
      {!acc && !error ? <ActivityIndicator color={colors.ink} /> : null}

      <Section title="Where your tree is kept">
        {!online ? (
          <Para testID="account-status">Local mode: your tree is kept only on this device. Nothing is sent anywhere.</Para>
        ) : saved ? (
          <Para testID="account-status">Saved under {acc!.email}. Sign in with that email to open it on another device.</Para>
        ) : (
          <>
            <Para testID="account-status">
              Only on this device so far. Save it under your email so you can open it on a new phone, or after reinstalling.
            </Para>
            {!codeSent ? (
              <>
                <Field
                  testID="link-email"
                  label="Your email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  placeholder="you@example.com"
                />
                <InkButton
                  testID="link-send"
                  label="Send me a code"
                  disabled={!email.trim()}
                  busy={busy === 'send'}
                  onPress={() => run('send', async () => {
                    await startLinkEmail(email);
                    setCodeSent(true);
                  })}
                />
              </>
            ) : (
              <>
                <Para soft>We sent a 6-digit code to {email.trim()}. It can take a minute.</Para>
                <Field
                  testID="link-code"
                  label="Code"
                  value={code}
                  onChangeText={setCode}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  maxLength={8}
                  placeholder="123456"
                />
                <InkButton
                  testID="link-confirm"
                  label="Save my tree"
                  disabled={code.replace(/\D/g, '').length < 6}
                  busy={busy === 'confirm'}
                  onPress={() => run('confirm', async () => {
                    await finishLinkEmail(email, code);
                    setCodeSent(false);
                    setCode('');
                    await refresh();
                  })}
                />
                <TextLink label="Use a different email" onPress={() => setCodeSent(false)} />
              </>
            )}
            <TextLink testID="open-other" label="Open a tree saved under another email" onPress={() => router.push('/signin')} />
          </>
        )}
        <ErrorText>{error}</ErrorText>
      </Section>

      {acc?.isModerator && (
        <Section title="Moderation">
          <TextLink testID="open-review" label="Review reported posts" onPress={() => router.push('/review')} />
        </Section>
      )}

      <Section title="The fine print">
        <TextLink testID="open-terms" label="Terms of use" onPress={() => router.push('/legal/terms')} />
        <TextLink testID="open-privacy" label="Privacy policy" onPress={() => router.push('/legal/privacy')} />
      </Section>

      <Section>
        {saved && confirm !== 'signout' && <TextLink testID="sign-out" label="Sign out" onPress={() => setConfirm('signout')} />}
        {confirm === 'signout' && (
          <Confirm
            testID="sign-out-confirm"
            message={`Sign out on this device? Your tree stays saved under ${acc?.email}.`}
            confirmLabel="Sign out"
            busy={busy === 'signout'}
            onCancel={() => setConfirm(null)}
            onConfirm={() => run('signout', async () => {
              await signOut();
              router.replace('/');
            })}
          />
        )}
        {confirm !== 'delete' && (
          <DangerLink testID="delete-account" label="Delete my account" onPress={() => { setTyped(''); setConfirm('delete'); }} />
        )}
        {confirm === 'delete' && (
          <Confirm
            testID="delete-account-confirm"
            message={`This deletes ${tree ? `${tree.profile.displayName}'s tree, its ${tree.segments.length} entries,` : 'your tree,'} your photos and everything you shared, for good. It cannot be undone. Type DELETE to confirm.`}
            confirmLabel="Delete everything"
            disabled={typed.trim().toUpperCase() !== 'DELETE'}
            busy={busy === 'delete'}
            onCancel={() => setConfirm(null)}
            onConfirm={() => run('delete', async () => {
              await deleteAccount();
              router.replace('/');
            })}
          >
            <Field testID="delete-type" label="Type DELETE" value={typed} onChangeText={setTyped} autoCapitalize="characters" />
          </Confirm>
        )}
      </Section>
      <View style={{ height: 20 }} />
    </Screen>
  );
}
