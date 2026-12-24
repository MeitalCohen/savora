# Savi — Savora Telegram bot

Standalone Telegram bot process for **Savora** (the bot's Telegram name is **Savi**). It accepts
recipe URLs and imports them through the app's shared import service. It can also find a recipe by
name (`/recipe <name>`), mark one as cooked (`/done <name>`), move one to the trash
(`/remove <name>`), and add one to the shopping list (`/shopping <name>`).

- **Design, message format, and extension guide:** [docs/bot/README.md](../docs/bot/README.md)
- **Telegram setup and deployment:** [docs/bot/telegram-setup.md](../docs/bot/telegram-setup.md)
- **Architecture decision:** [docs/adr/0005-telegram-bot.md](../docs/adr/0005-telegram-bot.md)

Run locally from the repository root:

```bash
npm run bot      # or npm run bot:dev
```
