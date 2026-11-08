// Stroke icons (24x24). Hand-drawn simplified shapes, not platform logos.
const s = (d, extra = '') => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const f = (d) => `<svg class="ico" viewBox="0 0 24 24" fill="currentColor">${d}</svg>`;

export const I = {
  home: s('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'),
  pen: s('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  cal: s('<rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/>'),
  users: s('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>'),
  logout: s('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
  plus: s('<path d="M12 5v14M5 12h14"/>'),
  x: s('<path d="M18 6 6 18M6 6l12 12"/>'),
  check: s('<path d="M20 6 9 17l-5-5"/>', 'stroke-width="3"'),
  clock: s('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  image: s('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>'),
  upload: s('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>'),
  trash: s('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>'),
  edit: s('<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/>'),
  send: s('<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>'),
  refresh: s('<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>'),
  link: s('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
  ext: s('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>'),
  alert: s('<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>'),
  ok: s('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
  left: s('<path d="m15 18-6-6 6-6"/>', 'stroke-width="2.6"'),
  right: s('<path d="m9 18 6-6-6-6"/>', 'stroke-width="2.6"'),
  bolt: s('<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>'),
  sparkle: s('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>'),
  globe: s('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  video: s('<rect x="2" y="5" width="15" height="14" rx="2.5"/><path d="m17 10 5-3v10l-5-3"/>'),
  // platform UI glyphs
  heart: s('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 1 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>'),
  heartF: f('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 1 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>'),
  bubble: s('<path d="M20.7 16.2A9 9 0 1 0 17 20l4 1z"/>'),
  bubbleR: s('<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 20.5l1.6-4.7A8.4 8.4 0 1 1 21 11.5z"/>'),
  plane: s('<path d="M22 3 9.2 10.1M22 3l-7 18-3.8-8.8L2 8.5z"/>'),
  bookmark: s('<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>'),
  dots: f('<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>'),
  repost: s('<path d="m17 2 4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>'),
  bars: s('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  share: s('<path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>'),
  thumb: s('<path d="M7 10v11H3V10zM7 10l4-8a3 3 0 0 1 3 3v4h6a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21H7"/>'),
  music: s('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
  search: s('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
  square: s('<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/>'),
  reel: s('<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 8h18M8 3l3 5M14 3l3 5M10 12v5l4.5-2.5z"/>'),
  user: s('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  bell: s('<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>'),
  menu: s('<path d="M3 6h18M3 12h18M3 18h18"/>'),
  ellipsisV: f('<circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/>'),
  verified: `<svg class="verified" viewBox="0 0 24 24" fill="currentColor"><path d="M22.5 12.5c0-1.6-.9-3-2.2-3.7.2-.4.2-.9.2-1.3 0-2.2-1.8-4-4-4-.5 0-1 .1-1.4.3C14.4 2.4 13.3 1.5 12 1.5s-2.4.9-3 2.3c-.5-.2-.9-.3-1.4-.3-2.2 0-4 1.8-4 4 0 .5.1.9.2 1.3C2.4 9.5 1.5 10.9 1.5 12.5s.9 3 2.3 3.7c-.2.4-.3.9-.3 1.3 0 2.2 1.8 4 4 4 .5 0 1-.1 1.4-.3.6 1.4 1.8 2.3 3.1 2.3s2.5-.9 3.1-2.3c.4.2.9.3 1.4.3 2.2 0 4-1.8 4-4 0-.5-.1-.9-.3-1.3 1.4-.7 2.3-2.1 2.3-3.7z"/><path d="m9.5 16.5-3.5-3.5 1.4-1.4 2.1 2.1 5.6-5.6 1.4 1.4z" fill="#fff"/></svg>`,
};

/** Monogram badges for each network (simple shapes, not official logos). */
const glyph = {
  instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.3"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".9" fill="#fff" stroke="none"/></svg>',
  facebook: 'f',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M5 4l14 16M19 4 5 20"/></svg>',
  linkedin: 'in',
  tiktok: '<svg viewBox="0 0 24 24" fill="#fff"><path d="M16.5 3c.4 2.3 1.9 3.8 4 4v3.2c-1.5 0-2.9-.4-4-1.2V15a6 6 0 1 1-6-6v3.3a2.8 2.8 0 1 0 2.8 2.7V3z"/></svg>',
  threads: '@',
  pinterest: 'P',
};
export const badge = (p, cls = '') => `<span class="pb pb-${p} ${cls}" title="${p}">${glyph[p] || '?'}</span>`;
