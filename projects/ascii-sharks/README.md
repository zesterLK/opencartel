# ASCII Sharks

Animated ASCII sharks and fish that respond to pointer movement, packaged as a reusable standalone component.

Use Node 22.18 or newer. Run `npm ci`, then `npm run dev`. Run `npm run build` for portable static output.

## Reuse

Import `mountSharks` from `src/sharks.js` and call it with a sized, positioned host element. Keep the accompanying source modules. Call `destroy()` when unmounting. The component does not require the demo header.

```js
import {mountSharks} from './src/sharks.js';
const instance = mountSharks(document.querySelector('.surface'));
// On unmount:
instance.destroy();
```

## API and limits

The component exposes `setDark(boolean)`, `destroy()`, `setPaused(boolean)` and `splash()`. The species option accepts engine shark specifications. Canvas text is not individually accessible; provide a descriptive label. Engine pointer listeners are window-scoped and bounded to the canvas.

## Testing and customization

Check mounting, resizing, teardown, touch and keyboard before adapting. Preserve reduced-motion behavior. Customize host size and theme first. Run the unmodified demo first, then change shape and motion. No backend or network request is required by the component.

