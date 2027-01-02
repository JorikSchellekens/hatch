// The body of a talk: as high as what is in it, with its end in sight. On home a short one stands above the field
// and rides on the keyboard with it; a long one takes the whole sheet, and then its end stays above the keyboard.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useKeyboardInset } from '@hatch/kit';
import { First } from '../PageSlot';
import { useRoom } from '../room';
import { go, useSheetHeight } from '../state';
import { NavContext } from './nav';

/** A page this much of the room or less stands above the field. */
const SHORT = 0.5;

export function Stack({ children }: { children: React.ReactNode }) {
  return React.useContext(NavContext) ? <View style={styles.stack}>{children}</View> : <OnHome>{children}</OnHome>;
}

function OnHome({ children }: { children: React.ReactNode }) {
  const room = useRoom();
  const stands = useSheetHeight();
  const [kb, probe] = useKeyboardInset('talk');
  const [size, setSize] = React.useState(0);
  const long = size > (room.rest - room.full) * SHORT;
  React.useEffect(() => {
    if (long && stands === 'half') go('full');
  }, [long, stands]);
  return (
    <>
      <First>
        <View style={styles.stack} onLayout={(e) => setSize(e.nativeEvent.layout.height)}>{children}</View>
      </First>
      {/* More than the first part, or the page would have none (PageSlot). */}
      <View style={{ height: stands === 'full' && kb ? Math.max(1, kb - (room.height - room.rest) + 56) : 1 }}>{probe}</View>
    </>
  );
}

const styles = StyleSheet.create({ stack: { gap: 12 } });
