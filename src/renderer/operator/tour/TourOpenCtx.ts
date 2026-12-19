import { createContext } from 'react';

/**
 * True while a walkthrough is up. `ModalShell` reads it: a dialog the operator had open
 * steps out of sight until the walkthrough ends (its steps point at the pages under it),
 * and Settings, which the walkthrough opens itself, moves over to leave room for the card.
 */
export const TourOpenCtx = createContext(false);
