import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHatchUi } from '../ui/useHatchUi';
import { FIELD, SHEET, fieldHeight } from './motion';

/** The room for a sheet on this screen: its top edge at Full, and the field's at rest. */
export function useRoom() {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const ui = useHatchUi();
  return { width, height, fontScale, full: insets.top + SHEET.gap, rest: height - insets.bottom - FIELD.gap - fieldHeight(ui.bar.size, fontScale) };
}
