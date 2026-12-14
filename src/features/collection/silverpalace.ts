import type { CollectionIssue } from '../../../shared/admin';
import { isImageUrl, isRecord, type CalendarEvent, type TimeEvidence } from '../../../shared/calendar';
import { fetchJson } from './http';
import { DATE_PATTERN, parseLocalDate, stripHtml, type CollectionArticle } from './parsers';

const site = 'https://silverpalace.elementagames.com';
const api = site + '/server/index.php/home/';
const detail = (id: string) => site + '/ko-kr/newsDetail?id=' + id;
const launch = '2026-12-14T03:00:00.000Z'; // 정식 출시 FAQ 246, 12:00 KST
const zone = String.raw`(KST|한국 시간|서버 시간|UTC\+[89])`;
const period = new RegExp(String.raw`(?:오픈|이벤트|진행|개방|개최|참여)\s*기간\s*[\]】]?\s*[:：◆\s]*(서버 오픈 후|\d+\.\d+\s*버전 업데이트 (?:이후|후)|${DATE_PATTERN})\s*(?:\(${zone}\))?\s*[~～–—-]\s*(${DATE_PATTERN})\s*\(${zone}\)`);
const update = new RegExp(String.raw`(?:점검 종료 (?:시간|시각)|업데이트 (?:완료|적용) (?:시간|시각)|버전 오픈 시간)\s*\]?\s*[:：◆\s]*(${DATE_PATTERN})\s*\(${zone}\)`);
const maintenance = new RegExp(String.raw`점검 (?:시간|기간|일시)\s*\]?\s*[:：◆\s]*${DATE_PATTERN}\s*(?:\((?:KST|한국 시간|서버 시간|UTC\+[89])\))?\s*[~～–—-]\s*(${DATE_PATTERN})\s*\(${zone}\)`);
const offset = (label: string | undefined) => label === '서버 시간' || label === 'UTC+8' ? 8 : 9;
const precision = (date: string) => date.split(':').length === 2 ? 'minute' : 'second';
const launchStart: TimeEvidence = { at: launch, basis: 'official', precision: 'minute', sourceUrl: detail('246') };
const plain = (content: string) => stripHtml(content).replace(/\s+/g, ' ')
  .replace(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*/g, '$1/$2/$3 ');

function versionStarts(articles: CollectionArticle[]) {
  const starts = new Map<string, TimeEvidence>();
  for (const article of articles) {
    const version = /(\d+\.\d+)\s*버전/.exec(article.title)?.[1];
    if (!version || starts.has(version)) continue;
    const text = plain(article.content);
    const match = update.exec(text) ?? maintenance.exec(text);
    if (!match?.[1]) continue;
    const at = parseLocalDate(match[1], offset(match[2]));
    if (at) starts.set(version, { at, basis: 'official', precision: precision(match[1]), sourceUrl: detail(article.id) });
  }
  return starts;
}

export function parseSilverPalaceArticle(article: CollectionArticle, starts = new Map<string, TimeEvidence>()): CalendarEvent | undefined {
  const text = plain(article.content);
  const range = period.exec(text);
  if (!range?.[1] || !range[3]) return;
  const version = /^(\d+\.\d+)\s*버전/.exec(range[1])?.[1];
  const opening = range[1] === '서버 오픈 후' || version === '1.0' ? launchStart : version ? starts.get(version) : undefined;
  const startAt = opening?.at ?? parseLocalDate(range[1], offset(range[2] ?? range[4]));
  const endAt = parseLocalDate(range[3], offset(range[4]));
  if (!startAt || !endAt || startAt >= endAt) return;
  const sourceUrl = detail(article.id);
  const title = /「([^」]+)」/.exec(article.title)?.[1] ?? article.title;
  const banner = /기간 한정 (공연|독백)/.test(article.title);
  return {
    id: 'silverpalace:news:' + article.id, game: 'silverpalace', kind: banner ? 'banner' : title.includes('브레인스토밍') ? 'challenge' : 'event',
    title, startAt, endAt, sourceUrl, sourceLanguage: 'ko-kr', collectionMethod: 'announcement',
    description: text.slice(0, 450), imageUrls: isImageUrl(article.imageUrl) ? [article.imageUrl] : [],
    timeEvidence: {
      start: opening ?? { at: startAt, basis: 'official', precision: precision(range[1]), sourceUrl },
      end: { at: endAt, basis: 'official', precision: precision(range[3]), sourceUrl },
    },
  };
}

