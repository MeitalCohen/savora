/**
 * Test fixtures for the import pipeline: real-world caption shapes, kept verbatim so the
 * parser is tested against what Facebook actually serves.
 *
 * `HEBREW_CAPTION` is a real public reel caption (two-component recipe: buns + meat filling).
 * `ENGLISH_CAPTION` mirrors the common "Ingredients / Instructions" numbered form.
 */

export const HEBREW_CAPTION = `מתכון ללחמניות בשר הכי יפות וטעימות בעולם
מצרכים ללחמניות:
3 וחצי כוסות קמח (520 גרם)
כוס וחצי מים ( 250 מ״ל )
1 ביצה 
1/4 כוס סוכר (50 גרם)
כף שמרים 
כפית מלח ( 5 גרם)
1/3 כוס שמן (50 מ״ל)
אופן הכנה :
במיקסר עם וו לישה שופכים קמח שמרים סוכר מתחילים לערבב לאט ומוסיפים ביצה שמן מים ובסוף מלח ולשים במשך 8-10 דקות לבצק גמיש וקצת רך מניחים בקערה עם מעט קמח להתפחה של 40 דקות לאחר מכן יוצרים 8 כדורים מרדדים למלבן מניחים מילוי בשר סוגרים כמו בסרטון עושים חורים ומגלגלים את מה שנשאר מהבצק של החורים מכינים עוד אחד בסוף מניחים על מגש עם נייר אפייה מורחים בביצה ומניחים 10 דקות להתפחה אופים על 180 מעלות 25 דקות 
למילוי בשר:
700 גר בשר טחון 
1 בצל קצוץ
3 שיני שום קצוצות 
2 כפות פפריקה מתוקה
כף כמון 
רבע כף פלפל שחור
2 כפות רסק 
כפית מלח 
אופן הכנה :
מטגנים במחבת רחבה או סיר עם מעט שמן את הבצל והשום עד הזהבה מוסיפים את הבשר ומבשלים תוך כדי ערבוב עם הכף שיהיה פירורי אפשר עם מזלג עד שיהיה כמעט מוכן מוסיפים את כל התבלינים והרסק ומבשלים עוד כמה דקות עד שאין כמעט נוזלים מקררים וממלאים בתיאבון 😋
#ויראלי #foryou #אוכל #fyp #פוריו`;

/**
 * A real Facebook reel caption whose ingredient bullets carry a leading space and include an
 * ingredient with no quantity/unit ("מיץ מחצי לימון סחוט"). Regression for the parser treating
 * the whole ingredient block as one cooking step.
 */
export const HUMMUS_CAPTION = `חומוס אסלי ביתי הכי טעים בעולם! 🤤🍽️
הכי פשוט וקל להכנה, עם כמה מצרכים בודדים ויש לכם חומוס ביתי מושלם 🤤🤤
מצרכים:
 • 450 גרם גרגירי חומוס מבושלים, לאחר השרייה ובישול
 • כפית מלח
 • מיץ מחצי לימון סחוט
 • שן שום
 • חצי כוס טחינה
 • 3–4 קוביות קרח
אופן ההכנה:
לאחר שבישלנו את גרגירי החומוס, נעביר אותם למג’ימיקס, נוסיף את כל שאר המצרכים ונטחן היטב עד לקבלת המרקם הרצוי.
אל תשכחו:
📌 לשמור את הסרטון כדי שהמתכון לא ילך לאיבוד
📲 לשלוח למי שחייב להכין לכם חומוס כזה
❤️ לעקוב אחרי העמוד לעוד מתכונים שווים!
#מתכונים #ישראל #טעים #אוכל #חומוס`;

export const ENGLISH_CAPTION = `Salmon Zucchini Roll Recipe 🥒

Preparation Time: 15 minutes

Ingredients:
- Zucchini: 1 medium (about 200 g or 7 oz)
- Philadelphia cream cheese: 2 tablespoons (30 g or 1 oz)
- Smoked salmon: 100 g (3.5 oz)
- Sun-dried tomatoes: 3–4 pieces (about 15 g)

Instructions:
1. Slice the zucchini into thin strips.
2. Heat olive oil and fry the strips on both sides.
3. Spread the cream cheese evenly over the strips.
4. Roll tightly and slice before serving.`;

/** A caption with no recipe structure at all (raw fallback case). */
export const UNSTRUCTURED_CAPTION = `היום הכנתי משהו מטורף במטבח ופשוט חייבים לנסות 😍
כל הסיפור התחיל מזה שנשאר לי קצת בצק, וזה נגמר בארוחה שלמה.
מוזמנים לשאול שאלות בתגובות!`;

export const LINK_CAPTION = `מתכון חדש בבלוג! כל הפרטים והמצרכים בקישור:
https://example.com/recipes/new-cake`;
