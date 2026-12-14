import { ANNOUNCEMENT_SETTINGS as genshin } from '../genshin/config';
import { ANNOUNCEMENT_SETTINGS as starrail } from '../starrail/config';
import { ANNOUNCEMENT_SETTINGS as zenless } from '../zenless/config';

export const HOYO_ANNOUNCEMENT_SETTINGS = { genshin, starrail, zenless };
export type HoyoGame = keyof typeof HOYO_ANNOUNCEMENT_SETTINGS;