// 공식 1.0 일정표 이미지에서 양쪽 날짜가 표시된 구간만 보완한다.
const chart: [string, CalendarEvent['kind'], string, string, string?][] = [
  ['핏빛 성상에 피어난 장미', 'banner', '2027-01-04', '2027-01-25', '258'],
  ['장미 전쟁', 'banner', '2027-01-04', '2027-01-25', '294'],
  ['개막 출석', 'event', '2026-12-14', '2027-01-25'],
  ['일상 조달', 'event', '2027-01-17', '2027-01-25'],
  ['브레인스토밍·제1회', 'challenge', '2026-12-14', '2027-01-11'],
  ['브레인스토밍·제2회', 'challenge', '2027-01-11', '2027-01-25'],
  ['브레인스토밍·인지 청소', 'challenge', '2027-01-25', '2027-02-08'],
];

// 전환 시각은 이전 회차의 종료 경계이자 다음 회차의 시작이다.
function brainstormBoundary(day: string): TimeEvidence {
  if (day === '2026-12-14') return launchStart;
  const time = day === '2027-01-25' ? '07:00' : '05:00';
  return { at: new Date(day + 'T' + time + ':00+09:00').toISOString(), basis: 'schedule-rule',
    precision: 'minute', sourceUrl: 'https://silverpalacelab.com/events/' };
}

export function supplementSilverPalace(events: CalendarEvent[]) {
  const sourceUrl = detail('210');
  for (const [title, kind, from, to, previousBannerId] of chart) {
    const challenge = kind === 'challenge';
    // 전반 픽업의 12:59:59 KST 종료 직후를 후반 픽업의 예상 시작으로 사용한다.
    const start: TimeEvidence = previousBannerId
      ? { at: new Date(from + 'T13:00:00+09:00').toISOString(), basis: 'schedule-rule', precision: 'minute', sourceUrl: detail(previousBannerId) }
      : challenge ? brainstormBoundary(from)
      : { at: new Date(from + 'T00:00:00+09:00').toISOString(), basis: 'official', precision: 'date', sourceUrl };
    const end: TimeEvidence = challenge ? brainstormBoundary(to)
      : { at: new Date(to + 'T23:59:59+09:00').toISOString(), basis: 'official', precision: 'date', sourceUrl };
    const startAt = start.at, endAt = end.at;
    if (events.some(e => e.kind === kind && e.title.replace(/\s/g, '') === title.replace(/\s/g, '')
      && e.startAt < endAt && e.endAt > startAt)) continue;
    const image = kind === 'banner' ? '20261205/8077de49bfb34f8b913060a0b593fb6f' : '20261211/53f5dd647beb4c31b645495a1ebdb87e';
    events.push({ id: 'silverpalace:chart:' + from + ':' + title, game: 'silverpalace', kind, title, startAt, endAt,
      sourceUrl, sourceLanguage: 'ko-kr', collectionMethod: 'announcement',
      description: challenge ? '공식 일정표의 날짜에 보조 자료와 서버 초기화 규칙을 적용한 예상 전환 시각입니다.'
        : previousBannerId ? '전반 픽업 종료 시각을 기준으로 추정한 시작 시각입니다. 종료일은 공식 일정표 기준입니다.'
        : '1.0 버전 일정표 기준 · 정확한 시각 미공개',
      imageUrls: ['https://s.elementagames.com/official/image/' + image + '.jpg'],
      timeEvidence: { start, end } });
  }
  return events;
}

function dataOf(raw: unknown) {
  if (!isRecord(raw) || raw.code !== 0 || !isRecord(raw.data)) throw new Error('실버 팰리스 뉴스 응답 오류');
  return raw.data;
}

interface Notice { id: string; title: string }
const listUrl = site + '/ko-kr/news';
const issueFor = (item: Notice, reason: string, excerpt = ''): CollectionIssue => ({
  id: 'silverpalace:review:' + item.id, game: 'silverpalace', title: item.title,
  sourceUrl: detail(item.id), reason, excerpt: excerpt.slice(0, 500),
});

