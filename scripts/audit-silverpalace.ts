import { createCalendarCollector } from '../src/features/collection';
import { CollectionScheduler } from '../server/collection-scheduler';
import type { CollectionRun } from '../shared/collection-runs';
import { isCalendarEvent } from '../shared/calendar';

// 네트워크와 디스크 캐시를 격리하고 실제 수집기, 병합, 로그, 재시도 경로를 실행한다.
const originalFetch = globalThis.fetch;
let now = Date.parse('2027-01-04T03:00:00Z');
const clock = { now: () => now, set: () => undefined, clear: () => undefined };
const scheduler = new CollectionScheduler(async () => {}, clock);
const collector = createCalendarCollector({ now: clock.now, read: async () => undefined, write: async () => {} });
const runs: CollectionRun[] = [];
collector.observeCollectionRuns(async run => {
  scheduler.update(run);
  if (run.state !== 'running') runs.push(run);
});
const opening = '[오픈 기간] ◆ 2027/1/4 12:00 ~ 2027/1/25 11:59:59 (서버 시간)';
const article = (id: string, title: string, content = opening) => ({ id, title, content, category: 'events' });
const banner = article('501', '「장미 전쟁」 기간 한정 독백 오프닝');
const event = article('502', '「신규 조사」 이벤트 안내', '[이벤트 기간] 2027/1/4 13:00 ~ 2027/1/24 13:00 (KST)');
let news = [banner, event];
let failure = '';
let requests = 0;
globalThis.fetch = async input => {
  requests++;
  const url = new URL(String(input));
  const id = url.searchParams.get('id');
  if (failure === (id ?? 'list') || (failure === 'general' && !id && !url.searchParams.has('type')))
    return new Response(null, { status: 503 });
  if (url.pathname.endsWith('/news_list')) {
    const offset = (Number(url.searchParams.get('page')) - 1) * 10;
    return Response.json({ code: 0, data: { total_page: Math.ceil(news.length / 10),
      list: news.slice(offset, offset + 10).map(({ id, title, category }) => ({ id, title, category })) } });
  }
  if (!id || !url.pathname.endsWith('/news_detail')) throw new Error(url.href);
  return Response.json({ code: 0, data: news.find(item => item.id === id) });
};
const collect = (force = true) => collector.collectCalendar(force, { cause: 'scheduled', games: ['silverpalace'],
  scheduledAt: new Date(now).toISOString() });
