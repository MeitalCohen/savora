import type { Difficulty } from "@/generated/prisma/enums";
import type { ImportErrorCode } from "@/server/import/errors";

/**
 * Every label the bot itself renders. Recipe text always stays in the language it was imported
 * in; only these labels/errors follow the deployment's BOT_LOCALE.
 */
export type BotMessages = {
  help: string;
  unlinked: (connectUrl: string) => string;
  linkSuccess: string;
  linkMissingCode: (connectUrl: string) => string;
  linkInvalid: (connectUrl: string) => string;
  linkExpired: (connectUrl: string) => string;
  linkUsed: (connectUrl: string) => string;
  multipleUrls: string;
  importing: string;
  genericError: string;
  importStartError: string;
  importProcessingError: (jobUrl: string) => string;
  importResultError: (jobUrl: string) => string;
  recipeActionError: string;
  linkingError: (connectUrl: string) => string;
  callbackError: string;
  unsupportedMessage: string;
  unknownCommand: (command: string) => string;
  commandTooLong: string;
  chatNotLinked: string;
  importFailedHeading: string;
  importJobLink: (url: string) => string;
  importErrors: Record<ImportErrorCode, string>;

  draftWarning: string;
  ingredientsHeading: string;
  stepsHeading: string;
  notesHeading: string;
  sourceLabel: string;
  siteLinkLabel: string;
  noIngredients: string;
  noSteps: string;
  optional: string;
  lowConfidence: string;
  prepTime: string;
  cookTime: string;
  totalTime: string;
  servings: string;
  difficulty: string;
  minutes: string;
  difficultyNames: Record<Difficulty, string>;
  stepsTruncated: string;
  ingredientsTruncated: (count: number) => string;
  unknownAction: string;

  recipeUsage: string;
  recipeDoneUsage: string;
  recipeRemoveUsage: string;
  recipeShoppingUsage: string;
  recipeChoicesHeading: (query: string, totalMatches: number) => string;
  recipeChoicesHint: string;
  recipeChoicesTruncated: (shown: number, total: number) => string;
  recipeSelectionInvalid: string;
  recipeSelectionAmbiguous: string;
  recipeNotFound: (name: string) => string;
  recipeUnavailable: string;
  recipeDone: (title: string, recipeUrl: string) => string;
  recipeRemoved: (title: string, recipeUrl: string) => string;
  recipeShoppingAdded: (title: string, listName: string, added: number) => string;
  recipeShoppingCreated: (title: string, listName: string, added: number) => string;
  recipeShoppingAlready: (title: string, listName: string) => string;
  recipeShoppingEmpty: (title: string) => string;
  recipeButtonSite: string;
  recipeButtonSource: string;
  recipeButtonDone: string;
  recipeButtonRemove: string;
  recipeButtonShopping: string;
  recipeButtonShoppingList: string;

  menuSearch: string;
  menuDone: string;
  menuRemove: string;
  menuImport: string;
  menuLibrary: string;
  menuTrash: string;
  menuConnect: string;
  menuHelp: string;
  menuHome: string;
  importPrompt: string;
  commandDescriptions: {
    start: string;
    help: string;
    recipe: string;
    shopping: string;
    done: string;
    remove: string;
    import: string;
    link: string;
  };
};
