// Cards that depend on something only the owner can switch on (notification
// access for another app's messages, usage access, location...) never render
// nothing: they say what is missing in one calm row, with Allow (2026-12-08,
// S22: a WhatsApp card on home was simply invisible without notification
// access). The check is Android's, through HatchRules (RuleAccess.kt), and it
// is checked again whenever Hatch comes back to the front, so the row goes
// away on its own once the owner allowed it in Settings.
//
//   <NeedsAccess kind="notificationAccess" what="WhatsApp messages">
//     <Messages />
//   </NeedsAccess>
import React from 'react';
import { AppState, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { useTheme } from './theme';
import { Button, Text } from './components';
import { Icon } from './extra';
import { ALLOW, accessLine, type AccessKind } from './accessLine';

type Native = { has(kind: string): boolean; openSettings(kind: string): boolean };
let native: Native | null | undefined;
function rules(): Native | null {
  if (native === undefined) native = requireOptionalNativeModule<Native>('HatchRules');
  return native;
}

function check(kind: AccessKind): boolean {
  const n = rules();
  if (!n) return false;
  try {
    return n.has(kind);
  } catch {
    return false;
  }
}

/** Whether the phone allows `kind` now (checked again when Hatch comes back to the front), and a way to ask. */
export function useAccess(kind: AccessKind): { allowed: boolean; allow(): void } {
  const [allowed, setAllowed] = React.useState(() => check(kind));
  React.useEffect(() => {
    setAllowed(check(kind));
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setAllowed(check(kind)));
    return () => sub.remove();
  }, [kind]);
  const allow = React.useCallback(() => {
    try {
      rules()?.openSettings(kind);
    } catch {}
  }, [kind]);
  return { allowed, allow };
}

/**
 * Shows `children` when the phone allows `kind`; otherwise one calm row:
 * "Allow notification access to show WhatsApp messages here" and Allow.
 * `compact` drops the icon, for small home cards.
 */
export function NeedsAccess({ kind, what, children, compact }: { kind: AccessKind; what?: string; children?: React.ReactNode; compact?: boolean }) {
  const t = useTheme();
  const { allowed, allow } = useAccess(kind);
  if (allowed) return <>{children}</>;
  return (
    <View testID="hatch-needs-access" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingVertical: t.space.sm }}>
      {compact ? null : <Icon name="lock-open-outline" color="onSurfaceVariant" />}
      <Text color="onSurfaceVariant" style={{ flex: 1 }}>
        {accessLine(kind, what)}
      </Text>
      <Button title={ALLOW} variant="tonal" onPress={allow} />
    </View>
  );
}
