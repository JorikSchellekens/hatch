// A picture that goes with the words. The person picks it each time (Android's own picker, which needs no permission);
// it is made smaller here and put in the .hatch/ folder of the app the words are for, where Claude looks at it.
import React from 'react';
import { Image, Pressable, StyleSheet } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageFormat, Skia } from '@shopify/react-native-skia';
import HatchRuntime from '../../../modules/hatch-runtime';
import { writeHatchFile } from '../runtime/hatchFiles';
import { S } from '../strings';

export type Picture = { uri: string; base64: string };

/** The longer side, in pixels. */
const LONGEST = 1568;
const QUALITY = 82;

/** Null: none was chosen. */
export async function choosePicture(): Promise<Picture | null | 'failed'> {
  try {
    const got = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const chosen = got.canceled ? null : got.assets[0];
    if (!chosen) return null;
    const full = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(chosen.uri));
    if (!full) return 'failed';
    const k = Math.min(1, LONGEST / Math.max(full.width(), full.height()));
    const [w, h] = [Math.round(full.width() * k), Math.round(full.height() * k)];
    const surface = Skia.Surface.Make(w, h);
    if (!surface) return 'failed';
    surface.getCanvas().drawImageRect(full, Skia.XYWHRect(0, 0, full.width(), full.height()), Skia.XYWHRect(0, 0, w, h), Skia.Paint());
    surface.flush();
    return { uri: chosen.uri, base64: surface.makeImageSnapshot().encodeToBase64(ImageFormat.JPEG, QUALITY) };
  } catch {
    return 'failed';
  }
}

/** Puts it with the app; its name there, for the request. Undefined when it could not be written. */
export function sendPicture(appId: string, picture: Picture): string | undefined {
  const name = `pictures/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  return writeHatchFile('HatchPictures', appId, name, picture.base64, true) ? name : undefined;
}

export const pictureUri = (appId: string, name: string) => `file://${HatchRuntime.paths().apps}/${appId}/.hatch/${name}`;

/** In the field, in the mark's place. A tap takes it away. */
export function PictureLead({ picture, onRemove }: { picture: Picture; onRemove(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={S.fieldPictureOff} hitSlop={8} onPress={onRemove}>
      <Image source={{ uri: picture.uri }} style={styles.lead} />
    </Pressable>
  );
}

const styles = StyleSheet.create({ lead: { width: 36, height: 36, borderRadius: 12, marginLeft: -8 } });
