import { buildWeeklySchedules } from '../../weekly';
import { CUSTOM_SCHEDULE_IMAGES } from '../../../../../shared/schedule-images';

export const buildSilverPalaceWeeklySchedules = (now: number) => buildWeeklySchedules({
  game: 'silverpalace', key: 'hilbert-hotel', title: '힐베르트 호텔',
  sourceUrl: 'https://silverpalace.elementagames.com/ko-kr/newsDetail?id=210',
  description: '힐베르트 호텔 주간 보상',
  imageUrls: [CUSTOM_SCHEDULE_IMAGES.silverpalaceHilbertHotel],
}, now);
