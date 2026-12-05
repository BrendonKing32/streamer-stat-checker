const numberFormat = new Intl.NumberFormat('en-US');
const compactFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** 1234567 -> "1,234,567"; missing values -> "—". */
export function formatNumber(value) {
  if (value === undefined || value === null || value === '') return '—';
  return numberFormat.format(Number(value));
}

/** 1234567 -> "1.2M". */
export function formatCompact(value) {
  if (value === undefined || value === null || value === '') return '—';
  return compactFormat.format(Number(value));
}

/** Milliseconds -> "2h 05m", "45m 10s" or "30s". */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const totalSeconds = Math.floor(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/**
 * Discord timestamp markup, rendered in each viewer's own timezone.
 * style: R = relative ("2 hours ago"), f = full date/time, D = date only.
 */
export function discordTime(isoString, style = 'R') {
  if (!isoString) return '—';
  return `<t:${Math.floor(Date.parse(isoString) / 1000)}:${style}>`;
}

export function videoUrl(video) {
  return `https://www.youtube.com/watch?v=${video.id}`;
}

export function channelUrl(channel) {
  return channel.snippet.customUrl
    ? `https://www.youtube.com/${channel.snippet.customUrl}`
    : `https://www.youtube.com/channel/${channel.id}`;
}

/** Highest-resolution thumbnail available. */
export function bestThumbnail(thumbnails = {}) {
  for (const size of ['maxres', 'standard', 'high', 'medium', 'default']) {
    if (thumbnails[size]?.url) return thumbnails[size].url;
  }
  return null;
}

/** Shorten text to fit Discord's field limits. */
export function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
