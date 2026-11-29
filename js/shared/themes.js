// Themen, nach denen alle Fragen gruppiert sind. Beim Spielen wird zuerst ein Thema
// gezogen (alle gleich häufig), dann eine Kategorie daraus – so dominiert kein Thema.
export const THEMES = [
  { id: 'geo', name: 'Geografie' },
  { id: 'wissen', name: 'Geschichte & Allgemeinwissen' },
  { id: 'natur', name: 'Wissenschaft & Natur' },
  { id: 'sport', name: 'Sport' },
  { id: 'pop', name: 'Popkultur & Gaming' },
  { id: 'kultur', name: 'Kunst & Literatur' },
  { id: 'essen', name: 'Essen & Trinken' },
  { id: 'logik', name: 'Logik & Sprache' },
];

export const THEME_IDS = THEMES.map((t) => t.id);
export const themeName = (id) => THEMES.find((t) => t.id === id)?.name ?? id;
