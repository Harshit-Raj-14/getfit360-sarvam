// Opens the app's privacy screen when Android asks why the app wants health data.
//
// Health Connect's permission screen has a "privacy policy" link. Tapping it starts the app
// with a special request (ACTION_SHOW_PERMISSIONS_RATIONALE up to Android 13,
// VIEW_PERMISSION_USAGE from Android 14) that carries no address, so the app would just
// open on its home screen. Google requires the privacy policy to be shown instead.
// This turns that request into an ordinary link to getfit360://privacy, which the router
// opens like any other link. The react-native-health-connect plugin declares the requests
// in the manifest; this only decides what they show.

const { withMainActivity, createRunOncePlugin } = require('@expo/config-plugins');

const TAG = 'health-privacy-link';

const IMPORTS = ['android.content.Intent', 'android.net.Uri'];

const methods = scheme => `
  // @generated begin ${TAG}
  /** A request to explain the app's use of health data becomes a link to its privacy screen. */
  private fun privacyLink(intent: Intent?): Intent? {
    if (intent == null) return null
    val action = intent.action
    if (action == "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE" || action == "android.intent.action.VIEW_PERMISSION_USAGE") {
      intent.action = Intent.ACTION_VIEW
      intent.data = Uri.parse("${scheme}://privacy")
    }
    return intent
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(privacyLink(intent) ?: intent)
  }
  // @generated end ${TAG}
`;

function withHealthPrivacyLink(config) {
  const scheme = Array.isArray(config.scheme) ? config.scheme[0] : config.scheme;
  if (!scheme) throw new Error('withHealthPrivacyLink: set "scheme" in app.json');

  return withMainActivity(config, mod => {
    if (mod.modResults.language !== 'kt') throw new Error('withHealthPrivacyLink: MainActivity is not Kotlin');
    let src = mod.modResults.contents;
    if (src.includes(`@generated begin ${TAG}`)) return mod;
    if (/override\s+fun\s+onNewIntent/.test(src)) throw new Error('withHealthPrivacyLink: MainActivity already has onNewIntent');

    for (const name of IMPORTS) {
      if (!src.includes(`import ${name}`)) src = src.replace(/^(package .*\n)/m, `$1\nimport ${name}`);
    }

    // Before the app starts up, so the link is what it opens with.
    const onCreate = /(override\s+fun\s+onCreate\s*\([^)]*\)\s*\{\n)/;
    if (!onCreate.test(src)) throw new Error('withHealthPrivacyLink: could not find onCreate in MainActivity');
    src = src.replace(onCreate, `$1    privacyLink(intent)\n`);

    // The new methods go just inside the end of the class.
    const end = src.lastIndexOf('}');
    src = `${src.slice(0, end)}${methods(scheme)}${src.slice(end)}`;

    mod.modResults.contents = src;
    return mod;
  });
}

module.exports = createRunOncePlugin(withHealthPrivacyLink, 'with-health-privacy-link', '1.0.0');
