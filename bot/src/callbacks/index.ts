import { CallbackRegistry } from "../core/callbacks";
import { handleMenuCallback } from "../features/menu";
import { handleRecipeCallback } from "../features/recipes/flow";

/**
 * Central place to register inline-button handlers by callback-data prefix. Menu navigation
 * uses `menu:*`; recipe messages use `recipe:view|done|remove:<id>`. Future flows (for example
 * shopping) register their own prefix and can use `setBotSession`/`getBotSession` for state.
 */
export function createCallbackRegistry(): CallbackRegistry {
  return new CallbackRegistry()
    .register("menu", handleMenuCallback)
    .register("recipe", handleRecipeCallback);
}
