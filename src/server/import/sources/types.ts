/**
 * Source adapter contract (brief §3): every adapter returns the same normalized shape, and
 * must report how much of the source it could actually read.
 *
 * Channels (website, later Telegram) never see this — they only see import jobs and drafts.
 */

import type { AccessStatus, SourceType } from "@/generated/prisma/enums";

/** A comment visible on the fetched page, normalized across platforms. */
export type SourceComment = {
  id: string | null;
  text: string;
  author: string | null;
  authorUrl: string | null;
  /** True for a reply/nested comment. */
  isReply: boolean;
  /** External links inside the comment. */
  links: string[];
};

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
  /**
   * Comments written by the same author as the post, visible on the fetched page, best recipe
   * candidates first. Platforms that do not expose the author's comments simply omit this.
   */
  authorComments?: SourceComment[];
  /**
   * A URL with a fuller comment surface than the fetched page (e.g. a Facebook video's canonical
   * watch page when the submitted URL is a reel). Absent when the current page is already the best
   * surface.
   */
  commentsUrl?: string | null;
  /** Names/handles the post is published under; used to recognise the author's comments. */
  authorAliases?: string[];
  /** Number of comment bodies visible on the fetched page (diagnostics). */
  visibleCommentCount?: number;
};
