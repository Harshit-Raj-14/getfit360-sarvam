// The terms and conditions, in one place. Like the privacy policy, they are served as a web
// page at /terms and as data to the app, which shows them in the "agree" panel at the end of
// onboarding and on its own Terms screen.
//
// When the wording changes in a way that matters, change TERMS_VERSION too: it is saved with
// each user's agreement, so it is known which text they agreed to.
// It is a careful draft, not legal advice: have it read by someone qualified before launch.

import { CONTACT_EMAIL, legalPageHtml, OPERATOR, PolicySection } from './privacyPolicy';

/** The day the wording last changed. Kept with each user's agreement as the version they accepted. */
export const TERMS_VERSION = '2026-10-22';

export interface Terms {
  app: string;
  operator: string;
  contactEmail: string | null;
  updated: string;
  /** The few points that matter most, shown above the full text in the app. */
  inShort: string[];
  sections: PolicySection[];
}

export function terms(): Terms {
  const operator = OPERATOR;
  const contact = CONTACT_EMAIL;
  const reach = contact ? `write to us at ${contact}` : 'write to us at the support address on our app store page';

  return {
    app: 'GetFit 360',
    operator,
    contactEmail: contact,
    updated: TERMS_VERSION,
    inShort: [
      'You must be 18 or older to use GetFit 360.',
      'GetFit 360 is not medical advice. Its calories, nutrients and targets are estimates. Check with a doctor before a big change to your diet, especially if you are pregnant or have a health condition.',
      'Food read from a photo, your voice or a barcode can be wrong. Check what is logged.',
      'Be kind in the community, and post only what you have the right to share.',
      'Your information is handled as the Privacy Policy describes. It is never sold.',
    ],
    sections: [
      {
        title: 'About these terms',
        paragraphs: [
          `These terms are an agreement between you and ${operator} about using the GetFit 360 app and its website. By creating an account you agree to them and to our Privacy Policy. If you do not agree, please do not use GetFit 360.`,
        ],
      },
      {
        title: 'Who can use GetFit 360',
        paragraphs: [
          'You must be 18 or older. You agree that the details you give us, including your date of birth, are true, and that you will keep your account to yourself.',
          'You are responsible for what happens in your account. Keep your email, phone and Google sign-in secure, and tell us if you think someone else has used your account.',
        ],
      },
      {
        title: 'Not medical advice',
        paragraphs: [
          'GetFit 360 helps you keep track of what you eat and do. It is not a medical device and does not diagnose, treat, cure or prevent any illness.',
          'Calories, nutrients, targets, food ratings, burned calories and suggestions are estimates worked out from general formulas and food data. They can be wrong for you.',
          'Talk to a doctor or a qualified dietitian before a big change to your diet or exercise, and especially if you are pregnant or breastfeeding, have diabetes, a heart, kidney or eating condition, or take regular medicine. Never ignore medical advice because of something in the app.',
        ],
      },
      {
        title: 'Food read by AI and food data',
        paragraphs: [
          'When you log a meal from a photo, your voice, a menu or a barcode, an AI service and public food databases suggest the foods and their nutrition. They can get foods, portions and numbers wrong. Check what is logged before you rely on it, especially for allergies.',
          'Allergy and health warnings in the app are a help, not a guarantee. Always read the label and ask when eating out.',
        ],
      },
      {
        title: 'Dietitians',
        paragraphs: [
          'If you connect with a dietitian in GetFit 360, they can see your diary, progress and profile, and send you plans and messages, until you disconnect. Dietitians are independent professionals, not our staff. Their advice is theirs, and any arrangement or payment between you and them is between you and them.',
          'You can disconnect from a dietitian at any time from your profile.',
        ],
      },
      {
        title: 'The community and what you post',
        paragraphs: ['You keep the rights to the photos, words and reports you post. You let us show them to the people you share them with, for as long as they are up.'],
        points: [
          'Post only what you have the right to share, and nothing about someone else without their agreement.',
          'No abuse, hate, harassment, nudity, spam, or selling and advertising.',
          'No unsafe diet advice, such as extreme fasting, or promoting eating disorders, drugs or supplements as cures.',
          'We may remove posts, and suspend or close accounts, that break these rules.',
        ],
      },
      {
        title: 'Using the app fairly',
        paragraphs: [],
        points: [
          'Do not try to break, overload or get around the security of the app, or reach other people’s information.',
          'Do not copy the food database or other content in bulk, or use automated tools to do so.',
          'Do not use GetFit 360 for anything unlawful.',
        ],
      },
      {
        title: 'The app itself',
        paragraphs: [
          'We keep improving GetFit 360, so features may change, and some may be added or removed. We try to keep it running, but cannot promise it will always be available or free of faults.',
          'The app, its design and its food ratings belong to us or the people we license them from. You may use them only to use the app.',
        ],
      },
      {
        title: 'Our responsibility',
        paragraphs: [
          'GetFit 360 is provided as it is. As far as the law allows, we are not responsible for any loss that comes from relying on estimates or suggestions in the app, from food or advice you choose to follow, or from the app being unavailable. Nothing in these terms takes away rights you have by law as a consumer.',
        ],
      },
      {
        title: 'Ending your account',
        paragraphs: [
          `You can stop using GetFit 360 at any time. To have your account and its information erased, ${reach}.`,
          'We may suspend or close an account that breaks these terms, or if the law requires it. Where we can, we will tell you why.',
        ],
      },
      {
        title: 'Changes, law and contact',
        paragraphs: [
          'If these terms change in a way that matters, we will tell you in the app before the change takes effect, and may ask you to agree again. The date at the top shows when they last changed.',
          'These terms are governed by the laws of India.',
          contact ? `Questions: ${contact}.` : 'Questions: use the support address on our app store page.',
        ],
      },
    ],
  };
}

/** The terms as a plain web page: readable on a phone, no scripts, nothing loaded from elsewhere. */
export function termsHtml(): string {
  const t = terms();
  return legalPageHtml(`${t.app} terms and conditions`, t);
}
