// Inline SVG icons for items / equipment (no image assets). 32×32 viewBox.
const P = {
  scale: (c) => `<path d="M16 4c6 3 10 8 10 14 0 6-4.5 10-10 10S6 24 6 18C6 12 10 7 16 4z" fill="${c}"/><path d="M16 9c3.5 2 6 5 6 9" stroke="#fff" stroke-opacity=".45" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M10 21c2 2.5 4 3.5 6 3.5" stroke="#000" stroke-opacity=".35" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  shell: (c) => `<path d="M16 3l11 6v14l-11 6-11-6V9z" fill="${c}"/><path d="M16 3v26M5 9l11 7 11-7" stroke="#000" stroke-opacity=".4" stroke-width="1.6" fill="none"/><path d="M8 11l8 5" stroke="#fff" stroke-opacity=".35" stroke-width="1.6"/>`,
  claw: (c) => `<path d="M8 28C8 17 12 8 24 4c-4 5-6 10-6 15 0 4 1 7 2 9z" fill="${c}"/><path d="M12 25c0-7 3-13 9-17" stroke="#fff" stroke-opacity=".5" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
  fang: (c) => `<path d="M9 5h14c0 9-3 17-7 23C12 22 9 14 9 5z" fill="${c}"/><path d="M9 5h14v3H9z" fill="#000" fill-opacity=".25"/><path d="M13 10c0 5 1.5 10 3 13" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
  horn: (c) => `<path d="M6 27c2-10 7-16 15-19 2-1 4-3 5-5 1 6-1 11-6 14-4 2-6 6-7 10z" fill="${c}"/><path d="M9 25c2-6 6-11 12-14" stroke="#fff" stroke-opacity=".35" stroke-width="1.6" fill="none"/><path d="M8 21l3 1M10 17l3 1.5M13 13.5l2.5 2" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/>`,
  tail: (c) => `<path d="M4 24c6 2 12 0 16-5s6-10 9-13c-1 6-2 11-6 16s-12 6-19 2z" fill="${c}"/><path d="M10 22l-1-4M15 20l-.5-4.5M19 16l.5-4.5M23 11l1.5-4" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/><path d="M6 24.5c6 1.5 11-.5 14.5-4.5" stroke="#000" stroke-opacity=".35" stroke-width="1.4" fill="none"/>`,
  gem: (c) => `<circle cx="16" cy="16" r="13" fill="${c}" opacity=".25"/><path d="M16 4l9 7-3 14h-12L7 11z" fill="${c}"/><path d="M16 4l-4 7h8zM7 11h18M12 11l4 14 4-14" stroke="#fff" stroke-opacity=".6" stroke-width="1.2" fill="none"/>`,
  ore: (c) => `<path d="M5 22l4-10 8-5 9 4 2 10-7 6H11z" fill="${c}"/><path d="M9 12l6 5 11-6M15 17l-1 10" stroke="#000" stroke-opacity=".3" stroke-width="1.4" fill="none"/><circle cx="20" cy="20" r="1.6" fill="#fff" opacity=".7"/><circle cx="11" cy="19" r="1.2" fill="#fff" opacity=".6"/>`,
  bone: (c) => `<path d="M9 7a3 3 0 0 0-4 4 3 3 0 0 0 3 3l12 12a3 3 0 0 0 3 3 3 3 0 0 0 4-4 3 3 0 0 0-3-3L12 10a3 3 0 0 0-3-3z" fill="${c}"/><path d="M11 12l10 10" stroke="#000" stroke-opacity=".2" stroke-width="2"/>`,
  honey: (c) => `<path d="M10 9h12l2 4v11a4 4 0 0 1-4 4h-8a4 4 0 0 1-4-4V13z" fill="${c}"/><rect x="9" y="5" width="14" height="4" rx="1.5" fill="#8a5a2a"/><path d="M12 15v7" stroke="#fff" stroke-opacity=".5" stroke-width="2" stroke-linecap="round"/>`,
  herb: (c) => `<path d="M16 29V14" stroke="#3b6a2e" stroke-width="2"/><path d="M16 16C9 15 6 10 6 4c7 1 10 6 10 12z" fill="${c}"/><path d="M16 20c6-1 9-5 10-11-7 0-10 5-10 11z" fill="${c}" opacity=".85"/><path d="M16 16C12 13 9 9 8 6" stroke="#fff" stroke-opacity=".4" stroke-width="1.2" fill="none"/>`,
  potion: (c) => `<path d="M13 4h6v6l6 8v6a5 5 0 0 1-5 5h-8a5 5 0 0 1-5-5v-6l6-8z" fill="rgba(255,255,255,.18)" stroke="#f4ead8" stroke-opacity=".6" stroke-width="1.2"/><path d="M8.5 19h15V24a4 4 0 0 1-4 4h-7a4 4 0 0 1-4-4z" fill="${c}"/><rect x="12" y="2.5" width="8" height="3" rx="1" fill="#8a6a48"/><path d="M11 21v3" stroke="#fff" stroke-opacity=".6" stroke-width="2" stroke-linecap="round"/>`,
  whetstone: (c) => `<path d="M4 18l12-7 12 5-12 8z" fill="${c}"/><path d="M4 18v4l12 6v-4zM16 28l12-8v-4l-12 8z" fill="${c}" opacity=".6"/><path d="M8 17l8-4.5" stroke="#fff" stroke-opacity=".5" stroke-width="1.2"/>`,
  coin: (c) => `<circle cx="16" cy="16" r="12" fill="${c}"/><circle cx="16" cy="16" r="8.5" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="1.5"/><path d="M16 10l2 4.5 4.5.5-3.5 3 1 4.5-4-2.3-4 2.3 1-4.5-3.5-3 4.5-.5z" fill="#fff" opacity=".55"/>`,
  greatsword: (c) => `<path d="M21 3l8 0 0 8-14 14-8-8z" fill="${c}"/><path d="M27 5L13 19" stroke="#fff" stroke-opacity=".55" stroke-width="1.6"/><path d="M6 15l11 11-2.5 2.5L3.5 17.5z" fill="#5a4a38"/><path d="M8.5 21.5l-5 5 2 2 5-5" stroke="#8a6a48" stroke-width="3" stroke-linecap="round"/>`,
  bow: (c) => `<path d="M9 3c9 4 13 11 13 13s-4 9-13 13" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><path d="M9 3v26" stroke="#e8dcc0" stroke-width="1"/><path d="M5 16h22" stroke="#8a6a48" stroke-width="1.6"/><path d="M27 16l-4-2.5v5z" fill="${c}"/>`,
  swordshield: (c) => `<path d="M24 3l5 0 0 5-11 11-4-4z" fill="${c}"/><path d="M27.5 4.5L17 15" stroke="#fff" stroke-opacity=".55" stroke-width="1.2"/><path d="M11 13l8 8" stroke="#5a4a38" stroke-width="2.4" stroke-linecap="round"/><path d="M4 12c4 0 7-1.5 9-3 0 0 1 9-1.5 14S4 29 4 29s-3-6-2-11c.3-2 1-4 2-6z" fill="#6a5a48" stroke="${c}" stroke-width="1.6"/>`,
  armor: (c) => `<path d="M9 5l4 2h6l4-2 6 4-3 6-2-1v14H9V14l-2 1-3-6z" fill="${c}"/><path d="M13 7c1 2 2 3 3 3s2-1 3-3" stroke="#000" stroke-opacity=".35" stroke-width="1.4" fill="none"/><path d="M11 17h10M11 21h10M11 25h10" stroke="#000" stroke-opacity=".25" stroke-width="1.4"/><path d="M11 14v12" stroke="#fff" stroke-opacity=".3" stroke-width="1.4"/>`,
  lock: () => `<rect x="8" y="14" width="16" height="13" rx="2" fill="#6a6258"/><path d="M11 14v-3a5 5 0 0 1 10 0v3" stroke="#6a6258" stroke-width="3" fill="none"/>`,
};

export function icon(kind, color = '#c9c2b5', size = 32) {
  const f = P[kind] || P.ore;
  return `<svg class="mu-ico" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">${f(color)}</svg>`;
}

export function starsHtml(n, max = 3) {
  let s = '';
  for (let i = 0; i < max; i++) s += i < n ? '<i class="mu-star on">★</i>' : '<i class="mu-star">☆</i>';
  return `<span class="mu-stars" aria-label="★${n}">${s}</span>`;
}
