import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { commands } from '../src/commands.js';
import { formatDuration } from '../src/format.js';
import { parseChannelInput, YouTubeClient, YouTubeError } from '../src/youtube.js';

describe('parseChannelInput', () => {
  const cases = [
    ['@SomeStreamer', { forHandle: '@SomeStreamer' }],
    ['SomeStreamer', { forHandle: '@SomeStreamer' }],
    ['UCX6OQ3DkcsbYNE6H8uQQuVA', { id: 'UCX6OQ3DkcsbYNE6H8uQQuVA' }],
    ['https://www.youtube.com/@SomeStreamer/streams', { forHandle: '@SomeStreamer' }],
    ['youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA', { id: 'UCX6OQ3DkcsbYNE6H8uQQuVA' }],
  ];
  for (const [input, expected] of cases) {
    it(`parses ${input}`, () => assert.deepEqual(parseChannelInput(input), expected));
  }

  it('rejects unsupported URLs and empty input', () => {
    assert.throws(() => parseChannelInput('https://www.youtube.com/watch?v=abc'), YouTubeError);
    assert.throws(() => parseChannelInput('  '), YouTubeError);
  });
});

describe('formatDuration', () => {
  it('formats hours, minutes and seconds', () => {
    assert.equal(formatDuration(2 * 3600_000 + 5 * 60_000), '2h 05m');
    assert.equal(formatDuration(45 * 60_000 + 10_000), '45m 10s');
    assert.equal(formatDuration(30_000), '30s');
    assert.equal(formatDuration(NaN), '—');
  });
});

// --- Fake YouTube API -------------------------------------------------------

const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();

const CHANNEL = {
  id: 'UC0000000000000000000000',
  snippet: { title: 'Test Streamer', customUrl: '@teststreamer', publishedAt: '2015-01-01T00:00:00Z', thumbnails: {} },
  statistics: { subscriberCount: '123000', viewCount: '45678901', videoCount: '321', hiddenSubscriberCount: false },
  contentDetails: { relatedPlaylists: { uploads: 'UU0000000000000000000000' } },
};

const video = (id, liveBroadcastContent, liveStreamingDetails) => ({
  id,
  snippet: { title: `Video ${id}`, liveBroadcastContent, thumbnails: {} },
  statistics: { viewCount: '1000', likeCount: '50', commentCount: '5' },
  liveStreamingDetails,
});

function fakeYouTube(videos) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(url);
    calls.push(pathname);
    const json = (body) => new Response(JSON.stringify(body), { status: 200 });
    if (pathname.endsWith('/channels')) return json({ items: [CHANNEL] });
    if (pathname.endsWith('/playlistItems')) {
      return json({ items: videos.map((v) => ({ contentDetails: { videoId: v.id } })) });
    }
    if (pathname.endsWith('/videos')) return json({ items: videos });
    throw new Error(`Unexpected request ${pathname}`);
  };
  return calls;
}

describe('YouTubeClient.getStreamOverview', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('classifies live, upcoming and past streams', async () => {
    fakeYouTube([
      video('upload', 'none', undefined),
      video('later', 'upcoming', { scheduledStartTime: hoursAgo(-48) }),
      video('soon', 'upcoming', { scheduledStartTime: hoursAgo(-2) }),
      video('now', 'live', { actualStartTime: hoursAgo(1.5), concurrentViewers: '4321' }),
      video('old', 'none', { actualStartTime: hoursAgo(50), actualEndTime: hoursAgo(47) }),
      video('recent', 'none', { actualStartTime: hoursAgo(26), actualEndTime: hoursAgo(24) }),
    ]);

    const yt = new YouTubeClient('fake-key');
    const overview = await yt.getStreamOverview('@teststreamer');

    assert.equal(overview.live.id, 'now');
    assert.deepEqual(overview.upcoming.map((v) => v.id), ['soon', 'later']);
    assert.deepEqual(overview.past.map((v) => v.id), ['recent', 'old']);
  });

  it('caches repeated lookups', async () => {
    const calls = fakeYouTube([]);
    const yt = new YouTubeClient('fake-key');
    await yt.getStreamOverview('@teststreamer');
    await yt.getStreamOverview('@TestStreamer');
    assert.equal(calls.filter((p) => p.endsWith('/channels')).length, 1);
  });

  it('surfaces API errors with their reason', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'Quota exceeded', errors: [{ reason: 'quotaExceeded' }] } }), {
        status: 403,
      });
    const yt = new YouTubeClient('fake-key');
    await assert.rejects(yt.getChannel('@x'), (err) => err instanceof YouTubeError && err.reason === 'quotaExceeded');
  });
});

describe('commands', () => {
  const realFetch = globalThis.fetch;
  let yt;
  beforeEach(() => {
    yt = new YouTubeClient('fake-key');
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const run = (name, options = {}) =>
    commands
      .find((c) => c.data.name === name)
      .execute({
        youtube: yt,
        channelInput: '@teststreamer',
        interaction: { options: { getInteger: (k) => options[k] ?? null } },
      })
      .then((reply) => reply.embeds[0].toJSON());

  it('all command definitions serialize', () => {
    for (const c of commands) assert.ok(c.data.toJSON().name);
  });

  it('/live shows viewer count when live', async () => {
    fakeYouTube([video('now', 'live', { actualStartTime: hoursAgo(1), concurrentViewers: '4321' })]);
    const embed = await run('live');
    assert.match(embed.title, /LIVE/);
    assert.equal(embed.fields.find((f) => f.name === 'Watching now').value, '4,321');
  });

  it('/live shows last and next stream when offline', async () => {
    fakeYouTube([
      video('next', 'upcoming', { scheduledStartTime: hoursAgo(-3) }),
      video('last', 'none', { actualStartTime: hoursAgo(5), actualEndTime: hoursAgo(3) }),
    ]);
    const embed = await run('live');
    assert.match(embed.title, /offline/);
    assert.deepEqual(embed.fields.map((f) => f.name), ['Last stream', 'Next scheduled stream']);
  });

  it('/channel shows statistics', async () => {
    fakeYouTube([]);
    const embed = await run('channel');
    assert.equal(embed.fields.find((f) => f.name === 'Subscribers').value, '~123K');
    assert.equal(embed.fields.find((f) => f.name === 'Total views').value, '45,678,901');
  });

  it('/streams respects count', async () => {
    fakeYouTube([
      video('a', 'none', { actualStartTime: hoursAgo(5), actualEndTime: hoursAgo(3) }),
      video('b', 'none', { actualStartTime: hoursAgo(30), actualEndTime: hoursAgo(28) }),
      video('c', 'none', { actualStartTime: hoursAgo(60), actualEndTime: hoursAgo(58) }),
    ]);
    const embed = await run('streams', { count: 2 });
    assert.match(embed.footer.text, /Last 2 streams: 4h 00m streamed/);
  });
});
