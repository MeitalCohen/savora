/**
 * Source adapter contract (brief §3): every adapter returns the same normalized shape, and
 * must report how much of the source it could actually read.
 *
 * Channels (website, later Telegram) never see this — they only see import jobs and drafts.
 */

import type { AccessStatus, SourceType } from "@/generated/prisma/enums";

export type SourceContent = {
  /** Free-form platform id, matching `RecipeSource.platform` (e.g. `facebook.com`). */
  platform: string;
  /** The URL the user submitted. */
  sourceUrl: string;
  /** Where the content actually came from after redirects/normalization. */
  finalUrl: string;
  sourceType: SourceType;
  /** Platform-specific id (post id, reel id) when the URL carries one. */
  externalId: string | null;
  /** How much of the source was readable. */
  accessStatus: AccessStatus;
  /** Page/listing title, when the platform exposes one. */
  pageTitle: string | null;
  /** Primary body text: the post caption, comment text, or article text. */
  text: string;
  /** Human-readable author/account name, when available. */
  author: string | null;
  /** Links discovered inside the body text (for link-discovery / merge stages). */
  links: string[];
};
