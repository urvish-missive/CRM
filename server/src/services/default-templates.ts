import { FULL_WIDTH_TEMPLATES } from './default-templates-fullwidth.js';
/**
 * Built-in starter templates shown in the template gallery. Table-based, inline-styled,
 * 600px wide: the layout email clients (Outlook included) render reliably.
 * Every template includes {{unsubscribeUrl}} and uses merge tags for personalisation.
 */

export interface DefaultTemplate {
  key: string;
  name: string;
  category: string;
  description: string;
  subject: string;
  previewText: string;
  accent: string;
  /** "full" = edge-to-edge colour bands; "boxed" (default) = centred card on a grey page. */
  layout?: 'full' | 'boxed';
  html: string;
}

interface Section {
  accent: string;
  /** Coloured top band (logo/brand area) */
  header: string;
  body: string;
  footerNote?: string;
}

const button = (label: string, href: string, accent: string) => `
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0;"><tr>
<td style="border-radius:8px;background:${accent};">
<a href="${href}" style="display:inline-block;padding:13px 26px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">${label}</a>
</td></tr></table>`;

const layout = ({ accent, header, body, footerNote }: Section) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title></title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td style="background:${accent};padding:28px 40px;font-family:Arial,Helvetica,sans-serif;color:#ffffff;">${header}</td></tr>
<tr><td style="padding:36px 40px 8px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:24px;color:#334155;">${body}</td></tr>
<tr><td style="padding:20px 40px 32px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#94a3b8;text-align:center;border-top:1px solid #e2e8f0;">
${footerNote ?? 'You are receiving this email because you subscribed to our updates.'}<br>
&copy; {{year}} Your Company &middot; <a href="{{unsubscribeUrl}}" style="color:#64748b;text-decoration:underline;">Unsubscribe</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

const h1 = (text: string) =>
  `<h1 style="margin:0 0 16px;font-size:24px;line-height:32px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">${text}</h1>`;
const brand = (tagline: string) =>
  `<div style="font-size:20px;font-weight:bold;letter-spacing:.3px;">Your Company</div><div style="font-size:13px;opacity:.85;margin-top:4px;">${tagline}</div>`;

