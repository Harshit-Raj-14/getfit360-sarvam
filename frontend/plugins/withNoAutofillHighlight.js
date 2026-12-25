// Stops Android tinting a text box yellow when its text came from autofill.
//
// Android marks every field filled by its autofill service with a yellow overlay. That
// includes pasting an email from the keyboard's suggestion strip, so the sign-in box turned
// yellow and clashed with the app's own colours. The app's fields show their state with their
// own border, so the overlay is made transparent for the whole app. Autofill itself still works.

const { AndroidConfig, createRunOncePlugin, withAndroidStyles } = require('@expo/config-plugins');

function withNoAutofillHighlight(config) {
  return withAndroidStyles(config, mod => {
    mod.modResults = AndroidConfig.Styles.assignStylesValue(mod.modResults, {
      add: true,
      name: 'android:autofilledHighlight',
      value: '@android:color/transparent',
      // The setting exists from Android 8 (API 26); older versions have no overlay to remove.
      targetApi: '26',
      parent: AndroidConfig.Styles.getAppThemeGroup(),
    });
    return mod;
  });
}

module.exports = createRunOncePlugin(withNoAutofillHighlight, 'no-autofill-highlight', '1.0.0');
