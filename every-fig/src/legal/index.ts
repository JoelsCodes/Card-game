/**
 * Terms of use and privacy policy shown in the app (Account > Terms / Privacy) and at /legal/terms
 * and /legal/privacy on the web build, which can serve as the store listing URLs.
 *
 * DRAFTS: have them reviewed for your jurisdiction before release. Set who runs the app and how to
 * reach them with EXPO_PUBLIC_OPERATOR_NAME and EXPO_PUBLIC_SUPPORT_EMAIL. Bump TERMS_VERSION when
 * the terms change in a way people must agree to again (they are asked before their next share).
 */
export const TERMS_VERSION = '2026-12';
export const LEGAL_UPDATED = '8 December 2026';
export const OPERATOR = process.env.EXPO_PUBLIC_OPERATOR_NAME?.trim() || 'the Every Fig team';
export const CONTACT = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim() || '[contact email not set: EXPO_PUBLIC_SUPPORT_EMAIL]';
export const MIN_AGE = 13;

export interface LegalDoc {
  title: string;
  intro: string;
  sections: { heading: string; paragraphs: string[] }[];
}

export const TERMS: LegalDoc = {
  title: 'Terms of use',
  intro: `Every Fig is run by ${OPERATOR}. By using it you agree to these terms. Please read the community rules: they apply to everything you share.`,
  sections: [
    {
      heading: 'Who can use Every Fig',
      paragraphs: [
        `You must be at least ${MIN_AGE}, or older if the law where you live sets a higher age for using apps like this one without a parent's consent.`,
      ],
    },
    {
      heading: 'Your account',
      paragraphs: [
        'When you start, your tree is kept under an account tied to this device. Save it under your email to keep it if you lose or replace the device; without an email, a lost device means a lost tree.',
        'Keep your email account safe: anyone who can read your email can open your tree.',
      ],
    },
    {
      heading: 'Your content',
      paragraphs: [
        'What you write and the photos you add stay yours. You let us store them and show them to you, and, for what you choose to share, show it to other people in the app. That permission ends when you delete the content or your account.',
        'Only share what you have the right to share, and photos of other people only with their permission.',
      ],
    },
    {
      heading: 'Community rules',
      paragraphs: [
        'There is no place in Every Fig for objectionable content or abusive people. Do not share anything that:',
        '• harasses, bullies, threatens or demeans anyone; • promotes hate against people for who they are; • is sexual, or sexualises anyone under 18 in any way; • shows or encourages violence, self-harm or suicide; • is illegal, or helps someone break the law; • is spam, scams or advertising; • reveals someone else\'s private information; • you do not have the rights to.',
        'Everything you share is checked automatically before anyone else sees it. Anyone can report a post or block its owner. We review reports within 24 hours, remove posts that break these rules, and stop people who break them from sharing or using Every Fig.',
      ],
    },
    {
      heading: 'Ending',
      paragraphs: [
        'You can delete your account and everything in it at any time (Account > Delete my account). We may suspend sharing, or an account, that breaks these terms.',
      ],
    },
    {
      heading: 'No guarantees',
      paragraphs: [
        'Every Fig is provided as it is. We work to keep it running and your tree safe, but cannot promise it will always be available or free of errors. To the extent the law allows, we are not liable for indirect losses or for content other people share.',
      ],
    },
    {
      heading: 'Changes',
      paragraphs: [
        'If we change these terms in a way that matters, we will tell you in the app and ask you to agree again before you next share.',
      ],
    },
    { heading: 'Contact', paragraphs: [`Questions, or something we should look at: ${CONTACT}.`] },
  ],
};

export const PRIVACY: LegalDoc = {
  title: 'Privacy policy',
  intro: `This explains what Every Fig keeps about you, who can see it, and how to delete it. Every Fig is run by ${OPERATOR}. There are no ads, no tracking across other apps or sites, and we never sell your data.`,
  sections: [
    {
      heading: 'What we keep',
      paragraphs: [
        '• The name you give. • Your tree: paths, entries (their names, any text you write, and photos you add), and how the tree is drawn. • Your email address, if you save your tree under one. • What you share, report and block. • An account number and sign-in token stored on your device.',
      ],
    },
    {
      heading: 'Who sees it',
      paragraphs: [
        'Your tree is private. Only you can see your entries, journal text, notes and photos.',
        'When you share a path or your whole tree, other people in the app see your name, the path\'s name, the titles of its entries, the shape of your tree, and the one photo you pick. Journal text and notes are never shared. You can stop sharing at any time.',
        'Moderators can see posts that were reported, to decide whether they break the community rules.',
      ],
    },
    {
      heading: 'Services that handle it for us',
      paragraphs: [
        'Supabase stores your account, tree and photos, and sends sign-in codes to your email.',
        'OpenAI checks what you share for harmful content before anyone else sees it. Only what a post shows is sent (your name, the path name and entry titles, and the chosen photo), and only when you share or update a post. Nothing private is sent.',
        'They process this only to provide their service to us.',
      ],
    },
    {
      heading: 'Local mode',
      paragraphs: ['If Every Fig runs without an online account, everything stays on your device and nothing is sent anywhere.'],
    },
    {
      heading: 'Keeping and deleting',
      paragraphs: [
        'We keep your tree until you delete it. You can delete an entry, a path, or your whole account in the app. Deleting your account removes your tree, photos, posts, reports and blocks straight away. Copies in our backups expire on their own within a limited time.',
      ],
    },
    {
      heading: 'Your rights',
      paragraphs: [
        `You can ask for a copy of your data, or to correct or delete it, by writing to ${CONTACT}. Depending on where you live (for example in the EU, UK or California) you may have further rights, including to complain to a data protection authority.`,
      ],
    },
    {
      heading: 'Children',
      paragraphs: [`Every Fig is not meant for children under ${MIN_AGE}. If you think a child has an account, tell us and we will delete it.`],
    },
    {
      heading: 'Changes',
      paragraphs: ['If this policy changes in a way that matters, we will tell you in the app.'],
    },
    { heading: 'Contact', paragraphs: [CONTACT] },
  ],
};
