import { deepSeekExtractorFromEnv } from "./deepseek";
import type { ConversationAIExtractor } from "./types";

/**
 * Returns the configured conversation AI extractor, or null when AI fallback is disabled.
 * DeepSeek is the first implementation; `AI_PROVIDER` allows selecting a future provider.
 */
export function getConversationAIExtractor(): ConversationAIExtractor | null {
  return deepSeekExtractorFromEnv();
}
