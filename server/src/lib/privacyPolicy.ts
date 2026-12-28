// The privacy policy, in one place. It is served as a web page at /privacy (the address
// given to Google Play) and as data to the app, which shows the same text on its own
// privacy screen. Google requires the two to be the same policy.
//
// It describes what the app does today. When a feature starts collecting something new,
// or a new outside service is added, this text has to change with it, and `UPDATED` too.
// It is a careful draft, not legal advice: have it read by someone qualified before launch.

/** The day the wording last changed. Kept with each user's agreement as the version they accepted. */
export const PRIVACY_VERSION = '2026-12-25';

/** Who runs the app, as named in the policy. It should match the developer name on the Play account. */
export const OPERATOR = 'GetFit 360';

/** Where privacy questions and erasure requests go: a real inbox someone reads, or null for none yet. */
export const CONTACT_EMAIL: string | null = null;

export interface PolicySection {
  title: string;
  /** Plain paragraphs, then an optional list. */
  paragraphs: string[];
  points?: string[];
}

export interface PrivacyPolicy {
  app: string;
  operator: string;
  contactEmail: string | null;
  updated: string;
  sections: PolicySection[];
}

export function privacyPolicy(): PrivacyPolicy {
  const operator = OPERATOR;
  const contact = CONTACT_EMAIL;
  const writeTo = contact ? `write to us at ${contact}` : 'write to us at the support address on our app store page';

  return {
    app: 'GetFit 360',
    operator,
    contactEmail: contact,
    updated: PRIVACY_VERSION,
    sections: [
      {
        title: 'Who we are',
        paragraphs: [
          `GetFit 360 is an app for tracking what you eat, the calories you burn and your progress towards a goal. It is run by ${operator}. This policy explains what information the app collects, why, who it is shared with, and the choices you have.`,
          'GetFit 360 is not a medical device. It does not diagnose, treat, cure or prevent any medical condition, and its numbers are estimates.',
        ],
      },
      {
        title: 'What we collect',
        paragraphs: ['We collect only what the app needs to do its job:'],
        points: [
          'Account details: the email address or phone number you sign in with, and your name and Google account ID if you sign in with Google.',
          'Profile: your name, date of birth, sex, height, activity level, diet preference, units and time zone. These are used to work out your calorie and nutrient targets.',
          'What you log: meals and foods, water, weight, goals, meal plans, and the activities and calories you add.',
          'Steps, if you turn on step counting: your daily step count, read from the motion sensor on iPhone, and on Android from the record Google Play services keeps on your phone of its own step sensor (or, where that is not available, from Health Connect). On Android that record starts when you turn step counting on, stays on your phone, and is read by the app when you open it. We read steps only. We do not read any other health data and we do not write to Health Connect.',
          'Location, if you track a run: your location while a run is being tracked, to draw its route and measure distance, time and pace. Location is not collected at any other time.',
          'Meal photos and voice: a photo you take of a meal or a menu is sent to be read once and is not kept on our servers. What you say when logging by voice, or when speaking a message to your dietitian, is recorded and sent to be turned into text; the recording is not kept on our servers. If you record a voice for the coach to answer in, that recording stays on your phone, is sent to Sarvam AI only while the coach answers, and is not kept on our servers. You can remove it at any time in Profile.',
          'Device details: a notification token, if you allow notifications, and basic technical logs (time, address, errors) that keep the service running and secure.',
        ],
      },
      {
        title: 'How we use it',
        paragraphs: ['Your information is used to give you the app, and for nothing else:'],
        points: [
          'To show your diary, totals, targets and progress.',
          'Steps are used to estimate the calories you burn walking and to add them to your day. That is their only use.',
          'Run locations are used to show the route, distance, time and pace of that run, and to make the picture you can choose to share.',
          'To send the reminders and reports you switch on.',
          'To keep accounts secure and to find and fix faults.',
        ],
      },
      {
        title: 'What we never do',
        paragraphs: [],
        points: [
          'We do not sell your information.',
          'We do not use your health, fitness or location information for advertising, and we do not give it to advertisers or data brokers.',
          'We do not use it to decide on credit, insurance or employment.',
          'People do not read your health or fitness information, unless you ask us for help with it, it is needed for security or to fix a fault, or the law requires it.',
        ],
      },
      {
        title: 'Who it is shared with',
        paragraphs: [
          'We use a small number of companies to run the app. They receive only what they need for their part, and may use it only to provide that service to us:',
        ],
        points: [
          'Database and file hosting (Supabase), where your account and logs are stored.',
          'An AI service (Sarvam AI, in India), which receives the meal description, photo or voice recording you send, and the food names you search for, returns the foods it found, and speaks the answer of the coach. For that answer it also gets the calories and protein you have left for the day. It is not sent your name, contact details, steps or location.',
          'A map service (Mapbox), if you choose the map look for a run picture. Our server asks it for a map of the area of the run. It is not told who you are.',
          'Google, if you sign in with Google.',
          'Email and text-message services, to send your sign-in codes and the reports you ask for.',
          'A notification service (Expo and your phone maker), to deliver notifications.',
          'A public food database (Open Food Facts), which receives only the barcode you scan.',
        ],
        // Sharing a picture is the user's own act, through the phone's share sheet.
      },
      {
        title: 'What you share yourself',
        paragraphs: [
          'When you share your day or a run as a picture, your phone sends it to the app you pick. A run picture shows the shape of your route and, with the map look, the streets around it. Think about whether a route that starts at your home is something you want to post.',
        ],
      },
      {
        title: 'Where it is kept and how it is protected',
        paragraphs: [
          'Your information is stored on servers run by our hosting providers, which may be in a country other than yours. It is encrypted while it travels between your phone and our servers and while it is stored. Access is limited to what running the service needs.',
          'Meal photos you keep in the diary, and runs waiting to be sent, are stored on your phone.',
        ],
      },
      {
        title: 'How long we keep it',
        paragraphs: [
          'We keep your information for as long as you have an account. Meals, foods, plans, runs and other entries you delete are removed straight away.',
          `To have your account and everything in it erased, ${writeTo} from the email address or phone number on the account. We do this within 30 days, except for records the law requires us to keep.`,
        ],
      },
      {
        title: 'Your choices',
        paragraphs: [],
        points: [
          'Steps: turn step counting off in the app at any time, which also stops your phone recording steps for the app. You can also remove the permission in your phone settings, under Physical activity, or in Health Connect (Android), or in Settings, under Motion & Fitness (iPhone). The app keeps working without it.',
          'Location: remove the permission in your phone settings. You can still add a run by hand.',
          'Camera, microphone and notifications: each is asked for only when you use that feature, and can be removed in your phone settings.',
          `Your information: you can see and correct it in the app. To get a copy, or to have it erased, ${writeTo}.`,
        ],
      },
      {
        title: 'Children',
        paragraphs: ['GetFit 360 is for adults only. You must be 18 or older to use it, and we do not knowingly collect information from anyone under 18. If you believe someone under 18 is using GetFit 360, contact us and we will delete their account.'],
      },
      {
        title: 'Changes and contact',
        paragraphs: [
          'If this policy changes in a way that matters, we will tell you in the app before the change takes effect. The date at the top shows when it was last changed.',
          contact ? `Questions or requests: ${contact}.` : 'Questions or requests: use the support address on our app store page.',
        ],
      },
    ],
  };
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The policy as a plain web page: readable on a phone, no scripts, nothing loaded from elsewhere. */
export function privacyPolicyHtml(): string {
  const p = privacyPolicy();
  return legalPageHtml(`${p.app} privacy policy`, p);
}

/** A legal text (this policy, the terms) as a plain web page. */
export function legalPageHtml(heading: string, p: { operator: string; updated: string; sections: PolicySection[] }): string {
  const body = p.sections
    .map(
      s =>
        `<h2>${escape(s.title)}</h2>` +
        s.paragraphs.map(t => `<p>${escape(t)}</p>`).join('') +
        (s.points ? `<ul>${s.points.map(t => `<li>${escape(t)}</li>`).join('')}</ul>` : ''),
    )
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(heading)}</title>
<style>
  body { font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #14201b; background: #f6f5f1; margin: 0; }
  main { max-width: 720px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 28px; line-height: 1.2; margin: 0 0 4px; }
  h2 { font-size: 19px; margin: 32px 0 8px; }
  p, li { margin: 0 0 10px; }
  ul { padding-left: 22px; margin: 0; }
  .meta { color: #69736e; margin: 0 0 24px; }
</style>
</head>
<body>
<main>
<h1>${escape(heading)}</h1>
<p class="meta">${escape(p.operator)} · Last updated ${escape(p.updated)}</p>
${body}
</main>
</body>
</html>`;
}
