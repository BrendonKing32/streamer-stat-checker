const API_BASE = 'https://www.googleapis.com/youtube/v3';

export class YouTubeError extends Error {
  constructor(message, { status, reason } = {}) {
    super(message);
    this.name = 'YouTubeError';
    this.status = status;
    this.reason = reason;
  }
}

/**
 * Turn whatever the user typed into a channels.list lookup.
 * Accepts a channel ID (UC...), an @handle, a bare handle, or a youtube.com URL.
 * @returns {{ id: string } | { forHandle: string }}
 */
export function parseChannelInput(raw) {
  let input = String(raw ?? '').trim();
  if (!input) throw new YouTubeError('No channel given.');

  if (/^https?:\/\//i.test(input) || /^(www\.|m\.)?youtube\.com\//i.test(input)) {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const [first, second] = url.pathname.split('/').filter(Boolean);
    if (first === 'channel' && second) return { id: second };
    if (first?.startsWith('@')) return { forHandle: first };
    throw new YouTubeError(
      'Unsupported YouTube URL. Use a youtube.com/@handle or youtube.com/channel/UC... link.',
    );
  }

  if (/^UC[\w-]{22}$/.test(input)) return { id: input };
  if (!input.startsWith('@')) input = `@${input}`;
  return { forHandle: input };
}

export class YouTubeClient {
  #apiKey;
  #ttlMs;
  #cache = new Map();

  /**
   * @param {string} apiKey YouTube Data API v3 key
   * @param {{ cacheTtlSeconds?: number }} [options]
   */
  constructor(apiKey, { cacheTtlSeconds = 60 } = {}) {
    if (!apiKey) throw new Error('A YouTube API key is required.');
    this.#apiKey = apiKey;
    this.#ttlMs = cacheTtlSeconds * 1000;
  }

  async #request(endpoint, params) {
    const url = new URL(`${API_BASE}/${endpoint}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set('key', this.#apiKey);

    const res = await fetch(url);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = body.error?.errors?.[0]?.reason;
      throw new YouTubeError(body.error?.message ?? `YouTube API returned HTTP ${res.status}`, {
        status: res.status,
        reason,
      });
    }
    return body;
  }

  /** Memoize a request for the cache TTL; concurrent callers share one in-flight request. */
  async #cached(key, fn) {
    const hit = this.#cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;

    const value = fn();
    this.#cache.set(key, { value, expires: Date.now() + this.#ttlMs });
    try {
      return await value;
    } catch (err) {
      this.#cache.delete(key);
      throw err;
    }
  }

  /** Channel snippet, statistics and uploads playlist. Costs 1 quota unit. */
  async getChannel(input) {
    const lookup = parseChannelInput(input);
    // Handles are case-insensitive; channel IDs are not.
    const cacheKey = lookup.id ? `channel:id:${lookup.id}` : `channel:handle:${lookup.forHandle.toLowerCase()}`;
    return this.#cached(cacheKey, async () => {
      const data = await this.#request('channels', {
        part: 'snippet,statistics,contentDetails',
        ...lookup,
      });
      const channel = data.items?.[0];
      if (!channel) throw new YouTubeError(`Couldn't find a YouTube channel for "${input}".`);
      return channel;
    });
  }

  /**
   * The channel's most recent uploads, with live-streaming details.
   * Uses the uploads playlist + videos.list (2 quota units) rather than
   * search.list (100 units), so it stays well inside the daily quota.
   */
  async getRecentVideos(channel, maxResults = 50) {
    const playlistId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!playlistId) return [];

    return this.#cached(`videos:${playlistId}:${maxResults}`, async () => {
      const playlist = await this.#request('playlistItems', {
        part: 'contentDetails',
        playlistId,
        maxResults: String(maxResults),
      }).catch((err) => {
        // A channel with no uploads has no playlist yet.
        if (err.status === 404) return { items: [] };
        throw err;
      });

      const ids = playlist.items?.map((item) => item.contentDetails.videoId) ?? [];
      if (ids.length === 0) return [];

      const videos = await this.#request('videos', {
        part: 'snippet,statistics,liveStreamingDetails,contentDetails',
        id: ids.join(','),
      });
      return videos.items ?? [];
    });
  }

  /**
   * Everything the bot needs about a streamer in one call (about 3 quota units, cached).
   * @returns {Promise<{ channel: object, live: object | null, upcoming: object[], past: object[] }>}
   */
  async getStreamOverview(input) {
    const channel = await this.getChannel(input);
    const videos = await this.getRecentVideos(channel);

    const live = videos.find((v) => v.snippet.liveBroadcastContent === 'live') ?? null;

    const upcoming = videos
      .filter((v) => v.snippet.liveBroadcastContent === 'upcoming')
      .sort(
        (a, b) =>
          Date.parse(a.liveStreamingDetails?.scheduledStartTime ?? 0) -
          Date.parse(b.liveStreamingDetails?.scheduledStartTime ?? 0),
      );

    const past = videos
      .filter((v) => v.liveStreamingDetails?.actualEndTime)
      .sort(
        (a, b) =>
          Date.parse(b.liveStreamingDetails.actualStartTime) -
          Date.parse(a.liveStreamingDetails.actualStartTime),
      );

    return { channel, live, upcoming, past };
  }
}
