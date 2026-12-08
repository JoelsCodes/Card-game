// Entry point. On web, Skia needs CanvasKit (WebAssembly) loaded before any screen renders.
import { Platform } from 'react-native';

if (Platform.OS === 'web') {
  const { LoadSkiaWeb } = require('@shopify/react-native-skia/lib/module/web');
  LoadSkiaWeb({ locateFile: (file: string) => `/${file}` }).then(() => require('expo-router/entry'));
} else {
  require('expo-router/entry');
}