const BOXED_TEMPLATES: DefaultTemplate[] = [
  {
    key: 'welcome',
    name: 'Welcome email',
    category: 'Onboarding',
    description: 'Warm first hello for new subscribers, with one clear next step.',
    subject: 'Welcome aboard, {{firstName}}! 👋',
    previewText: "You're in. Here's how to get started.",
    accent: '#0f766e',
    html: layout({
      accent: '#0f766e',
      header: brand('Welcome to the community'),
      body: `${h1('Welcome, {{firstName}}!')}
<p style="margin:0 0 16px;">Thanks for joining us{{#if company}} from <strong>{{company}}</strong>{{/if}}. We're really glad you're here.</p>
<p style="margin:0 0 16px;">Here's what you can expect from us:</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">
<tr><td style="padding:6px 12px 6px 0;vertical-align:top;color:#0f766e;font-weight:bold;">✓</td><td style="padding:6px 0;">Practical tips you can use straight away</td></tr>
<tr><td style="padding:6px 12px 6px 0;vertical-align:top;color:#0f766e;font-weight:bold;">✓</td><td style="padding:6px 0;">Early access to new features and offers</td></tr>
<tr><td style="padding:6px 12px 6px 0;vertical-align:top;color:#0f766e;font-weight:bold;">✓</td><td style="padding:6px 0;">No spam, ever. Unsubscribe any time.</td></tr>
</table>
${button('Get started', 'https://example.com/get-started', '#0f766e')}
<p style="margin:0 0 16px;">Questions? Just hit reply, a real person reads every email.</p>
<p style="margin:0 0 24px;">Cheers,<br>The Team</p>`,
    }),
  },
  {
    key: 'newsletter',
    name: 'Monthly newsletter',
    category: 'Newsletter',
    description: 'Multi-story digest with a featured article and quick links.',
    subject: 'Your {{year}} monthly roundup is here',
    previewText: "What's new, what we're reading, and what's next.",
    accent: '#1e3a8a',
    html: layout({
      accent: '#1e3a8a',
      header: brand('The Monthly Roundup'),
      body: `<p style="margin:0 0 20px;">Hi {{firstName}},</p>
<p style="margin:0 0 24px;">Here's everything worth knowing this month, in about three minutes.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eff6ff;border-radius:10px;margin:0 0 24px;">
<tr><td style="padding:24px;">
<div style="font-size:12px;font-weight:bold;letter-spacing:1px;color:#1d4ed8;text-transform:uppercase;">Featured</div>
<div style="font-size:19px;font-weight:bold;color:#0f172a;margin:8px 0;">The big story of the month</div>
<div style="color:#475569;">A short summary of your headline piece: what happened and why it matters to readers like you.</div>
<a href="https://example.com/blog/featured" style="display:inline-block;margin-top:12px;color:#1d4ed8;font-weight:bold;text-decoration:none;">Read the story &rarr;</a>
</td></tr></table>
<div style="font-size:16px;font-weight:bold;color:#0f172a;margin:0 0 8px;">Also this month</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">
<tr><td style="padding:12px 0;border-bottom:1px solid #e2e8f0;"><a href="https://example.com/blog/1" style="color:#0f172a;font-weight:bold;text-decoration:none;">Product update: what we shipped</a><div style="color:#64748b;font-size:14px;">New features and improvements you asked for.</div></td></tr>
<tr><td style="padding:12px 0;border-bottom:1px solid #e2e8f0;"><a href="https://example.com/blog/2" style="color:#0f172a;font-weight:bold;text-decoration:none;">Guide: getting more from your account</a><div style="color:#64748b;font-size:14px;">Five quick wins most people miss.</div></td></tr>
<tr><td style="padding:12px 0;"><a href="https://example.com/blog/3" style="color:#0f172a;font-weight:bold;text-decoration:none;">Customer story</a><div style="color:#64748b;font-size:14px;">How one team saved hours every week.</div></td></tr>
</table>
<p style="margin:16px 0 24px;">Until next month,<br>The Team</p>`,
    }),
  },
  {
    key: 'promotion',
    name: 'Sale / discount offer',
    category: 'Promotion',
    description: 'Bold promo with a discount code and deadline to drive urgency.',
    subject: '{{firstName}}, 25% off ends Sunday ⏰',
    previewText: 'Use code SAVE25 at checkout. Limited time only.',
    accent: '#be123c',
    html: layout({
      accent: '#be123c',
      header: brand('Members-only offer'),
      body: `<p style="margin:0 0 8px;text-align:center;font-size:14px;font-weight:bold;letter-spacing:2px;color:#be123c;text-transform:uppercase;">Limited time</p>
<h1 style="margin:0 0 12px;text-align:center;font-size:44px;line-height:48px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">25% OFF</h1>
<p style="margin:0 0 24px;text-align:center;">Hi {{firstName}}, as a thank-you for being with us, enjoy 25% off everything until Sunday at midnight.</p>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto 8px;"><tr>
<td style="border:2px dashed #be123c;border-radius:10px;padding:14px 32px;font-size:24px;font-weight:bold;letter-spacing:4px;color:#be123c;font-family:'Courier New',monospace;">SAVE25</td>
</tr></table>
<p style="margin:0;text-align:center;font-size:13px;color:#64748b;">Enter the code at checkout</p>
<div style="text-align:center;">${button('Shop the sale', 'https://example.com/shop', '#be123c')}</div>
<p style="margin:0 0 24px;text-align:center;font-size:13px;color:#94a3b8;">Offer valid until Sunday 23:59. Cannot be combined with other offers.</p>`,
    }),
  },
  {
    key: 'product-launch',
    name: 'Product launch',
    category: 'Announcement',
    description: 'Announce something new, with benefits and a hero call-to-action.',
    subject: 'Introducing something new, {{firstName}} ✨',
    previewText: "It's finally here, and it was built for you.",
    accent: '#6d28d9',
    html: layout({
      accent: '#6d28d9',
      header: `<div style="font-size:13px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;opacity:.85;">New launch</div><div style="font-size:28px;font-weight:bold;line-height:34px;margin-top:8px;">Meet the all-new Product</div>`,
      body: `<p style="margin:0 0 16px;">Hi {{firstName}},</p>
<p style="margin:0 0 20px;">We've spent months building this, and today it's yours. Here's why we think you'll love it:</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">
<tr><td style="padding:0 0 16px;"><div style="font-weight:bold;color:#0f172a;">⚡ Twice as fast</div><div style="color:#64748b;">Everything loads in a blink, even on slow connections.</div></td></tr>
<tr><td style="padding:0 0 16px;"><div style="font-weight:bold;color:#0f172a;">🔒 Secure by default</div><div style="color:#64748b;">Your data is encrypted end to end.</div></td></tr>
<tr><td style="padding:0 0 16px;"><div style="font-weight:bold;color:#0f172a;">🤝 Works with your tools</div><div style="color:#64748b;">Connects to the apps you already use.</div></td></tr>
</table>
${button('See what’s new', 'https://example.com/launch', '#6d28d9')}
<p style="margin:0 0 24px;">We'd love to hear what you think. Just reply to this email.</p>`,
    }),
  },
  {
    key: 'event-invite',
    name: 'Event / webinar invite',
    category: 'Event',
    description: 'Invitation with date, time, agenda and a register button.',
    subject: "You're invited: live webinar next Thursday",
    previewText: 'Save your seat. Spots are limited.',
    accent: '#0369a1',
    html: layout({
      accent: '#0369a1',
      header: brand('Live webinar'),
      body: `${h1('{{firstName}}, join us live')}
<p style="margin:0 0 20px;">We're hosting a free 45-minute session on the strategies our best customers use to grow. Bring your questions, there'll be a live Q&amp;A.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0f9ff;border-radius:10px;margin:0 0 8px;">
<tr><td style="padding:20px 24px;">
<div style="margin:0 0 8px;"><strong style="color:#0f172a;">📅 Date:</strong> Thursday, 14 January</div>
<div style="margin:0 0 8px;"><strong style="color:#0f172a;">⏰ Time:</strong> 4:00 PM GMT (45 min)</div>
<div><strong style="color:#0f172a;">📍 Where:</strong> Online, link sent after registration</div>
</td></tr></table>
<div style="font-weight:bold;color:#0f172a;margin:20px 0 8px;">What we'll cover</div>
<ol style="margin:0 0 8px;padding-left:20px;"><li style="margin-bottom:6px;">The 3 metrics that actually matter</li><li style="margin-bottom:6px;">A live walkthrough of a real campaign</li><li>Your questions, answered</li></ol>
${button('Save my seat', 'https://example.com/webinar', '#0369a1')}
<p style="margin:0 0 24px;color:#64748b;font-size:13px;">Can't make it? Register anyway and we'll send you the recording.</p>`,
    }),
  },
  {
    key: 're-engagement',
    name: 'We miss you (re-engagement)',
    category: 'Retention',
    description: 'Win back inactive subscribers with a friendly nudge and an incentive.',
    subject: "It's been a while, {{firstName}} 💛",
    previewText: "Here's a little something to welcome you back.",
    accent: '#c2410c',
    html: layout({
      accent: '#c2410c',
      header: brand('We saved you a seat'),
      body: `${h1('We miss you, {{firstName}}')}
<p style="margin:0 0 16px;">It's been a little while since we last saw you, and a lot has changed since then.</p>
<p style="margin:0 0 16px;">To welcome you back, here's <strong>a free month</strong> on us. No strings attached.</p>
${button('Claim my free month', 'https://example.com/welcome-back', '#c2410c')}
<p style="margin:0 0 16px;">Not interested anymore? No hard feelings. You can <a href="{{unsubscribeUrl}}" style="color:#c2410c;">unsubscribe here</a> and we won't email you again.</p>
<p style="margin:0 0 24px;">Hope to see you soon,<br>The Team</p>`,
    }),
  },
  {
    key: 'feedback',
    name: 'Feedback request',
    category: 'Engagement',
    description: 'One-click rating to collect quick feedback or NPS.',
    subject: 'Quick question, {{firstName}}: how are we doing?',
    previewText: 'One click. Ten seconds. It really helps.',
    accent: '#15803d',
    html: layout({
      accent: '#15803d',
      header: brand('Your opinion matters'),
      body: `${h1('How likely are you to recommend us?')}
<p style="margin:0 0 20px;">Hi {{firstName}}, we'd love to know how we're doing. Just click a number, it takes ten seconds.</p>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto 8px;"><tr>
${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  .map(
    (n) =>
      `<td style="padding:2px;"><a href="https://example.com/feedback?score=${n}" style="display:inline-block;width:36px;height:36px;line-height:36px;text-align:center;border-radius:8px;background:${n <= 6 ? '#fee2e2' : n <= 8 ? '#fef9c3' : '#dcfce7'};color:#0f172a;font-weight:bold;text-decoration:none;font-family:Arial,sans-serif;">${n}</a></td>`,
  )
  .join('')}
</tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;font-size:12px;color:#94a3b8;"><tr><td>Not likely</td><td style="text-align:right;">Very likely</td></tr></table>
<p style="margin:0 0 24px;">Thank you. Every response is read by our team.</p>`,
    }),
  },
  {
    key: 'holiday',
    name: 'Holiday greetings',
    category: 'Seasonal',
    description: 'Festive season greeting with a soft gift or offer.',
    subject: 'Happy holidays from all of us, {{firstName}} 🎄',
    previewText: 'Thank you for an amazing year together.',
    accent: '#166534',
    html: layout({
      accent: '#166534',
      header: `<div style="text-align:center;font-size:30px;line-height:36px;font-weight:bold;">Season's Greetings</div><div style="text-align:center;font-size:14px;opacity:.85;margin-top:6px;">🎄 ✨ 🎁</div>`,
      body: `<p style="margin:0 0 16px;">Dear {{firstName}},</p>
<p style="margin:0 0 16px;">As the year wraps up, we wanted to say a heartfelt <strong>thank you</strong>. Having you with us made {{year}} special.</p>
<p style="margin:0 0 16px;">Wishing you and your loved ones a joyful holiday season and a bright new year.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0fdf4;border-radius:10px;margin:8px 0;">
<tr><td style="padding:20px 24px;text-align:center;">
<div style="font-weight:bold;color:#166534;">Our gift to you</div>
<div style="color:#475569;margin-top:4px;">Free shipping on every order until 31 December.</div>
</td></tr></table>
<div style="text-align:center;">${button('Shop holiday gifts', 'https://example.com/holiday', '#166534')}</div>
<p style="margin:0 0 24px;">Warm wishes,<br>Everyone at Your Company</p>`,
    }),
  },
];

/** Full-width designs first, then the classic boxed ones. */
export const DEFAULT_TEMPLATES: DefaultTemplate[] = [
  ...FULL_WIDTH_TEMPLATES,
  ...BOXED_TEMPLATES.map((t) => ({ ...t, layout: t.layout ?? ('boxed' as const) })),
];
