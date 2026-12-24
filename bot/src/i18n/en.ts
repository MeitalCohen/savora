import type { BotMessages } from "./types";

export const en: BotMessages = {
  help: "👋 I'm Savi, the Savora bot.\n\n📥 Import:\n• Send me a recipe link (for example a Facebook link) directly, or tap “Import recipe”.\n\n🔎 Find and manage:\n• /recipe <name> — find a recipe by name\n• /shopping <name> — add a recipe to the shopping list\n• /done <name> — mark a recipe you cooked\n• /remove <name> — move a recipe to the trash\n\n🔗 Connect:\n• /link <code> — connect this chat to your Savora account\n• /help — this menu\n\nYou can also choose an action from the buttons below.",
  unlinked: (connectUrl) =>
    `This chat isn't linked to Savora yet. Connect it here:\n${connectUrl}\nThen send recipe links.`,
  linkSuccess: "Telegram is now linked to Savora ✅\nYou can send me a recipe link.",
  linkMissingCode: (connectUrl) =>
    `To link Telegram, get a link code from the site:\n${connectUrl}\nor send /link <code>.`,
  linkInvalid: (connectUrl) =>
    `That link code isn't valid. Create a new one on the site:\n${connectUrl}`,
  linkExpired: (connectUrl) =>
    `That link code has expired. Create a new one on the site:\n${connectUrl}`,
  linkUsed: (connectUrl) =>
    `That link code has already been used. Create a new one on the site:\n${connectUrl}`,
  multipleUrls: "You sent several links. Please send one link at a time.",
  importing: "Importing the recipe… wait for the next message.",
  genericError:
    "Something went wrong while handling that message. Please try again in a moment. Send /help for the available commands.",
  importStartError: "I couldn't start importing that link right now. Please try again in a moment.",
  importProcessingError: (jobUrl) =>
    `Something went wrong while importing that recipe. If the import finishes, I'll send you the result. Status on the site:\n${jobUrl}`,
  importResultError: (jobUrl) =>
    `The import finished, but I couldn't build its message. You can see the result on the site:\n${jobUrl}`,
  recipeActionError:
    "I couldn't complete that recipe action right now. Please try again in a moment.",
  linkingError: (connectUrl) =>
    `I couldn't check that link code right now. Please try again in a moment, or create a new code on the site:\n${connectUrl}`,
  callbackError: "I couldn't complete that action right now. Please try again in a moment.",
  unsupportedMessage:
    "I can only read text messages and links. Send me a recipe link, or send /help for the available commands.",
  unknownCommand: (command) =>
    `I don't know the command /${command}. Send /help to see what I can do.`,
  commandTooLong: "That command is too long. Send /help to see what I can do.",
  chatNotLinked: "This chat isn't linked to Savora yet. Connect it to use the buttons.",
  importFailedHeading: "Import failed",
  importJobLink: (url) => `Import details on the site: ${url}`,
  importErrors: {
    INVALID_URL: "That link isn't valid. Send a full link starting with http or https.",
    BLOCKED_URL: "That link is blocked for security reasons.",
    UNSAFE_PORT: "That link uses an unsupported port (only 80 and 443 are allowed).",
    FETCH_TIMEOUT: "The site didn't respond in time. Try again later.",
    FETCH_FAILED: "Couldn't reach the site. The link may be broken or the site may be down.",
    FETCH_TOO_LARGE: "That page is too large to import.",
    HTTP_ERROR: "The site returned an error, so the recipe couldn't be imported.",
    NOT_HTML: "That link doesn't lead to a readable web page.",
    TOO_MANY_REDIRECTS: "That link redirects too many times.",
    NO_STRUCTURED_RECIPE:
      "No structured recipe data (Schema.org) was found on that page, so it can't be imported automatically yet.",
    RECIPE_NOT_FOUND:
      "No recipe was found in the post caption, the author's comments, or a link they posted.",
    CAPTION_UNAVAILABLE:
      "Couldn't read the post's caption or comments. It may not be public.",
    CONVERSATION_UNAVAILABLE: "Couldn't read that shared conversation. It may not be public.",
    NO_CONVERSATION_RECIPE: "No recipe was found in that conversation.",
    AI_EXTRACTION_FAILED: "Couldn't extract a recipe from that conversation.",
    ACCOUNT_DISABLED: "This account is disabled, so recipes can't be imported for it.",
    UNKNOWN: "Something went wrong during the import. Try again.",
  },

  draftWarning: "⚠️ This is a draft — review and approve it on the site.",
  ingredientsHeading: "🛒 Ingredients:",
  stepsHeading: "👩‍🍳 Instructions:",
  notesHeading: "📝 Notes:",
  sourceLabel: "🔗 Source:",
  siteLinkLabel: "🌐 Recipe link:",
  noIngredients: "No ingredients listed.",
  noSteps: "No instructions listed.",
  optional: "optional",
  lowConfidence: "low confidence",
  prepTime: "Prep time",
  cookTime: "Cook time",
  totalTime: "Total time",
  servings: "Servings",
  difficulty: "Difficulty",
  minutes: "min",
  difficultyNames: { EASY: "Easy", MEDIUM: "Medium", HARD: "Hard" },
  stepsTruncated:
    "…Instructions were shortened to fit the message. The full method is in the recipe link above.",
  ingredientsTruncated: (count) => `…and ${count} more ingredients on the site (link above).`,
  unknownAction: "That action is no longer available.",

  recipeUsage: "To find a recipe by name, send: /recipe <recipe name>",
  recipeDoneUsage: "To mark a recipe as done, send: /done <recipe name>",
  recipeRemoveUsage: "To move a recipe to the trash, send: /remove <recipe name>",
  recipeShoppingUsage: "To add a recipe to the shopping list, send: /shopping <recipe name>",
  recipeChoicesHeading: (query, totalMatches) =>
    `🔎 Found ${totalMatches} recipes matching "${query}":`,
  recipeChoicesHint:
    "Choose a button below, or reply with the number / full name of the recipe.",
  recipeChoicesTruncated: (shown, total) =>
    `Showing ${shown} of ${total} results. Try a more specific name.`,
  recipeSelectionInvalid:
    "I couldn't recognize that choice. Send the number from the list or the full recipe name.",
  recipeSelectionAmbiguous: "Several recipes have that name. Send the number from the list.",
  recipeNotFound: (name) => `I couldn't find a recipe named "${name}". Try another name.`,
  recipeUnavailable: "That recipe is no longer available.",
  recipeDone: (title, recipeUrl) =>
    `✅ "${title}" was marked as done (a successful cooking attempt was recorded).\nOn the site: ${recipeUrl}`,
  recipeRemoved: (title, recipeUrl) =>
    `🗑️ "${title}" was moved to the trash. You can restore it on the site within 7 days.\nOn the site: ${recipeUrl}`,
  recipeShoppingAdded: (title, listName, added) =>
    `🛒 Added ${added} ingredient${added === 1 ? "" : "s"} from "${title}" to "${listName}".`,
  recipeShoppingCreated: (title, listName, added) =>
    `🛒 Created the shopping list "${listName}" and added ${added} ingredient${added === 1 ? "" : "s"} from "${title}".`,
  recipeShoppingAlready: (title, listName) =>
    `ℹ️ All ingredients for "${title}" are already on "${listName}".`,
  recipeShoppingEmpty: (title) => `"${title}" has no ingredients to add to a shopping list.`,
  recipeButtonSite: "Open on Savora",
  recipeButtonSource: "Original source",
  recipeButtonDone: "✅ Mark as done",
  recipeButtonRemove: "🗑️ Remove",
  recipeButtonShopping: "🛒 Add to list",
  recipeButtonShoppingList: "Open shopping list",

  menuSearch: "🔎 Find recipe",
  menuDone: "✅ Mark done",
  menuRemove: "🗑️ Remove recipe",
  menuImport: "📥 Import recipe",
  menuLibrary: "📚 Recipe library",
  menuTrash: "🗑️ Trash",
  menuConnect: "🔗 Link Telegram",
  menuHelp: "❓ Help",
  menuHome: "🏠 Main menu",
  importPrompt: "📥 Send me the recipe link (with or without https://) and I'll import it.",
  commandDescriptions: {
    start: "Open the main menu",
    help: "Show the main menu",
    recipe: "Find a recipe by name",
    shopping: "Add a recipe to the shopping list",
    done: "Mark a recipe as cooked",
    remove: "Move a recipe to the trash",
    import: "Import a recipe from a link",
    link: "Connect this chat to Savora",
  },
};
