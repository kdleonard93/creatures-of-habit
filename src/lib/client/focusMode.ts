import { writable } from 'svelte/store';

/** True while a page wants the whole screen, so the layout hides the site header and footer. */
export const focusMode = writable(false);
