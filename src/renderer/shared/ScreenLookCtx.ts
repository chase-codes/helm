import { createContext } from 'react';
import { DEFAULT_SCREEN_LOOK, type ScreenLook } from '../../shared/screenLook';

/** The screen look every SlideCanvas under it draws with (Settings → Screen look). The
 *  default value is Helm's own look, so a canvas outside any provider renders exactly as
 *  it did before the setting existed. */
export const ScreenLookCtx = createContext<ScreenLook>(DEFAULT_SCREEN_LOOK);