async function listNotices(eventsOnly: boolean, now: number) {
  const notices = new Map<string, Notice>();
  const cutoff = now - 100 * 86400000;
  for (let page = 1; page <= 50; page++) {
    const url = new URL(api + 'news_list?lang=ko-kr&size=10&page=' + page);
    if (eventsOnly) url.searchParams.set('type', 'events');
    const data = dataOf(await fetchJson(url));
    const pages = Number(data.total_page);
    if (!Array.isArray(data.list) || !data.list.length || !Number.isSafeInteger(pages) || pages < page
      || (data.current_page !== undefined && Number(data.current_page) !== page)) throw new Error('실버 팰리스 뉴스 목록 오류');
    let oldPage = true;
    for (const item of data.list) {
      if (!isRecord(item) || typeof item.title !== 'string' || typeof item.id !== 'string' || !/^\d+$/.test(item.id))
        throw new Error('실버 팰리스 뉴스 항목 오류');
      if (typeof item.show_time === 'number' && item.show_time > 0 && item.show_time * 1000 < cutoff) continue;
      oldPage = false;
      if (/개막 규칙 설명|보상 규칙|테스트|FAQ|모집|매뉴얼|특가 패키지/.test(item.title)) continue;
      if (eventsOnly || item.category === 'events' || /기간 한정|이벤트|「.+」 안내|출석|브레인스토밍|일정표|버전.*(?:점검|업데이트)/.test(item.title))
        notices.set(item.id, { id: item.id, title: item.title });
    }
    if (page >= pages || oldPage) return [...notices.values()];
  }
  throw new Error('실버 팰리스 뉴스 목록 범위 초과');
}

async function loadArticle(item: Notice): Promise<CollectionArticle> {
  const data = dataOf(await fetchJson(new URL(api + 'news_detail?id=' + item.id)));
  if (typeof data.content !== 'string' || typeof data.title !== 'string' || (data.id !== undefined && String(data.id) !== item.id))
    throw new Error('실버 팰리스 뉴스 본문 오류');
  return { id: item.id, title: data.title, content: data.content, imageUrl: isImageUrl(data.cover) ? data.cover : undefined };
}

export async function fetchSilverPalace(previous: CalendarEvent[] = [], now = Date.now()) {
  const issues: CollectionIssue[] = [];
  let notices: Notice[];
  try {
    notices = await listNotices(false, now);
  } catch (error) {
    notices = await listNotices(true, now);
    issues.push({ id: 'silverpalace:list', game: 'silverpalace', title: '전체 공지 목록 확인 필요',
      sourceUrl: listUrl, reason: '전체 목록 조회 실패로 이벤트 분류만 수집했습니다.', excerpt: String(error).slice(0, 200) });
  }
  if (!notices.length) throw new Error('실버 팰리스 일정 공지가 없습니다.');
  const articles: CollectionArticle[] = [];
  for (let i = 0; i < notices.length; i += 4) {
    const batch = notices.slice(i, i + 4);
    const results = await Promise.allSettled(batch.map(loadArticle));
    results.forEach((result, index) => {
      const item = batch[index];
      if (result.status === 'fulfilled') articles.push(result.value);
      else if (item) issues.push(issueFor(item, '공지 본문 조회 실패로 이전 일정을 유지합니다.', String(result.reason)));
    });
  }
  if (!articles.length) throw new Error('실버 팰리스 공지 본문 전체 조회 실패');
  const starts = versionStarts(articles);
  const events: CalendarEvent[] = [];
  for (const article of articles) {
    const event = parseSilverPalaceArticle(article, starts);
    if (event) {
      events.push(event);
      continue;
    }
    if (article.id === '210' && article.content.includes('8077de49bfb34f8b913060a0b593fb6f')
      && article.content.includes('53f5dd647beb4c31b645495a1ebdb87e')) continue;
    if (/버전.*(?:점검|업데이트)/.test(article.title) && [...starts.values()].some(s => s.sourceUrl === detail(article.id))) continue;
    const reason = /일정표/.test(article.title) || (!plain(article.content).trim() && /<img/i.test(article.content))
      ? '새 일정표 이미지를 확인해 기간과 개별 공지를 대조해 주세요.'
      : '공지에서 기간 또는 해당 버전의 시작 시각을 확인할 수 없습니다.';
    issues.push(issueFor(article, reason, plain(article.content)));
  }
  // 부분 장애로 누락된 공지는 기존의 정확한 시각을 일정표보다 우선한다.
  const incomplete = issues.some(issue => issue.id === 'silverpalace:list') || (!events.length && issues.length > 0);
  for (const old of previous) {
    if (!old.id.startsWith('silverpalace:news:') || Date.parse(old.endAt) <= now || events.some(e => e.id === old.id)) continue;
    if (incomplete || issues.some(issue => issue.sourceUrl === old.sourceUrl)) events.push(old);
  }
  supplementSilverPalace(events);
  return { events, issues, partial: issues.length > 0, skipped: issues.length,
    message: issues.length ? '실버 팰리스 공식 공지 중 확인이 필요한 항목이 있습니다.' : '실버 팰리스 한국어 공식 뉴스 및 버전 일정표' };
}
