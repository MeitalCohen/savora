import type { BotMessages } from "./types";

export const he: BotMessages = {
  help: "👋 אני Savi, הבוט של Savora.\n\n📥 ייבוא:\n• שלחו לי קישור למתכון (למשל קישור מפייסבוק) ישירות, או לחצו על ״ייבא מתכון״.\n\n🔎 חיפוש וניהול:\n• /recipe <שם> — חיפוש מתכון לפי שם\n• /shopping <שם> — הוספת מתכון לרשימת הקניות\n• /done <שם> — סימון מתכון שבישלתם\n• /remove <שם> — העברת מתכון לאשפה\n\n🔗 חיבור:\n• /link <קוד> — חיבור הצ׳אט לחשבון Savora\n• /help — התפריט הזה\n\nאפשר גם לבחור פעולה מהכפתורים למטה.",
  unlinked: (connectUrl) =>
    `הצ׳אט הזה עדיין לא מחובר ל-Savora. אפשר לחבר אותו כאן:\n${connectUrl}\nאחרי החיבור אפשר לשלוח קישורים למתכונים.`,
  linkSuccess: "הטלגרם חובר בהצלחה ל-Savora ✅\nעכשיו אפשר לשלוח לי קישור למתכון.",
  linkMissingCode: (connectUrl) =>
    `כדי לחבר את הטלגרם צריך קוד חיבור מהאתר:\n${connectUrl}\nאו לשלוח /link <קוד>.`,
  linkInvalid: (connectUrl) =>
    `קוד החיבור לא תקין. אפשר לייצר קוד חדש באתר:\n${connectUrl}`,
  linkExpired: (connectUrl) =>
    `תוקף קוד החיבור פג. אפשר לייצר קוד חדש באתר:\n${connectUrl}`,
  linkUsed: (connectUrl) =>
    `קוד החיבור הזה כבר נוצל. אפשר לייצר קוד חדש באתר:\n${connectUrl}`,
  multipleUrls: "שלחתם כמה קישורים. אפשר לשלוח קישור אחד בכל פעם.",
  importing: "מייבא את המתכון… אפשר לחכות להודעה הבאה.",
  genericError:
    "משהו השתבש בטיפול בהודעה. אפשר לנסות שוב בעוד רגע. לפרטים אפשר לשלוח /help.",
  importStartError: "לא הצלחתי להתחיל לייבא את הקישור כרגע. נסו שוב בעוד רגע.",
  importProcessingError: (jobUrl) =>
    `משהו השתבש בזמן ייבוא המתכון. אם הייבוא יסתיים, אשלח לכם את התוצאה. סטטוס באתר:\n${jobUrl}`,
  importResultError: (jobUrl) =>
    `הייבוא הסתיים, אבל לא הצלחתי להכין את הודעת התוצאה. אפשר לראות את התוצאה באתר:\n${jobUrl}`,
  recipeActionError: "לא הצלחתי להשלים את פעולת המתכון כרגע. נסו שוב בעוד רגע.",
  linkingError: (connectUrl) =>
    `לא הצלחתי לבדוק את קוד החיבור כרגע. נסו שוב בעוד רגע, או צרו קוד חדש באתר:\n${connectUrl}`,
  callbackError: "לא הצלחתי להשלים את הפעולה כרגע. נסו שוב בעוד רגע.",
  unsupportedMessage:
    "אני יודע לקרוא רק הודעות טקסט וקישורים. שלחו לי קישור למתכון, או /help כדי לראות מה אפשר לעשות.",
  unknownCommand: (command) =>
    `לא הכרתי את הפקודה /${command}. שלחו /help כדי לראות מה אפשר לעשות.`,
  commandTooLong: "הפקודה ארוכה מדי. שלחו /help כדי לראות מה אפשר לעשות.",
  chatNotLinked: "הצ׳אט הזה עדיין לא מחובר ל-Savora. אפשר לחבר אותו כדי להשתמש בכפתורים.",
  importFailedHeading: "הייבוא לא הצליח",
  importJobLink: (url) => `פרטי הייבוא באתר: ${url}`,
  importErrors: {
    INVALID_URL: "הקישור לא תקין. צריך קישור מלא שמתחיל ב-http או https.",
    BLOCKED_URL: "הקישור חסום מטעמי אבטחה.",
    UNSAFE_PORT: "הקישור משתמש בפורט לא נתמך (רק 80 או 443).",
    FETCH_TIMEOUT: "האתר לא הגיב בזמן. אפשר לנסות שוב מאוחר יותר.",
    FETCH_FAILED: "לא הצלחנו להגיע לאתר. ייתכן שהקישור שבור או שהאתר לא זמין.",
    FETCH_TOO_LARGE: "העמוד גדול מדי לייבוא.",
    HTTP_ERROR: "האתר החזיר שגיאה ולכן אי אפשר לייבא את המתכון.",
    NOT_HTML: "הקישור לא מוביל לעמוד אינטרנט שאפשר לקרוא.",
    TOO_MANY_REDIRECTS: "הקישור מפנה יותר מדי פעמים.",
    NO_STRUCTURED_RECIPE:
      "לא נמצאו בעמוד נתוני מתכון מובנים (Schema.org), ולכן אי אפשר לייבא אותו אוטומטית עדיין.",
    RECIPE_NOT_FOUND:
      "לא נמצא מתכון בכיתוב, בתגובות של מפרסם הפוסט או בקישור שהוא פרסם.",
    CAPTION_UNAVAILABLE:
      "לא הצלחנו לקרוא את הכיתוב או התגובות של הפוסט. ייתכן שהוא לא ציבורי.",
    CONVERSATION_UNAVAILABLE: "לא הצלחנו לקרוא את השיחה המשותפת. ייתכן שהיא לא ציבורית.",
    NO_CONVERSATION_RECIPE: "לא נמצא מתכון בשיחה הזאת.",
    AI_EXTRACTION_FAILED: "לא הצלחנו לחלץ מתכון מהשיחה הזאת.",
    ACCOUNT_DISABLED: "החשבון הזה מושבת, ולכן אי אפשר לייבא מתכונים בשמו.",
    UNKNOWN: "משהו השתבש בייבוא. אפשר לנסות שוב.",
  },

  draftWarning: "⚠️ זהו טיוטה — כדאי לבדוק ולאשר אותה באתר.",
  ingredientsHeading: "🛒 מצרכים:",
  stepsHeading: "👩‍🍳 אופן ההכנה:",
  notesHeading: "📝 הערות:",
  sourceLabel: "🔗 מקור:",
  siteLinkLabel: "🌐 באתר:",
  noIngredients: "לא צוינו מצרכים.",
  noSteps: "לא צוינו שלבי הכנה.",
  optional: "רשות",
  lowConfidence: "ודאות נמוכה",
  prepTime: "זמן הכנה",
  cookTime: "זמן בישול",
  totalTime: "זמן כולל",
  servings: "מנות",
  difficulty: "רמת קושי",
  minutes: "דקות",
  difficultyNames: { EASY: "קל", MEDIUM: "בינוני", HARD: "קשה" },
  stepsTruncated:
    "…אופן ההכנה קוצר בגלל אורך ההודעה. ההכנה המלאה נמצאת בקישור לאתר למעלה.",
  ingredientsTruncated: (count) =>
    `…ועוד ${count} מצרכים באתר (הקישור למעלה).`,
  unknownAction: "הפעולה הזאת כבר לא זמינה.",

  recipeUsage: "כדי לחפש מתכון לפי שם, שלחו: /recipe <שם המתכון>",
  recipeDoneUsage: "כדי לסמן מתכון כבוצע, שלחו: /done <שם המתכון>",
  recipeRemoveUsage: "כדי להעביר מתכון לאשפה, שלחו: /remove <שם המתכון>",
  recipeShoppingUsage: "כדי להוסיף מתכון לרשימת הקניות, שלחו: /shopping <שם המתכון>",
  recipeChoicesHeading: (query, totalMatches) =>
    `🔎 נמצאו ${totalMatches} מתכונים בשם "${query}":`,
  recipeChoicesHint: "בחרו מהכפתורים, או שלחו את המספר / השם המלא של המתכון.",
  recipeChoicesTruncated: (shown, total) =>
    `הוצגו ${shown} מתוך ${total} תוצאות. אפשר לדייק את השם.`,
  recipeSelectionInvalid: "לא הצלחתי לזהות את הבחירה. שלחו את המספר מהרשימה או את השם המלא.",
  recipeSelectionAmbiguous: "יש כמה מתכונים עם השם הזה. שלחו את המספר מהרשימה.",
  recipeNotFound: (name) => `לא מצאתי מתכון בשם "${name}". אפשר לנסות שם אחר.`,
  recipeUnavailable: "המתכון הזה כבר לא זמין.",
  recipeDone: (title, recipeUrl) =>
    `✅ "${title}" סומן כבוצע (נרשם בישול מוצלח).\nבאתר: ${recipeUrl}`,
  recipeRemoved: (title, recipeUrl) =>
    `🗑️ "${title}" הועבר לאשפה. אפשר לשחזר אותו באתר במהלך 7 הימים הקרובים.\nבאתר: ${recipeUrl}`,
  recipeShoppingAdded: (title, listName, added) =>
    `🛒 ${added === 1 ? "מצרך אחד" : `${added} מצרכים`} מ"${title}" נוספו לרשימה "${listName}".`,
  recipeShoppingCreated: (title, listName, added) =>
    `🛒 נוצרה רשימה חדשה "${listName}" ונוספו אליה ${added === 1 ? "מצרך אחד" : `${added} מצרכים`} מ"${title}".`,
  recipeShoppingAlready: (title, listName) =>
    `ℹ️ כל המצרכים של "${title}" כבר נמצאים ברשימה "${listName}".`,
  recipeShoppingEmpty: (title) => `למתכון "${title}" אין מצרכים להוסיף לרשימת קניות.`,
  recipeButtonSite: "פתח באתר",
  recipeButtonSource: "קישור מקור",
  recipeButtonDone: "✅ סמן כבוצע",
  recipeButtonRemove: "🗑️ הסר",
  recipeButtonShopping: "🛒 הוסף לרשימה",
  recipeButtonShoppingList: "פתיחת רשימת הקניות",

  menuSearch: "🔎 חיפוש מתכון",
  menuDone: "✅ סמן כבוצע",
  menuRemove: "🗑️ הסר מתכון",
  menuImport: "📥 ייבא מתכון",
  menuLibrary: "📚 ספריית המתכונים",
  menuTrash: "🗑️ אשפה",
  menuConnect: "🔗 חיבור הטלגרם",
  menuHelp: "❓ עזרה",
  menuHome: "🏠 תפריט ראשי",
  importPrompt: "📥 שלחו לי את קישור המתכון (עם או בלי https://) ואני אייבא אותו.",
  commandDescriptions: {
    start: "פתיחת התפריט הראשי",
    help: "הצגת התפריט הראשי",
    recipe: "חיפוש מתכון לפי שם",
    shopping: "הוספת מתכון לרשימת הקניות",
    done: "סימון מתכון שבישלתם",
    remove: "העברת מתכון לאשפה",
    import: "ייבוא מתכון מקישור",
    link: "חיבור הצ׳אט לחשבון Savora",
  },
};
