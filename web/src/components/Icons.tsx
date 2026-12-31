// Line icons for the sidebar, drawn on a 20×20 grid in the same stroke weight.
const P = (d: string) => <path d={d} />;
const ICONS: Record<string, JSX.Element> = {
  building: <>{P('M5 18V4h10v14M8 7h1M11 7h1M8 10h1M11 10h1M8 13h1M11 13h1M3 18h14')}</>,
  issues: <>{P('M10 3l7.5 13h-15z')}{P('M10 8v4M10 14.2v.3')}</>,
  asks: <>{P('M4 4h12v9H9l-4 3v-3H4z')}{P('M7.5 7.5h5M7.5 10h3')}</>,
  plant: <>{P('M4 17V9l3-2v3l3-2v3l3-2v8z')}{P('M14 17V4h2v13')}</>,
  equipment: <><circle cx="10" cy="10" r="2.5" />{P('M10 3v2.5M10 14.5V17M3 10h2.5M14.5 10H17M5 5l1.8 1.8M13.2 13.2L15 15M5 15l1.8-1.8M13.2 6.8L15 5')}</>,
  electrical: <>{P('M11 2L5 11h4l-1 7 6-9h-4z')}</>,
  comfort: <>{P('M10 16c-3.5 0-6-2.5-6-5.5C4 7 10 3 10 3s6 4 6 7.5c0 3-2.5 5.5-6 5.5z')}{P('M10 9v4')}</>,
  safety: <>{P('M10 3l6 2.5v4.5c0 3.5-2.6 6.2-6 7-3.4-.8-6-3.5-6-7V5.5z')}{P('M7.5 10l2 2 3.5-4')}</>,
  energy: <>{P('M4 16h12M6 16V10M10 16V6M14 16v-4')}</>,
  reports: <>{P('M5 3h7l3 3v11H5z')}{P('M12 3v3h3M7.5 10h5M7.5 13h5')}</>,
  approvals: <>{P('M4 10.5l3.5 3.5L16 5.5')}</>,
  search: <><circle cx="9" cy="9" r="5" />{P('M13 13l4 4')}</>,
  collapse: <>{P('M12 5l-5 5 5 5')}</>,
  menu: <>{P('M3 6h14M3 10h14M3 14h14')}</>,
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;
}
