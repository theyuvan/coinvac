// Not used by the app (only expo-router's drawer needs it). Excluded from Android
// autolinking because its codegen paths exceed the Windows 260-char limit.
module.exports = {
  dependencies: {
    'react-native-gesture-handler': { platforms: { android: null } },
  },
}
