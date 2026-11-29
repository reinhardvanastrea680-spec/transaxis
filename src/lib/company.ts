/**
 * The facts about the company itself: who we are, when we started, and how to
 * reach us.
 *
 * These live here rather than in a page component because the same numbers
 * appear in the structured data, the footer, the contact blocks, the legal
 * pages and the comparison articles. A phone number written out by hand in five
 * files is a phone number that is wrong in one of them — and a wrong phone
 * number on a public page is worse than no phone number at all.
 *
 * Nothing in this file may import from `seo.ts` or `plans.ts`. Those modules
 * import *from* here, and a cycle would break the build.
 */

/** When the company was founded. Rendered in prose as "April 2026". */
export const FOUNDING_MONTH = "April 2026";

/**
 * The same fact in the form schema.org wants for `foundingDate`.
 *
 * `2026-04` is a valid ISO 8601 partial date and Google reads it as
 * "April 2026". A full date would imply a day we do not know.
 */
export const FOUNDING_DATE = "2026-04";

export const COMPANY_LOCATION = "Abuja, Nigeria";

export const CONTACT_EMAIL = "transaxis6.ng@gmail.com";

export type ContactPhone = {
  /** How the number is written for a human. */
  display: string;
  /** The `tel:` URI — no spaces, no punctuation. */
  tel: string;
  /**
   * The digits only, country code first and no `+`.
   *
   * This is the form `wa.me` wants. WhatsApp's own links are `wa.me/234…`,
   * never `wa.me/+234…` — the plus sign produces a dead link rather than a
   * chat.
   */
  whatsapp: string;
};

/**
 * The two numbers people can reach us on.
 *
 * Both are real lines. Both are offered as WhatsApp conversations, because a
 * Nigerian business asking about a product on WhatsApp is the common case, and
 * sending them to a mail form is a lost lead.
 */
export const CONTACT_PHONES: readonly ContactPhone[] = [
  {
    display: "+234 813 392 0152",
    tel: "+2348133920152",
    whatsapp: "2348133920152",
  },
  {
    display: "+234 808 742 9039",
    tel: "+2348087429039",
    whatsapp: "2348087429039",
  },
] as const;

/** The WhatsApp link for a number, with an optional pre-filled message. */
export function whatsappLink(phone: ContactPhone, message?: string): string {
  const base = `https://wa.me/${phone.whatsapp}`;
  return message
    ? `${base}?text=${encodeURIComponent(message)}`
    : base;
}

/**
 * A short, polite opener for a WhatsApp conversation.
 *
 * WhatsApp shows the pre-filled text above the message box, so it has to read
 * as a sentence the customer would be happy to send.
 */
export const WHATSAPP_DEFAULT_MESSAGE =
  "Hi Transaxis, I'd like to know more about your inventory and dispatch software.";

/** The first number — the one used where only one is shown. */
export const PRIMARY_PHONE = CONTACT_PHONES[0];