const results: { scenario: string; pass: boolean; state: string; issues: number; news: string }[] = [];
function check(scenario: string, result: Awaited<ReturnType<typeof collect>>, pass: boolean) {
  results.push({ scenario, pass: pass && result.calendar.events.every(isCalendarEvent),
    state: result.calendar.sources[0]?.state ?? '-', issues: result.issues.length,
    news: result.calendar.events.filter(e => e.id.startsWith('silverpalace:news:')).map(e => e.title).join(', ') });
}
const next = () => scheduler.status().games.find(g => g.game === 'silverpalace')?.nextRunAt;
try {
  scheduler.start();
  const [first] = await Promise.all([collect(), collect()]);
  const roses = first.calendar.events.filter(e => e.title === '장미 전쟁');
  check('동시 요청 병합과 15분 예약', first, requests === 3 && runs.length === 1 && next() === new Date(now + 900000).toISOString());
  check('일정표를 정확한 공지로 교체', first, roses.length === 1 && roses[0]?.endAt === '2027-01-25T03:59:59.000Z');
  check('KST 시각 변환', first, first.calendar.events.some(e => e.title === '신규 조사' && e.startAt === '2027-01-04T04:00:00.000Z'));
  now += 900000;
  news = [banner, { ...event, content: event.content.replace('1/24', '1/25') }];
  const changed = await collect(false);
  check('동일 ID 기간 연장', changed, runs.at(-1)?.changed === 1 && changed.calendar.events.some(e => e.endAt === '2027-01-25T04:00:00.000Z'));
  failure = 'list';
  const stale = await collect();
  check('목록 장애 시 캐시와 30분 재시도', stale, stale.calendar.sources[0]?.state === 'stale'
    && JSON.stringify(stale.calendar.events) === JSON.stringify(changed.calendar.events) && next() === new Date(now + 1800000).toISOString());
  failure = '';
  const before = requests;
  await collect(false);
  now += 1800000;
  const recovered = await collect(false);
  check('재시도 후 복구', recovered, requests === before + 3 && recovered.calendar.sources[0]?.state === 'ok');
  news.push(article('503', '「새 소식」 이벤트 안내'));
  failure = '501';
  const partial = await collect();
  check('상세 1건 장애 중 새 공지 반영', partial, partial.calendar.events.some(e => e.title === '새 소식'));
  check('실패한 픽업의 이전 시각 유지', partial, partial.calendar.sources[0]?.state === 'partial'
    && partial.calendar.events.some(e => e.id === 'silverpalace:news:501' && e.endAt === '2027-01-25T03:59:59.000Z')
    && partial.issues.some(issue => issue.sourceUrl.endsWith('id=501')));
  failure = 'general';
  const fallback = await collect();
  check('전체 목록 장애 시 이벤트 API 복구', fallback, fallback.calendar.sources[0]?.state === 'partial'
    && fallback.issues.some(issue => issue.id === 'silverpalace:list') && fallback.calendar.events.some(e => e.title === '새 소식'));
  failure = '';
  news = Array.from({ length: 30 }, (_, i) => article(String(i), '매뉴얼')).concat(event);
  const paged = await collect();
  check('4페이지 진행 중인 일정 유지', paged, paged.calendar.events.some(e => e.title === '신규 조사'));
  for (const [label, item] of [
    ['events 분류의 새 제목', article('601', '「야간 조사」 특별 보급')],
    ['기간 표기 변경', article('602', '「야간 조사」 이벤트 안내', opening.replace('[오픈 기간]', '이벤트 기간:'))],
    ['차기 버전 상대 시작일', article('603', '「야간 조사」 이벤트 안내', opening.replace('2027/1/4 12:00', '1.1 버전 업데이트 이후'))],
    ['이미지 전용 일정표', article('604', '1.1 버전 일정표', '<img src="https://example.org/chart.jpg">')],
  ] as const) {
    news = [item];
    const result = await collect();
    const found = result.calendar.events.some(e => e.sourceUrl.endsWith('id=' + item.id));
    const warned = result.issues.some(issue => issue.sourceUrl.endsWith('id=' + item.id))
      && result.calendar.sources[0]?.state === 'partial';
    if (item.id === '601' || item.id === '602') check(label + ' 자동 수집', result, found);
    else check(label + ' 근거 부족 경고', result, !found && warned);
  }
  news = [article('605', '「후속 조사」 이벤트 안내', '이벤트 기간: 1.1 버전 업데이트 이후 ~ 2027/2/9 12:00 (KST)'),
    { ...article('606', '1.1 버전 업데이트 점검 안내', '점검 시간: 2027년 1월 25일 06:00 ~ 2027년 1월 25일 11:00 (서버 시간)'), category: 'announcements' }];
  const updated = await collect();
  check('차기 버전 점검 종료와 연결', updated, updated.calendar.events.some(e => e.title === '후속 조사'
    && e.startAt === '2027-01-25T03:00:00.000Z' && e.timeEvidence?.start?.sourceUrl.endsWith('id=606'))
    && updated.issues.length === 0);
  news = [article('605', '「후속 조사」 이벤트 안내', '기간 재공지 예정')];
  const revised = await collect();
  check('본문 변경 시 이전 일정과 경고 유지', revised, revised.calendar.events.some(e => e.title === '후속 조사')
    && revised.issues.some(issue => issue.sourceUrl.endsWith('id=605')));
  news = [event];
  await collect();
  news = [];
  const empty = await collect();
  check('빈 목록으로 정상 캐시 덮어쓰기 방지', empty, empty.calendar.events.some(e => e.title === '신규 조사') && empty.calendar.sources[0]?.state !== 'ok');
} finally {
  scheduler.stop();
  globalThis.fetch = originalFetch;
}
console.table(results);
if (results.some(row => !row.pass)) process.exitCode = 1;
