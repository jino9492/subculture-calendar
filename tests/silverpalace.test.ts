import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_IDS, isCalendarEvent } from '../shared/calendar';
import { dayNumber, packTimeRange } from '../src/features/calendar/utils/calendar';
import { migrateFilterPreferences } from '../src/features/calendar/utils/filterPreferences';
import { parseSilverPalaceArticle, supplementSilverPalace } from '../src/features/collection/silverpalace';

test('브레인스토밍은 전환 시점에 한 회차만 활성화되고 타임라인 한 줄에 이어진다', () => {
  const events = supplementSilverPalace([]).filter(e => e.kind === 'challenge');
  assert.equal(events.length, 3);
  for (const [index, boundary] of ['2027-01-11T05:00:00+09:00', '2027-01-25T07:00:00+09:00'].entries()) {
    const at = Date.parse(boundary);
    const active = (now: number) => events.filter(e => Date.parse(e.startAt) <= now && now < Date.parse(e.endAt));
    assert.deepEqual(active(at - 1), [events[index]]);
    assert.deepEqual(active(at), [events[index + 1]]);
    assert.equal(events[index]?.endAt, events[index + 1]?.startAt);
  }
  const lanes = packTimeRange(events, dayNumber(events[0]!.startAt), dayNumber(events[2]!.endAt));
  assert.equal(lanes.length, 1);
  assert.equal(lanes[0]?.length, 3);
});

test('실버 팰리스 출시 픽업은 Asia 서버 시각을 변환하고 KST 공지는 그대로 사용한다', () => {
  const banner = parseSilverPalaceArticle({ id: '258', title: '「개미의 복수」 기간 한정 공연 오프닝',
    content: '<p>◇ [오픈 기간]</p><p>◆ 서버 오픈 후 ~ 2027/1/4 11:59:59 (서버 시간)</p>' });
  assert.ok(isCalendarEvent(banner));
  assert.equal(banner.kind, 'banner');
  assert.equal(banner.startAt, '2026-12-14T03:00:00.000Z');
  assert.equal(banner.endAt, '2027-01-04T03:59:59.000Z');
  const event = parseSilverPalaceArticle({ id: '306', title: '「별을 줍는 밤」 이벤트 안내',
    content: '[이벤트 기간] ◆ 1.0 버전 업데이트 이후 ~ 2027/1/25 06:59:59 (KST)' });
  assert.equal(event?.endAt, '2027-01-24T21:59:59.000Z');
  assert.equal(parseSilverPalaceArticle({ id: '180', title: '데뷔 공연', content: '최대 50회 진행 시 종료' }), undefined);
});

test('전반 픽업 두 건이 끝난 뒤 한국 시간 13시에 후반 픽업이 두 줄로 이어진다', () => {
  const first = ['「개미의 복수」 기간 한정 공연', '「그녀의 마음, 용광로」 기간 한정 독백'].map((title, i) => {
    const event = parseSilverPalaceArticle({ id: i ? '294' : '258', title,
      content: '[오픈 기간] 서버 오픈 후 ~ 2027/1/4 11:59:59 (서버 시간)' });
    assert.ok(event);
    return event;
  });
  const banners = supplementSilverPalace(first).filter(e => e.kind === 'banner');
  assert.equal(banners.length, 4);
  const later = banners.filter(e => e.timeEvidence?.start?.basis === 'schedule-rule');
  assert.equal(later.length, 2);
  assert.ok(later.every(e => e.startAt === '2027-01-04T04:00:00.000Z' && e.timeEvidence?.end?.precision === 'date'));
  assert.equal(packTimeRange(banners, dayNumber('2026-12-14'), dayNumber('2027-01-25')).length, 2);
});

test('개별 공지는 일정표의 같은 픽업을 대체하며 날짜만 있는 일정은 시각을 확정하지 않는다', () => {
  const event = parseSilverPalaceArticle({ id: '999', title: '「장미 전쟁」 기간 한정 독백 오프닝',
    content: '[오픈 기간] 2027/1/4 14:30 ~ 2027/1/25 11:59 (서버 시간)' });
  assert.ok(event);
  const events = supplementSilverPalace([event]);
  assert.ok(events.every(isCalendarEvent));
  assert.deepEqual(events.filter(e => e.title === '장미 전쟁'), [event]);
  assert.equal(events.find(e => e.title === '개막 출석')?.timeEvidence?.end?.precision, 'date');
});

test('기존 게임을 모두 선택했을 때만 실버 팰리스를 자동 선택한다', () => {
  assert.deepEqual(migrateFilterPreferences({ games: GAME_IDS.slice(0, -1) }, 4).games, GAME_IDS);
  assert.deepEqual(migrateFilterPreferences({ games: ['wuwa'] }, 4).games, ['wuwa']);
});
